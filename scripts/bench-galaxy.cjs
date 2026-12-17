/* Benchmark della mappa galassia (Fase 4, passo C). Playwright + Chromium.
   Misura, per tre inquadrature (lontana = galassia intera, media, vicina):
     - costo JS di render() (mediana/max su N chiamate sincrone);
     - costo JS + rasterizzazione (render seguito da una lettura di 1 px, che
       obbliga Chromium a eseguire i comandi 2D accodati);
     - contatori per frame: gradienti, testo, shadowBlur, fillRect, arc.
   Poi: un gesto di pan (40 passi) e uno di zoom con la rotella (16 passi)
   con ridisegni e costo per passo, e i ridisegni per Impulso con il tempo che
   avanza (20 × "+1 Ι"), più i long task.
   Uso: node scripts/bench-galaxy.cjs [cartella=dist] [--dpr 1|2] [--size 1920x1080] [--compact]
   In headless il canvas 2D è rasterizzato da Skia su CPU/SwiftShader (niente
   GPU vera): contano i rapporti prima/dopo. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist';
const dir = path.resolve(argDir);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dpr = Number(arg('--dpr', '1'));
const [vw, vh] = arg('--size', '1920x1080').split('x').map(Number);
const compact = process.argv.includes('--compact');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__longTasks = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__longTasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* non supportato */ }
  });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    let f = path.join(dir, decodeURIComponent(u.pathname));
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });
  await page.goto('http://orion.test/index.html');
  await page.waitForTimeout(1200);
  await page.click('[data-action="menu-new"]'); await page.waitForTimeout(300);
  await page.click('[data-action="menu-start"]'); await page.waitForTimeout(1200);
  await page.click('[data-action="menu-pick-random"]'); await page.waitForTimeout(600);
  await page.click('[data-action="emp-start"]'); await page.waitForTimeout(2500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.locator('.nav-item', { hasText: 'Galassia' }).first().click({ force: true });
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  /* La Dashboard Impero copre la mappa: chiudila, così i gesti arrivano al canvas. */
  if (await page.evaluate(() => { const d = document.querySelector('[data-empire-deck]'); return d && !d.hidden; })) {
    await page.click('[data-empire-toggle]'); await page.waitForTimeout(500);
  }

  /* Il tutorial apre schede sopra la mappa (anche durante gli Impulsi): spento per il bench. */
  await page.evaluate(() => { const g = window.ORION.game; if (g && g.tutorial) g.tutorial.enabled = false; document.querySelectorAll('.tutorial-card').forEach(e => e.remove()); });

  /* Strumentazione: conta le chiamate 2D e i ridisegni della mappa. */
  await page.evaluate(() => {
    const P = CanvasRenderingContext2D.prototype;
    const C = window.__cnt = {};
    ['createRadialGradient', 'createLinearGradient', 'fillText', 'strokeText', 'fillRect', 'strokeRect', 'arc', 'drawImage', 'stroke', 'fill', 'measureText'].forEach(k => {
      const f = P[k];
      P[k] = function () { C[k] = (C[k] || 0) + 1; return f.apply(this, arguments); };
    });
    const d = Object.getOwnPropertyDescriptor(P, 'shadowBlur');
    Object.defineProperty(P, 'shadowBlur', { get: d.get, set(v) { if (v > 0) C.shadowBlur = (C.shadowBlur || 0) + 1; d.set.call(this, v); }, configurable: true });
    const m = window.ORION.map;
    const proto = Object.getPrototypeOf(m);
    const r = proto.render;
    window.__renders = []; // durata JS di ogni render reale
    proto.render = function () { const t = performance.now(); const out = r.apply(this, arguments); window.__renders.push(performance.now() - t); return out; };
  });

  const res = await page.evaluate(async () => {
    const O = window.ORION; const m = O.map;
    const raf = () => new Promise(r => requestAnimationFrame(() => r()));
    const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : null; };
    const mx = a => a.length ? +Math.max.apply(null, a).toFixed(2) : null;
    const C = window.__cnt;
    const home = O.galaxy ? O.galaxy.homeId : (m.galaxy.homeId);
    function frame(mul) {
      m._anim = false;
      m.resetView();
      m.scale = m.fitScale * mul;
      const s = m.galaxy.systems[m.galaxy.homeId];
      const p = m.project(s.x, s.y, s.z || 0);
      m.offsetX += m.cssW / 2 - p.x; m.offsetY += m.cssH / 2 - p.y;
    }
    const views = { lontana: 1, media: 3, vicina: 8 };
    const out = { renderer: null, views: {} };
    try {
      const c = document.createElement('canvas'); const gl = c.getContext('webgl2');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      out.renderer = gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no webgl2';
    } catch (e) { out.renderer = 'errore'; }
    out.canvas = m.canvas.width + 'x' + m.canvas.height;
    for (const k in views) {
      frame(views[k]);
      await raf(); await raf();
      /* contatori di un frame */
      for (const c in C) delete C[c];
      m.render();
      const counts = Object.assign({}, C);
      /* JS puro */
      const js = [];
      for (let i = 0; i < 30; i++) { const t = performance.now(); m.render(); js.push(performance.now() - t); }
      /* JS + raster: la lettura di 1 px forza l'esecuzione dei comandi accodati */
      const ras = [];
      const ctx = m.canvas.getContext('2d');
      for (let i = 0; i < 10; i++) { const t = performance.now(); m.render(); ctx.getImageData(0, 0, 1, 1); ras.push(performance.now() - t); }
      out.views[k] = { jsMed: med(js), jsMax: mx(js), rasterMed: med(ras), rasterMax: mx(ras), counts };
    }
    return out;
  });

  /* Gesto di pan (40 passi) e di zoom (16 passi di rotella), a vista media. */
  await page.evaluate(() => { const m = window.ORION.map; m.resetView(); m.scale = m.fitScale * 3; m.requestRender(); });
  await page.waitForTimeout(300);
  const box = await page.locator('.galaxy-canvas').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const gesture = async (name, fn) => {
    await page.evaluate(() => { window.__renders.length = 0; window.__lt0 = window.__longTasks.length; window.__g0 = performance.now(); });
    await fn();
    await page.waitForTimeout(400);
    return page.evaluate(() => {
      const a = window.__renders; const s = a.slice().sort((x, y) => x - y);
      const lt = window.__longTasks.slice(window.__lt0);
      return { renders: a.length, perRenderMed: s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : null, perRenderMax: s.length ? +s[s.length - 1].toFixed(2) : null, longTasks: lt.length, maxLongTask: lt.reduce((m, e) => Math.max(m, e[1]), 0) };
    });
  };
  const raf = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
  const pan = await gesture('pan', async () => {
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let i = 1; i <= 40; i++) { await page.mouse.move(cx + i * 6, cy + i * 3); await raf(); }
    await page.mouse.up();
  });
  const zoom = await gesture('zoom', async () => {
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, i < 8 ? -120 : 120); await raf(); }
  });
  /* Impulsi: 20 × "+1 Ι" con la mappa ferma (vista lontana e media). */
  const impulses = {};
  for (const mul of [1, 3]) {
    await page.evaluate(mul => { const m = window.ORION.map; m.resetView(); m.scale = m.fitScale * mul; m.requestRender(); }, mul);
    await page.waitForTimeout(300);
    impulses['x' + mul] = await gesture('impulsi', async () => {
      for (let i = 0; i < 20; i++) {
        await page.evaluate(() => { const b = document.querySelector('[data-action="play-step"]'); if (b) b.click(); });
        await raf(); await raf();
        await page.keyboard.press('Escape');
      }
    });
  }
  /* A riposo, a partita avanzata (400 Impulsi simulati: rotte, flotte in
     transito, incursioni): ridisegni in 2 s senza input né tempo che scorre. */
  await page.evaluate(() => { const O = window.ORION; O.time.advance(O.game, 400); const m = O.map; m.resetView(); m.scale = m.fitScale * 1.5; m.requestRender(); });
  await page.waitForTimeout(500);
  const idle = await page.evaluate(async () => {
    window.__renders.length = 0;
    await new Promise(r => setTimeout(r, 2000));
    const a = window.__renders; const s = a.slice().sort((x, y) => x - y);
    const g = window.ORION.game;
    return { rendersIn2s: a.length, perRenderMed: s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : null, aiFleetsInTransit: (g.aiFleets || []).filter(f => f && f.detected && f.status === 'in-transit').length, fleets: (g.fleets || []).length };
  });
  const out = Object.assign({ dpr, size: vw + 'x' + vh }, res, { pan, zoom, impulses, idle, errors });
  console.log(compact ? JSON.stringify(out) : JSON.stringify(out, null, 2));
  await browser.close();
})();
