// Uso: node prototipi/ritratti/teste/scatta.cjs <pagina.html> <out.png>
const path = require('path'); const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1000, height: 900 } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const [f, qs] = process.argv[2].split('?'); await p.goto('file://' + path.resolve(f) + (qs ? '?' + qs : '')); await p.waitForTimeout(200);
  await p.screenshot({ path: process.argv[3], fullPage: true }); console.log(JSON.stringify({ errori: errs })); await b.close(); })();
