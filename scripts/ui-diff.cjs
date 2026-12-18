/* Confronto pixel fra due cartelle di screenshot (scripts/ui-shots.cjs).
   Uso: node scripts/ui-diff.cjs <prima> <dopo> [--out <dir-diff>]
   Stampa per vista la % di pixel diversi (soglia 24/255 per canale) e,
   con --out, salva un'immagine con i pixel cambiati in rosso. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const [a, b] = process.argv.slice(2, 4).map(p => path.resolve(p));
const outIdx = process.argv.indexOf('--out');
const outDir = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : null;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const files = fs.readdirSync(a).filter(f => f.endsWith('.png') && fs.existsSync(path.join(b, f)));
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const rows = [];
  for (const f of files) {
    const r = await page.evaluate(async ([x, y, mk]) => {
      const load = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = src; });
      const [ia, ib] = await Promise.all([load(x), load(y)]);
      const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
      const ctx = (im) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, w, h); };
      const da = ctx(ia), db = ctx(ib);
      let n = 0; const out = new ImageData(w, h);
      for (let i = 0; i < da.data.length; i += 4) {
        const d = Math.max(Math.abs(da.data[i] - db.data[i]), Math.abs(da.data[i + 1] - db.data[i + 1]), Math.abs(da.data[i + 2] - db.data[i + 2]));
        const g = (db.data[i] + db.data[i + 1] + db.data[i + 2]) / 9;
        if (d > 24) { n++; out.data[i] = 255; out.data[i + 1] = 40; out.data[i + 2] = 40; } else { out.data[i] = out.data[i + 1] = out.data[i + 2] = g; }
        out.data[i + 3] = 255;
      }
      let url = null;
      if (mk) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(out, 0, 0); url = c.toDataURL('image/png'); }
      return { pct: 100 * n / (w * h), url };
    }, ['data:image/png;base64,' + fs.readFileSync(path.join(a, f)).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(path.join(b, f)).toString('base64'), !!outDir]);
    if (outDir && r.url) fs.writeFileSync(path.join(outDir, f), Buffer.from(r.url.split(',')[1], 'base64'));
    rows.push([f.replace('.png', ''), r.pct]);
  }
  rows.forEach(([f, p]) => console.log(p.toFixed(2).padStart(6) + '%  ' + f));
  await browser.close();
})();
