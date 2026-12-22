// Prova di stile (fuori dal gioco): lo stesso personaggio scolpito, reso a risoluzioni e stili diversi.
// Uso: node illustra.cjs <personaggio> <modo> <out.png>
//   modi: pixel1 (60x72, 6 toni) · pixel2 (120x144, 6 toni) · illustra3 (180x216, ombre continue, linee sottili)
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), vm = require('vm');
const S = require('./scolpisci.cjs');
// tavolozze: le stesse funzioni di teste.js (caricate in un contesto isolato, senza DOM)
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'teste.js'), 'utf8') + '\n;this.API={t_ramp,t_palette,t_abitoDa,t_strato,T_PELLE,T_CAPELLI,T_IRIDE,T_GRIGI,T_MIX,T_HEX};', ctx);
const A = ctx.API;

const PERSONAGGI = {
  c1: { testa: 'm3', capelli: 'ricci', barba: 'piena', abito: 'alto', var: 0, pelle: 2, colCap: '#8a3e24', iride: 2, smile: .45 },
  c2: { testa: 'f2', capelli: 'caschetto', abito: 'sera', var: 1, pelle: 1, colCap: '#3e2a1d', iride: 3, smile: 0 },
  c3: { testa: 'm4', capelli: 'corti', abito: 'cappotto', var: 1, pelle: 5, colCap: '#b8b4ae', iride: 0, smile: -.25 },
  c4: { testa: 'f6', capelli: 'raccolti', abito: 'tuta', var: 1, pelle: 6, colCap: '#2a1d16', iride: 1, smile: .3 },
};
const MODI = { pixel1: { sc: 1, quant: 1 }, pixel2: { sc: 2, quant: 1 }, illustra3: { sc: 3, quant: 0 } };

const [nome, modo, out] = process.argv.slice(2);
const C = PERSONAGGI[nome], M = MODI[modo];
S.risoluzione(M.sc);
const W = 60 * M.sc, H = 72 * M.sc;
const P = Object.assign({}, S.TESTE[C.testa], { smile: C.smile });
const hairFn = P2 => { const a = S.HAIR[C.capelli](P2), b = C.barba ? S.BEARD[C.barba](P2) : null;
  return b ? { sdf: p => Math.min(a.sdf(p), b.sdf(p)), tex: p => (a.sdf(p) < b.sdf(p) ? a.tex(p) : b.tex(p)) } : a; };
const px = S.bake(P, 0, hairFn, S.OUTFIT[C.abito], { cx: 30 });

// colori
const pelle = A.T_PELLE[C.pelle];
const PAL = A.t_palette({ pelle, iride: A.T_IRIDE[C.iride], fem: C.testa[0] === 'f', capelli: C.colCap });
const sk = A.t_ramp(pelle, { hi: [255, 236, 212], hiAmt: .34, sh: [.86, .77, .75] });
const hr = A.t_ramp(C.colCap, { hiAmt: .26 });
const ab = A.t_abitoDa(C.abito, C.var);
const ramp6 = o => [0, 1, 2, 3, 4, 5].map(k => o[k]);
const cloth = ramp6(ab), sec = 'abcdef'.split('').map(c => ab[c]), ter = [ab.u, ab.u, ab.v, ab.v, ab.w, ab.w], met = [ab.g, ab.g, ab.G, ab.G, ab.H, ab.H];
const lipLo = [PAL.a, PAL.a, PAL.b, PAL.b, PAL.b, PAL.b], lipUp = [PAL.c, PAL.c, PAL.c, PAL.d, PAL.d, PAL.d];
const eyeW = [PAL.w, PAL.w, PAL.w, PAL.W, PAL.W, PAL.W], iris = [PAL.i, PAL.i, PAL.i, PAL.I, PAL.I, PAL.I], brow = [PAL.f, PAL.f, PAL.f, PAL.F, PAL.F, PAL.F];
const TH = S.TH;
// tono continuo 0..5 dalla luminosità, sulle stesse soglie dei 6 toni
function toneF(sh, th) { const pts = [[1.05, 0], ...th.map((t, i) => [t, i + .5]), [th[4] - .14, 5]];
  for (let i = 0; i < pts.length - 1; i++) { const [a, ta] = pts[i], [b, tb] = pts[i + 1]; if (sh <= a && sh >= b) return ta + (tb - ta) * (a - sh) / (a - b); }
  return sh > 1 ? 0 : 5; }
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function rampAt(r, f) { f = Math.max(0, Math.min(5, f)); if (M.quant) return r[Math.round(Math.min(5, f))]; const i = Math.floor(f), t = f - i; return i >= 5 ? r[5] : mix(r[i], r[i + 1], t); }

