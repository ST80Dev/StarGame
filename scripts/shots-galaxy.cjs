/* Screenshot della mappa galassia a quattro inquadrature (Fase 4, passo C):
   lontana (galassia intera, solo regioni), intermedia (regioni e sistemi
   insieme, 1,5×), media (3×) e vicina (8×), centrate sul sistema d'origine.
   Uso: node scripts/shots-galaxy.cjs [cartella=dist] --out docs/fase4 --tag prima [--size 1920x1080] [--dpr 1]
   Salva <out>/galassia-<tag>-<inquadratura>.png (solo il riquadro della mappa).
   Seme fisso `orion-fase4` scritto nel menu: "prima" e "dopo" mostrano la
   stessa galassia (verificato: due esecuzioni danno PNG identici). */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist';
const dir = path.resolve(argDir);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('--out', 'docs/fase4'));
const tag = arg('--tag', 'prima');
const dpr = Number(arg('--dpr', '1'));
const [vw, vh] = arg('--size', '1920x1080').split('x').map(Number);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  const browser = await chromium.launch();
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
  /* seme fisso, così "prima" e "dopo" mostrano la stessa galassia */
  await page.evaluate(() => { const i = document.querySelector('[data-bind="menu-seed"], input[name="seed"], #menu-seed'); if (i) { i.value = 'orion-fase4'; i.dispatchEvent(new Event('input', { bubbles: true })); } });
  await page.click('[data-action="menu-start"]'); await page.waitForTimeout(1200);
  await page.click('[data-action="menu-pick-random"]'); await page.waitForTimeout(600);
  await page.click('[data-action="emp-start"]'); await page.waitForTimeout(2500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.locator('.nav-item', { hasText: 'Galassia' }).first().click({ force: true });
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  if (await page.evaluate(() => { const d = document.querySelector('[data-empire-deck]'); return d && !d.hidden; })) {
    await page.click('[data-empire-toggle]'); await page.waitForTimeout(500);
  }
  await page.evaluate(() => { const g = window.ORION.game; if (g && g.tutorial) g.tutorial.enabled = false; document.querySelectorAll('.tutorial-card').forEach(e => e.remove()); });
  const seed = await page.evaluate(() => window.ORION.game && window.ORION.game.seed);
  fs.mkdirSync(out, { recursive: true });
  const box = await page.locator('.galaxy-canvas').boundingBox();
  for (const [name, mul] of [['lontana', 1], ['intermedia', 1.5], ['media', 3], ['vicina', 8]]) {
    await page.evaluate(mul => {
      const m = window.ORION.map; m._anim = false; m.activeGroupId = -1;
      m.resetView(); m.scale = m.fitScale * mul;
      const s = m.galaxy.systems[m.galaxy.homeId];
      const p = m.project(s.x, s.y, s.z || 0);
      if (mul > 1) { m.offsetX += m.cssW / 2 - p.x; m.offsetY += m.cssH / 2 - p.y; }
      m.requestRender();
    }, mul);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, 'galassia-' + tag + '-' + name + '.png'), clip: box });
  }
  console.log(JSON.stringify({ tag, size: vw + 'x' + vh, dpr, seed, errors }));
  await browser.close();
})();
