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
  const lip = t_ramp(t_hexOf(T_MUL(T_MIX(T_HEX(o.pelle), [178, 84, 92], o.fem ? .4 : .26), [.9, .86, .88])), { hi: [255, 226, 216], hiAmt: .25, sh: [.86, .76, .78] });
  const ir = T_HEX(o.iride);
  const dk = c => c.map(v => v * .6 | 0);
  const P = { k: sk.k, w: T_MIX([226, 220, 210], sk[2], .22), W: T_MIX([200, 192, 184], sk[4], .55), i: ir, I: dk(ir), p: [16, 12, 12], h: [236, 232, 226], e: t_rgb([h - 20, s * .6, Math.max(.06, l - .5)]),
    a: lip[1], b: lip[2], c: lip[3], d: lip[4], m: T_MIX(lip[5], sk.k, .6) };
  for (let k = 0; k < 6; k++) P[k] = sk[k];
  const hr = t_ramp(o.capelli || '#3e2a1d'); P.f = T_MIX(hr[3], sk[3], .25); P.F = T_MIX(hr[5], sk[5], .2);
  // segni e placche di specie, zanne
  P.M = T_MIX(sk[3], sk[4], .4); P.N = T_MIX(sk[4], sk[5], .5);   // segni e placche nei toni della pelle
  P.z = [226, 216, 190]; P.Z = [176, 164, 136];
  return P;
}
function t_strato(hex, extra = {}) { const r = t_ramp(hex, { hiAmt: .26 }); const P = { k: r.k }; for (let k = 0; k < 6; k++) P[k] = r[k]; return Object.assign(P, extra); }
const T_ORO = t_ramp('#b0904e', { sh: [.8, .74, .68] });
/* abito: stoffa principale (0-5), seconda stoffa (a-f), terza (u v w), metallo (g G H), mostrine o gemme (q r) */
function t_abito(hex, o = {}) {
  if (Array.isArray(o)) o = { mostrina: o };
  const m = o.metallo ? t_ramp(o.metallo, { sh: [.8, .76, .74] }) : T_ORO, sec = t_ramp(o.seconda || '#c8c2b4'), ter = t_ramp(o.terza || '#3a3434');
  const most = o.mostrina || ['#8a3a34', '#3a5a86'];
  const P = t_strato(hex, { g: m[0], G: m[2], H: m[4], q: T_HEX(most[0]), r: T_HEX(most[1]), u: ter[1], v: ter[2], w: ter[4] });
  'abcdef'.split('').forEach((c, i) => P[c] = sec[i]);
  return P;
}
/* combinazioni di colori per abito: [principale, seconda, terza, metallo] */
const T_ABITI = {
  uniforme: [['#4a3a3a', '#8a7a4a'], ['#6a6a5a', '#4a4a3a'], ['#3e4a5e', '#a08a4e'], ['#4a5242', '#8a7a4a'], ['#3c3c44', '#7a2e2e'], ['#5a5048', '#3a3a3a'], ['#2e3a44', '#6a6a70', null, '#a8acb0']],
  revers: [['#5a5a52', '#d8d4c8', '#1e2a40'], ['#2a3a34', '#c8c8c0', '#6a5a2a'], ['#3a4456', '#d8d4c8', '#2a2a30'], ['#4e5444', '#c8c0a8', '#5a2a24'], ['#2c2c32', '#dcd8d0', '#7a2a2a'], ['#5a4a3a', '#d0c8b0', '#2a3446']],
  parata: [['#e2ddd2', '#7a2a2e'], ['#24304a', '#a03030'], ['#2a2a2e', '#305a8a'], ['#6a2a2e', '#d8d0bc']],
  tuta: [['#c8c0b0', '#3a3a3a', '#5a3a2a', '#a8acb0'], ['#3a3a40', '#8a3a2a', '#2a2a2a', '#c0c4c8'], ['#8a5a36', '#5a5a5a', '#3a3632', '#a8acb0'], ['#5a6a4a', '#3a3a3a', '#2a2a2a', '#a8acb0'], ['#4a5a6e', '#d0c8b8', '#2e2e34', '#c0c4c8'], ['#7a7a72', '#8a4a2a', '#3a3a3a', '#a8acb0']],
  maglia: [['#3a3e46', '#5a5248'], ['#6a5a48', '#4a4038'], ['#2e3a36', '#4a4a44'], ['#7a3a32', '#3a3030'], ['#c8c0b0', '#8a8070']],
  tunica: [['#7a6448', '#c8b080', '#5a3a2a'], ['#4a3e5a', '#a89060', '#2a2a2a'], ['#5a6a5a', '#d0c8b0', '#6a4a2a'], ['#8a4a36', '#d8c8a0', '#3a2a22'], ['#d8d0c0', '#6a4a8a', '#4a3a2a']],
  abito: [['#6a2a3a', '#d8c8a8', null, '#c0a060'], ['#2a4a5a', '#c8c0d0', null, '#c8c8cc'], ['#4a3a6a', '#d0b080', null, '#c0a060'], ['#3a5a4a', '#e0d8c0', null, '#c0a060'], ['#7a5a3a', '#2a2a2a', null, '#c0a060']],
  armatura: [['#7a7e86', '#3a3a3a', null, '#b09050', '#8a3030'], ['#8a6a44', '#3a2a22', null, '#d0c080', '#3a5a6a'], ['#3a3e44', '#2a2a2a', null, '#b09050', '#8a3030'], ['#5a6a6a', '#2a2a2a', null, '#c0c4c8', '#a08a4a']],
  corte: [['#3e2e5a', '#6a1e2a', null, '#c8a050'], ['#2a4a4e', '#d0c8b0', null, '#c8a050'], ['#6a2e36', '#2a2a3a', null, '#c8a050'], ['#e0d8c8', '#3a2a4a', null, '#c8a050'], ['#1e2228', '#7a5a2a', null, '#d0b060']],
  giacca: [['#5a4a3a', '#d8d0bc', '#8a3a3a'], ['#3a4a4a', '#c8c0b0', '#a08a4a'], ['#4a3a3a', '#dcd4c4', '#3a5a7a'], ['#6a6a60', '#d0c8b8', '#5a6a4a']],
};
T_ABITI.campo = [['#5a6044', '#4e5440'], ['#6a5e48', '#5e5440'], ['#4a5250', '#40484a'], ['#3e3e3a', '#36362e']];
T_ABITI.navale = [['#1e2a40', '#e8e4da'], ['#e4e0d6', '#1e2a40'], ['#2a2a30', '#d8d4cc'], ['#3a2030', '#e0d8c8']];
T_ABITI.bomber = [['#5a3a26', '#d8cbb0'], ['#3a4436', '#c8b898'], ['#2a2a2e', '#a89a84'], ['#6a5236', '#e0d4bc']];
T_ABITI.camicia = [['#d8d4c8', '#d8d4c8'], ['#8aa0b8', '#8aa0b8'], ['#a8645a', '#a8645a'], ['#3a3a40', '#3a3a40'], ['#c8b890', '#c8b890']];
T_ABITI.cappotto = [['#3a3a3e', '#5a1e22', '#2a2a2a'], ['#5a4a38', '#2a2a2a', '#d8d0c0'], ['#2a3440', '#6a6a70', '#c0b8a8'], ['#6a6058', '#3a3430', '#8a2a2a']];
T_ABITI.veste = [['#6a5a44', '#5a4a38', '#c0a070'], ['#3a3446', '#2e2a3a', '#a08a5a'], ['#7a3a2e', '#6a3226', '#d0b080'], ['#c8c0b0', '#a8a090', '#4a3a2a'], ['#2e3a34', '#26302a', '#a08a5a']];
T_ABITI.lavoro = [['#5a6a7a', '#d8c8a0', '#3a3a3a', '#a8acb0'], ['#8a6a3a', '#d0d0c8', '#2a2a2a', '#a8acb0'], ['#6a6a60', '#c8a040', '#3a3a3a', '#a8acb0'], ['#7a3a2a', '#d8d0c0', '#2a2a2a', '#a8acb0']];
T_ABITI.sera = [['#1e1e24', '#3a3a46', null, '#c8a050'], ['#5a1e2a', '#2a0e14', null, '#c8a050'], ['#1e3a3a', '#2e5a5a', null, '#d0d0d4'], ['#d8d0c0', '#a89878', null, '#c8a050']];
T_ABITI.alto = [['#2a2a30', '#2a2a30'], ['#3e4a5e', '#2e384a'], ['#e2ddd2', '#d8d2c4'], ['#4a2a2e', '#3a2024'], ['#3a443a', '#2e362e']];
T_ABITI.comando = [['#2e2e36', '#3a3a46', '#5a1e22', '#c8a050'], ['#e4e0d6', '#d0ccc0', '#1e2a40', '#c8a050'], ['#3a3046', '#4a3e58', '#1e1e24', '#d0d0d4'], ['#2a3a3a', '#344646', '#6a5a2a', '#c8a050']];
T_ABITI.diagonale = [['#4a5242', '#3e4636'], ['#3a3a44', '#2e2e36'], ['#6a5a44', '#5a4c38'], ['#2e3a4a', '#243040'], ['#5a2e30', '#4a2426']];
function t_abitoDa(nome, i) { const c = T_ABITI[nome][i % T_ABITI[nome].length];
  return t_abito(c[0], { seconda: c[1], terza: c[2] || undefined, metallo: c[3] || undefined, mostrina: c[4] ? [c[4], c[1]] : undefined }); }
