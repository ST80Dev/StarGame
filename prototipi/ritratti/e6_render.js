/* acconciature in più */
(function(){const F=GHAIR.F,Q=GHAIR.Q,bz=F.m.rasati.front,bzQ=Q.m.rasati.front;
 const afF={front:gand(gel(19.5,8.6,12,9.4),gsp([[0,8,0,39],[9,15,0,12],[9,15,27,39]])),vol:1};
 const afQ={front:gand(gel(21.5,8.6,11.8,9.4),gsp([[0,8,0,39],[9,17,22,39]])),vol:1};
 F.m.afro=afF;F.f.afro=afF;Q.m.afro=afQ;Q.f.afro=afQ;
 F.m.cresta={front:gsp([[1,1,18,21],[2,8,17,22]]),under:bz};Q.m.cresta={front:gsp([[1,1,19,22],[2,8,18,24],[7,11,22,26]]),under:bzQ};
 F.m.crocchia={back:gel(19.5,2.6,3.4,2.6),front:F.m.indietro.front};Q.m.crocchia={back:gel(25,3.4,3.4,2.6),front:Q.m.indietro.front};
 const trF={back:gsp([[4,6,12,27],[7,34,9,30]]),front:F.f.lunghi.front,braid:1},trQ={back:gsp([[4,6,14,28],[7,34,14,31]]),front:Q.f.lunghi.front,braid:1};
 F.f.treccine=trF;Q.f.treccine=trQ;F.m.treccine={back:gsp([[4,6,12,27],[7,26,10,29]]),front:F.m.corti.front,braid:1};Q.m.treccine={back:gsp([[4,6,14,28],[7,26,16,30]]),front:Q.m.corti.front,braid:1};
})();

const PORTRAIT_KINDS={
 umani:['umano','umana'],
 quasi:['umanoide','umanoide','massiccio','esile','androide'],
 animali:['felino','canino','ursino','aviano','rettile','anfibio','insettoide'],
 robot:['droide','robot','sonda','sentinella','operaio','androide']};

