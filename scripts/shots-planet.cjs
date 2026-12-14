/* Screenshot prima/dopo della vista pianeta sullo STESSO corpo: apre il
   pianeta base, poi alcuni corpi di tipo diverso dello stesso sistema/gruppo;
   per ciascuno scatta con backend GPU e con il bake CPU (ripiego).
   Uso: node scripts/shots-planet.cjs [dist] <outdir> [--size 1920x1080] [--dpr 1] [--seed <seed>] [--full]
   --full: in headless (renderer software) disegna al lato pieno come su una GPU vera. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const dir = path.resolve(pos.length > 1 ? pos[0] : 'dist');
const out = pos.length > 1 ? pos[1] : pos[0];
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [vw, vh] = arg('--size', '1920x1080').split('x').map(Number);
const dpr = Number(arg('--dpr', '1'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  fs.mkdirSync(out, { recursive: true });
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
  const seed = arg('--seed', null);
  if (seed) await page.evaluate(s => { const i = document.querySelector('[data-bind="menu-seed"], input[name="seed"], #menu-seed'); if (i) { i.value = s; i.dispatchEvent(new Event('input', { bubbles: true })); } }, seed);
  await page.click('[data-action="menu-start"]'); await page.waitForTimeout(1200);
  await page.click('[data-action="menu-pick-random"]'); await page.waitForTimeout(600);
  await page.click('[data-action="emp-start"]'); await page.waitForTimeout(2500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.locator('.nav-item', { hasText: 'Pianeta' }).first().click({ force: true });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.evaluate(async full => {
    const m = window.ORION.gpu && window.ORION.gpu.loadPlanet && await window.ORION.gpu.loadPlanet();
    if (m && full) m.overrideMaxSide(2048);
  }, args.includes('--full'));

  /* corpi da fotografare: il pianeta base + un corpo per tipo nei sistemi vicini */
  const targets = await page.evaluate(() => {
    const O = window.ORION, g = O.game;
    const [sys0] = O.openPlanetKey.split(':');
    const list = [{ sysId: Number(sys0), key: O.openPlanetKey.split(':').slice(1).join(':') }];
    const seen = new Set([O.planetView && O.planetView.body.type]);
    const systems = g.galaxy.systems.slice().sort((a, b) => Math.abs(a.id - sys0) - Math.abs(b.id - sys0));
    for (const s of systems) {
      const sys = O.system.generate ? O.system.generate(g.galaxy, s.id) : null;
      if (!sys || !sys.bodies) continue;
      for (const b of sys.bodies) {
        const def = O.system.BODY_TYPES[b.type];
        if (!def || def.cat === 'belt' || seen.has(b.type)) continue;
        seen.add(b.type);
        list.push({ sysId: s.id, key: b.key, type: b.type });
      }
      if (seen.size >= 6) break;
    }
    return list.slice(0, 6);
  });
  const res = [];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const info = await page.evaluate(t => {
      const O = window.ORION;
      O.cinematics._nav.openPlanet(t.sysId, t.key);
      const pv = O.planetView;
      return { type: pv && pv.body.type, name: pv && pv.body.name, backend: pv && pv.backend, geo: pv && Object.assign(pv.getSphereGeometry(), { left: pv.canvas.getBoundingClientRect().left, top: pv.canvas.getBoundingClientRect().top }) };
    }, t);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    const name = String(i).padStart(2, '0') + '-' + info.type;
    await page.screenshot({ path: path.join(out, name + '-gpu.png') });
    await page.evaluate(() => { const pv = window.ORION.planetView; pv._bake(); pv.backend = 'cpu'; pv.requestRender(); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, name + '-cpu.png') });
    res.push(Object.assign({ file: name }, info));
  }
  console.log(JSON.stringify({ targets: res, errors }, null, 1));
  await browser.close();
})();
