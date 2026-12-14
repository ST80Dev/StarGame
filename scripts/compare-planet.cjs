/* Confronto visivo bake CPU (360 px) vs shader GPU per ogni tipo di corpo,
   stesso seed e stessa luce. Uso: node scripts/compare-planet.cjs [dist] <out.png> [--side 360]
   Riga 1: bake CPU · riga 2: shader GPU alla stessa risoluzione ·
   riga 3: shader GPU a 2× (come appare a DPR 2 / zoom). */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const dir = path.resolve(args.length > 1 ? args[0] : 'dist');
const outPng = args.length > 1 ? args[1] : args[0];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.map': 'application/json' };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1700, height: 900 } });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    const f = path.join(dir, decodeURIComponent(u.pathname));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });
  await page.goto('http://orion.test/index.html');
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const O = window.ORION;
    const m = await O.gpu.loadPlanet();
    const types = [['terrestre', {}], ['desertico', {}], ['oceanico', {}], ['ghiacciato', {}], ['vulcanico', {}], ['forestale', {}], ['gassoso', { variant: 0 }], ['gassoso', { variant: 3 }], ['luna', {}]];
    const S = 180, light = [0.62, -0.42, 0.66];
    const c = document.createElement('canvas');
    c.id = 'cmp'; c.width = types.length * S; c.height = S * 3 + 60;
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: 99999, background: '#0b0e13' });
    const x = c.getContext('2d');
    x.fillStyle = '#0b0e13'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#aab4bf'; x.font = '12px monospace';
    types.forEach(([t, extra], i) => {
      const body = Object.assign({ type: t, seed: 'cmp:' + t + i, name: t, tilt: 0.3 }, extra);
      const planet = { seed: 'cmp:' + t + i + ':planet' };
      const opts = { nightLights: t !== 'gassoso' && t !== 'luna' };
      const cpu = O.planetTex.bakeSphere(planet, body, 360, light, opts);
      x.drawImage(cpu, i * S, 20, S, S);
      if (m) {
        const p = O.planetTex.sphereParams(planet, body, light, opts);
        x.drawImage(m.renderSphere(p, S), i * S, 20 + S);
        const big = m.renderSphere(p, S * 4);
        /* ritaglio centrale a 2× per mostrare il dettaglio */
        x.drawImage(big, S, S, S * 2, S * 2, i * S, 20 + S * 2, S, S);
      }
      x.fillText(t + (extra.variant != null ? ' v' + extra.variant : ''), i * S + 6, 14);
    });
    x.fillText('riga 1: bake CPU 360 px · riga 2: shader GPU · riga 3: shader GPU, dettaglio a 2×  — ' + (m ? m.getInfo().renderer : 'GPU non disponibile'), 6, S * 3 + 45);
    document.body.appendChild(c);
  });
  await page.locator('#cmp').screenshot({ path: outPng });
  await browser.close();
  console.log('scritto', outPng);
})();