function t_hexOf(c) { return '#' + c.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join(''); }

/* espressione applicata ai pixel della bocca della base: 'sorriso' alza gli angoli, 'serio' li abbassa */
function t_espressione(rows, e) {
  if (!e || e === 'neutra') return rows;
  const g = rows.map(r => r.split('')), H = g.length;
  let best = null; for (let y = 0; y < H; y++) { const xs = g[y].map((c, x) => c === 'm' ? x : -1).filter(x => x >= 0); if (xs.length > (best ? best.xs.length : 2)) best = { y, xs }; }
  if (!best) return rows;
  const y = best.y, x0 = Math.min(...best.xs), x1 = Math.max(...best.xs), under = g[y + 1] ? g[y + 1][Math.round((x0 + x1) / 2)] : 'b';
  if (e === 'sorriso') {
    for (const [x, dx] of [[x0, -1], [x1, 1]]) { g[y][x] = 'c'; g[y - 1][x] = 'm'; g[y - 1][x + dx] = 'm'; if (/[0-5]/.test(g[y][x + dx])) g[y][x + dx] = '4';
      if (/[0-4]/.test(g[y - 2][x + dx])) g[y - 2][x + dx] = String(Math.max(0, +g[y - 2][x + dx] - 1)); }
    for (let x = x0 + 1; x < x1; x++) if (g[y + 1][x] === 'a' || g[y + 1][x] === 'b') g[y + 1][x] = 'a';
  } else if (e === 'serio') {
    for (const x of [x0, x1]) { g[y][x] = 'c'; g[y + 1][x] = 'm'; }
    for (const x of [x0 - 1, x1 + 1]) if (/[0-4]/.test(g[y + 1][x])) g[y + 1][x] = String(+g[y + 1][x] + 1);
  }
  return g.map(r => r.join(''));
}
/* decompressione delle righe (c~n; = n volte c), una volta sola */
(function () { if (typeof TESTE_BASI === 'undefined') return; for (const sez of Object.values(TESTE_BASI)) for (const k of Object.keys(sez)) sez[k] = sez[k].map(r => r.replace(/(.)~(\d+);/g, (m, c, n) => c.repeat(+n))); })();
/* compone base + strati su un canvas (60x72 o 120x144, dalla base) */
function testa(base, o, strati = []) {
  const W = base[0].length, H = base.length, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), im = ctx.createImageData(W, H), d = im.data;
  const bg0 = [46, 50, 58], bg1 = [24, 26, 31];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = y / H, j = (y * W + x) * 4; for (let c = 0; c < 3; c++) d[j + c] = bg0[c] + (bg1[c] - bg0[c]) * t; d[j + 3] = 255; }
  const coperto = new Uint8Array(W * H); let strato = 0;   // chi ha dipinto ogni pixel: 0 = base
  const put = (rows, pal) => rows.forEach((row, y) => { for (let x = 0; x < W; x++) { const ch = row[x]; if (ch === '.' || ch === ' ') continue; const c = pal[ch]; if (!c) continue; const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; coperto[y * W + x] = strato; } });
  const P = t_palette(o);
  for (const s of strati) if (s.dietro) put(s.rows, s.pal);
  put(base, P);
  for (const s of strati) if (!s.dietro) {
    // 's' = ombra portata sulla pelle: scurisce di un tono la base sottostante
    // sulla pelle scoperta scende di un tono; sopra un altro strato (abito) scurisce il colore che c'è
    s.rows.forEach((row, y) => { for (let x = 0; x < W; x++) if (row[x] === 's') { const j = (y * W + x) * 4, b = base[y][x];
      if (!coperto[y * W + x]) { if (/[0-4]/.test(b)) { const c = P[+b + 1]; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; } }
      else { d[j] *= .8; d[j + 1] *= .78; d[j + 2] *= .8; } } });
    strato++; put(s.rows, s.pal);
  }
  ctx.putImageData(im, 0, 0); return cv;
}

