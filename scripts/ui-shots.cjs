/* Screenshot deterministici delle viste principali + audit delle taglie del testo.
   Seed fisso, animazioni e transizioni spente → confrontabili pixel a pixel
   fra due build (passo S1, token di scala).
   Uso: node scripts/ui-shots.cjs <cartella-build> <dir-out> [--size 1920x1080]
   Scrive <dir-out>/*.png e <dir-out>/audit.json (testi sotto 0.70rem, regole
   con font-size in em e taglia calcolata). Confronto: scripts/ui-diff.cjs. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = path.resolve(process.argv[2] || 'dist');
const out = path.resolve(process.argv[3] || 'shots');
const sizeIdx = process.argv.indexOf('--size');
const [vw, vh] = (sizeIdx > 0 ? process.argv[sizeIdx + 1] : '1920x1080').split('x').map(Number);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const SEED = 'S1-TOKEN-SCALA';

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    let f = path.join(dir, decodeURIComponent(u.pathname));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });
  const freeze = () => page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  const audit = { small: {}, em: {}, clip: {} };
  const collect = async state => {
    const r = await page.evaluate(() => {
      const small = [], em = {};
      const vis = el => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
      document.querySelectorAll('body *').forEach(el => {
        if (!vis(el)) return;
        const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        if (!own) return;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 11.19) small.push((el.className && el.className.baseVal === undefined ? String(el.className).split(' ')[0] : el.tagName) + ' ' + fs.toFixed(1) + 'px');
      });
      const walk = rules => { for (const r of rules) {
        if (r.cssRules && !r.selectorText) { walk(r.cssRules); continue; }
        if (!r.style || !r.selectorText) continue;
        const v = r.style.getPropertyValue('font-size');
        if (!/^[\d.]+em$/.test(v)) continue;
        let els; try { els = document.querySelectorAll(r.selectorText); } catch (e) { continue; }
        els.forEach(el => { if (!vis(el)) return; const k = r.selectorText + ' {' + v + '}'; (em[k] = em[k] || {})[getComputedStyle(el).fontSize] = 1; });
      } };
      for (const s of document.styleSheets) { try { walk(s.cssRules); } catch (e) {} }
      /* Tag/testi tagliati da un'ellissi (contenitore più stretto del contenuto). */
      const clip = [];
      document.querySelectorAll('.name-tag, .lp-item__name').forEach(el => {
        if (!vis(el)) return;
        let a = el; while (a && a !== document.body) { const cs = getComputedStyle(a); if (cs.textOverflow === 'ellipsis' && a.scrollWidth > a.clientWidth + 1) { clip.push(String(el.className).split(' ')[0] + ' in ' + String(a.className).split(' ')[0]); break; } a = a.parentElement; }
      });
      return { small, em, clip };
    });
    r.small.forEach(s => { (audit.small[s] = audit.small[s] || []).push(state); });
    r.clip.forEach(s => { (audit.clip[s] = audit.clip[s] || []).push(state); });
    for (const k in r.em) { audit.em[k] = Object.assign(audit.em[k] || {}, r.em[k]); }
  };
  const shot = async n => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, n + '.png') }); await collect(n); };
  const esc = () => page.keyboard.press('Escape');

  await page.goto('http://orion.test/index.html'); await freeze(); await page.waitForTimeout(1000);
  await shot('00-menu');
  await page.click('[data-action="menu-new"]'); await page.waitForTimeout(300);
  await page.fill('[data-bind="menu-seed"]', SEED); await page.waitForTimeout(100);
  await page.click('[data-action="menu-start"]'); await page.waitForTimeout(1200);
  await shot('01-scelta-colonia');
  await page.click('[data-action="menu-pick-random"]'); await page.waitForTimeout(600);
  await shot('02-popolo');
  await page.click('[data-action="emp-start"]'); await page.waitForTimeout(2000);
  await esc(); await page.waitForTimeout(300);
  for (const name of ['Galassia', 'Sistema', 'Pianeta']) {
    await page.locator('.nav-item', { hasText: name }).first().click({ force: true });
    await page.waitForTimeout(900); await esc();
    await shot('10-' + name.toLowerCase());
  }
  /* Barra destra colonia: una per tab. */
  const ptabs = await page.$$eval('.planet-tab', b => b.map(x => x.dataset.tab));
  for (const t of ptabs) {
    try { await page.click('.planet-tab[data-tab="' + t + '"]', { force: true, timeout: 2000 }); await shot('20-dx-' + t); } catch (e) {}
  }
  /* Plancia sinistra: viste a tutto schermo. */
  const SEL = '.lp-launcher button, [data-lp-tab]';
  const n = await page.locator(SEL).count();
  for (let i = 0; i < n; i++) {
    try { await page.locator(SEL).nth(i).click({ force: true, timeout: 2000 }); await shot('30-sx' + String(i).padStart(2, '0')); await esc(); } catch (e) {}
  }
  /* Overlay. */
  for (const a of ['open-save', 'open-prefs', 'open-tutorial']) {
    try { await page.click('[data-action="' + a + '"]', { force: true, timeout: 2000 }); await shot('40-' + a); await esc(); await page.waitForTimeout(200); } catch (e) {}
  }
  for (let i = 0; i < 3; i++) { try { await page.click('[data-action="advance-to-event"]', { force: true, timeout: 2000 }); await page.waitForTimeout(700); await shot('50-evento' + i); await esc(); } catch (e) {} }
  fs.writeFileSync(path.join(out, 'audit.json'), JSON.stringify(audit, null, 1));
  console.log('screenshot:', fs.readdirSync(out).filter(f => f.endsWith('.png')).length, '· testi < 11,2px (classi):', Object.keys(audit.small).length, '· regole em viste:', Object.keys(audit.em).length, '· ellissi:', Object.keys(audit.clip).join(', ') || 'nessuna', errors.length ? '· ERRORI ' + errors.join(' | ') : '');
  await browser.close();
})();