function portrait2(kind,seed,opt={}){
 const r=rngOf('v2|'+kind+'|'+seed);
 const view=opt.view||(r()<.5?'F':'Q'),F=view==='F';
 const N=GW*GH,col=new Array(N),lid=new Int16Array(N),pals=[null],soft=[false];
 const I=(x,y)=>y*GW+x,inb=(x,y)=>x>=0&&y>=0&&x<GW&&y<GH;
 const P=(x,y,c)=>{if(inb(x,y))col[I(x,y)]=c};
 const bgTop=opt.bg||[44,48,58],bgBot=[22,24,30];
 for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const t=Math.min(1,y/GH*1.15),v=t+((x*7+y*3)%5)*.004;col[I(x,y)]=bgTop.map((c,k)=>Math.round(c+(bgBot[k]-c)*v))}
 const L=(()=>{const a=[-.52,-.58,.62],n=Math.hypot(...a);return a.map(v=>v/n)})();
 const BAY=[[0,.5],[.75,.25]];
 function blur(src,rad){const a=Float32Array.from(src),b=new Float32Array(N);for(let pass=0;pass<2;pass++){for(let y=0;y<GH;y++){let s=0;for(let x=-rad;x<=rad;x++)s+=x>=0&&x<GW?a[I(x,y)]:0;for(let x=0;x<GW;x++){b[I(x,y)]=s/(2*rad+1);const xa=x-rad,xb=x+rad+1;s+=(xb<GW?a[I(xb,y)]:0)-(xa>=0?a[I(xa,y)]:0)}}for(let x=0;x<GW;x++){let s=0;for(let y=-rad;y<=rad;y++)s+=y>=0&&y<GH?b[I(x,y)]:0;for(let y=0;y<GH;y++){a[I(x,y)]=s/(2*rad+1);const ya=y-rad,yb=y+rad+1;s+=(yb<GH?b[I(x,yb)]:0)-(ya>=0?b[I(x,ya)]:0)}}}return a}
 /* tono 0..5 da volume (normale stimata dalla forma sfocata) */
 function layer(m,pal,o={}){const id=pals.push(pal)-1;soft.push(!!o.soft);const h=blur(m,o.rad||4),K=o.k||7;
  for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const i=I(x,y);if(!m[i])continue;
   const hx=(x>0?h[i-1]:0)-(x<GW-1?h[i+1]:0),hy=(y>0?h[i-GW]:0)-(y<GH-1?h[i+GW]:0);let nx=hx*K,ny=hy*K,nz=1;const n=Math.hypot(nx,ny,nz);nx/=n;ny/=n;nz/=n;
   const lam=nx*L[0]+ny*L[1]+nz*L[2];let t=(1.02-lam)*3.3+(o.bias?(typeof o.bias==='function'?o.bias(x,y):o.bias):0);
   if(o.tex)t+=o.tex(x,y);t+=(BAY[y&1][x&1]-.375)*.32;
   col[i]=pal[Math.max(0,Math.min(4,Math.round(t)))];lid[i]=id}return id}
 const fill=(m,c)=>{for(let i=0;i<N;i++)if(m[i])col[i]=typeof c==='function'?c(i%GW,(i/GW)|0):c};
 const hx=v=>Math.round(v*GS);
 const fem=kind==='umana'||((kind==='umanoide'||kind==='esile'||kind==='androide')&&r()<.5);
 const role=opt.role||pick(r,Object.keys(ROLE_OUTFIT));
 const isRobot=['droide','robot','sonda','sentinella','operaio'].includes(kind);
 const outfit=opt.outfit||(isRobot?'metallo':pick(r,ROLE_OUTFIT[role]||['ufficiale']));
 const tpl=GT[(fem&&['umana','umanoide','esile','androide'].includes(kind)?'f':'m')+view];
 const mir=!F&&r()<.5;
 const age=['umano','umana','umanoide','massiccio'].includes(kind)?(r()<.2?2:r()<.45?0:1):1;
 /* ---------- busto e abito ---------- */
 const B=tpl.body,NK=tpl.neck;
 const oc=outfit==='metallo'?null:pal6(pick(r,G_OUTFITS[outfit].cols));
 const acc=pal6(pick(r,['#6a6458','#4a4a50','#7a6a4a','#5a4a3a']));
 const gold=pal6('#b89a5a'),metal=pal6(pick(r,G_METAL));
 const sx=F?0:1; // spostamento del centro del petto nella vista di tre quarti
 function dressBody(){
  if(outfit==='metallo')return;
  const lo=y=>(y-27)*.012;
  if(outfit==='armatura'){layer(B,oc,{bias:lo});
   layer(gand(gpoly([[9+sx,30],[30+sx,30],[28+sx,48],[11+sx,48]]),B),metal,{bias:-.2});
   for(let y=hx(31);y<GH;y++)P(hx(19.5+sx),y,metal[4]);
   layer(gand(gun(gel(7+sx*.5,30.5,6,4),gel(32+sx*1.5,30.5,6,4)),B),metal,{bias:-.3});
   layer(F?gsp([[25,28,13,26]]):gsp([[25,28,14,28]]),metal,{});return}
  layer(B,oc,{bias:lo,tex:(x,y)=>(outfit==='veste'&&(x+y*2)%9===0?.4:0)});
  const cx=hx(19.5+sx);
  if(outfit==='ufficiale'){
   for(let y=hx(29);y<GH;y++){P(cx+4,y,oc[4]);}
   for(let y=hx(31);y<GH;y+=5){P(cx+2,y,gold[1]);P(cx+7,y,gold[1])}
   layer(gand(gun(gsp([[27,28,5,12]]),gsp([[27,28,27+sx,34+sx]])),B),gold,{bias:.6});
   const rk=[[160,60,50],[60,90,150],[190,170,90]];for(let k=0;k<3;k++){const x0=hx(9+sx)+k*3;for(let a=0;a<2;a++)for(let b=0;b<2;b++)P(x0+a,hx(34)+b,rk[(k+(r()<.5?1:0))%3])}
   layer(F?gsp([[24,28,14,25]]):gsp([[24,28,15,27]]),pal6(toHex(oc[3])),{bias:-.2})}
  if(outfit==='pilota'){
   for(const xs of[13,25])layer(gand(gsp([[28,47,xs+sx,xs+sx+1]]),B),acc,{});
   layer(gand(gsp([[39,40,8,31+sx]]),B),acc,{});
   layer(gsp([[31,36,16+sx,23+sx]]),metal,{bias:-.1});
   const lc=[[180,70,60],[90,160,90],[200,170,80]];for(let k=0;k<3;k++)P(hx(17+sx)+k*3,hx(33),lc[k]);
   for(let k=0;k<6;k++)P(hx(17+sx)+k*2,hx(35),metal[4]);
   layer(F?gsp([[25,27,14,25]]):gsp([[25,27,15,27]]),metal,{})}
  if(outfit==='veste'){
   const tr=pal6(pick(r,['#a89060','#7a5a3a','#6a7a6a','#8a6a6a']));
   layer(gand(gpoly([[16+sx,26],[22+sx,26],[34+sx,48],[22+sx,48]]),B),tr,{bias:.2});
   for(let y=hx(27);y<GH;y++){const x=Math.round(hx(16+sx)+(y-hx(26))*(hx(22)-hx(16))/(hx(48)-hx(26))*0.0+(y-hx(26))*.55);P(x,y,tr[0])}
   layer(gmin(gel(19.5+sx,27.5,12,4.5),gel(19.5+sx,26.5,6,4)),oc,{bias:.5,soft:true})}
  if(outfit==='nobile'){
   const cape=pal6(pick(r,['#2a2a3a','#3a2420','#24343a','#4a3a24']));
   layer(gand(gun(gpoly([[3,30],[15+sx,27],[13+sx,48],[0,48]]),gpoly([[24+sx,27],[37+sx,30],[40,48],[27+sx,48]])),B),cape,{bias:.2});
   for(const [a,b,c2,d] of[[15+sx,27,13+sx,48],[24+sx,27,27+sx,48]])layer(gline(a,b,c2,d,.9),gold,{});
   layer(F?gsp([[24,27,14,25]]):gsp([[24,27,15,27]]),gold,{bias:.4});
   layer(gel(19.5+sx,30,1.6,1.6),pal6(pick(r,['#7a3a5a','#3a6a7a','#8a6a2a'])),{})}
  if(outfit==='mercante'){
   layer(gpoly([[15.5+sx,27],[23.5+sx,27],[19.5+sx,40]]),pal6(pick(r,['#d8d0bc','#b8b0a0','#a8a890'])),{bias:-.2});
   for(const s of[-1,1])layer(gline(19.5+sx+s*4,27,19.5+sx+s*1,40,1.1),pal6(toHex(oc[3])),{});
   const sc=pal6(pick(r,['#8a3a3a','#3a5a7a','#7a6a3a','#5a7a4a']));
   layer(F?gsp([[25,27,13,26],[28,33,22,24]]):gsp([[25,27,14,27],[28,33,23,25]]),sc,{tex:(x,y)=>((x+y)%4===0?.8:0)});
   layer(gand(gline(6,29,30+sx,47,1.6),B),acc,{})}
  if(outfit==='lavoro'){
   const sh=pal6(pick(r,['#8a8a7a','#6a5a4a','#4a5a6a']));
   layer(gand(gsp([[27,47,0,39]]),gmin(B,gsp([[31,47,12+sx,27+sx]]))),sh,{bias:lo});
   layer(gand(gsp([[31,47,12+sx,27+sx]]),B),oc,{});
   for(const xs of[13,25])layer(gand(gline(xs+sx,31,xs+sx-(xs<20?2:-2),27,1.3),B),oc,{});
   layer(gsp([[36,39,17+sx,22+sx]]),pal6(toHex(oc[3])),{});
   for(const[x,y]of[[hx(14+sx),hx(43)],[hx(24+sx),hx(41)]])for(let k=0;k<2;k++)P(x+k,y,oc[4]);
   layer(F?gsp([[25,27,14,25]]):gsp([[25,27,15,27]]),sh,{})}
  if(outfit==='mercenario'){
   layer(gand(gel(8+sx*.4,30,6.5,4.5),B),metal,{bias:-.2});
   layer(gand(gline(30+sx,28,10+sx,47,2.4),B),acc,{});
   for(let k=0;k<5;k++){const t=k/5,x=30+sx+(10-30)*t,y=29+18*t;layer(gel(x,y+.5,.9,.9),pal6('#a08a5a'),{})}
   layer(F?gsp([[25,28,13,26]]):gsp([[25,28,14,27]]),pal6(pick(r,['#6a5a4a','#4a4a4a','#7a3a2a'])),{tex:(x,y)=>((x*3+y)%5===0?.7:0)})}
  if(outfit==='medico'){
   layer(gpoly([[16+sx,27],[23+sx,27],[19.5+sx,38]]),pal6('#3a4a5a'),{});
   for(const s of[-1,1])layer(gline(19.5+sx+s*4.5,27,19.5+sx+s*.5,39,1.2),oc,{bias:-.4});
   const cr=[150,60,56];const x0=hx(28+sx),y0=hx(33);for(let k=-2;k<=2;k++){P(x0+k,y0,cr);P(x0,y0+k,cr)}}
 }
 function bust(skinPal,neckM,opt2={}){
  if(opt2.neckFirst!==false)layer(neckM||NK,skinPal,{bias:(x,y)=>y<hx(25)?.9:.4});
  if(outfit==='metallo'){const bm=opt2.bodyPal||metal;layer(B,bm,{bias:y=>0});
   const pc=pal6(pick(r,G_PAINT));if(r()<.6)layer(gand(gsp([[33,36,0,39]]),B),pc,{});
   for(let y=hx(30);y<GH;y+=hx(4))for(let x=0;x<GW;x++)if(lid[I(x,y)]&&B[I(x,y)])P(x,y,bm[4]);
   const cx=hx(19.5+sx);for(let y=hx(29);y<GH;y++)P(cx,y,bm[4]);
   for(const[x,y]of[[9,31],[30,31],[12,41],[27,41]])P(hx(x+sx),hx(y),bm[0]);
   layer(gand(gun(gel(6+sx*.5,30,6.5,4.5),gel(33+sx*1.5,30,6.5,4.5)),B),bm,{bias:-.35});return}
  dressBody()}

 /* ---------- volti umani e quasi umani ---------- */
 const humanoid=['umano','umana','umanoide','massiccio','esile','androide'].includes(kind);
 if(humanoid){
  const android=kind==='androide',heavy=kind==='massiccio',slim=kind==='esile';
  const skinHex=android?pick(r,['#b8bcc2','#c8beb0','#9ca4ac','#d0c8c0']):kind==='umano'||kind==='umana'?pick(r,G_SKIN):heavy?pick(r,['#7a8a5a','#8a7a6a','#6a7a6a','#9a8a6a','#7a6a5a']):slim?pick(r,['#a8acb4','#b4b8a8','#9aa4b0','#c0b4c4','#a0b0a4']):pick(r,G_ALIEN);
  const skin=pal6(skinHex,{skin:!android});
  const hv={top:0,cheek:0,jaw:0,chin:0,q:!F};
  if(kind==='umano'||kind==='umana'||kind==='umanoide')Object.assign(hv,pick(r,[{},{jaw:1},{cheek:1,jaw:1},{top:-1,cheek:-1,jaw:-1,chin:1},{jaw:-1},{cheek:1},{top:1,cheek:1},{jaw:1,chin:1}]));
  if(heavy)Object.assign(hv,{top:1,cheek:2,jaw:2});
  if(slim)Object.assign(hv,{top:2,cheek:0,jaw:-2,dome:1});
  if(age===2&&!fem)hv.jaw+=0;
  const head=varyHead(tpl.head.list,hv);
  const hairPal=pal6(age===2&&r()<.65?pick(r,G_GREY):pick(r,kind==='umanoide'&&r()<.3?['#3a4a6a','#6a3a4a','#d0d0d8','#2a4a3a']:G_HAIR));
  let traits=[];
  if(kind==='umanoide')traits=[pick(r,['orecchie','creste','corna','segni','branchie','placche','cranio','bicolore','orecchie'])];
  if(heavy)traits=['zanne','arcata'];
  if(slim)traits=['occhigrandi'];
  const bald=android||slim||(traits.includes('cranio'))||heavy&&r()<.6;
  const styles=GHAIR[view][fem?'f':'m'];let hs=bald?null:pick(r,Object.keys(styles));
  if(!fem&&age===2&&r()<.3)hs='calvo';
  const H=hs?styles[hs]:null;
  if(H&&H.back)layer(H.back,hairPal,{tex:H.braid?(x,y)=>(x%3===0?.9:0):(x,y)=>((x*2+y)%5===0?.5:0),rad:5});
  if(outfit==='veste'&&r()<.35&&!H){} // cappuccio abbassato già nella veste
  bust(skin);
  // orecchie
  const ears=F?tpl.ears:tpl.earQ;
  if(traits.includes('orecchie')){const e=F?gun(gpoly([[11.5,18.5],[11.5,10],[5.5,3.5],[7.5,12],[9,17]]),gpoly([[28.5,18.5],[28.5,10],[34.5,3.5],[32.5,12],[31,17]])):gpoly([[24,18],[24,11],[31,4],[28,14]]);layer(e,skin,{bias:.5})}
  else if(F)layer(slim?gm():heavy?gun(gel(10.2,15,1.9,2.6),gel(29.8,15,1.9,2.6)):fem?gun(gel(11.2,15.2,1.5,2.9),gel(28.8,15.2,1.5,2.9)):gun(gel(10.2,15,1.7,3.2),gel(29.8,15,1.7,3.2)),skin,{bias:.7});
  const hid=layer(head,skin,{rad:5,k:8});
  if(!F&&!traits.includes('orecchie')&&!slim){layer(gel(25,15,1.8,3.1),skin,{bias:.6});const ex=hx(25),ey=hx(14);P(ex,ey,skin[4]);P(ex,ey+1,skin[4]);P(ex+1,ey+2,skin[3])}
  if(traits.includes('bicolore'))for(let i=0;i<N;i++)if(lid[i]===hid&&((i/GW)|0)<hx(12)+((i%GW)%3===0?1:0)){const c=col[i];col[i]=[c[0]*.78|0,c[1]*.86|0,c[2]*.95|0]}
  if(traits.includes('cranio')){const d=layer(gand(F?gel(19.5,7,8.5,8):gel(21,7,8.5,8),gsp([[0,8,0,39]])),skin,{rad:5});}
  if(slim){layer(gand(F?gel(19.5,6.5,10,7.5):gel(21,6.5,10,7.5),gsp([[0,9,0,39]])),skin,{rad:5})}
  /* lineamenti */
  const K=[30,22,24],WH=[232,228,220],iris=android?pick(r,G_LENS):kind==='umano'||kind==='umana'?pick(r,G_IRIS):pick(r,[[160,140,60],[70,100,130],[130,70,60],[90,130,90],[60,60,70]]);
  const irisD=iris.map(v=>v*.5|0);
  const lip=pal6(toHex(hsl2rgb((([h,s,l])=>[kind==='umano'||kind==='umana'?(h+352)%360:h,Math.min(1,s+(fem?.16:.06)),Math.max(.25,l-(fem?.12:.06))])(rgb2hsl(skin[2])))));
  const CM={'0':skin[0],'1':skin[1],'2':skin[2],'3':skin[3],'4':skin[4],'5':skin[5],L:[34,24,26],w:[198,190,182],W:[236,232,224],i:iris,I:irisD,P:[14,10,12],H:[250,250,244],p:lip[1],u:lip[3],U:lip[4],M:lip[5],l:lip[2],h:lip[0],b:null};
  function sprite(x,y,rows,mir,extra){const map=Object.assign({},CM,extra||{});rows.forEach((row,j)=>{const n=row.length;for(let i=0;i<n;i++){const ch=row[mir?n-1-i:i];if(ch==='.'||ch===' ')continue;const c=map[ch];if(c)P(x+i,y+j,c)}})}
  const EYE={A:['..444..','.LLLLL.','LwIHIWp','.wiPiW.','..333..'],
   B:['.44444.','LLLLLLL','LwIHIWp','.3iPi3.','..333..'],
   C:['L.444..','LLLLLL.','LwIHIWp','.wiPiW.','..333..'],
   D:['..444..','.LLLLL.','LwIHIWp','LwiPiWp','.33333.']};
  const EYEQ={A:['..444.','.LLLLL','pWIHIL','.WiPw.','..333.'],B:['.4444.','LLLLLL','pWIHIL','.3iP3.','..333.'],C:['..444L','.LLLLL','pWIHIL','.WiPw.','..333.'],D:['..444.','.LLLLL','pWIHIL','pWiPwL','.3333.']};
  const EYEFAR=['44..','LLLL','IHwp','iPw.','.33.'];
  const eyeType=fem?pick(r,['A','C','C','D']):age===2?pick(r,['B','A']):pick(r,['A','A','B','D']);
  const big=traits.includes('occhigrandi');
  if(big){for(const[ox,w]of F?[[hx(15.5),4.2],[hx(23.5),4.2]]:[[hx(13.5),2.6],[hx(19.5),4]])for(let y=hx(11);y<=hx(16);y++)for(let x=ox-6;x<=ox+6;x++){const d=((x+.5-ox)/w)**2+((y+.5-hx(13.6))/2.6)**2;if(d<=1)P(x,y,d<.3&&x<ox?[70,74,90]:[14,14,20])}}
  else if(android){const lc=iris;for(const[ox,w]of F?[[20,7],[33,7]]:[[17,4],[24,6]]){for(let k=0;k<w;k++){P(ox+k,19,skin[5]);P(ox+k,20,lc);P(ox+k,21,lc.map(v=>v*.7|0))}P(ox+1,20,[250,250,240])}}
  else if(F){sprite(20,18,EYE[eyeType],false);sprite(33,18,EYE[eyeType],true);if(age===2){for(const x0 of[21,34])for(let k=0;k<5;k++)P(x0+k,23,skin[3])}}
  else{sprite(17,18,EYEFAR,false);sprite(24,18,EYEQ[eyeType],false);if(age===2)for(let k=0;k<4;k++)P(25+k,23,skin[3])}
  // sopracciglia: arco, coda esterna, testa interna più piena
  if(!big&&!android){const bc=traits.includes('arcata')?skin[5]:hairPal[age===2?2:4],bd=traits.includes('arcata')?skin[5]:hairPal[5];
   const BR=fem?pick(r,[['..bbbbb.','bb.....B'],['...bbbb.','.bb...BB']]):pick(r,[['.bbbbbbb','bb....BB'],['bbbbbbbb','B.....BB'],['..bbbbbb','bbB...BB'],['bbbbb...','.....bbB']]);
   const ext={b:bc,B:bd};
   if(F){sprite(19,15,BR,false,ext);sprite(33,15,BR,true,ext)}else{sprite(16,15,BR.map(s=>s.slice(4)),false,ext);sprite(23,15,BR,true,ext)}}
  if(traits.includes('arcata')){const y=16;for(let x=F?19:15;x<=(F?40:31);x++)if(lid[I(x,y)]===hid){P(x,y-2,skin[1]);P(x,y-1,skin[0])}}
  // naso
  const NOSE={dritto:['...1...','...13..','...13..','..1034.','.31024.','.5.2.5.','..434..'],
   largo:['...1...','...13..','..1034.','.310243','3510245','.44444.'],
   aquilino:['..31...','..013..','...13..','..1034.','.31024.','.5.2.5.','..434..'],
   corto:['...1...','..1034.','.31024.','.5.2.5.','..434..']};
  const NOSEQ={dritto:['....1.','...13.','...13.','..103.','.1033.','10334.','.5534.','..44..'],largo:['....1.','...13.','..103.','.1033.','10333.','05534.','.444..'],aquilino:['...31.','...03.','...13.','..103.','.1033.','10334.','.5534.','..44..'],corto:['....1.','..103.','.1033.','10334.','.5534.','..44..']};
  const noseT=pick(r,Object.keys(NOSE));
  if(slim){P(28,25,skin[4]);P(31,25,skin[4]);P(29,24,skin[3]);P(30,24,skin[3])}
  else if(android){for(let y=22;y<=27;y++){P(29,y,skin[1]);P(31,y,skin[3])}P(30,27,skin[4])}
  else if(F){const nr=NOSE[noseT];sprite(27,29-nr.length,nr,false)}
  else{const nr=NOSEQ[noseT];sprite(15,29-nr.length,nr,false)}
  // bocca
  const MOUTH={neutra:['...3.3...','.4uuuuu4.','MMMMMMMMM','..lllll..','...444...'],
   sorriso:['...3.3...','M.uuuuu.M','.MMMMMMM.','..lhlll..','...444...'],
   seria:['...3.3...','..uuuuu..','MMMMMMMMM','.4lllll4.','..44444..']};
  const MOUTHF={neutra:['..uU.Uu..','.uuuuuuu.','MMMMMMMMM','.llhhlll.','..lllll..','...444...'],
   sorriso:['..uU.Uu..','Muuuuuuum','.MMMMMMM.','..lhhll..','...lll...','...444...'],
   seria:['..uU.Uu..','.uuuuuuu.','MMMMMMMMM','..lhlll..','..44444..']};
  const MOUTHQ={neutra:['...3...','.uuuuu4','MMMMMMM','.llll..','..444..'],sorriso:['...3...','.uuuuuM','MMMMMM.','.lhll..','..444..'],seria:['...3...','.uuuuu.','MMMMMMM','.llll4.','.4444..']};
  const MOUTHQF={neutra:['.uU.Uu.','uuuuuu4','MMMMMMM','.lhll..','..lll..','..444..'],sorriso:['.uU.Uu.','uuuuuuM','MMMMMM.','.lhll..','..444..'],seria:['.uU.Uu.','uuuuuu.','MMMMMMM','.lhll4.','..444..']};
  const mT=pick(r,['neutra','neutra','sorriso','seria']);const my=32;const[mx0,mx1]=F?[26,34]:[20,26];
  const lipExt={m:lip[5]};
  function drawMouth(){if(F)sprite(26,30,(fem?MOUTHF:MOUTH)[mT],false,lipExt);else sprite(20,30,(fem?MOUTHQF:MOUTHQ)[mT],false,lipExt)}
  if(slim){for(let x=28;x<=32;x++)P(x,my,skin[4]);P(29,my+1,skin[3]);P(30,my+1,skin[3])}
  else if(android){for(let x=mx0+1;x<mx1;x++){P(x,my,skin[5]);P(x,my+1,skin[3])}for(let y=hx(4);y<=hx(22);y+=hx(6))for(let x=0;x<GW;x++)if(lid[I(x,y)]===hid)P(x,y,skin[3])}
  else drawMouth();
  // guance e mento: un'ombra leggera per il volume
  if(!slim&&!android&&F){for(const x of[21,22,38,39])P(x,27,skin[3]);for(let x=28;x<=32;x++)P(x,36,skin[3])}
  if(traits.includes('zanne'))for(const x of[mx0+1,mx1-1]){P(x,my-1,[228,220,196]);P(x,my-2,[200,190,170]);P(x,my,[228,220,196])}
  // età
  if(age===2){for(const k of[0,1,2]){P(mx0-1,my-3+k,skin[3]);P(mx1+1,my-3+k,skin[3])}for(let x=F?24:20;x<=(F?36:28);x+=1)if(x%4)P(x,12,skin[3])}
  else if(age===1&&!fem&&r()<.5){P(mx0-1,my-2,skin[3]);P(mx1+1,my-2,skin[3]);P(mx0-1,my-1,skin[3]);P(mx1+1,my-1,skin[3])}
  // tratti di specie
  if(traits.includes('creste'))for(const y of[hx(5),hx(7),hx(9)])for(let x=0;x<GW;x++)if(lid[I(x,y)]===hid&&Math.abs(x-(F?30:27))<7){P(x,y,skin[0]);P(x,y+1,skin[4])}
  if(traits.includes('segni')){const mc=skin[5];for(const x0 of F?[23,36]:[19,26])for(let k=0;k<5;k++)P(x0,hx(15)+k,mc)}
  if(traits.includes('branchie'))for(let k=0;k<3;k++)for(const x0 of F?[18,40]:[30]){P(x0+(F&&x0>30?-k:k)*0,hx(19)+k*2,skin[4]);P(x0+1,hx(19)+k*2,skin[4])}
  if(traits.includes('placche')){const pp=pal6(toHex(skin[3]));layer(gand(F?gun(gel(13.5,13,2.4,3.4),gel(25.5,13,2.4,3.4),gel(19.5,7,3,2)):gun(gel(23,13,2.4,3.4),gel(17,7,3,2)),head),pp,{bias:-.4})}
  if(traits.includes('corna'))layer(F?gun(gpoly([[12.5,8],[16.5,6.5],[12,0.5],[11.5,4]]),gpoly([[27.5,8],[23.5,6.5],[28,0.5],[28.5,4]])):gun(gpoly([[12.5,8],[16,6],[13,1]]),gpoly([[20,6],[24,5],[23,-.5]])),pal6('#c8bca0'),{bias:.3});
  // barba
  if(!fem&&(kind==='umano'||heavy)&&r()<.4){const bk=pick(r,['piena','pizzetto','baffi','piena','corta']);
   if(bk==='corta'){for(let i=0;i<N;i++){const x=i%GW,y=(i/GW)|0;if(lid[i]===hid&&y>=hx(17)&&(x+y)%2===0&&!(y>=my-3&&y<=my+3&&x>=mx0-1&&x<=mx1+1))col[i]=skin[3]}}
   else{layer(GBEARD[view][bk],hairPal,{soft:true,tex:(x,y)=>((x+y*2)%4===0?.6:0)});if(bk!=='baffi')for(let y=my-1;y<=my+1;y++)for(let x=mx0+1;x<mx1;x++)P(x,y,y===my?lip[5]:lip[2]);else drawMouth()}}
  // capelli davanti
  if(H){if(H.under)layer(H.under,hairPal,{tex:(x,y)=>((x+y)%2?.6:1.2)});
   if(H.front)layer(H.front,hairPal,{rad:4,tex:H.fine?(x,y)=>((x+y)%2?.5:1.2):(x,y)=>((x*3+y)%7===0?.8:((x+y*2)%11===0?-.6:0))})}
  // accessori (uno al massimo)
  const ac=pick(r,['','','','','auricolare','cicatrice','visore','cerchio','impianto']);
  if(ac==='auricolare'){const x0=F?hx(9.5):hx(25),y0=hx(13);for(let y=y0;y<y0+5;y++){P(x0,y,metal[3]);P(x0+1,y,metal[1])}for(let k=1;k<7;k++)P(x0+(F?k:-k),y0+5+(k>>1),metal[4])}
  if(ac==='cicatrice')for(let k=0;k<7;k++)P((F?34:25)+k*(F?.4:.4)|0,hx(11)+k,skin[0]);
  if(ac==='visore'){const y0=hx(7);for(let x=0;x<GW;x++){if(lid[I(x,y0)]&&(lid[I(x,y0)]===hid||H&&lid[I(x,y0)]>hid)){P(x,y0,[40,44,54]);P(x,y0+1,[70,80,96]);P(x,y0+2,[30,32,40])}}}
  if(ac==='cerchio'){const y0=hx(8);for(let x=0;x<GW;x++)if(lid[I(x,y0)]===hid||(H&&lid[I(x,y0)]>hid)){P(x,y0,gold[1]);P(x,y0+1,gold[4])}P(F?30:24,y0,[120,60,80])}
  if(ac==='impianto'){const x0=F?33:24,y0=19;for(let a=-1;a<=5;a++)for(let b=-1;b<=3;b++)if(a===-1||a===5||b===-1||b===3)P(x0+a,y0+b,metal[3]);P(x0+2,y0+1,pick(r,G_LENS))}
 }
 /* ---------- animali ---------- */
 else if(['felino','canino','ursino','aviano','rettile','anfibio','insettoide'].includes(kind)){
  const base=kind==='felino'||kind==='canino'||kind==='ursino'?pick(r,G_FUR):kind==='aviano'?pick(r,G_FEATH):kind==='anfibio'?pick(r,G_AMPH):kind==='insettoide'?pick(r,G_CHITIN):pick(r,G_SCALE);
  const fur=pal6(base),light=pal6(toHex(hsl2rgb((([h,s,l])=>[h,s*.6,Math.min(.86,l+.24)])(rgb2hsl(fur[2])))));
  const furTex=(x,y)=>((x*3+y*5)%7===0?.7:0);
  const eyeC=pick(r,[[210,170,60],[140,176,80],[96,150,172],[200,110,60]]);
  function slitEye(x,y,w,round){for(let k=0;k<w;k++){P(x+k,y-1,[30,22,20]);P(x+k,y,eyeC);P(x+k,y+1,eyeC.map(v=>v*.75|0));P(x+k,y+2,[30,22,20])}P(x-1,y,[30,22,20]);P(x-1,y+1,[30,22,20]);P(x+w,y,[30,22,20]);P(x+w,y+1,[30,22,20]);const c=x+(w>>1);P(c,y,[16,12,12]);P(c,y+1,[16,12,12]);if(round)P(c-1,y,[16,12,12]);P(x,y,[240,236,220])}
  bust(fur,NK);
  if(kind==='felino'||kind==='canino'||kind==='ursino'){
   const head=F?gsp([[6,6,14,25],[7,7,12,27],[8,14,11,28],[15,18,10,29],[19,19,11,28],[20,20,12,27],[21,21,13,26],[22,22,15,24],[23,23,16,23]]):gun(gsp([[6,6,15,26],[7,7,13,28],[8,14,12,29],[15,18,12,29],[19,19,13,28],[20,20,14,27],[21,21,15,26],[22,22,16,24]]),kind==='canino'?gpoly([[14,14],[5,16.5],[5,19.5],[14,22]]):gel(13,18,4.5,3.4));
   let ears;
   if(kind==='felino')ears=F?gun(gpoly([[10.5,10],[12,1],[17.5,7]]),gpoly([[29.5,10],[28,1],[22.5,7]])):gun(gpoly([[12.5,9],[13.5,2],[17.5,7]]),gpoly([[23,7],[27,0],[29.5,10]]));
   if(kind==='canino')ears=r()<.5?(F?gun(gpoly([[11,10],[11,-1],[17,6]]),gpoly([[29,10],[29,-1],[23,6]])):gun(gpoly([[13,8],[14,0],[18,6]]),gpoly([[22,7],[26,-2],[29,9]]))):(F?gun(gpoly([[12,7],[8,9],[7,19],[11,18]]),gpoly([[28,7],[32,9],[33,19],[29,18]])):gpoly([[24,7],[29,8],[31,19],[26,17]]));
   if(kind==='ursino')ears=F?gun(gel(12,6.5,3.6,3.4),gel(27,6.5,3.6,3.4)):gun(gel(15,6,3,3),gel(26,5.5,3.6,3.4));
   layer(ears,fur,{bias:.3,tex:furTex});
   const hid=layer(head,fur,{rad:5,tex:furTex});
   const muz=kind==='canino'?(F?gpoly([[15,15],[24,15],[22.5,23],[16.5,23]]):gpoly([[14,14.5],[5,16.5],[5,19.5],[14,22.5]])):F?gel(19.5,18.5,5.4,3.7):gel(13.5,18.5,4.6,3.3);
   layer(gand(muz,head),light,{soft:true,rad:3});
   const eyes=F?[[21,19],[34,19]]:[[17,19],[25,19]];eyes.forEach(([x,y],i)=>slitEye(x,y,!F&&i===0?3:5,kind!=='felino'));
   const nx=F?28:(kind==='canino'?8:15),ny=kind==='canino'&&F?hx(15.5):hx(16);
   for(let a=0;a<5;a++)P(nx+a,ny,[52,40,40]);for(let a=1;a<4;a++)P(nx+a,ny+1,[36,28,28]);P(nx+1,ny,[96,84,84]);
   const mx=F?30:(kind==='canino'?10:16);for(let k=0;k<4;k++)P(mx,ny+2+k,fur[5]);P(mx-1,ny+6,fur[5]);P(mx-2,ny+6,fur[5]);P(mx+1,ny+6,fur[5]);P(mx+2,ny+6,fur[5]);
   if(kind==='felino'){for(const x of F?[25,27,32,34]:[21,23])for(let y=hx(8);y<hx(10);y++)P(x,y,fur[4]);for(const s of F?[-1,1]:[-1]){for(let k=0;k<3;k++)P((F?30:13)+s*(7+k),ny+3+k%2,fur[5])}}
   if(kind==='ursino'){layer(gand(F?gel(19.5,11,9,3):gel(18,11,8,3),head),fur,{bias:.2,soft:true})}
  }
  if(kind==='aviano'){
   const head=F?gel(19.5,13.5,9.6,10.6):gel(21,13.5,9.4,10.6);
   const crest=F?gun(gpoly([[16,5],[17,0],[19,5]]),gpoly([[19,4],[21,-1],[22,4]]),gpoly([[22,5],[25,1],[24,6]])):gun(gpoly([[20,4],[25,-1],[24,5]]),gpoly([[24,5],[30,1],[27,7]]),gpoly([[27,7],[33,5],[29,10]]));
   layer(crest,light,{tex:(x,y)=>(x%3===0?.8:0)});
   const hid=layer(head,fur,{rad:5,tex:(x,y)=>(((x+(y>>1)*2)%5===0&&y%3===0)?.9:0)});
   const bp=pal6(pick(r,['#c8a050','#a8a090','#d0b070','#6a5a4a']));
   layer(F?gpoly([[16,14],[23,14],[19.5,23.5]]):gpoly([[15,12],[9,13],[4,17],[9,16.5],[15,18]]),bp,{});
   if(F){for(let x=hx(16.5);x<=hx(22.5);x++)P(x,hx(17),bp[5]);P(hx(18),hx(15),bp[5]);P(hx(21),hx(15),bp[5])}else{for(let x=hx(6);x<=hx(14);x++)P(x,hx(16),bp[5]);P(hx(11),hx(14),bp[5])}
   const eyes=F?[[19,16],[37,16]]:[[25,15]];for(const[x,y]of eyes){for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++){const d=a*a+b*b;if(d<=5)P(x+a,y+b,d<=1?[16,12,12]:d<=2?eyeC:[30,24,24])}P(x-1,y-1,[240,236,220])}
  }
  if(kind==='rettile'){
   const head=F?gsp([[5,5,15,24],[6,6,13,26],[7,13,12,27],[14,17,11,28],[18,21,11,28],[22,22,12,27],[23,23,14,25]]):gsp([[5,5,17,25],[6,6,15,27],[7,12,14,28],[13,13,12,28],[14,18,6,28],[19,20,7,28],[21,21,9,27],[22,22,13,26],[23,23,15,24]]);
   layer(F?gpoly([[17,6],[19.5,1],[22,6]]):gun(gpoly([[19,5],[22,0],[24,5]]),gpoly([[24,6],[28,2],[27,8]])),light,{});
   const hid=layer(head,fur,{rad:5,tex:(x,y)=>(((x+(y%4<2?0:2))%4===0&&y%2===0)?.8:0)});
   layer(gand(F?gsp([[19,22,15,24]]):gsp([[19,21,8,20]]),head),light,{soft:true,tex:(x,y)=>(y%2===0?.5:0)});
   const eyes=F?[[20,17],[35,17]]:[[26,16]];for(const[x,y]of eyes){for(let k=-1;k<6;k++){P(x+k,y-2,fur[5]);P(x+k,y-3,fur[1])}slitEye(x,y,5,false)}
   if(F){P(26,hx(17),fur[5]);P(33,hx(17),fur[5]);for(let x=hx(12);x<=hx(27);x++)P(x,hx(21),fur[5]);P(hx(12),hx(20),fur[5]);P(hx(27),hx(20),fur[5])}else{P(hx(8),hx(15),fur[5]);for(let x=hx(7);x<=hx(24);x++)P(x,hx(19.5)+Math.round((x-hx(7))/hx(17)*2),fur[5])}
  }
  if(kind==='anfibio'){
   const head=F?gun(gsp([[9,9,12,27],[10,21,9,30],[22,22,10,29],[23,23,12,27]]),gel(13,9,4,4),gel(26,9,4,4)):gun(gsp([[9,9,13,28],[10,21,8,30],[22,22,9,29],[23,23,11,27]]),gel(15,9,3.4,3.6),gel(24,8.5,4,4));
   const hid=layer(head,fur,{rad:5,tex:(x,y)=>(((x*7+y*13)%17===0)?1.2:0)});
   layer(gand(F?gsp([[17,23,11,28]]):gsp([[17,23,8,26]]),head),light,{soft:true});
   const eyes=F?[[17,12],[37,12]]:[[21,12],[34,11]];for(const[x,y]of eyes){for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){const d=a*a+b*b;if(d<=9)P(x+a,y+b,d<=2?[16,12,12]:d<=6?eyeC:[34,28,26])}P(x-1,y-1,[240,236,220])}
   const y0=hx(18);for(let x=(F?hx(11):hx(8));x<=(F?hx(28):hx(27));x++)P(x,y0+(Math.abs(x-(F?30:22))>9?-1:0),fur[5]);
   if(F){P(28,hx(15),fur[5]);P(31,hx(15),fur[5])}else{P(hx(9),hx(15),fur[5])}
  }
  if(kind==='insettoide'){
   const head=F?gsp([[6,6,15,24],[7,8,13,26],[9,15,12,27],[16,18,13,26],[19,20,14,25],[21,22,16,23]]):gsp([[6,6,16,25],[7,8,14,27],[9,15,13,28],[16,18,13,27],[19,20,13,26],[21,22,14,24]]);
   layer(F?gun(gline(16,7,10,-1,1),gline(23,7,29,-1,1)):gun(gline(17,7,12,-1,1),gline(24,7,28,-2,1)),fur,{});
   const hid=layer(head,fur,{rad:4,k:10});
   const ce=pal6(pick(r,['#7a3a2a','#2a5a4a','#6a5a2a','#3a3a6a']));
   layer(F?gun(gel(13.8,12.5,3.2,4.2),gel(25.2,12.5,3.2,4.2)):gun(gel(14.5,12.5,2,4),gel(22.5,12.5,3.4,4.2)),ce,{tex:(x,y)=>(((x+y)%2)?-.8:.6)});
   layer(F?gun(gpoly([[15,20],[17,24.5],[19,21]]),gpoly([[24,20],[22,24.5],[20,21]])):gun(gpoly([[13,19],[13,24],[16,21]]),gpoly([[17,20],[18.5,24.5],[20,21]])),pal6(toHex(fur[3])),{});
   for(let y=hx(9);y<hx(18);y+=3)for(let x=0;x<GW;x++)if(lid[I(x,y)]===hid&&Math.abs(x-30)<3)P(x,y,fur[4]);
  }
 }
 /* ---------- robot ---------- */
 else {
  const met=pal6(pick(r,G_METAL)),lens=pick(r,G_LENS),dark=[30,32,40],paint=pal6(pick(r,G_PAINT));
  const lensDot=(x,y,rad)=>{for(let a=-rad-1;a<=rad+1;a++)for(let b=-rad-1;b<=rad+1;b++){const d=Math.hypot(a,b);if(d<=rad)P(x+a,y+b,d<rad*.4?lens.map(v=>Math.min(255,v+50)):lens);else if(d<=rad+1)P(x+a,y+b,dark)}P(x-1,y-1,[240,240,236])};
  if(kind==='droide'){
   const head=F?gsp([[3,3,16,23],[4,4,14,25],[5,5,13,26],[6,6,12,27],[7,22,12,27],[23,23,13,26],[24,24,14,25]]):gsp([[3,3,17,24],[4,4,15,26],[5,5,13,27],[6,6,12,28],[7,22,12,28],[23,23,13,27],[24,24,14,26]]);
   const nk=gsp(F?[[23,28,16,23]]:[[23,28,17,24]]);bust(met,nk);
   for(let y=hx(24);y<=hx(28);y+=3)for(let x=0;x<GW;x++)if(nk[I(x,y)])P(x,y,met[4]);
   if(F)layer(gsp([[11,17,9,11],[11,17,28,30]]),met,{bias:.5});
   const hid=layer(head,met,{rad:5});
   if(!F)layer(gsp([[11,17,25,28]]),met,{bias:.6});
   for(let x=0;x<GW;x++)if(lid[I(x,hx(10))]===hid)P(x,hx(10),met[4]);
   if(r()<.5){for(let y=hx(12);y<=hx(15);y++)for(let x=(F?hx(13):hx(12));x<=(F?hx(26):hx(23));x++)P(x,y,y===hx(12)?[64,70,84]:dark);for(let k=0;k<5;k++)P((F?hx(14):hx(13))+k,hx(13),lens)}
   else{for(const[x,rad]of F?[[hx(15.5),3],[hx(23.5),3]]:[[hx(13.5),2],[hx(20),3]])lensDot(x,hx(14),rad)}
   for(let y=hx(19);y<=hx(21);y++)for(let x=(F?hx(16):hx(13));x<=(F?hx(23):hx(19));x++)P(x,y,y%2?met[4]:met[3]);
   if(r()<.6)layer(gand(gsp([[3,6,0,39]]),head),paint,{});
  }
  if(kind==='robot'){
   const head=F?gsp([[5,5,13,26],[6,21,11,28],[22,22,12,27]]):gsp([[5,5,14,28],[6,21,11,30],[22,22,12,29]]);
   const nk=gsp(F?[[22,27,14,25]]:[[22,27,15,27]]);bust(met,nk);
   const hid=layer(head,met,{rad:3,k:10,bias:F?0:(x,y)=>x>=hx(24)?1:0});
   for(let x=0;x<GW;x++){if(lid[I(x,hx(9))]===hid)P(x,hx(9),met[0]);if(lid[I(x,hx(10))]===hid)P(x,hx(10),met[4])}
   const[vx0,vx1]=F?[hx(13),hx(26)]:[hx(12),hx(23)];for(let x=vx0;x<=vx1;x++){P(x,hx(12),dark);P(x,hx(12)+1,dark);P(x,hx(12)+2,x>vx0+2&&x<vx0+8?lens:dark)}
   for(let x=vx0+2;x<=vx1-2;x+=3)for(let y=hx(17);y<=hx(20);y++)P(x,y,met[5]);
   for(const[x,y]of F?[[12,7],[27,7],[12,20],[27,20]]:[[12,7],[23,7],[12,20],[23,20]])P(hx(x),hx(y),met[0]);
  }
  if(kind==='sonda'){
   const nk=gsp(F?[[20,28,18,21]]:[[20,28,19,22]]);bust(met,nk);
   for(const s of[-1,1])layer(gline(19.5+s*6,8,19.5+s*12,1,.9),met,{});
   const head=F?gel(19.5,13,8.5,8.5):gel(20.5,13,8.5,8.5);const hid=layer(head,met,{rad:6});
   for(let x=0;x<GW;x++)if(lid[I(x,hx(9))]===hid)P(x,hx(9),met[4]);
   lensDot(F?hx(19.5):hx(16),hx(14),5);
   for(const s of[-1,1])P(hx(19.5+s*12),hx(1),lens);
  }
  if(kind==='sentinella'){
   const nk=gsp(F?[[21,28,15,24]]:[[21,28,16,25]]);bust(met,nk);
   const head=F?gpoly([[19.5,2],[28,7],[27,20],[19.5,25],[12,20],[11,7]]):gpoly([[18,2],[28,6],[29,18],[22,24],[13,21],[10,12]]);
   const hid=layer(head,met,{rad:3,k:11});
   for(const s of F?[-1,1]:[1])for(let k=0;k<6;k++){const x=hx(F?19.5+s*2:17)+s*k,y=hx(12)+(k>>1)*(F?-1:-1);P(x,y,lens);P(x,y+1,dark)}
   if(!F)for(let k=0;k<3;k++)P(hx(12)+k,hx(11),lens);
   for(let y=hx(4);y<hx(24);y++)P(F?30:hx(17),y,met[4]);
  }
  if(kind==='operaio'){
   const nk=gsp(F?[[22,28,14,25]]:[[22,28,15,26]]);bust(met,nk);
   const hz=pal6('#b09040');layer(gand(gsp([[28,33,0,39]]),B),hz,{tex:(x,y)=>(((x+y)>>1)%3===0?2.6:0)});
   const head=F?gun(gel(19.5,10,9.5,7.5),gsp([[10,22,11,28]])):gun(gel(20.5,10,9.5,7.5),gsp([[10,22,11,29]]));
   const hid=layer(head,met,{rad:4});
   for(let x=0;x<GW;x++)if(lid[I(x,hx(10))]===hid){P(x,hx(10),met[4]);P(x,hx(10)+1,met[0])}
   lensDot(F?hx(19.5):hx(17),hx(6),2);
   const[gx0,gx1]=F?[hx(13),hx(26)]:[hx(12),hx(24)];for(let y=hx(13);y<=hx(20);y++)for(let x=gx0;x<=gx1;x++)P(x,y,(y%2)?dark:met[4]);
   for(const x of F?[hx(15),hx(24)]:[hx(14),hx(21)])lensDot(x,hx(14.5),1);
  }
 }
 /* contorni */
 const out=col.slice();
 for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const i=I(x,y),me=lid[i];if(!me)continue;let eb=false,ei=false;
  for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(!inb(nx,ny))continue;const o=lid[I(nx,ny)];if(o===me)continue;if(o===0)eb=true;else if(o<me&&!soft[me])ei=true}
  if(eb)out[i]=G_OUT;else if(ei)out[i]=pals[me][5]}
 let fin=out;if(mir){fin=new Array(N);for(let y=0;y<GH;y++)for(let x=0;x<GW;x++)fin[I(x,y)]=out[I(GW-1-x,y)]}
 const c=document.createElement('canvas');c.width=GW;c.height=GH;c.className='px';const cx2=c.getContext('2d'),d=cx2.createImageData(GW,GH);
 for(let i=0;i<N;i++){const v=fin[i];d.data[i*4]=v[0];d.data[i*4+1]=v[1];d.data[i*4+2]=v[2];d.data[i*4+3]=255}
 cx2.putImageData(d,0,0);c.dataset.kind=kind;c.dataset.outfit=outfit;return c}