/* ---------- generatore: un ritratto deterministico dal seed (zero Math.random) ---------- */
function t_rng(seed) { let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const t_pick = (r, a) => a[Math.floor(r() * a.length)];
const t_wpick = (r, a) => { const tot = a.reduce((s, [, w]) => s + w, 0); let x = r() * tot; for (const [v, w] of a) { if ((x -= w) < 0) return v; } return a[0][0]; };
const T_GRIGI = ['#6e6a66', '#8e8a84', '#b8b4ae'];
const T_UNIFORMI = ['#3e4a5e', '#4a5242', '#4a3e46', '#3c3c44', '#5a5048', '#2e3a44'];
const T_MOSTRINE = [['#8a3a34', '#3a5a86'], ['#a08a4a', '#3a3a3a'], ['#3a6a5a', '#8a8a8a'], ['#6a3a6a', '#a08a4a']];
const T_ANZIANI = { m4: 1, f4: 1 };
/* abiti con il loro peso nella scelta (per sesso) */
const T_SCELTA_ABITI = {
  m: [['uniforme', 3], ['revers', 3], ['parata', 1], ['alto', 2], ['comando', 1.2], ['diagonale', 1.5], ['navale', 1.5], ['campo', 2], ['tuta', 2], ['bomber', 1.5],
      ['lavoro', 1.5], ['maglia', 2], ['camicia', 1.5], ['tunica', 1.2], ['veste', 1.2], ['armatura', 1.2], ['corte', 1], ['cappotto', 1.5], ['giacca', 2]],
  f: [['uniforme', 3], ['revers', 2], ['parata', 1], ['alto', 2], ['comando', 1.2], ['diagonale', 1.5], ['navale', 1.5], ['campo', 1.5], ['tuta', 2], ['bomber', 1.2],
      ['lavoro', 1.2], ['maglia', 2], ['camicia', 1.5], ['tunica', 1.2], ['veste', 1.2], ['abito', 2.5], ['sera', 2], ['armatura', 1], ['corte', 1.5], ['cappotto', 1.5], ['giacca', 1.5]],
};
/* accessori: colori [scuro, lente o luce, metallo] */
const T_ACCESSORI = { auricolare: ['#2e3036', '#6ac0c8', '#a8acb0'], visore: ['#24262c', '#5a8a9a', '#a8acb0'], impianto: ['#5a5e66', '#c86a4a', '#b8bcc2'], cicatrice: null };
/* quasi umani: pelli e segni non umani, toni naturali e smorzati */
const T_PELLE_QUASI = ['#8aa0a8', '#9aa8b8', '#a8b0c0', '#7a8a5a', '#8a9a6a', '#a89ab0', '#b09a84', '#c8b4a8', '#7a8a9a', '#9a8a7a'];

const T_QUASI = { q1: 'f', q2: 'm', q3: 'm', q4: 'f', q5: 'm', q6: 'f' };
/* animali e robot: colori naturali del pelo, della pelle o del metallo; occhi e lenti */
const T_ANIMALI = { a1: ['#b08a5a', '#c8a878', '#8a7a6a', '#d8c8b0', '#a86a3a', '#6a5a4a'], a2: ['#8a7a6a', '#b09070', '#5a4c42', '#c8b8a0', '#6a5040', '#9a8c7a'],
  a3: ['#5a7a48', '#7a6a3a', '#4a6a6a', '#8a8a5a', '#6a4a4a'], a4: ['#5a6a7a', '#8a5a3a', '#3a5a5a', '#9a4a3a', '#d8d0c0', '#4a4a6a'], a5: ['#6a9a7a', '#8aa05a', '#5a8a9a', '#a08a5a', '#7a6a9a'],
  a6: ['#c8a878', '#8a7a6a', '#a86a3a', '#d8ccb8', '#5a4c42'], a7: ['#6a5040', '#b09070', '#9a8c7a', '#c8b8a0', '#4a3a30'] };
const T_IRIDE_ANIMALI = ['#c89040', '#a0a040', '#6a9a50', '#c86a30', '#b07a3a'];
const T_ROBOT = { r1: ['#8c949e', '#a09078', '#6e747c', '#b0b4b8', '#7a6a5a'], r2: ['#a09078', '#8c949e', '#9a8a6a', '#6e747c', '#b8b0a0'] };
const T_LENTI = ['#60b0b8', '#d8a050', '#c86050', '#a0c070', '#9a90d0'];
/* opt: { specie:'umano'|'quasi', sesso:'m'|'f', abito }. Solo vista frontale. Ritorna { canvas, scelta } */
function ritratto(seed, opt = {}) {
  const B = TESTE_BASI, r = t_rng('ritratto|' + seed);
  const specie = opt.specie || t_wpick(r, [['umano', 5], ['quasi', 2], ['animale', 2], ['robot', 1]]), quasi = specie === 'quasi', bestia = specie === 'animale' || specie === 'robot';
  const testaId = quasi ? t_pick(r, Object.keys(T_QUASI).filter(q => !opt.sesso || T_QUASI[q] === opt.sesso))
    : specie === 'animale' ? t_pick(r, Object.keys(T_ANIMALI)) : specie === 'robot' ? t_pick(r, Object.keys(T_ROBOT))
    : (opt.sesso || (r() < .5 ? 'm' : 'f')) + (1 + Math.floor(r() * 6));
  const sesso = quasi ? T_QUASI[testaId] : bestia ? (r() < .5 ? 'm' : 'f') : testaId[0], kv = testaId + 'F', anz = !!T_ANZIANI[testaId];
  const pelle = quasi ? t_pick(r, T_PELLE_QUASI) : specie === 'animale' ? t_pick(r, T_ANIMALI[testaId]) : specie === 'robot' ? t_pick(r, T_ROBOT[testaId]) : t_pick(r, T_PELLE);
  const iride = specie === 'animale' ? t_pick(r, T_IRIDE_ANIMALI) : specie === 'robot' ? t_pick(r, T_LENTI) : t_pick(r, T_IRIDE), segni = null;
  const capelli = anz && r() < .75 ? t_pick(r, T_GRIGI) : t_pick(r, T_CAPELLI);
  const stile = bestia ? null : sesso === 'm' ? t_wpick(r, [['corti', 3], ['rasati', 2], ['ricci', 2], ['coda', 1], [null, anz ? 2 : .6]])
                              : t_wpick(r, [['lunghi', 3], ['caschetto', 2], ['raccolti', 2], ['cortif', 2]]);
  const barba = sesso === 'm' && !quasi && !bestia && r() < .45 ? t_wpick(r, [['piena', 2], ['corta', 2], ['baffi', 1], ['pizzetto', 1]]) : null;
  const abito = opt.abito || t_wpick(r, T_SCELTA_ABITI[sesso]), variante = Math.floor(r() * 8);
  const palCap = stile === 'rasati' ? t_strato(t_hexOf(T_MIX(T_HEX(capelli), T_HEX(pelle), .45))) : t_strato(capelli);
  const nudo = specie === 'robot' && r() < .35;      // un robot su tre senza abito: si vede la scocca
  const strati = nudo ? [] : [{ rows: B.abiti[kv + ':' + abito], pal: t_abitoDa(abito, variante) }];
  if (barba) strati.push({ rows: B.barbe[kv + ':' + barba], pal: t_strato(capelli) });
  if (stile && B.capelli[kv + ':' + stile]) strati.push({ rows: B.capelli[kv + ':' + stile], pal: palCap });
  const acc = r() < .28 ? t_wpick(r, [['auricolare', 3], ['cicatrice', 2], ['impianto', 1.5], ['visore', 1]]) : null;
  if (acc && B.accessori && B.accessori[kv + ':' + acc]) { const c = T_ACCESSORI[acc];
    strati.push({ rows: B.accessori[kv + ':' + acc], pal: c ? t_abito(c[0], { seconda: c[1], metallo: c[2], mostrina: [c[1], c[1]] }) : {} }); }
  const espr = bestia ? 'neutra' : opt.espressione || t_wpick(r, [['neutra', 4], ['sorriso', 3], ['serio', 1.5]]);
  const canvas = testa(bestia ? B.teste[kv] : B.teste[kv + ':' + espr] || t_espressione(B.teste[kv], espr), { pelle, iride, fem: sesso === 'f', capelli, segni }, strati);
  return { canvas, scelta: { specie, testa: testaId, stile: stile || 'calvo', barba, abito, variante, accessorio: acc, espressione: espr } };
}
