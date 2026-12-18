// Esporta i ritratti di prova come PNG 60x72 nativi (data URI) in un JSON, per l'artefatto.
// Uso: node prototipi/ritratti/teste/esporta.cjs <out.json>
const path = require('path'), fs = require('fs'); const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, 'prova.html')); await p.waitForTimeout(200);
  const urls = await p.evaluate(() => [...document.querySelectorAll('canvas')].map(c => c.toDataURL('image/png')));
  fs.writeFileSync(process.argv[2], JSON.stringify(urls)); console.log(JSON.stringify({ n: urls.length, errori: errs })); await b.close(); })();