// ammorbidisce la luce entro lo stesso materiale (raggio proporzionale alla risoluzione)
const R = M.sc;
const sh0 = px.map(r => r.map(c => c && c.sh));
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = px[y][x]; if (!c || !'sohSTl'.includes(c.mat)) continue;
  let s = 0, n = 0; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const q = px[y + dy] && px[y + dy][x + dx]; if (q && q.mat === c.mat) { s += sh0[y + dy][x + dx]; n++; } }
  c.sh = (c.sh + s / n) / 2; }

const img = new Float32Array(W * H * 3), own = new Array(W * H).fill(null);
const bg0 = [46, 50, 58], bg1 = [24, 26, 31];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = (y * W + x) * 3, c = px[y][x];
  let col = mix(bg0, bg1, y / H);
  if (c) { const m = c.mat, sh = c.sh;
    if (m === 'h') { col = rampAt(hr, toneF(sh, TH.h)); own[y * W + x] = 'h'; }
    else if ('oSTgxqr'.includes(m)) { own[y * W + x] = 'c'; const f = toneF(sh, TH.o);
      col = m === 'o' ? rampAt(cloth, f) : m === 'S' ? rampAt(sec, f) : m === 'T' ? rampAt(ter, f) : m === 'g' ? rampAt(met, f) : m === 'x' ? ab.k : ab[m]; }
    else { own[y * W + x] = 'b'; let f = toneF(sh, TH.s);
      if (m === 's' || m === 'R' || m === 'n') { if (m === 'R') f += 1; if (m === 'n') f = 5; if (c.shadow) f += 1; col = rampAt(ramp6(sk), f); }
      else if (m === 'f') col = rampAt(brow, f); else if (m === 'l') col = rampAt(lipLo, f); else if (m === 'L') col = rampAt(lipUp, f);
      else if (m === 'm') col = PAL.m; else if (m === 'w') col = rampAt(eyeW, f * .8); else if (m === 'i') col = rampAt(iris, f); else if (m === 'p') col = PAL.p; }
  }
  img[j] = col[0]; img[j + 1] = col[1]; img[j + 2] = col[2]; }
// ciglia: bordo superiore dell'occhio (spessore 1 pixel per unità di risoluzione, al massimo 2)
for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) { const c = px[y][x], u = px[y - 1][x];
  if (c && 'wip'.includes(c.mat) && u && !'wip'.includes(u.mat)) for (let k = 0; k < Math.min(2, M.sc); k++) { const j = ((y + k) * W + x) * 3; if (px[y + k] && px[y + k][x] && 'wip'.includes(px[y + k][x].mat)) { img[j] = PAL.e[0]; img[j + 1] = PAL.e[1]; img[j + 2] = PAL.e[2]; } } }
// contorni: sagoma, confini tra strati, salti di profondità. In stile illustrato: linea sottile e semitrasparente
const alpha = M.quant ? 1 : .8;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = own[y * W + x]; if (!o) continue; const q = px[y][x];
  let edge = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, o2 = (xx < 0 || yy < 0 || xx >= W || yy >= H) ? null : own[yy * W + xx];
    if (!o2) { edge = true; break; } const q2 = px[yy][xx];
    if (o2 !== o && q.z - q2.z > 1.2 / M.sc * 1.2) { edge = true; break; }
    if (o2 === o && q.z - q2.z > 3.2 && !'mlL'.includes(q.mat)) { edge = 'soft'; break; } }
  if (!edge) continue;
  const j = (y * W + x) * 3, k = o === 'h' ? hr.k : o === 'c' ? ab.k : sk.k, a = edge === 'soft' ? alpha * .45 : alpha;
  for (let i = 0; i < 3; i++) img[j + i] = img[j + i] + (k[i] - img[j + i]) * a; }
// riflesso negli occhi: un punto chiaro sopra a sinistra della pupilla
for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) { const c = px[y][x]; if (!c || c.mat !== 'p') continue;
  const u = px[y - 1][x - 1]; if (u && u.mat === 'i' && !(px[y][x - 2] && px[y][x - 2].mat === 'p')) { const j = ((y - 1) * W + x - 1) * 3; img[j] = 236; img[j + 1] = 232; img[j + 2] = 226; } }

// PNG
function png(w, h, rgb) { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(rgb[y * w * 3 + x]))); }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
fs.writeFileSync(out, png(W, H, img));
console.log(nome, modo, W + 'x' + H);
