// Uso: node prototipi/ritratti/scatta.cjs <png> [tipi separati da virgola] [seed]
// Senza tipi: screenshot della galleria. Con tipi: 6 ritratti per tipo (3 di fronte, 3 di tre quarti), ingranditi 4x.
const path=require('path');const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1300,height:1000}});const errs=[];
 p.on('pageerror',e=>errs.push(e.message));
 await p.goto('file://'+path.join(__dirname,'galleria.html'));await p.waitForTimeout(300);
 const kinds=process.argv[3];const sd=process.argv[4]||'a';
 if(kinds)await p.evaluate(([kinds,sd])=>{document.body.innerHTML='<div id=g style="display:grid;grid-template-columns:repeat(6,240px);gap:6px;padding:8px"></div>';const g=document.getElementById('g');
  kinds.split(',').forEach((k,ki)=>{for(let i=0;i<6;i++){const c=portrait2(k,sd+ki+'-'+i,{view:i<3?'F':'Q'});c.style.width='240px';c.style.height='288px';c.style.imageRendering='pixelated';g.append(c)}})},[kinds,sd]);
 await p.screenshot({path:process.argv[2],fullPage:true});console.log(JSON.stringify({errori:errs}));await b.close()})();
