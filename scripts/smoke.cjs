/* Smoke test end-to-end (Playwright, Chromium preinstallato).
   Serve una cartella (default: dist/) via route http intercettata — niente
   server locale — e percorre il flusso principale raccogliendo errori JS.
   Uso: node scripts/smoke.cjs [cartella] [--shots <dir>] [--size 1024x768] [--no-webgl]
   --no-webgl: getContext('webgl'/'webgl2') restituisce null → verifica il ripiego
   della vista pianeta sul bake CPU (Fase 4).  */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist';
const dir = path.resolve(argDir);
const shotsIdx = process.argv.indexOf('--shots');
const shots = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
const sizeIdx = process.argv.indexOf('--size');
const [vw, vh] = (sizeIdx > 0 ? process.argv[sizeIdx + 1] : '1920x1080').split('x').map(Number);
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  const noWebgl = process.argv.includes('--no-webgl');
  if (noWebgl) await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind) {
      return /webgl/i.test(kind) ? null : orig.apply(this, arguments);
    };
  });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/supabase|Failed to load resource|ERR_FAILED/i.test(m.text())) errors.push('console: ' + m.text());
  });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    let f = path.join(dir, decodeURIComponent(u.pathname));
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });
  const step = async (name, fn) => {
    try { await fn(); } catch (e) { errors.push('step ' + name + ': ' + e.message.split('\n')[0]); }
  };
  const shot = async n => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, n + '.png') });
  };

  await page.goto('http://orion.test/index.html');
  await page.waitForTimeout(1200);
  await shot('00-menu');
  await step('nuova partita', async () => {
    await page.click('[data-action="menu-new"]'); await page.waitForTimeout(300);
    await page.click('[data-action="menu-start"]'); await page.waitForTimeout(1200);
    await page.click('[data-action="menu-pick-random"]'); await page.waitForTimeout(600);
    await page.click('[data-action="emp-start"]'); await page.waitForTimeout(2000);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  });
  await shot('01-start');
  /* Mappa galassia (Fase 4 · passo C): le etichette piazzate (regioni e
     sistemi) non devono sovrapporsi, a tre zoom. */
  await step('etichette galassia', async () => {
    await page.locator('.nav-item', { hasText: 'Galassia' }).first().click({ force: true });
    await page.waitForTimeout(500);
    const bad = await page.evaluate(() => {
      const m = window.ORION.map; if (!m || !m._layoutLabels) return ['mappa assente'];
      const out = [];
      const ov = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      for (const mul of [1, 1.6, 3]) {
        m.resetView(); m.scale = m.fitScale * mul; m.render();
        const r = [];
        m._lay.sys.forEach(e => { const p = Math.max(0, e.spr.__pad - 1); r.push([e.x + p, e.y + p, e.x + e.spr.__w - p, e.y + e.spr.__h - p]); });
        m._lay.reg.forEach(e => r.push([e.x, e.y, e.x + e.spr.__w, e.y + e.spr.__h]));
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (ov(r[i], r[j])) out.push(mul + '×');
      }
      m.resetView(); m.requestRender();
      return out;
    });
    if (bad.length) throw new Error('etichette sovrapposte a ' + bad.join(', '));
  });
  for (const name of ['Galassia', 'Gruppo', 'Sistema', 'Pianeta']) {
    await step('nav ' + name, async () => {
      await page.locator('.nav-item', { hasText: name }).first().click({ force: true });
      await page.waitForTimeout(700);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    });
    await shot('02-' + name);
    /* Sovrapposizioni: action bar e fascia d'aiuto non devono coprire le card
       della plancia colonia né toccarsi fra loro (fix vista pianeta). */
    await step('sovrapposizioni ' + name, async () => {
      const hits = await page.evaluate(() => {
        const box = el => { if (!el || el.closest('[hidden]')) return null; const r = el.getBoundingClientRect(); return r.width && r.height ? r : null; };
        const hit = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const ab = box(document.querySelector('.viewport__actionbar')), hint = box(document.querySelector('.galaxy-hint'));
        const out = hit(ab, hint) ? ['actionbar×hint'] : [];
        document.querySelectorAll('.deck-grid > *').forEach(el => {
          const r = box(el); const n = el.className.split(' ')[0];
          if (hit(ab, r)) out.push('actionbar×' + n); if (hit(hint, r)) out.push('hint×' + n);
        });
        return out;
      });
      if (hits.length) throw new Error(hits.join(', '));
    });
  }
  /* Bottoni-icona della plancia sx (viste colonie, flotte, difesa, …). */
  /* La plancia si ri-renderizza (innerHTML): ri-interroga a ogni click. */
  const TAB_SEL = '.lp-launcher button, .lp-tabs button, [data-lp-tab]';
  const tabs = await page.$$(TAB_SEL);
  for (let i = 0; i < tabs.length; i++) {
    await step('tab sx ' + i, async () => {
      await page.locator(TAB_SEL).nth(i).click({ force: true }); await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
    });
    await shot('03-tab' + i);
  }
  for (let i = 0; i < 4; i++) {
    await step('avanza evento ' + i, async () => {
      await page.click('[data-action="advance-to-event"]', { force: true }); await page.waitForTimeout(800);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    });
  }
  await shot('04-dopo-eventi');
  const t = await page.evaluate(() => window.ORION && window.ORION.game && window.ORION.game.timeImpulsi);
  /* Ricarica e "Continua": esercita il ripristino dal save (autosave). */
  let t2 = null;
  await step('ricarica + continua', async () => {
    await page.evaluate(() => { if (window.ORION.save && window.ORION.save.autosave) window.ORION.save.autosave(window.ORION.game); });
    await page.reload(); await page.waitForTimeout(1200);
    await page.click('[data-action="menu-continue"]'); await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    t2 = await page.evaluate(() => window.ORION.game && window.ORION.game.timeImpulsi);
    if (!(t2 >= t)) throw new Error('Impulsi dopo il load ' + t2 + ' < prima ' + t);
  });
  await shot('05-dopo-load');
  /* Colonna sonora: il lettore si crea senza errori anche senza file
     (build delle PR); con i file in <cartella>/music deve partire. */
  let mus = null;
  await step('lettore musicale', async () => {
    const hasFiles = fs.existsSync(path.join(dir, 'music')) && fs.readdirSync(path.join(dir, 'music')).some(f => /\.(ogg|m4a)$/.test(f));
    await page.click('[data-action="open-prefs"]'); await page.waitForTimeout(400);
    const sec = await page.$('[data-bind="music-prefs"]');
    if (!sec) throw new Error('sezione Musica assente nelle Preferenze');
    /* Parte già alla prima interazione; se è in pausa la avvia dalla sezione. */
    if (hasFiles && !(await page.evaluate(() => window.ORION.music.isPlaying()))) {
      await page.click('[data-bind="music-prefs"] [data-music="toggle"]');
    }
    if (hasFiles) await page.waitForTimeout(2500);
    mus = await page.evaluate(() => {
      const m = window.ORION.music;
      const d = m && m._state.decks[m._state.cur];
      return m ? { tracce: window.ORION.musicCatalog.tracks.length, disponibile: m.available(), suona: m.isPlaying(),
        tempo: d ? Math.round(d.el.currentTime * 10) / 10 : null, brano: m.current() && m.current().title } : null;
    });
    if (!mus) throw new Error('ORION.music assente');
    if (hasFiles && !(mus.disponibile && mus.tempo > 0)) throw new Error('file presenti ma il lettore non suona: ' + JSON.stringify(mus));
    await shot('06-musica');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  });
  console.log('musica:', JSON.stringify(mus));
  const pv = await page.evaluate(() => ({ gpu: window.ORION.gpu && window.ORION.gpu.planet ? window.ORION.gpu.planet.getInfo().renderer : (window.ORION.gpu && window.ORION.gpu.planetError) || 'non caricato' }));
  console.log('vista pianeta · GPU:', pv.gpu);
  console.log('cartella:', dir, '· tab sx trovate:', tabs.length, '· Impulsi dopo 4 eventi:', t, '· dopo load:', t2);
  console.log(errors.length ? 'ERRORI:\n' + errors.join('\n') : 'nessun errore');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
