/* ---- ritratti v2: 60x72, sagome a mano ammorbidite, 6 toni, volume dalla forma ---- */
const GW=60,GH=72,GS=1.5;
const G_OUT=[22,18,22];
function gm(){return new Uint8Array(GW*GH)}
function gsp(list){const lo=new Float32Array(40*48);for(const s of list){const[y0,y1,x0,x1]=s.length===3?[s[0],s[0],s[1],s[2]]:s;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(x>=0&&x<40&&y>=0&&y<48)lo[y*40+x]=1}
 const at=(x,y)=>(x<0||y<0||x>=40||y>=48)?0:lo[y*40+x];const m=gm();
 for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const sx=(x+.5)/GS-.5,sy=(y+.5)/GS-.5,x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0;
  const v=at(x0,y0)*(1-fx)*(1-fy)+at(x0+1,y0)*fx*(1-fy)+at(x0,y0+1)*(1-fx)*fy+at(x0+1,y0+1)*fx*fy;if(v>=.5)m[y*GW+x]=1}
 m.list=list;return m}
function gel(cx,cy,rx,ry){const m=gm();for(let y=0;y<GH;y++)for(let x=0;x<GW;x++)if((((x+.5)/GS-cx)/rx)**2+(((y+.5)/GS-cy)/ry)**2<=1)m[y*GW+x]=1;return m}
function gpoly(pts){const m=gm();for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const px=(x+.5)/GS,py=(y+.5)/GS;let ins=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const[xi,yi]=pts[i],[xj,yj]=pts[j];if((yi>py)!==(yj>py)&&px<(xj-xi)*(py-yi)/(yj-yi)+xi)ins=!ins}if(ins)m[y*GW+x]=1}return m}
function gun(...ms){const m=gm();for(const a of ms)for(let i=0;i<m.length;i++)if(a[i])m[i]=1;return m}
function gmin(a,b){const m=gm();for(let i=0;i<m.length;i++)m[i]=a[i]&&!b[i]?1:0;return m}
function gand(a,b){const m=gm();for(let i=0;i<m.length;i++)m[i]=a[i]&&b[i]?1:0;return m}
function gline(x0,y0,x1,y1,w){const m=gm();for(let y=0;y<GH;y++)for(let x=0;x<GW;x++){const px=(x+.5)/GS,py=(y+.5)/GS,dx=x1-x0,dy=y1-y0,l2=dx*dx+dy*dy||1;let t=((px-x0)*dx+(py-y0)*dy)/l2;t=Math.max(0,Math.min(1,t));const qx=x0+dx*t-px,qy=y0+dy*t-py;if(qx*qx+qy*qy<=w*w/4)m[y*GW+x]=1}return m}
/* variazione della testa: allarga o stringe cranio, zigomi e mascella; mento più lungo */
function varyHead(list,v){const rows=[];for(const s of list){const[y0,y1,x0,x1]=s.length===3?[s[0],s[0],s[1],s[2]]:s;for(let y=y0;y<=y1;y++)rows.push([y,x0,x1])}
 const out=rows.map(([y,x0,x1])=>{const d=y<=7?v.top:y<=18?v.cheek:v.jaw;const dl=v.q?(y<=18?d:0):d;return[y,x0-dl,x1+d]});
 if(v.chin){const last=out[out.length-1];out.push([last[0]+1,last[1]+1,last[2]-1])}
 if(v.dome){const f=out[0];out.unshift([f[0]-1,f[1]+1,f[2]-1])}
 return gsp(out)}
/* tavolozza a 6 toni: luce, chiaro, base, ombra, ombra profonda, linea */
function pal6(hex,o={}){const[h,s,l]=rgb2hsl(hex2rgb(hex));const warm=k=>h+(((40-h+540)%360)-180)*k;const cool=k=>(o.skin?h-10*k:h+(((230-h+540)%360)-180)*k*.14);
 return[hsl2rgb([warm(.06),s*.85,Math.min(.95,l+.15)]),hsl2rgb([warm(.03),s*.93,Math.min(.93,l+.075)]),hsl2rgb([h,s,l]),hsl2rgb([cool(.6),Math.min(1,s*(o.skin?1:1.05)),Math.max(.05,l-.1)]),hsl2rgb([cool(1),Math.min(1,s*(o.skin?.95:1.05)),Math.max(.04,l-.2)]),hsl2rgb([cool(1.3),s*.8,Math.max(.03,l-.34)])]}
