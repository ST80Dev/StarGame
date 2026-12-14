/* Benchmark della vista pianeta (Fase 4, pilota). Playwright + Chromium.
   Misura: bake CPU della sfera per tipo (360 px pianeta, 96 px luna),
   tempo sincrono di openPlanet, tempo del primo frame e di un frame a regime.
   Uso: node scripts/bench-planet.cjs [cartella=dist] [--dpr 1|2] [--size 1920x1080]
   Stampa JSON su stdout. Annota il renderer WebGL (in headless è SwiftShader). */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist';
const dir = path.resolve(argDir);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dpr = Number(arg('--dpr', '1'));
const [vw, vh] = arg('--size', '1920x1080').split('x').map(Number);
const gpu = process.argv.includes('--gpu');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  const browser = await chromium.launch(gpu ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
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
  await page.locator('.nav-item', { hasText: 'Pianeta' }).first().click({ force: true });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  const res = await page.evaluate(async () => {
    const O = window.ORION;
    const out = { renderer: null, bake: {}, open: [], firstFrame: [], frame: [] };
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        out.renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        out.webgl2 = !!c.getContext('webgl2');
      }
    } catch (e) { out.renderer = 'errore: ' + e.message; }
    const raf = () => new Promise(r => requestAnimationFrame(() => r()));
    /* 0. renderer GPU (Fase 4): attende il precarico e misura lo shader
       (render + copia 2D, che forza la sincronizzazione della GPU). */
    if (O.gpu && O.gpu.loadPlanet) {
      const t0 = performance.now();
      const m = await O.gpu.loadPlanet();
      out.gpuLoadMs = Math.round(performance.now() - t0);
      out.gpu = m ? m.getInfo() : { error: O.gpu.planetError || 'disattivato' };
      if (m && O.planetTex.sphereParams) {
        out.shader = {};
        const c2 = document.createElement('canvas'); const x2 = c2.getContext('2d');
        for (const t of ['terrestre', 'gassoso', 'luna']) {
          const p = O.planetTex.sphereParams({ seed: 'bench:' + t + ':planet' }, { type: t, seed: 'bench:' + t, name: t, tilt: 0.3, variant: 1 }, [0.6, -0.4, 0.69], { nightLights: true });
          for (const side of [360, 1024, 2048]) {
            const ts = [];
            for (let i = 0; i < 3; i++) {
              const a = performance.now();
              const src = m.renderSphere(p, side);
              c2.width = c2.height = side; x2.drawImage(src, 0, 0); x2.getImageData(0, 0, 1, 1);
              ts.push(performance.now() - a);
            }
            out.shader[t + '@' + side] = Math.round(Math.min.apply(null, ts));
          }
        }
      }
    }
    /* 1. bake per tipo (solo se il bake CPU è ancora esposto) */
    if (O.planetTex && O.planetTex.bakeSphere) {
      const types = ['terrestre', 'desertico', 'oceanico', 'ghiacciato', 'vulcanico', 'forestale', 'gassoso', 'luna'];
      for (const t of types) {
        const body = { type: t, seed: 'bench:' + t, name: t, tilt: 0.3, variant: 1 };
        const planet = { seed: 'bench:' + t + ':planet' };
        const sz = t === 'luna' ? 96 : 360;
        const times = [];
        for (let i = 0; i < 3; i++) {
          const t0 = performance.now();
          O.planetTex.bakeSphere(planet, body, sz, [0.6, -0.4, 0.69], { nightLights: t !== 'gassoso' && t !== 'luna' });
          times.push(performance.now() - t0);
        }
        out.bake[t] = Math.round(Math.min.apply(null, times));
      }
    }
    /* 2. openPlanet: chiudo e riapro il pianeta aperto, misuro la parte
       sincrona + il primo frame dopo l'apertura. */
    const key = O.openPlanetKey;
    if (key && O.cinematics && O.cinematics._nav) {
      const proto = O.PlanetView.prototype;
      const origBake = proto._bake;
      out.bakeInOpen = [];
      if (origBake) proto._bake = function () { const t0 = performance.now(); const r = origBake.apply(this, arguments); out.bakeInOpen.push(Math.round(performance.now() - t0)); return r; };
      const [sysId, bodyKey] = [Number(key.split(':')[0]), key.split(':').slice(1).join(':')];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        O.cinematics._nav.openPlanet(sysId, bodyKey);
        const t1 = performance.now();
        await raf();
        const t2 = performance.now();
        out.open.push(Math.round(t1 - t0));
        out.firstFrame.push(Math.round(t2 - t0));
        await new Promise(r => setTimeout(r, 200));
      }
      if (origBake) proto._bake = origBake;
      /* 3. frame a regime: render sincrono ripetuto (pan simulato). */
      const pv = O.planetView;
      if (pv) {
        for (let i = 0; i < 20; i++) {
          pv.offX += 1;
          const t0 = performance.now();
          pv.render();
          if (pv.flushGpu) pv.flushGpu();
          out.frame.push(performance.now() - t0);
        }
        out.frame.sort((a, b) => a - b);
        out.frameMedian = Math.round(out.frame[10] * 100) / 100;
        out.frame = undefined;
        out.backend = pv.backend || 'canvas2d';
        out.canvasPx = pv.canvas ? [pv.canvas.width, pv.canvas.height] : null;
      }
      out.moons = O.planetView && O.planetView.moonTex ? O.planetView.moonTex.length : null;
      out.bodyType = (O.currentSystem && null) || null;
    }
    out.chunks = performance.getEntriesByType('resource').filter(e => /\.js$/.test(e.name)).map(e => e.name.split('/').pop());
    return out;
  });
  res.dpr = dpr; res.size = vw + 'x' + vh; res.errors = errors;
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
