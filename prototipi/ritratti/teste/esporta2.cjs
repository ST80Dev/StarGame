// Esporta in PNG 60x72 le canvas di una pagina. Uso: node esporta2.cjs 'pagina.html?..' <cartella> <prefisso>
const path = require('path'), fs = require('fs'); const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const [f, qs] = process.argv[2].split('?'); await p.goto('file://' + path.resolve(f) + (qs ? '?' + qs : '')); await p.waitForTimeout(200);
  const urls = await p.evaluate(() => [...document.querySelectorAll('canvas')].map(c => c.toDataURL('image/png')));
  fs.mkdirSync(process.argv[3], { recursive: true });
  urls.forEach((u, i) => fs.writeFileSync(path.join(process.argv[3], process.argv[4] + String(i + 1).padStart(2, '0') + '.png'), Buffer.from(u.split(',')[1], 'base64')));
  console.log(JSON.stringify({ n: urls.length, errori: errs })); await b.close(); })();