const G_SKIN=['#f2cfb0','#e8b994','#d9a37c','#c48c62','#ab744c','#8e5c3a','#73472c','#5a3522','#e0bfa8','#c9a27f'];
const G_HAIR=['#211814','#33241a','#4a3222','#6a4528','#8c6236','#b08a52','#cfb27a','#7a3520','#a04a2c','#5a5048','#2a2c34'];
const G_GREY=['#7c7a78','#a8a5a0','#cdcac4','#e2e0dc'];
const G_ALIEN=['#8aa2bc','#7ea48c','#a48cbc','#bc887c','#c8b47c','#9c9eae','#6f929e','#aab68c','#b89aa8','#6c7c5c','#c0a8d0','#7a8aa8'];
const G_IRIS=[[96,62,38],[62,42,28],[72,108,146],[80,114,84],[104,108,116],[120,96,60]];
const G_FUR=['#b08a5a','#8a7a6a','#c8a878','#6a5a4a','#a86a3a','#d8ccb8','#5a4c42','#9a8c7a'];
const G_FEATH=['#5a6a7a','#8a5a3a','#3a5a5a','#7a7a5a','#9a4a3a','#d8d0c0','#4a4a6a'];
const G_SCALE=['#5a7a48','#7a6a3a','#4a6a6a','#8a8a5a','#6a4a4a','#4a5a7a','#7a8a6a'];
const G_AMPH=['#6a9a7a','#8aa05a','#5a8a9a','#a08a5a','#7a6a9a'];
const G_CHITIN=['#4a5a3a','#6a4a3a','#3a4a5a','#7a6a3a','#5a3a4a'];
const G_METAL=['#8c949e','#a09078','#6e747c','#9a8a6a','#b0b4b8','#7a6a5a'];
const G_PAINT=['#8a4a3a','#4a6a8a','#a08a4a','#5a7a5a','#eae6dc'];
const G_LENS=[[206,154,72],[112,172,172],[194,92,72],[172,192,112],[150,150,200]];
/* abiti: colori per tipo */
const G_OUTFITS={
 ufficiale:{label:'Uniforme da ufficiale',cols:['#4e5a46','#3a4a66','#5a5a60','#3c3c44','#6a6250']},
 pilota:{label:'Tuta di volo',cols:['#9a5c38','#5a6a4a','#4a5a6e','#7a7a72']},
 armatura:{label:'Armatura',cols:['#2e3038','#3a3430','#2e3a36']},
 veste:{label:'Veste',cols:['#7a6448','#5a4a3a','#8a7a5a','#4a4038','#6a5a6a']},
 nobile:{label:'Abito di corte',cols:['#6a2e36','#3e2e5a','#2a4a4e','#5a3a2a']},
 mercante:{label:'Giacca da mercante',cols:['#6a4a32','#4a5a5a','#5a3a3a','#4a4a3a']},
 lavoro:{label:'Tuta da lavoro',cols:['#5a6a7a','#7a6a4a','#5a5a4a','#8a5a3a']},
 mercenario:{label:'Corazza di cuoio',cols:['#4a3a2e','#3a3a34','#5a4434']},
 medico:{label:'Camice',cols:['#cfcac0','#b8c0c4','#c8c0b0']}};
const ROLE_OUTFIT={comandante:['ufficiale','ufficiale','armatura','pilota'],ingegnere:['lavoro','lavoro','pilota'],stratega:['ufficiale','veste'],governatore:['nobile','nobile','ufficiale'],consigliere:['veste','nobile','medico'],broker:['mercante','mercenario','mercante'],annunciatore:['mercante','veste']};
