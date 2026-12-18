/* Ricolorazione delle basi 60x72 (TESTE_BASI) con tavolozze indicizzate.
   Indici della base:
   '.' vuoto · '0'..'5' pelle dalla luce all'ombra profonda · 'k' contorno
   'w' bianco dell'occhio · 'W' bianco in ombra · 'i' iride · 'I' iride in ombra · 'p' pupilla · 'e' ciglia/palpebra
   'a'..'d' labbra dalla luce all'ombra · 'm' rima della bocca
   Gli strati (capelli, abiti) usano gli stessi caratteri con tavolozze proprie: vedi TESTE_STRATI. */
const T_HEX = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
function t_hsl([r, g, b]) { r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2; let h = 0, s = 0;
  if (M !== m) { const d = M - m; s = l > .5 ? d / (2 - M - m) : d / (M + m); h = M === r ? (g - b) / d + (g < b ? 6 : 0) : M === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
function t_rgb([h, s, l]) { h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  let [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]; }
/* rampa di 6 toni + contorno da un colore base (tono 2): luci miscelate verso un bianco caldo,
   ombre per moltiplicazione con un colore scuro caldo (come la luce vera sulla pelle e sulla stoffa). */
const T_MIX = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const T_MUL = (a, m) => a.map((v, i) => Math.round(v * m[i]));
function t_ramp(hex, o = {}) {
  const c = T_HEX(hex), hi = o.hi || [255, 238, 214], sh = o.sh || [.84, .8, .82];
  const s1 = sh, s2 = sh.map(v => v * v * .98), s3 = sh.map(v => v * v * v * .95);
  const r = [T_MIX(c, hi, o.hiAmt ?? .36), T_MIX(c, hi, (o.hiAmt ?? .36) * .45), c, T_MUL(c, s1), T_MUL(c, s2), T_MUL(c, s3)];
  r.k = T_MUL(c, o.k || sh.map(v => Math.pow(v, 5.5) * .8));
  return r;
}
const T_PELLE = ['#f0c9a6', '#e2b08a', '#cf9a72', '#b98058', '#9c6642', '#7d4e32', '#633c27', '#4e2e1f'];
const T_CAPELLI = ['#2a1d16', '#3e2a1d', '#5a3b24', '#7a5230', '#a07a4a', '#c8a870', '#8a3e24', '#6e6a66', '#b8b4ae'];
const T_IRIDE = ['#5a3a22', '#3e2a1c', '#46688a', '#4e6e4c', '#6a6e74', '#7a5e34'];

function t_palette(o) {
  const sk = t_ramp(o.pelle, { hi: [255, 236, 212], hiAmt: .34, sh: [.86, .77, .75] });
  const [h, s, l] = t_hsl(T_HEX(o.pelle));
  const lip = t_ramp(t_hexOf(T_MUL(T_MIX(T_HEX(o.pelle), [178, 84, 92], o.fem ? .32 : .16), [.9, .86, .88])), { hi: [255, 226, 216], hiAmt: .25, sh: [.86, .76, .78] });
  const ir = T_HEX(o.iride);
  const dk = c => c.map(v => v * .6 | 0);
  const P = { k: sk.k, w: T_MIX([226, 220, 210], sk[2], .22), W: T_MIX([200, 192, 184], sk[4], .55), i: ir, I: dk(ir), p: [16, 12, 12], h: [236, 232, 226], e: t_rgb([h - 20, s * .6, Math.max(.06, l - .5)]),
    a: lip[1], b: lip[2], c: lip[3], d: lip[4], m: t_rgb([h - 15, s * .8, Math.max(.08, l - .45)]) };
  for (let k = 0; k < 6; k++) P[k] = sk[k];
  const hr = t_ramp(o.capelli || '#3e2a1d'); P.f = T_MIX(hr[3], sk[3], .25); P.F = T_MIX(hr[5], sk[5], .2);
  return P;
}
function t_strato(hex, extra = {}) { const r = t_ramp(hex, { hiAmt: .26 }); const P = { k: r.k }; for (let k = 0; k < 6; k++) P[k] = r[k]; return Object.assign(P, extra); }
const T_ORO = t_ramp('#b0904e', { sh: [.8, .74, .68] });
function t_abito(hex, mostrina = ['#8a3a34', '#3a5a86']) { return t_strato(hex, { g: T_ORO[0], G: T_ORO[2], H: T_ORO[4], q: T_HEX(mostrina[0]), r: T_HEX(mostrina[1]) }); }
function t_hexOf(c) { return '#' + c.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join(''); }

/* compone base + strati su un canvas 60x72 */
function testa(base, o, strati = []) {
  const W = 60, H = 72, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), im = ctx.createImageData(W, H), d = im.data;
  const bg0 = [46, 50, 58], bg1 = [24, 26, 31];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = y / H, j = (y * W + x) * 4; for (let c = 0; c < 3; c++) d[j + c] = bg0[c] + (bg1[c] - bg0[c]) * t; d[j + 3] = 255; }
  const put = (rows, pal) => rows.forEach((row, y) => { for (let x = 0; x < W; x++) { const ch = row[x]; if (ch === '.' || ch === ' ') continue; const c = pal[ch]; if (!c) continue; const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; } });
  const P = t_palette(o);
  for (const s of strati) if (s.dietro) put(s.rows, s.pal);
  put(base, P);
  for (const s of strati) if (!s.dietro) {
    // 's' = ombra portata sulla pelle: scurisce di un tono la base sottostante
    s.rows.forEach((row, y) => { for (let x = 0; x < W; x++) if (row[x] === 's') { const b = base[y][x]; if (/[0-4]/.test(b)) { const c = P[+b + 1]; const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; } } });
    put(s.rows, s.pal);
  }
  ctx.putImageData(im, 0, 0); return cv;
}
