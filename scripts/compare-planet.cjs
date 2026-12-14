/* Confronto visivo bake CPU (360 px) vs shader GPU per ogni tipo di corpo,
   stesso seed e stessa luce. Uso: node scripts/compare-planet.cjs [dist] <out.png> [--tilt 0.3]
   Riga 1: bake CPU · riga 2: shader GPU alla stessa risoluzione ·
   riga 3: shader GPU a 2× (come appare a DPR 2 / zoom).
   --tilt 1.5708: asse del pianeta verso l'osservatore (polo al centro del disco).
   Stampa una riga JSON con lo scarto medio CPU↔GPU per tipo (0-255). */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const args = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1] === '--tilt'));
const ti = argv.indexOf('--tilt');
const TILT = ti >= 0 ? Number(argv[ti + 1]) : 0.3;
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
  const res = await page.evaluate(async TILT => {
    const O = window.ORION;
    const m = await O.gpu.loadPlanet();
    const types = [['terrestre', {}], ['desertico', {}], ['oceanico', {}], ['ghiacciato', {}], ['vulcanico', {}], ['forestale', {}], ['gassoso', { variant: 0 }], ['gassoso', { variant: 3 }], ['luna', {}]];
    const S = 180, light = [0.62, -0.42, 0.66];
    const c = document.createElement('canvas');
    c.id = 'cmp'; c.width = types.length * S; c.height = S * 3 + 60;
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: 99999, background: '#0b0e13' });
    const x = c.getContext('2d', { willReadFrequently: true });
    const diff = {};
    x.fillStyle = '#0b0e13'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#aab4bf'; x.font = '12px monospace';
    types.forEach(([t, extra], i) => {
      const body = Object.assign({ type: t, seed: 'cmp:' + t + i, name: t, tilt: TILT }, extra);
      const planet = { seed: 'cmp:' + t + i + ':planet' };
      const opts = { nightLights: t !== 'gassoso' && t !== 'luna' };
      const cpu = O.planetTex.bakeSphere(planet, body, S, light, opts);
      x.drawImage(cpu, i * S, 20, S, S);
      if (m) {
        const p = O.planetTex.sphereParams(planet, body, light, opts);
        x.drawImage(m.renderSphere(p, S), i * S, 20 + S);
        const a = x.getImageData(i * S, 20, S, S).data, b = x.getImageData(i * S, 20 + S, S, S).data;
        let sum = 0, over = 0;
        for (let k = 0; k < a.length; k += 4) {
          const dd = (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2])) / 3;
          sum += dd; if (dd > 16) over++;
        }
        diff[t + (extra.variant != null ? extra.variant : '')] = { mean: Math.round(sum / (S * S) * 100) / 100, over16: Math.round(over / (S * S) * 1000) / 10 + '%' };
        const big = m.renderSphere(p, S * 4);
        /* ritaglio centrale a 2× per mostrare il dettaglio */
        x.drawImage(big, S, S, S * 2, S * 2, i * S, 20 + S * 2, S, S);
      }
      x.fillText(t + (extra.variant != null ? ' v' + extra.variant : ''), i * S + 6, 14);
    });
    x.fillText('tilt ' + TILT + ' · riga 1: bake CPU · riga 2: shader GPU · riga 3: shader GPU, dettaglio a 2×  — ' + (m ? m.getInfo().renderer : 'GPU non disponibile'), 6, S * 3 + 45);
    document.body.appendChild(c);
    return diff;
  }, TILT);
  await page.locator('#cmp').screenshot({ path: outPng });
  await browser.close();
  console.log(JSON.stringify({ out: outPng, tilt: TILT, diffCpuGpu: res }));
})();
