// Strumento di authoring (fuori dal gioco): scolpisce testa, capelli e abito come volumi 3D (SDF),
// li illumina e li cuoce in matrici 60x72 di caratteri-indice di tavolozza, uno strato per parte.
// Il risultato (basi.js) è fisso: il gioco ricolora le matrici, non ricalcola nulla.
// Uso: node prototipi/ritratti/teste/scolpisci.cjs   → scrive basi.js accanto
'use strict';
const fs = require('fs'), path = require('path');
let W = 120, H = 144, SC = 2; // SC: fattore di risoluzione (2 = 120x144, la resa adottata)
function risoluzione(sc) { SC = sc; W = 60 * sc; H = 72 * sc; }

// ---------- primitive SDF ----------
const len = (x, y, z = 0) => Math.hypot(x, y, z);
function ell(p, c, r) { const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = len(x, y, z), k1 = len(x / r[0], y / r[1], z / r[2]); return k1 ? k0 * (k0 - 1) / k1 : -Math.min(...r); }
const sph = (p, c, r) => len(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
function cap(p, a, b, r) { const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  let h = (pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2); h = Math.max(0, Math.min(1, h));
  return len(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - r; }
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; }
const smax = (a, b, k) => -smin(-a, -b, k);
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- teste (unità = pixel; y verso il basso; z verso chi guarda) ----------
// occhi e bocca per testa: distanza, altezza, grandezza, inclinazione del taglio; altezza della bocca
const eyeOf = P => { const r = P.eyeR ?? 3; return { x: P.eyeX ?? 5.5, y: P.eyeY ?? .2, z: P.eyeZ ?? 10.4 - (r - 3) * .6, r, tilt: P.tilt ?? .03 }; };
const mouthCurve = (P, ax, x = 0) => 13.15 + (P.mouthY || 0) - (P.smile || 0) * .12 * ax * ax - (P.crook || 0) * .09 * x * Math.abs(x) * .35;
const HEAD_DEF = { smile: 0, cheekY: 3.6, cheekS: 1, hump: 0, lipW: 1, age: 0 };
// tratti di specie dei quasi umani (tutti inventati): orecchie a punta, cranio alto, placche sulle tempie,
// creste sugli zigomi, zanne inferiori, occhi grandi e scuri, segni sulla pelle
function specie(P) {
  const mY = P.mouthY || 0;
  return {
    tusk: p => { const q = [Math.abs(p[0]), p[1], p[2]]; return P.tusks ? cap(q, [3.2, 15.2 + mY, 12.3], [3.7, 11.4 + mY, 13.6], .62) : 1e9; },
    // regioni rialzate sulla pelle: placche sulle tempie (tre lamine), cresta lungo lo zigomo
    plate: p => (P.plates ? ell([Math.abs(p[0]), p[1], p[2]], [9.8, -6.2, 9.2], [2.7, 3.6, 3.4]) : 1e9),
    plateGap: p => P.plates && (Math.abs(p[1] + 7.4) < .32 || Math.abs(p[1] + 5) < .32),
    ridge: p => (P.cheekRidge ? cap([Math.abs(p[0]), p[1], p[2]], [6.2, 3.2, 12.2], [11.6, 6.2, 7.8], 1.45) : 1e9),
  };
}
// ---------- animali e robot: teste inventate (nessuna specie o macchina di saghe note) ----------
function sdBox(p, c, b, r) { const q = [Math.abs(p[0] - c[0]) - b[0], Math.abs(p[1] - c[1]) - b[1], Math.abs(p[2] - c[2]) - b[2]];
  return len(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - r; }
function catena(p, pts, k) { let d = 1e9; for (const [c, r] of pts) d = smin(d, sph(p, c, r), k); return d; }  // forme affusolate (orecchie, becco)
function palpebre(P, p) { const E = eyeOf(P), ax = Math.abs(p[0]), q = [ax, p[1], p[2]], ec = [E.x, E.y, E.z];
  const u = smax(sph(q, ec, E.r + .35), (p[1] - ec[1]) - ((P.lidU ?? -1.4) + E.tilt * (ax - ec[0])), .45);
  const l = smax(sph(q, ec, E.r + .2), -((p[1] - ec[1]) - (P.lidL ?? 1.5)), .45); return Math.min(u, l); }
const seg2 = (p, a, b) => segD(Math.abs(p[0]), p[1], a[0], a[1], b[0], b[1]);
const CREATURE = {
  // felino: muso corto, guance larghe, cuscinetto del naso, orecchie a punta in alto
  felino: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      const g = Math.max(.65, P.guance ?? .7), mu = P.muso ?? 1, o = P.orecchie ?? 1;
      let d = ell(p, [0, -5.6, -1], [13, 11.6, 13.6]);                                  // cranio più basso
      d = smin(d, ell(q, [6, 6.8, 6.2], [7.2 * g, 6 * g, 6.5 * g]), 3);
      d = smin(d, ell(p, [0, 8.4, 9.6 + (mu - 1) * 2], [6.2, 4.6, 4.6 * mu]), 3);       // muso largo
      d = smin(d, ell(p, [0, 6.1, 13.4], [2.1, 1.3, 1.4]), .8);
      d = smin(d, ell(p, [0, 12.6, 8], [4.4, 2.6, 3.4]), 2.4);                         // mento pieno
      d = smin(d, catena(q, [[[9.2, -13.5, -1], 3.8 * o], [[9.2 + 1.6 * o, -13.5 - 4.5 * o, -1.6], 2.5 * o], [[9.2 + 2.7 * o, -13.5 - 8.1 * o, -2], 1.2 * o]], 2), 1.5);
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (ell(p, [0, 6.1, 13.4], [2.3, 1.5, 1.6]) < .1 && p[2] > 13) return 'N';
      if (p[2] > 8 && (seg2(p, [0, 7.4], [0, 9.2]) < .26 || seg2(p, [0, 9.2], [2.8, 10.2]) < .26)) return 'm';
      if (ax > 8.6 && p[1] < -13 && p[2] > -1.2 && catena([ax, p[1], p[2]], [[[9.4, -14.5, -.6], 2.6], [[10.8, -18.4, -1.1], 1.6]], 1.5) < .3) return 'N';
      if (p[1] < 2 && Math.abs(Math.sin(p[1] * .95 + ax * .22)) > .9 && ax > 3 && p[2] > 2) return 'M';      // strisce
      return null; } },
  // canino: muso lungo con tartufo, mascella, orecchie dritte arrotondate
  canino: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      const g = P.guance ?? .7, mu = P.muso ?? 1, o = P.orecchie ?? 1;
      let d = ell(p, [0, -6.4, -1.5], [12, 10.8, 13.2]);                                  // cranio più basso
      d = smin(d, ell(q, [5.6, 7.2, 5.4], [5.6 * (Math.max(.65, g) + .35), 5.8, 6.2]), 3);   // guance basse e mascella
      d = smin(d, ell(p, [0, 7.4, 11.2 + (mu - 1) * 3], [5.4 * (1.15 - mu * .15), 4.6, 7.4 * mu]), 3);   // muso pieno
      d = smin(d, ell(p, [0, 12, 9.4], [6, 3.2, 6.2]), 2.4);                               // mandibola larga
      d = smin(d, ell(p, [0, 15.5, 1.5], [7.8, 6.5, 7]), 3);                              // gola piena, raccordata al collo
      d = smin(d, ell(p, [0, 6.2, 17.8 + (mu - 1) * 6], [2, 1.5, 1.6]), .8);
      d = smin(d, catena(q, [[[8.4, -13.4, -1.5], 3.4 * o], [[8.4 + 1.6 * o, -13.4 - 4.8 * o, -2], 2.5 * o], [[8.4 + 2.4 * o, -13.4 - 8 * o, -2.4], 1.5 * o]], 2), 1.5);
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (ell(p, [0, 6.2, 17.8 + ((P.muso ?? 1) - 1) * 6], [2.2, 1.7, 1.8]) < .1) return 'N';
      if (p[2] > 9 && (seg2(p, [0, 8], [0, 10.4]) < .26 || seg2(p, [0, 10.4], [4.2, 10.9]) < .26)) return 'm';
      if (p[2] > 4 && Math.hypot((ax - 5.2) / 1.4, (p[1] + 1.4) / 1.1) < 2.6 && Math.hypot((ax - 5.2) / 1.4, (p[1] + 1.4) / 1.1) > 1.9) return 'M';  // maschera intorno agli occhi
      return null; } },
  // rettile: testa bassa e larga, arcate, cresta sul capo, bocca lunga, squame
  rettile: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      let d = ell(p, [0, -4, -1], [12, 11, 14]);
      d = smin(d, ell(p, [0, 4, 10], [8, 6, 9]), 4);
      d = smin(d, ell(p, [0, 9, 6], [9.6, 4, 9]), 3);
      d = smin(d, cap(q, [3, -3.6, 10.6], [9, -3, 7], 1.5), 1.5);
      d = smin(d, cap(p, [0, -16, -2], [0, -9, 9.6], .9), 1.2);
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (p[2] > 10 && Math.hypot(ax - 1.6, p[1] - 3.4) < .45) return 'n';
      if (p[2] > 2 && Math.abs(p[1] - (9.6 - .03 * ax * ax)) < .3 && ax < 9) return 'm';
      if (Math.sin(p[0] * 2.1) * Math.sin(p[1] * 2.1 + p[2]) > .82) return 'R';                                // squame
      if (p[1] < -6 && ax < 6 && Math.abs(Math.sin(ax * 1.2)) > .92) return 'M';
      return null; } },
  // aviano: becco affusolato, piume a cresta, guance piumate
  aviano: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      let d = ell(p, [0, -4, -1], [12.5, 13, 13]);
      d = smin(d, ell(q, [8, 4, 3], [5, 6, 6]), 3);
      d = smin(d, catena(p, [[[0, 2.6, 12.6], 3.1], [[0, 5, 15.6], 2.1], [[0, 7.2, 18.3], 1]], 1.8), 1);
      d = smin(d, catena(p, [[[0, 7.6, 12.8], 2], [[0, 9, 15.2], 1]], 1.2), .8);
      for (const x of [-2.4, 0, 2.4]) d = smin(d, cap(p, [x, -16, 3], [x * 1.4, -22, -5], 1.4), 1.5);
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      const beak = Math.min(catena(p, [[[0, 2.6, 12.6], 3.2], [[0, 5, 15.6], 2.2], [[0, 7.2, 18.3], 1.1]], 1.8), catena(p, [[[0, 7.6, 12.8], 2.1], [[0, 9, 15.2], 1.1]], 1.2));
      if (beak < .15 && p[2] > 11) return Math.abs(p[1] - (7.6 + (p[2] - 13) * .2)) < .3 ? 'm' : 'z';
      if (p[1] < -14 && Math.sin(p[0] * 2.6) > .6) return 'M';
      if (p[1] > -1 && p[2] > 2 && Math.sin(p[1] * 1.6 + Math.abs(Math.sin(ax * .8)) * 2) > .88) return 'M';      // squame di piume
      return null; } },
  // anfibio: testa larga e bassa, mascella che sporge ai lati e separa la testa dalla gola, occhi sporgenti, macchie
  anfibio: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      let d = ell(p, [0, -2, 0], [14.4, 9.6, 12.6]);
      d = smin(d, ell(q, [7.2, -8, 6.2], [4, 3.8, 4]), 1.8);                 // cupole degli occhi
      d = smin(d, ell(p, [0, 7.6, 3.4], [15.2, 4.2, 11]), 3);               // mascella larga
      d = smax(d, -ell(p, [0, 13.4, 8], [9, 2.2, 6]), 1.6);                  // piega sotto la mascella: stacca la gola
      d = smin(d, ell(p, [0, 15, -2.4], [10, 5, 5.8]), 3);                // gola larga, senza collo stretto
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (p[2] > 9 && Math.hypot(ax - 1.5, p[1] - 1) < .4) return 'n';
      if (p[2] > 1 && Math.abs(p[1] - (8 - .02 * ax * ax)) < .3 && ax < 13) return 'm';
      if (p[1] > 10.5 && p[2] > 2) return null;                             // gola liscia e più chiara: niente macchie
      if (Math.sin(p[0] * .9 + 1) * Math.sin(p[1] * .8) * Math.sin(p[2] * .7 + 2) > .42) return 'M';
      return null; } },
  // droide: testa a blocco arrotondato, fascia del visore con lenti, griglia della bocca, antenna
  droide: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      let d = sdBox(p, [0, -3.6, 0], [10.4, 12.4, 10.6], 3);
      d = smax(d, -sdBox(p, [0, -1, 13], [10, 2.5, 2.4], .6), .4);
      d = smin(d, ell(q, [13.4, -1, 0], [2, 3.6, 3.6]), .8);
      d = Math.min(d, cap(p, [7.5, -18, -1], [9, -24, -1], .45), sph(p, [9, -24.4, -1], 1));
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (sph(p, [9, -24.4, -1], 1.1) < .1) return 'z';
      if (p[2] > 9 && ax < 4.4 && p[1] > 7 && p[1] < 12.4 && ((p[1] - 7) % 1.1 + 1.1) % 1.1 < .42) return 'm';
      if (p[2] > 6 && (Math.abs(ax - 7.4) < .25 && p[1] > 3) || (p[2] > 2 && Math.abs(p[1] + 10.4) < .25)) return 'R';
      if (ax > 11.6 && ell([ax, p[1], p[2]], [13.4, -1, 0], [2.2, 3.8, 3.8]) < .2) return 'M';
      if (p[2] > 9 && Math.abs(p[1] + 1) < 2.6 && ax < 10.2) return 'N';
      return null; } },
  // robot: casco liscio con visiera sulla fronte, maschera facciale piatta, occhi a lente in orbite, dischi laterali, griglia
  robot: { sdf: P => p => { const q = [Math.abs(p[0]), p[1], p[2]];
      let d = ell(p, [0, -4.6, -1], [12, 13.8, 12.8]);                     // casco
      d = smin(d, sdBox(p, [0, 4, 6.4], [8.4, 9.6, 5.4], 3.2), 2.4);          // maschera facciale, raccordata al casco
      d = smin(d, cap(q, [0, -5.6, 11.6], [9.6, -4.8, 7.6], 1.1), .8);       // visiera sulla fronte
      d = smax(d, -sph(q, [5.4, -.6, 13.6], 3), .6);                         // orbite
      d = smin(d, cap(q, [11.6, -1, -1], [13, -1, -1], 3.4), .5);           // dischi laterali
      return d; },
    mat: (P, p, n) => { const ax = Math.abs(p[0]);
      if (ax > 11.4 && cap([ax, p[1], p[2]], [11.6, -1, -1], [13.2, -1, -1], 3.6) < .2) return len(ax - 13, p[1] + 1, 0) > 1.2 && len(ax - 13, p[1] + 1, 0) < 1.7 ? 'R' : 'M';
      if (cap([ax, p[1], p[2]], [0, -5.6, 11.6], [9.6, -4.8, 7.6], 1.3) < .25) return 'N';
      if (p[2] > 8 && ax < 4 && p[1] > 8.4 && p[1] < 12 && ((p[1] - 8.4) % 1.2 + 1.2) % 1.2 < .45) return 'm';
      if (p[2] > 6 && ax < .22 && p[1] > 2.4 && p[1] < 7.5) return 'R';
      if ([[3.2, 13.6], [8, 4.6]].some(([x, y]) => Math.hypot(ax - x, p[1] - y) < .5) && p[2] > 3) return 'z';   // rivetti
      return null; } },
};
const locale = P => { const S = P.sc ?? 1.22, DY = P.dy ?? 3.2; return p => [p[0] / S, (p[1] - DY) / S, p[2] / S]; };
function creaturaSDF(P) { const f = CREATURE[P.kind].sdf(P), loc = locale(P), S = P.sc ?? 1.22;
  const g = creaturaLoc(P, f); return p => g(loc(p)) * S; }
function creaturaLoc(P, f) {
  // collo: pieno sotto la testa, più stretto dove entra nel busto (così non buca gli abiti)
  const nk = P.neck || 7.8;
  return p => { let d = smin(f(p), smin(smax(cap(p, [0, 14, -2.2], [0, 30, -2.8], nk), (p[1] - 23) * .9, 2), cap(p, [0, 22, -2.6], [0, 34, -3.2], nk * .78), 3), 3); return smin(d, palpebre(P, p), .35); }; }
function headSDF(P) {
  P = Object.assign({}, HEAD_DEF, P);
  if (P.kind) return creaturaSDF(P);
  const EYE = eyeOf(P), mY = P.mouthY || 0, SPx = specie(P);
  return function (p) {
    const ax = Math.abs(p[0]), q = [ax, p[1], p[2]], pm = [p[0], p[1] - mY, p[2]], qm = [ax, p[1] - mY, p[2]];
    let d = ell(p, [0, -5.5, -1], [P.skW, 14.6, 15.6]);                       // cranio
    d = smin(d, ell(p, [0, 4.5, 2.6], [P.faceW, 12.4, 11.3]), 6);               // massa del viso
    d = smin(d, ell(q, [P.jawX, 12.6, .5], [P.jawR, 6.0, 7.6]), 9);              // mandibola
    d = smin(d, sph(p, [0, P.chinY, 8.4], P.chinR), 7.5);                        // mento
    d = smin(d, ell(q, [7.4, P.cheekY - Math.max(0, P.smile) * .7, 8.6 + Math.max(0, P.smile) * .4], [4 * P.cheekS, 2.8 * P.cheekS, 3.2 * P.cheekS]), 4.5);                  // zigomi
    d = smin(d, ell(q, [5.2 + Math.max(0, P.smile) * .5, 9.6 - Math.max(0, P.smile) * .4, 10.4 + Math.max(0, P.smile) * .5], [3.2, 3.4, 2.6]), 2.4);               // guance accanto al naso (piega naso-labiale)
    d = smin(d, cap(q, [2.2, -3.4, 11.6], [9.4, -3.6, 8.8], P.brow), 3);       // arcata sopracciliare
    d = smax(d, -sph(q, [EYE.x, EYE.y, 13.9], 3.7), 2.2);                      // orbite
    const dv = P.noseDev || 0, qa = [Math.abs(p[0] - dv * .4), p[1], p[2]];
    d = smin(d, cap(p, [0, -1.6 + (P.bridgeY || 0), 13.4], [dv * .6, P.noseY - .9, 18.4 + P.noseZ - (P.upturn || 0) * .6], P.noseW), 1.8); // dorso del naso
    d = smin(d, ell(p, [dv, P.noseY, 17.8 + P.noseZ], [P.tipR * (P.tipW ?? 1), P.tipR * .88, P.tipR * .92]), 1.6); // punta
    if (P.hump) d = smin(d, sph(p, [0, 3.2, 15.6 + P.noseZ * .6], 1.5 + .25 * P.hump), 1.2);     // gobba del naso            // punta
    d = smin(d, sph(qa, [P.alaX ?? 1.9, P.noseY + .9 - (P.upturn || 0) * .4, 15.3 + P.noseZ * .6], P.alaR ?? 1.25), .9);    // ali del naso
    d = smin(d, ell(pm, [0, 12.2, 12.4], [4.4 * P.lipW, 1.4 + P.lipU, 2.3]), 1.5);     // labbro sup.
    d = smin(d, ell(pm, [0, 14.3, 11.6], [3.9 * P.lipW, 1.6 + P.lipL, 2.4]), 1.5);     // labbro inf.
    d = smax(d, -Math.max(Math.abs(p[1] - mouthCurve(P, ax, p[0])) - .36, ax - 4.5 * P.lipW * (1 + Math.max(0, P.smile) * .12), 11 - p[2]), .55); // rima della bocca
    if (!P.noEars) d = smin(d, ell(q, [P.earX + (P.earOut || 0) * 1.1, 2.6 + (P.earY || 0), -1.4], [2.1 * (P.earS || 1) * (1 + (P.earOut || 0) * .15), 4.5 * (P.earS || 1), 3.1 * (P.earS || 1)]), 1.2);            // orecchie
    if (!P.noNeck) d = smin(d, cap(p, [0, 16, -2.2], [0, 34, -3.2], P.neck), 2.6);              // collo
    const ec = [EYE.x, EYE.y, EYE.z];
    const lidU = smax(sph(q, ec, EYE.r + .35), (p[1] - ec[1]) - (P.lidU + EYE.tilt * (ax - ec[0])), .45);
    const lidL = smax(sph(q, ec, EYE.r + .2), -((p[1] - ec[1]) - P.lidL), .45);
    if (P.dome) d = smin(d, ell(p, [0, -9 - P.dome * .5, -2], [P.skW - 1.2, 15 + P.dome, 14.8]), 4);       // cranio alto
    if (P.earTip) d = smin(d, cap(q, [P.earX + .3, -.5, -1.6], [P.earX + 2.8, -8.4, -3], .95), 1.2);      // orecchie a punta
    const sp = SPx;
    if (P.plates) d = Math.min(d, Math.max(d - .6, sp.plate(p)));
    if (P.cheekRidge) d = Math.min(d, Math.max(d - .5, sp.ridge(p)));
    d = Math.min(d, sp.tusk(p));
    return smin(d, Math.min(lidU, lidL), .35);
  };
}
const eyeSDFof = P => { const E = eyeOf(P), loc = P.kind ? locale(P) : (p => p), S = P.kind ? (P.sc ?? 1.22) : 1; return p => { const q = loc(p); return sph([Math.abs(q[0]), q[1], q[2]], [E.x, E.y, E.z], E.r) * S; }; };
const lipSDF = (p, mY = 0) => { p = [p[0], p[1] - mY, p[2]]; return Math.min(ell(p, [0, 12.5, 12.4], [4.5, 1.45, 2.5]), ell(p, [0, 14.4, 11.6], [4.05, 1.85, 2.6])); };

const UOMO = { fem: 0, skW: 14.4, faceW: 12.2, jawX: 5.2, jawR: 6.2, chinY: 17.4, chinR: 4.6, brow: 2.0, noseY: 7.5, noseZ: 0, noseW: 1.65, tipR: 2.2,
  lipU: 0, lipL: 0, earX: 14, neck: 7.4, lidU: -1.35, lidL: 1.5 };
const DONNA = { fem: 1, skW: 13.8, faceW: 11.4, jawX: 4.4, jawR: 5.4, chinY: 16.4, chinR: 4.0, brow: 1.6, noseY: 7.1, noseZ: -.7, noseW: 1.3, tipR: 1.9,
  lipU: .12, lipL: .3, earX: 12.6, neck: 6.3, lidU: -1.65, lidL: 1.55 };
const m = o => Object.assign({}, UOMO, o), f = o => Object.assign({}, DONNA, o);
// 6 teste maschili e 6 femminili: forme del viso, nasi, labbra, età
const TESTE = {
  m1: m({}),                                                                                                   // equilibrato
  m2: m({ earOut: 1, earS: 1.05, alaX: 2.0, alaR: 1.5, bridgeY: -.5, lipU: -.25, lipL: -.2, lipW: .8, browTh: .8, browArch: .3, eyeX: 5.3, eyeY: -.3, eyeR: 2.9, tilt: .06, mouthY: .8, faceW: 11.6, jawX: 4.8, jawR: 5.6, chinY: 18.4, chinR: 4.4, noseY: 8.1, noseZ: .6, tipR: 2.0, cheekY: 3.2, lidU: -1.2 }), // lungo e magro
  m3: m({ earS: 1.2, earY: .4, alaX: 3.0, alaR: 2.15, lipU: .3, lipL: .4, lipW: 1.2, browTh: 1.25, browArch: .1, eyeX: 6.1, eyeR: 2.7, lidU: -1.1, mouthY: -.2, skW: 15, faceW: 12.9, jawX: 6, jawR: 6.8, chinY: 17.2, chinR: 5, noseW: 1.95, tipR: 2.6, noseZ: -.4, neck: 8.4, brow: 2.4, earX: 14.5 }), // largo
  m4: m({ crook: .6, earS: 1.15, earY: .6, alaR: 1.95, browTilt: .3, lipW: .95, eyeX: 5.6, eyeR: 2.9, tilt: .16, age: 1, noseY: 8.1, tipR: 2.8, lidU: -1.05, lipU: -.15, lipL: -.1, cheekY: 4.2 }),                      // anziano
  m5: m({ earS: .85, earY: -.3, upturn: 1, alaX: 2.3, lipU: .25, lipL: .35, noseY: 6.6, browArch: 1.6, lipW: .95, eyeX: 5.4, eyeY: .5, eyeR: 3.25, mouthY: -.3, faceW: 12.4, jawX: 4.8, chinY: 16.9, chinR: 4.4, noseZ: -.6, tipR: 1.85, noseW: 1.5, brow: 1.7, lidU: -1.5 }), // giovane
  m6: m({ crook: -.5, earOut: .5, alaX: 2.05, alaR: 1.55, lipU: -.15, lipL: .1, browTilt: -.5, browTh: 1.1, lipW: .84, eyeX: 5.0, eyeR: 2.9, tilt: -.07, hump: 1, noseZ: .8, noseY: 7.9, cheekS: 1.2, cheekY: 3, faceW: 11.9, lidU: -1.1, brow: 2.3 }),        // naso aquilino, zigomi alti
  f1: f({}),                                                                                                   // equilibrata
  f2: f({ earS: .85, upturn: 1, alaX: 2.0, alaR: 1.55, browArch: 1.5, lipW: .8, eyeX: 5.7, eyeR: 3.15, tilt: -.06, jawX: 3.8, jawR: 5, chinR: 3.5, chinY: 16.6, cheekY: 3.0, cheekS: 1.15, faceW: 11.6 }),                // viso a cuore
  f3: f({ alaX: 2.3, alaR: 1.7, lipW: 1.08, eyeX: 5.9, eyeY: .5, eyeR: 3.1, mouthY: -.4, faceW: 12, jawX: 4.6, chinY: 16, chinR: 4.2, noseZ: -1, tipR: 1.8, lipU: .22, lipL: .4 }),             // tonda
  f4: f({ earS: 1.1, earY: .4, alaX: 2.2, lipU: -.1, lipL: 0, browTh: .8, browTilt: .2, tilt: .13, age: 1, lipU: .1, lipL: .3, lidU: -1.3, cheekY: 4, noseY: 7.5 }),                                     // matura
  f5: f({ earOut: .6, alaX: 1.9, alaR: 1.45, bridgeY: -.4, noseW: 1.15, lipW: .92, browArch: .7, eyeX: 5.3, eyeY: -.4, mouthY: .9, tilt: 0, chinY: 17.4, faceW: 11.1, noseY: 7.7, noseZ: -.2, tipR: 2.0, cheekY: 3.4 }),                          // lunga
  f6: f({ crook: .45, alaX: 2.75, alaR: 1.9, browTilt: -.45, browTh: 1.15, lipW: 1.18, eyeR: 2.85, lidU: -1.4, tilt: -.1, jawX: 4.9, jawR: 5.8, brow: 1.9, lipU: .25, lipL: .45, noseW: 1.45, faceW: 11.7 }),                   // decisa
};
// nasi: varietà discreta, si deve intuire (punta più fine o più piena, lunghezza, dorso, leggera deviazione)
// quasi umani: costruiti sulle teste umane, con tratti di specie
Object.assign(TESTE, {
  q1: f({ earTip: 1, earX: 12.8, eyeR: 3.1, tilt: -.12, browArch: 1.3, cheekY: 3.1, cheekS: 1.15, jawX: 4, chinR: 3.7, noseY: 7, tipR: 1.45 }),            // orecchie a punta
  q2: m({ earTip: 1, cheekRidge: 1, eyeX: 5.3, tilt: -.1, browTilt: -.4, faceW: 11.8, jawX: 4.8, noseY: 7.6, tipR: 1.6, lipW: .9 }),                       // creste sugli zigomi
  q3: m({ tusks: 1, skW: 15.6, faceW: 13.2, jawX: 6.6, jawR: 7.2, chinR: 5.2, brow: 3.1, eyeX: 6.2, eyeR: 2.6, lidU: -1.05, noseY: 7.2, tipR: 2.4, alaX: 3.1, noseZ: -.6, lipW: 1.25, lipL: .4, neck: 9, earX: 14.8 }), // massiccio con zanne
  q4: f({ dome: 2.4, eyeR: 3.5, irisC: .66, pupC: .9, lidU: -1.6, tilt: -.15, faceW: 10.8, jawX: 3.6, jawR: 4.8, chinR: 3.2, chinY: 16.8, noseY: 6.8, tipR: 1.1, noseW: 1, alaX: 1.7, alaR: 1.2, lipW: .75, brow: 1.2, browTh: .5, earS: .8 }), // esile, occhi grandi
  q5: m({ plates: 1, marks: 0, eyeX: 5.6, browTh: .6, noseY: 7.6, tipR: 1.7, lipW: 1 }),                                                                     // placche sulle tempie
  q6: f({ marks: 1, eyeX: 5.6, eyeR: 3.05, noseY: 7, tipR: 1.5, lipU: .2, lipL: .35 }),                                                                      // segni sulla pelle
});
// animali e robot
Object.assign(TESTE, {
  a1: { kind: 'felino', fem: 0, guance: .72, eyeX: 5.6, eyeY: -1, eyeR: 3, eyeZ: 9.8, tilt: -.16, lidU: -1.3, lidL: 1.4, slit: 1, irisC: .55, neck: 6.6, skW: 13.4, earX: 13 },
  a6: { kind: 'felino', fem: 0, guance: .66, muso: 1.15, orecchie: 1.2, eyeX: 5.4, eyeY: -1.2, eyeR: 2.8, eyeZ: 9.6, tilt: -.2, lidU: -1.2, lidL: 1.3, slit: 1, irisC: .55, neck: 6.2, skW: 13, earX: 13 },
  a7: { kind: 'canino', fem: 0, guance: .68, muso: .95, orecchie: .75, eyeX: 5.4, eyeY: -1.8, eyeR: 2.8, eyeZ: 9.8, tilt: 0, lidU: -1.2, lidL: 1.4, irisC: .6, pupC: .9, neck: 7.6, skW: 12.8, earX: 12.5 },
  a2: { kind: 'canino', fem: 0, eyeX: 5.2, eyeY: -2, eyeR: 2.7, eyeZ: 9.6, tilt: -.05, lidU: -1.3, lidL: 1.4, irisC: .6, pupC: .9, neck: 7.6, skW: 12.8, earX: 12.5 },
  a3: { kind: 'rettile', fem: 0, eyeX: 6.8, eyeY: -1.2, eyeR: 2.8, eyeZ: 8.2, tilt: -.1, lidU: -.9, lidL: 1.2, slit: 1, irisC: .5, neck: 7.2, skW: 12, earX: 12 },
  a4: { kind: 'aviano', fem: 0, eyeX: 6.3, eyeY: -1, eyeR: 3, eyeZ: 8.8, tilt: 0, lidU: -1.8, lidL: 1.7, irisC: .55, pupC: .88, neck: 6.2, skW: 12.5, earX: 12.5 },
  a5: { kind: 'anfibio', fem: 0, eyeX: 7.2, eyeY: -8.2, eyeR: 3.1, eyeZ: 9.2, tilt: 0, lidU: -1.4, lidL: 1.7, irisC: .45, pupC: .9, neck: 8.8, skW: 15, earX: 14 },
  r1: { kind: 'droide', fem: 0, eyeX: 5.2, eyeY: -1, eyeR: 2.1, eyeZ: 11.2, lidU: -5, lidL: 5, irisC: .2, pupC: .97, shiny: 1, neck: 4.6, skW: 13, earX: 13 },
  r2: { kind: 'robot', fem: 0, eyeX: 5.4, eyeY: -.6, eyeR: 2, eyeZ: 11.6, lidU: -5, lidL: 5, irisC: .25, pupC: .96, shiny: 1, neck: 5, skW: 12.2, earX: 12.4 },
});
const NASI = {
  m1: { noseY: 7.5, tipR: 1.85, tipW: 1 }, m2: { noseY: 8.1, tipR: 1.55, tipW: .9, noseW: 1.4 }, m3: { noseY: 7.3, tipR: 2.25, tipW: 1.08 },
  m4: { noseY: 7.9, tipR: 2.3, noseDev: .35 }, m5: { noseY: 6.6, tipR: 1.7, tipW: .95 }, m6: { noseY: 7.8, tipR: 1.55, tipW: .88, noseDev: -.3 },
  f1: { noseY: 7.1, tipR: 1.5, tipW: .95 }, f2: { noseY: 6.5, tipR: 1.4, tipW: .92 }, f3: { noseY: 6.8, tipR: 1.6, tipW: 1.05 },
  f4: { noseY: 7.5, tipR: 1.65, noseDev: .3 }, f5: { noseY: 7.7, tipR: 1.45, tipW: .88, noseW: 1.1 }, f6: { noseY: 7.2, tipR: 1.7, tipW: 1 },
};
for (const k of Object.keys(NASI)) Object.assign(TESTE[k], NASI[k]);
// ali del naso: strette nei nasi normali, larghe solo dove il naso è largo
const ALI = {m1: { alaX: 1.9, alaR: 1.25 }, m2: { alaX: 1.6, alaR: 1.05 }, m3: { alaX: 2.6, alaR: 1.7 }, m4: { alaX: 2.3, alaR: 1.5 }, m5: { alaX: 1.9, alaR: 1.2 }, m6: { alaX: 1.6, alaR: 1.05 }, f1: { alaX: 1.7, alaR: 1.1 }, f2: { alaX: 1.5, alaR: 1.0 }, f3: { alaX: 1.8, alaR: 1.15 }, f4: { alaX: 1.8, alaR: 1.15 }, f5: { alaX: 1.5, alaR: 1.0 }, f6: { alaX: 2.2, alaR: 1.4 }, q1: { alaX: 1.6, alaR: 1.05 }, q2: { alaX: 1.7, alaR: 1.1 }, q3: { alaX: 2.8, alaR: 1.8 }, q4: { alaX: 1.4, alaR: 0.95 }, q5: { alaX: 1.8, alaR: 1.2 }, q6: { alaX: 1.6, alaR: 1.05 } };
for (const k of Object.keys(ALI)) Object.assign(TESTE[k], ALI[k]);

// ---------- capelli ----------
// capelli adattati alla testa: spessore misurato dalla superficie vera del cranio (sottile ai lati, pieno sopra),
// asimmetrie (riga, volume, frangia obliqua, ciocche), bordo leggermente irregolare
const capo = P => headSDF(Object.assign({}, P, { noNeck: 1, noEars: 1, earTip: 0, plates: 0, cheekRidge: 0, tusks: 0, hump: 0 }));
const top = p => sstep(-5, -16, p[1]);                                   // 0 ai lati, 1 in cima
const bordo = (p, a) => a * Math.sin(p[0] * 2.3 + p[1] * .7) * Math.sin(p[2] * 1.9 - p[1] * .5);
function taglio(p, front, back, sideburn) {                              // attaccatura: fronte, nuca, basette
  const ax = Math.abs(p[0]), side = lerp(back, front, sstep(-1, 7, p[2])) + (sideburn && ax > 10.5 && p[2] > -2 && p[2] < 4.5 ? sideburn : 0);
  return p[1] - side; }
const HAIR = {
  // corti con riga a sinistra: più volume sul lato opposto, ciuffo spostato a destra
  corti: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      const th = .75 + 1.5 * top(p) + .6 * sstep(-3, 6, p[0]) * top(p) + bordo(p, .18);
      let d = hd(p) - th;
      d = smin(d, ell(p, [2.5, -13.6, 7.5], [6.5, 2.8, 4.5]) , 2.2);                  // ciuffo
      const front = -10.6 - .045 * ax * ax + (p[0] > 1 ? .5 : 0) + (p[0] < -5 ? -.5 : 0);
      return smax(d, taglio(p, front, 7.5, 4.6) * .8, 1); },
    tex: p => { const u = p[0] + 3.5, a = Math.atan2(p[2] + 2, u) * 5.2 + p[1] * .25; return .07 * Math.sin(a * 2.1) + .04 * Math.sin(p[0] * 1.9 + p[2] * .7); } }; },
  rasati: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]); return smax(hd(p) - (.4 + .2 * top(p)), taglio(p, -10.8 - .045 * ax * ax, 8, 3) * .8, .7); },
    tex: p => .05 * Math.sin(p[0] * 3.1 + p[1] * 2.7) + .04 * Math.sin(p[2] * 2.9 - p[1] * 1.7) }; },
  // ricci irregolari: volume pieno, sagoma mossa e non simmetrica
  ricci: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      const th = 1.5 + 1.6 * top(p) + .5 * sstep(-2, 8, -p[0]) * top(p) - .75 * Math.sin(p[0] * 1.3 + .7) * Math.sin(p[1] * 1.25 + 1.3) * Math.sin(p[2] * 1.2);
      return smax(hd(p) - th, taglio(p, -10.2 - .04 * ax * ax + (p[0] > 3 ? .4 : 0), 8, 3.4) * .8, 1.2); },
    tex: p => .2 * Math.sin(p[0] * 2.3 + Math.sin(p[1] * 2.1) * 2) * Math.sin(p[1] * 2.3 + p[2] * 1.4) }; },
  // tirati indietro aderenti, coda bassa
  coda: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      const d = smax(hd(p) - (.6 + .5 * top(p) + bordo(p, .1)), taglio(p, -11 - .035 * ax * ax, 9, 0) * .8, .9);
      return smin(d, cap(p, [.6, -1, -15.2], [1.4, 13, -14.2], 2.1), 2); },
    tex: p => .08 * Math.sin(p[0] * 2.4) + .03 * Math.sin(p[1] * 3) }; },
  // lunghi con riga a destra: a sinistra cadono davanti alla spalla, a destra sono raccolti dietro l'orecchio
  lunghi: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]), q = [ax, p[1], p[2]];
      let d = hd(p) - (.8 + .9 * top(p) + .5 * sstep(4, -4, p[0]) * top(p) + bordo(p, .15));
      const front = -10.4 + 1 * Math.max(0, 1 - Math.abs(p[0] - 2.4)) + sstep(3, 12.5, ax) * 6.5;
      d = smax(d, (p[1] - lerp(30, front, sstep(4, 10, p[2]))) * .8, 1.1);
      const L = p[0] < 0;
      let band = L ? smin(cap(q, [11.6, -6, 3.2], [13.2, 7, 2.2], 3), cap(q, [13.2, 7, 2.2], [15.6, 23, -.6], 3.2), 3)
                   : smin(cap(q, [12.4, -6, -1.6], [13.8, 6, -3.4], 2.6), cap(q, [13.8, 6, -3.4], [15.8, 21, -5], 3), 3);
      d = smin(d, band, 2.4);
      d = smin(d, cap(q, [13, -5, -2.4], [15.4, 20, -5], 3.4), 3);
      d = smin(d, ell(p, [0, 8, -7.8], [15.4, 20, 7.6]), 5);
      d = smax(d, -Math.max(ax - 9.4, 13 - p[1], -1.5 - p[2]), 1);                       // davanti al collo: libero
      return smax(d, p[1] - (24 + (L ? 1.2 : -.8) + 1.4 * Math.sin(ax * 1.15 + 1)), 1.4); },
    tex: p => .07 * Math.sin(p[0] * 1.5 + Math.sin(p[1] * .3) * 1.4) + .04 * Math.sin(p[0] * 3.1 + p[1] * .25) }; },
  // caschetto asimmetrico: frangia obliqua, più lungo da un lato
  caschetto: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      let d = smin(hd(p) - (1.1 + 1 * top(p) + bordo(p, .12)), ell(p, [0, -3.6, -1.6], [P.skW + 1.4, 18.2, 16.4]), 3.5);
      // apertura del viso sotto una frangia obliqua (più bassa a destra)
      d = smax(d, -Math.max(ell(p, [.8, 5, 12], [11.2, 14.6, 15]), (-6.4 + .26 * p[0]) - p[1]), 1.2);
      return smax(d, p[1] - (14.4 + .14 * p[0] + .7 * Math.sin(ax * 1.4)), 1.2); },
    tex: p => .07 * Math.sin(p[0] * 1.8 + p[1] * .15) + .04 * Math.sin(p[0] * 3.6) }; },
  // raccolti aderenti con chignon spostato e una ciocca libera sulla tempia
  raccolti: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      const front = -10.6 + .8 * Math.max(0, 1 - Math.abs(p[0] + 2)) + sstep(4, 12, ax) * 4;
      let d = smax(hd(p) - (.7 + .5 * top(p) + bordo(p, .1)), (p[1] - lerp(5, front, sstep(-1, 8, p[2]))) * .8, .9);
      d = smin(d, sph(p, [1.8, -11, -14], 4.5), 2.2);
      return Math.min(d, cap(p, [-11.4, -6.5, 5.6], [-12.4, 9, 3.6], .6)); },              // ciocca libera
    tex: p => .07 * Math.sin(Math.atan2(p[1] + 11, p[2] + 14) * 9) * (p[2] < -10 ? 1 : 0) + .06 * Math.sin(p[0] * 1.6 + p[2] * .4) }; },
  // corti femminili: ciuffo laterale che scende sulla fronte, nuca corta
  cortif: P => { const hd = capo(P); return {
    sdf: p => { const ax = Math.abs(p[0]);
      let d = hd(p) - (.9 + 1.1 * top(p) + .4 * sstep(-2, 6, -p[0]) * top(p) + bordo(p, .14));
      d = smin(d, ell(p, [-2.8, -10.6, 10.6], [7.6, 3.2, 3.2]), 2.2);
      const front = (p[0] < 2 ? -8.4 + .25 * p[0] : -10.6) - .03 * ax * ax;
      return smax(d, taglio(p, front, 10, 7) * .8, 1.1); },
    tex: p => .07 * Math.sin((p[0] + 6) * 1.3 + p[1] * .6) + .04 * Math.sin(p[0] * 3.1 + p[2]) }; },
};

// ---------- barbe (strato con la tavolozza dei capelli; 'corta' diventa ombra di barba sulla pelle) ----------
function beardSDF(P, region, th, bump) { const hd = headSDF(P);
  return p => { let d = hd(p) - th - (bump ? .25 * Math.sin(p[0] * 2.2) * Math.sin(p[1] * 2.4) : 0);
    d = smax(d, -ell(p, [0, 13.3 + (P.mouthY || 0), 12.2], [4.9 * (P.lipW || 1), 2.3, 4]), .8);                  // labbra libere
    return smax(d, region(p), .6); }; }
const BEARD = {
  piena: P => ({ sdf: beardSDF(P, p => { const ax = Math.abs(p[0]); return Math.max(-p[2] - .5, -(p[1] - (ax > 11.6 ? 3.5 : lerp(10.6, 4.5, sstep(4.5, 11.6, ax)))), p[1] - (P.chinY + 3.6 - .03 * ax * ax)); }, .7, 1),
    tex: p => .09 * Math.sin(p[0] * 2.6 + p[1] * 1.3) }),
  corta: P => ({ sdf: beardSDF(P, p => { const ax = Math.abs(p[0]); return Math.max(-p[2] - 1, -(p[1] - (ax > 10.5 ? 2 : 7 + Math.max(0, 7 - ax) * .55)), p[1] - (P.chinY + 4.6)); }, .35, 0), tex: () => 0, ombra: 1 }),
  baffi: P => ({ sdf: beardSDF(P, p => Math.max(Math.abs(p[1] - 11.2 - (P.mouthY || 0)) - .9, Math.abs(p[0]) - 4.6, 9 - p[2]), .8, 0), tex: p => .06 * Math.sin(p[0] * 3) }),
  pizzetto: P => ({ sdf: (() => { const a = beardSDF(P, p => Math.max(Math.abs(p[1] - 11.2 - (P.mouthY || 0)) - .9, Math.abs(p[0]) - 4.6, 9 - p[2]), .8, 0),
      b = beardSDF(P, p => Math.max(14.6 - p[1], Math.abs(p[0]) - 3.4, 6 - p[2]), .95, 1); return p => Math.min(a(p), b(p)); })(), tex: p => .08 * Math.sin(p[0] * 2.6 + p[1]) }),
};

// ---------- abiti ----------
function torsoSDF(p) {
  const ax = Math.abs(p[0]), q = [ax, p[1], p[2]];
  let d = ell(p, [0, 44, 0], [18.5, 13, 9.5]);                    // petto
  d = smin(d, ell(p, [0, 42, -6], [20, 12, 8]), 5);                // dorso
  d = smin(d, cap(q, [4, 27.5, -4], [19, 34, -4], 5.2), 5);        // trapezio
  d = smin(d, ell(q, [19.5, 39, -3.5], [7.5, 7, 7.5]), 4);         // deltoide
  d = smin(d, cap(q, [22, 40, -3.5], [25, 75, -3.5], 6.8), 4);     // braccio
  return d;
}
// busto di pelle sotto gli abiti: clavicole e incavo alla base del collo, visibili nelle scollature
function bodySDF(p) {
  const q = [Math.abs(p[0]), p[1], p[2]];
  let d = torsoSDF(p);
  d = smin(d, cap(q, [1.8, 31.2, 5.2], [11, 30.2, 2.2], .75), 1.1);
  return smax(d, -sph(p, [0, 30.6, 7.4], 1.3), 1);
}
// ---------- abiti (frontali): ogni abito è un volume sopra il busto + dettagli per materiale ----------
// dettagli: null = stoffa principale, 'S' = seconda stoffa, 'T' = terza (cravatta, cinghie, sciarpa),
// 'g' = metallo, 'x' = cucitura/bordo scuro, 'q' 'r' = mostrine/gemme
const cloth = (p, t = .7) => bodySDF(p) - t;
const rnk = p => len(p[0], 0, p[2] + 2.9);
const segD = (x, y, x0, y0, x1, y1) => { const dx = x1 - x0, dy = y1 - y0; let t = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy); t = Math.max(0, Math.min(1, t)); return Math.hypot(x - x0 - dx * t, y - y0 - dy * t); };
const front = p => p[2] > 0;
function mandarin(P, h = 2.8, yc = 28.6) { const nr = P.neck + 1.7; return p => smax(rnk(p) - nr, Math.abs(p[1] - (yc + .14 * (p[2] + 2.9))) - h, .7); }
const epaulet = p => cap([Math.abs(p[0]), p[1], p[2]], [12.5, 30.4, -3.6], [21.5, 34.6, -3.6], 1.5) - .2;
const OUTFIT = {
  // uniforme da ufficiale: colletto alto, abbottonatura laterale, spalline, mostrina
  uniforme: P => { const col = mandarin(P), nr = P.neck + 1.7;
    return { sdf: p => Math.min(smin(cloth(p), col(p), 2.2), epaulet(p)), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), top = 28.6 + .14 * (p[2] + 2.9) - 2.8;
        if (rnk(p) < nr + 1.2 && Math.abs(p[1] - top) < .65) return 'g';
        if (epaulet(p) < .05) return 'S';
        if (Math.abs(p[0] - 4.2) < .42 && p[1] > 31.5 && front(p)) return 'x';
        if (Math.abs(p[0] - 6) < .65 && p[1] > 34 && ((p[1] - 35) % 5 + 5) % 5 < 1.15 && front(p)) return 'g';
        if (p[0] < -6 && p[0] > -12.6 && p[1] > 37.5 && p[1] < 39.8 && front(p)) return (Math.floor((-p[0] - 6) / 2.2) % 2) ? 'r' : 'q';
        return null; } }; },
  // giacca militare a revers, camicia e cravatta
  revers: P => { const sc = p => smax(rnk(p) - (P.neck + .9), Math.abs(p[1] - 29.4) - 1.6, .5);
    return { sdf: p => Math.min(smin(cloth(p), sc(p), 1.5), epaulet(p)), tex: p => .03 * Math.sin(p[0] * 1.3),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (epaulet(p) < .05) return 'g';
        if (y < 31 && rnk(p) < P.neck + 1.6) return 'S';
        if (front(p) && y > 29 && y < 41.5) { const ve = 1.3 + (y - 29) * .42;
          if (ax < ve) { if (ax < (y < 31.2 ? 1.3 : .8 + (y - 31) * .07)) return 'T'; return 'S'; }
          if (ax - ve < .5) return 'x';
          if (Math.abs(ax - ve - 3.2 + (y - 29) * .12) < .35 && y < 36) return 'x'; }
        if (front(p) && ax < .35 && y >= 41.5) return 'x';
        if (front(p) && Math.abs(ax - 2) < .6 && (Math.abs(y - 43.5) < .6 || Math.abs(y - 47) < .6)) return 'g';
        if (p[0] < -7 && p[0] > -12.4 && y > 38 && y < 39.8 && front(p)) return (Math.floor((-p[0] - 7) / 1.8) % 3) === 1 ? 'r' : 'q';
        return null; } }; },
  // uniforme da parata: colletto alto bordato, fascia diagonale, cordone d'oro, spalline
  parata: P => { const col = mandarin(P, 3.1, 28.3), nr = P.neck + 1.7;
    return { sdf: p => Math.min(smin(cloth(p), col(p), 2.2), epaulet(p) - .3), tex: () => 0,
      detail: p => { const x = p[0], y = p[1];
        if (rnk(p) < nr + 1.2 && Math.abs(p[1] - (28.3 + .14 * (p[2] + 2.9) - 3.1)) < .7) return 'g';
        if (epaulet(p) < .4) return 'g';
        if (front(p) && (segD(x, y, -15, 33.5, -6, 40) < .45 || segD(x, y, -6, 40, -14, 43.5) < .45)) return 'g';
        if (front(p)) { const dd = segD(x, y, 14, 31, -12, 50); if (dd < 2) return dd > 1.55 ? 'g' : 'S'; }
        if (front(p) && Math.abs(x) < .35 && y > 31) return 'x';
        if (front(p) && Math.abs(x + 3.5) < .6 && ((y - 34) % 4.5 + 4.5) % 4.5 < 1.1 && y > 33) return 'g';
        return null; } }; },
  // tuta di volo: anello al collo, zip, cinghie, toppa sulla spalla
  tuta: P => { const ring = p => len(rnk(p) - (P.neck + 2.3), p[1] - 29.2) - 1.6;
    return { sdf: p => smin(cloth(p, .9), ring(p), 1), tex: p => .035 * Math.sin(p[0] * .9 + p[1] * .5) + .03 * Math.sin(p[1] * 1.7),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (ring(p) < .15) return 'S';
        if (front(p) && Math.abs(p[0] - 1.5) < .38 && y > 30.5) return 'g';
        if (front(p) && Math.abs(ax - 7.5) < 1.1 && y > 31.5) return Math.abs(y - 41.5) < 1 ? 'g' : 'T';
        if (front(p) && Math.abs(y - 41.5) < .85 && ax < 13) return 'T';
        if (p[0] < -15 && p[0] > -21 && y > 35.5 && y < 40.5) return y < 37.2 ? 'q' : y < 38.8 ? 'r' : 'q';
        if (p[0] > 9 && p[0] < 13 && y > 35 && y < 37.5 && front(p)) return 'S';
        return null; } }; },
  // maglia a collo alto a coste, toppe sulle spalle
  maglia: P => { const tn = p => smax(rnk(p) - (P.neck + 1.4), Math.max(23 - p[1], p[1] - 31), .6), roll = p => len(rnk(p) - (P.neck + 1.5), p[1] - 23.6) - 1.1;
    return { crisp: 1, sdf: p => Math.min(smin(cloth(p), tn(p), 1.2), roll(p)), tex: p => (p[1] < 31 ? .12 * Math.sin(p[1] * 2.9) : .1 * Math.sign(Math.sin(p[0] * 2.2))),
      detail: p => { if (p[1] < 31 && rnk(p) > P.neck + .8) return 'S'; if (epaulet(p) < 1.6 && Math.abs(p[0]) > 13) return 'S'; return null; } }; },
  // tunica a portafoglio con bordo e fascia in vita
  tunica: P => { const band = p => smax(rnk(p) - (P.neck + 1.3), Math.abs(p[1] - 29.2) - 1.7, .5);
    // fascia incrociata: dal collo a sinistra scende verso destra sul petto
    const wrap = p => Math.max(segD(p[0], p[1], -5.2, 29.6, 7.5, 44) - 1.25, cloth(p, 1.15));
    return { sdf: p => Math.min(smin(cloth(p), band(p), 1.6), wrap(p)), tex: p => .05 * Math.sin(p[0] * 1.1 + Math.sin(p[1] * .4)),
      detail: p => { const x = p[0], y = p[1];
        if (front(p) && Math.abs(y - 45.8) < 1.1) return 'T';
        if (band(p) < .15 && y < 31) return 'S';
        if (wrap(p) < .15) return segD(x, y, -5.2, 29.6, 7.5, 44) > .95 ? 'x' : 'S';
        return null; } }; },
  // abito femminile: scollo tondo con bordo, maniche a sbuffo, collana con pendente
  abito: P => { const scoop = p => ell(p, [0, 28.2, 8], [8.2, 8.6, 14]);
    const chain = p => Math.max(Math.abs(p[1] - (30.8 + .05 * p[0] * p[0])) - .32, Math.abs(p[0]) - 5.6, torsoSDF(p) - .35);
    const gem = p => Math.max(len(p[0], p[1] - 33.6) - .95, torsoSDF(p) - .5);
    const puff = p => sph([Math.abs(p[0]), p[1], p[2]], [18.5, 33.5, -3.2], 5.6);
    return { sdf: p => Math.min(smin(smax(cloth(p, .6), -scoop(p), .6), puff(p), 2.5), chain(p), gem(p)), tex: p => .05 * Math.sin(p[0] * 1.6 + p[1] * .3),
      detail: p => { if (gem(p) < .1) return 'q'; if (chain(p) < .1) return 'g';
        if (scoop(p) > -1.8 && scoop(p) < 1.8 && p[1] < 38.5) return 'S';
        if (puff(p) < .3 && torsoSDF(p) > .9) return null;
        if (front(p) && Math.abs(p[1] - 44.5) < .5) return 'S';
        return null; } }; },
  // armatura: gorgiera a lamine, spallacci, piastra pettorale con costola e rivetti
  armatura: P => { const gor = p => smax(rnk(p) - (P.neck + 2.3), Math.abs(p[1] - 28.6) - 2.6, .6);
    const paul = p => ell([Math.abs(p[0]), p[1], p[2]], [18.6, 34.8, -3.4], [8.6, 6.4, 8.6]);
    return { shiny: 1, crisp: 1, sdf: p => Math.min(smin(cloth(p, 1.1), gor(p), 1.4), paul(p)), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (gor(p) < .1 && (Math.abs(y - 27.6) < .3 || Math.abs(y - 29.6) < .3)) return 'x';
        if (paul(p) < .1) { if (Math.abs(y - 35.6) < .32 || Math.abs(y - 38) < .32) return 'x'; if (Math.abs(ax - 18.6) < .5 && Math.abs(y - 31.4) < .6) return 'g'; return null; }
        if (front(p) && ax < .3 && y > 32) return 'x';
        if (front(p) && Math.abs(y - (32.4 + .02 * ax * ax)) < .3 && ax < 11) return 'x';
        if (front(p) && Math.abs(ax - 9) < .55 && Math.abs(y - 36) < .55) return 'g';
        if (front(p) && len(p[0] + 5, p[1] - 39.5) < 1.6) return 'q';
        return null; } }; },
  // abito di corte: colletto alto svasato ricamato, mantello sulle spalle, fermaglio
  corte: P => { const R = y => P.neck + 1.4 + Math.max(0, 30 - y) * .42;
    const flare = p => smax(smax(Math.abs(rnk(p) - R(p[1])) - .5, Math.max(21.2 - p[1], p[1] - 30.5), .3), p[2] - 2.2, .4);
    const mantle = p => smax(smax(torsoSDF(p) - 1.7, p[1] - 41 - .04 * p[0] * p[0], .8), 8.5 - Math.abs(p[0]) - Math.max(0, 6 - p[2]) * 9, .8);
    return { sdf: p => Math.min(smin(cloth(p), flare(p), 1.2), mantle(p)), tex: p => .04 * Math.sin(p[0] * .9),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (len(p[0] + 9.6, p[1] - 32.6) < 1.3 && mantle(p) < .3) return 'g';
        if (mantle(p) < .1) return 'S';
        if (flare(p) < .1) return ((Math.floor(y * 1.3) + Math.floor(Math.atan2(p[0], p[2] + 2.9) * 6)) % 2) ? 'g' : null;
        if (front(p) && ax < 2.3 && y > 30) return ((Math.floor(y * 1.1) + (ax < 1 ? 1 : 0)) % 2) ? 'g' : 'S';
        return null; } }; },
  // giacca civile a revers con camicia aperta e sciarpa
  giacca: P => { const scarf = p => len(rnk(p) - (P.neck + 1.3), p[1] - 29.6) - 1.35;
    const tail = p => Math.max(segD(p[0], p[1], 2.4, 30, 3.6, 40) - 1.2, torsoSDF(p) - 1.3);
    return { sdf: p => Math.min(cloth(p), scarf(p), tail(p)), tex: p => .03 * Math.sin(p[0] * 1.4 + p[1] * .3),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (scarf(p) < .15 || tail(p) < .15) return 'T';
        if (front(p) && y > 29 && y < 42) { const ve = 1.6 + (y - 29) * .48;
          if (ax < ve) return 'S';
          if (ax - ve < .45) return 'x';
          if (Math.abs(ax - ve - 3.8 + (y - 29) * .1) < .35 && y < 37) return 'x'; }
        if (front(p) && Math.abs(p[0] + 1) < .3 && y >= 42) return 'x';
        if (front(p) && Math.abs(p[0] - 1.6) < .55 && Math.abs(y - 44) < .55) return 'g';
        if (front(p) && p[0] < -8 && p[0] > -12 && Math.abs(y - 43) < .3) return 'x';
        return null; } }; },
  // giacca da campo: colletto morbido, tasche al petto con patta, spalline di stoffa
  campo: P => { const col = mandarin(P, 1.9, 29.4);
    return { sdf: p => Math.min(smin(cloth(p, .8), col(p), 2), epaulet(p) - .1), tex: p => .03 * Math.sin(p[0] * 1.2 + p[1] * .7),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (epaulet(p) < .1) return Math.abs(Math.abs(p[0]) - 13.2) < .4 ? 'g' : 'S';
        if (front(p) && ax > 4.6 && ax < 10.6 && y > 34.4 && y < 41.4) {
          if (y < 36.2) return Math.abs(ax - 7.6) < .55 && Math.abs(y - 35.6) < .55 ? 'g' : (y > 35.9 ? 'x' : 'S');
          if (ax < 4.95 || ax > 10.25 || y > 41.05) return 'x'; return null; }
        if (front(p) && Math.abs(p[0] - .8) < .35 && y > 31) return 'x';
        if (front(p) && Math.abs(p[0] - 2) < .5 && y > 32 && ((y - 33) % 4.5 + 4.5) % 4.5 < .9) return 'g';
        return null; } }; },
  // uniforme navale a doppio petto, colletto chiaro
  navale: P => { const col = mandarin(P, 2.6, 28.8), nr = P.neck + 1.7;
    return { sdf: p => smin(cloth(p), col(p), 2.2), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (rnk(p) < nr + 1 && y < 31.8) return Math.abs(y - (28.8 + .14 * (p[2] + 2.9) - 2.6)) < .55 ? 'g' : 'S';
        if (front(p) && Math.abs(ax - 4.8) < .6 && y > 33 && ((y - 33.5) % 3.6 + 3.6) % 3.6 < 1.1) return 'g';
        if (front(p) && Math.abs(p[0] + 7.4) < .35 && y > 32) return 'x';
        if (front(p) && p[0] > 7 && p[0] < 12.5 && Math.abs(y - 37.5) < 1) return (Math.floor((p[0] - 7) / 1.4) % 2) ? 'q' : 'r';
        return null; } }; },
  // giubbotto da pilota con collo di montone
  bomber: P => { const fur = p => len(rnk(p) - (P.neck + 2.6), (p[1] - 30.2) * .8) - 2.2;
    return { crisp: 1, sdf: p => smin(cloth(p, 1), fur(p), 1.5), tex: p => .02 * Math.sin(p[1] * 1.4),
      detail: p => { const y = p[1];
        if (fur(p) < .2) return 'S';
        if (front(p) && Math.abs(p[0] - .6) < .4 && y > 31) return 'g';
        if (front(p) && p[0] < -9 && p[0] > -14 && y > 36 && y < 40) return ((Math.floor(p[0]) + Math.floor(y)) % 2) ? 'q' : 'r';
        if (front(p) && Math.abs(Math.abs(p[0]) - 12.5) < .3 && y > 34) return 'x';
        return null; } }; },
  // camicia con colletto aperto
  camicia: P => { const vcut = p => Math.max(Math.abs(p[0]) - (p[1] - 28.4) * .3, p[1] - 33.5, -p[2] - 1) * .7;
    const collar = p => Math.max(len(rnk(p) - (P.neck + 1), (p[1] - 29) * 1.3) - 1.3, -vcut(p) - 1.8);
    return { sdf: p => smax(smin(cloth(p, .5), collar(p), 1), -vcut(p), .4), tex: p => .04 * Math.sin(p[0] * 1.5 + p[1] * .8),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (collar(p) < .25 && y < 31.5) return 'S';
        if (front(p) && Math.abs(p[0] + .3) < .3 && y > 33.5) return 'x';
        if (front(p) && Math.abs(p[0] - .8) < .45 && y > 35 && ((y - 35.5) % 4 + 4) % 4 < .8) return 'g';
        if (front(p) && p[0] > 5 && p[0] < 10 && Math.abs(y - 37) < .3) return 'x';
        return null; } }; },
  // cappotto con bavero alzato e revers larghi
  cappotto: P => { const R = y => P.neck + 2.4 + Math.max(0, 30 - y) * .28;
    const coll = p => smax(smax(Math.abs(rnk(p) - R(p[1])) - .9, Math.max(23.5 - p[1], p[1] - 31), .3), p[2] - 4.5, .5);
    return { sdf: p => Math.min(smin(cloth(p, 1.1), coll(p), 1.5)), tex: p => .03 * Math.sin(p[0] * .8),
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (front(p) && y > 29 && y < 43) { const ve = 1.4 + (y - 29) * .55;
          if (ax < ve) return 'T';
          if (ax - ve < .45) return 'x';
          if (ax - ve < 4.2 - (y - 29) * .22 && y < 38) return 'S'; }
        if (front(p) && Math.abs(ax - 5.5) < .6 && (Math.abs(y - 44) < .6 || Math.abs(y - 47.2) < .6)) return 'g';
        return null; } }; },
  // veste con cappuccio abbassato e lacci
  veste: P => { const hood = p => smin(ell(p, [0, 29.5, -8.5], [11.5, 5, 6]), len(rnk(p) - (P.neck + 2.8), (p[1] - 30.5) * .9) - 2.1, 2);
    const lap = p => Math.max(segD(p[0], p[1], -3.2, 31.2, 6.5, 47.5) - 1.05, cloth(p, 1.15));
    return { sdf: p => Math.min(smin(cloth(p, .9), hood(p), 2), lap(p)), tex: p => .06 * Math.sin(p[0] * .9 + Math.sin(p[1] * .5)),
      detail: p => { const y = p[1];
        if (hood(p) < .2 && y < 33) return 'S';
        if (lap(p) < .15) return segD(p[0], y, -3.2, 31.2, 6.5, 47.5) > .8 ? 'x' : 'S';
        if (front(p) && Math.abs(y - 46.4) < .9) return 'T';
        return null; } }; },
  // tuta da lavoro: colletto, zip, tasca con penna, targhetta
  lavoro: P => { const col = mandarin(P, 1.6, 29.6);
    return { sdf: p => smin(cloth(p, .8), col(p), 1.8), tex: p => .04 * Math.sin(p[1] * 1.3 + p[0] * .4),
      detail: p => { const y = p[1];
        if (front(p) && Math.abs(p[0]) < .4 && y > 30) return 'g';
        if (front(p) && p[0] > 4 && p[0] < 9.5 && y > 35 && y < 41) { if (p[0] < 4.35 || p[0] > 9.15 || y > 40.65 || Math.abs(y - 35.3) < .3) return 'x'; if (Math.abs(p[0] - 5.4) < .35 && y < 36.5) return 'T'; return null; }
        if (front(p) && p[0] < -4.5 && p[0] > -10 && y > 35.5 && y < 37.3) return 'S';
        if (Math.abs(Math.abs(p[0]) - 14) < .3 && y > 32 && !front(p) === false) return 'x';
        return null; } }; },
  // abito da sera accollato, sprone ricamato e girocollo
  sera: P => { const col = mandarin(P, 1.3, 27.6);
    return { crisp: 1, sdf: p => smin(cloth(p, .55), col(p), 1.2), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (rnk(p) < P.neck + 1.6 && y < 29.2) return Math.abs(y - 26.6) < .5 ? 'g' : 'S';
        if (front(p) && y < 36 + .03 * ax * ax && ax < 11) { if (Math.abs(y - (36 + .03 * ax * ax)) < .45) return 'g'; return ((Math.floor(p[0] * 1.2) + Math.floor(y * 1.2)) % 2) ? 'S' : null; }
        if (front(p) && Math.abs(y - 45) < .45) return 'S';
        return null; } }; },
  // colletto altissimo e rigido fino alla mandibola, filetto d'oro, mostrine sul colletto, ganci
  alto: P => { const nr = P.neck + 1.9, col = p => smax(rnk(p) - nr, Math.max(21.8 - p[1] - .25 * Math.max(0, -p[2]), p[1] - 31), .5);
    return { sdf: p => Math.min(smin(cloth(p), col(p), 1.6), epaulet(p)), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (col(p) < .15 && y < 31) { if (y < 22.9 + .25 * Math.max(0, -p[2])) return 'g';
          if (front(p) && ax > 2.6 && ax < 6 && y > 24.5 && y < 27.5) return ax < 4.3 ? 'q' : 'r';
          if (front(p) && ax < .35) return 'x'; return 'S'; }
        if (epaulet(p) < .1) return 'g';
        if (front(p) && ax < .35 && y > 31) return 'x';
        if (front(p) && Math.abs(ax - 1.6) < .5 && y > 32 && ((y - 33) % 3.2 + 3.2) % 3.2 < .8) return 'g';
        return null; } }; },
  // colletto da comando: alto e aperto a V in avanti, con ali rigide e mantellina sulle spalle
  comando: P => { const R = y => P.neck + 1.8 + Math.max(0, 30 - y) * .22;
    const col = p => smax(smax(Math.abs(rnk(p) - R(p[1])) - .55, Math.max(22.5 - p[1], p[1] - 31), .3), -(Math.abs(p[0]) - (31 - p[1]) * .35) * (p[2] > 0 ? 1 : -1) - (p[2] > 0 ? 0 : 20), .3);
    return { sdf: p => Math.min(smin(cloth(p), col(p), 1), epaulet(p) - .25), tex: () => 0,
      detail: p => { const ax = Math.abs(p[0]), y = p[1];
        if (col(p) < .15) return y < 23.6 ? 'g' : 'S';
        if (epaulet(p) < .2) return Math.abs(ax - 21) < .7 ? 'g' : 'S';
        if (front(p) && ax < 5.2 && y > 33 && y < 45 && ((y - 33.5) % 3.6 + 3.6) % 3.6 < .8) return 'g';
        if (front(p) && ax < .3 && y > 31) return 'x';
        if (front(p) && p[0] < -7 && p[0] > -12 && y > 38.5 && y < 40.3) return (Math.floor(-p[0] / 1.5) % 2) ? 'q' : 'r';
        return null; } }; },
  // divisa a chiusura diagonale con colletto alto asimmetrico e bottoni lungo la diagonale
  diagonale: P => { const nr = P.neck + 1.7, col = p => smax(rnk(p) - nr, Math.max(23.6 - p[1] + (p[0] > 0 ? 1.8 : 0), p[1] - 31), .5);
    return { sdf: p => Math.min(smin(cloth(p), col(p), 1.6), epaulet(p)), tex: () => 0,
      detail: p => { const x = p[0], y = p[1];
        if (col(p) < .15 && y < 31) return Math.abs(y - (23.6 - (x > 0 ? -1.8 : 0)) - .5) < .6 ? 'g' : 'S';
        if (epaulet(p) < .1) return 'S';
        if (front(p)) { const dd = segD(x, y, -3.5, 30.5, 9.5, 47); if (dd < .4) return 'x';
          for (let k = 0; k < 5; k++) { const t = .12 + k * .2; if (len(x - (-3.5 + 13 * t) - .9, y - (30.5 + 16.5 * t)) < .65) return 'g'; } }
        if (front(p) && p[0] < -7 && p[0] > -12 && y > 37 && y < 38.8) return 'q';
        return null; } }; },
};

// ---------- accessori (strato sopra i capelli): 0-5 materiale scuro, a-f lente o luce, g metallo, q spia ----------
const ACCESSORI = {
  auricolare: P => { const ex = P.earX + .7, e = eyeOf(P);
    const cup = p => sph(p, [-ex, 2.6, -1.2], 1.7), boom = p => cap(p, [-ex + .6, 4, .5], [-4.6, 12.8 + (P.mouthY || 0), 9], .32);
    return { sdf: p => Math.min(cup(p), boom(p)), tex: () => 0, detail: p => (len(p[0] + ex + 1.4, p[1] - 2.6, p[2] + 1) < .9 ? 'q' : boom(p) < .1 && p[0] > -6 ? 'g' : null) }; },
  visore: P => { const e = eyeOf(P), hd = headSDF(P);
    const band = p => smax(hd(p) - 1.3, Math.max(Math.abs(p[1] - e.y) - 1.9, Math.abs(p[0]) - 14.6, 2 - p[2]), .5);
    return { sdf: band, tex: () => 0, detail: p => (p[2] > 7 && Math.abs(p[0]) < 10.5 ? (Math.abs(p[1] - e.y + 1) < .4 ? 'g' : 'S') : null) }; },
  impianto: P => { const hd = headSDF(P);
    const plate = p => smax(hd(p) - .45, len(p[0] + 10.2, p[1] + 1.6) - 2.1, .3);
    return { sdf: plate, tex: () => 0, detail: p => (len(p[0] + 10.4, p[1] + 1.8) < .7 ? 'q' : len(p[0] + 10.2, p[1] + 1.6) > 1.5 ? 'g' : null) }; },
  cicatrice: P => { const hd = headSDF(P), e = eyeOf(P);
    const sc = p => smax(hd(p) - .12, segD(p[0], p[1], e.x + .4, -5.2, e.x + 2.6, 6.8) - .38, .2);
    return { sdf: sc, tex: () => 0, detail: () => null, scar: 1 }; },
};

// ---------- rendering ----------
const LIGHT = (() => { const a = [-.68, -.44, .6], n = len(...a); return a.map(v => v / n); })();
const rotY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; };

function bake(P, yaw, hairFn, outfitFn, opt = {}) {
  const Pv = P.kind ? Object.assign({}, P, { neck: P.neck * (P.sc ?? 1.22) }) : P;   // gli abiti vedono il collo vero delle creature
  const head = headSDF(P), hairO = hairFn ? hairFn(P) : null, hair = hairO && hairO.sdf, outfit = outfitFn ? outfitFn(Pv) : null;
  const cx = opt.cx ?? 30, cy = opt.cy ?? 24.5;
  const EYE = eyeOf(P), mY = P.mouthY || 0, eyeSDF = eyeSDFof(P);
  const parts = p => { const a = smin(head(p), bodySDF(p), 2.5), e = eyeSDF(p), h = hair ? hair(p) : 1e9, o = outfit ? outfit.sdf(p) : 1e9; return { a, e, h, o, d: Math.min(a, e, h, o) }; };
  const toModel = w => rotY(w, -yaw);
  const sceneD = w => parts(toModel(w)).d;
  const normal = w => { const e = .04, g = i => { const a = w.slice(), b = w.slice(); a[i] += e; b[i] -= e; return sceneD(a) - sceneD(b); }; const n = [g(0), g(1), g(2)], l = len(...n); return n.map(v => v / l); };
  const hairOnly = w => hair ? hair(toModel(w)) : 1e9;
  const gazeModel = rotY(rotY([0, 0, 1], yaw * .6), -yaw);
  const SS = 3, out = [];
  for (let y = 0; y < H; y++) { const row = [];
    if (y < (opt.y0 || 0)) { for (let x = 0; x < W; x++) row.push(null); out.push(row); continue; }
    for (let x = 0; x < W; x++) {
      let hits = 0; const acc = {}, cnt = {}; let zsum = 0, shadowN = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const wx = (x + (sx + .5) / SS) / SC - cx, wy = (y + (sy + .5) / SS) / SC - cy;
        let z = 45, hit = null;
        for (let i = 0; i < 200; i++) { const d = sceneD([wx, wy, z]); if (d < .01) { hit = [wx, wy, z]; break; } z -= Math.max(d * .9, .02); if (z < -45) break; }
        if (!hit) continue;
        hits++; const p = toModel(hit), pr = parts(p), n = normal(hit);
        let ao = 1; for (let k = 1; k <= 5; k++) { const h = k * .8; const d = sceneD([hit[0] + n[0] * h, hit[1] + n[1] * h, hit[2] + n[2] * h]); ao -= Math.max(0, h - d) * .12 / k; }
        ao = Math.max(.3, ao);
        const dif = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
        let sh = (.2 + .8 * Math.max(0, dif * .8 + .2)) * ao;
        let m;
        const mn = Math.min(pr.a, pr.e, pr.h, pr.o);
        if (mn === pr.h) { m = 'h'; sh += hairO.tex(p); }
        else if (mn === pr.o) { m = outfit.detail(p) || 'o'; sh += outfit.tex ? outfit.tex(p) : 0;
          if (outfit.shiny && m !== 'x') { const nl = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]; const rz = 2 * nl * n[2] - LIGHT[2]; sh = sh * .8 + .75 * Math.pow(Math.max(0, rz), 10) - .05; } }
        else if (mn === pr.e) {
          const pe = P.kind ? locale(P)(p) : p;
          const v = [pe[0] - Math.sign(pe[0]) * EYE.x, pe[1] - EYE.y, pe[2] - EYE.z], vl = len(...v);
          const c = (v[0] * gazeModel[0] + v[1] * gazeModel[1] + v[2] * gazeModel[2]) / vl;
          m = c > (P.pupC || .955) ? 'p' : c > (P.irisC || .8) ? 'i' : 'w';
          if (P.slit && m !== 'w') m = Math.abs(v[0] / vl) < .14 && c > (P.irisC || .8) + .05 ? 'p' : 'i';     // pupilla a fessura
        } else {
          m = 's';
          if (P.kind) { const pl = locale(P)(p), mm = pl[1] < 17 ? CREATURE[P.kind].mat(P, pl, n) : null; if (mm) m = mm;
            if (P.shiny && m !== 'z') { const nl = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]; const rz = 2 * nl * n[2] - LIGHT[2]; sh = sh * .82 + .7 * Math.pow(Math.max(0, rz), 12) - .05; } }
          else {
          { const sp = specie(P);
            if (sp.tusk(p) < .12) m = 'z';
            else if (sp.plate(p) < 0 && sp.plateGap(p)) m = 'R';                 // placche e creste: solo rilievo, il colore resta quello della pelle
            else if (P.marks) { const ax = Math.abs(p[0]);
              const c0 = 10.4 - (p[1] + 6) * .16;                 // strisce che scendono dalla tempia allo zigomo
              if (p[1] > -7.5 && p[1] < 3.2 && p[2] > 3 && (Math.abs(ax - c0) < .34 || Math.abs(ax - c0 + 1.25) < .3)) m = 'M'; } }
          if (lipSDF(p, mY) < .2) m = p[1] < mouthCurve(P, Math.abs(p[0]), p[0]) ? 'L' : 'l';
          { const ax = Math.abs(p[0]), u = (ax - 1.9 - (EYE.x - 5.5)) / 7.9; // sopracciglia: testa più piena all'interno, coda sottile all'esterno
            if (u > 0 && u < 1 && p[2] > 5) { const yb = -3.2 + (EYE.y - .2) - (EYE.r - 3) * .5 + (P.fem ? -1.1 : -.55) * (P.browArch ?? 1) * Math.sin(Math.PI * Math.min(1, u * 1.25)) + u * (P.browTilt ?? 0), th = (P.fem ? 1.05 : 1.6) * (P.browTh ?? 1) * (1 - u * .45);
              if (Math.abs(p[1] - yb) < th / 2) m = 'f'; } }
          if (P.age && m === 's') { const ax = Math.abs(p[0]);
            const seg = (x0, y0, x1, y1) => { const dx = x1 - x0, dy = y1 - y0; let t = ((ax - x0) * dx + (p[1] - y0) * dy) / (dx * dx + dy * dy); t = Math.max(0, Math.min(1, t)); return Math.hypot(ax - x0 - dx * t, p[1] - y0 - dy * t); };
            if (p[2] > 7 && ax < 7 && (Math.abs(p[1] + 8.6 - .02 * ax * ax) < .32 || Math.abs(p[1] + 6.9 - .02 * ax * ax) < .28)) m = 'R';  // fronte
            if (p[2] > 6 && seg(3.1, 10.2, 5.2, 14.2 + mY) < .4) m = 'R';                                                      // piega naso-labiale
            if (p[2] > 6 && (seg(9, .2, 10.6, -.8) < .3 || seg(9, 1.2, 10.6, 2.2) < .3)) m = 'R';                          // zampe di gallina
            if (p[2] > 6 && Math.abs(Math.hypot((ax - EYE.x) / 1.5, (p[1] - 2.2) / .9) - 2) < .28 && p[1] > 2.2) m = 'R';    // borse sotto gli occhi
          }
          if (Math.abs(p[1] - mouthCurve(P, Math.abs(p[0]), p[0]) + .05) < .32 && Math.abs(p[0]) < 4.2 * (P.lipW || 1) * (1 + Math.max(0, P.smile || 0) * .12) && p[2] > 10) m = 'm';
          if (Math.hypot(Math.abs(p[0] - (P.noseDev || 0) * .4) - (P.alaX ?? 1.9) * .6, p[1] - (P.noseY + 1.75 - (P.upturn || 0) * .5)) < .5 + (P.upturn || 0) * .2 + ((P.alaR ?? 1.25) - 1.25) * .25 && n[1] > .25 - (P.upturn || 0) * .2) m = 'n';
          }
          // ombra portata dei capelli sulla pelle
          if (hair) { let t = .6, s = 0; for (let i = 0; i < 40; i++) { const q = [hit[0] + LIGHT[0] * t, hit[1] + LIGHT[1] * t, hit[2] + LIGHT[2] * t]; const d = hairOnly(q); if (d < .02) { s = 1; break; } t += Math.max(d, .1); if (t > 12) break; } if (s) shadowN++; }
        }
        cnt[m] = (cnt[m] || 0) + 1; acc[m] = (acc[m] || 0) + sh; zsum += hit[2];
      }
      if (hits < SS * SS / 2) { row.push(null); continue; }
      let mat = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      for (const dm of ['x', 'g', 'q', 'r', 'T']) if (cnt[dm] >= 3 && mat !== dm) { mat = dm; break; }
      row.push({ sh: acc[mat] / cnt[mat], mat, z: zsum / hits, shadow: shadowN > hits / 2, crisp: !!(outfit && outfit.crisp) });
    }
    out.push(row); }
  return out;
}

const TH = { s: [.9, .77, .62, .48, .35], h: [.97, .84, .64, .47, .32], o: [.95, .8, .56, .4, .27] };
const tone = (t, th) => { const k = th.findIndex(v => t >= v); return k < 0 ? 5 : k; };
// divide la cottura in strati: base (pelle, occhi, labbra), capelli, abito
function soften(px) {
  const g = px.map(r => r.map(c => c && c.sh));
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const c = px[y][x]; if (!c || c.mat !== 's') continue;
    let s = c.sh * 4, n = 4; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = px[y + dy][x + dx]; if (q && q.mat === 's') { s += g[y + dy][x + dx]; n++; } }
    c.sh = s / n; }
  // stoffa: due passate più larghe, salvo gli abiti a trama netta (coste, metallo)
  for (let pass = 0; pass < 2; pass++) { const g2 = px.map(r => r.map(c => c && c.sh));
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const c = px[y][x]; if (!c || !'oST'.includes(c.mat) || c.crisp) continue;
      let s = c.sh * 2, n = 2; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const q = px[y + dy][x + dx]; if (q && q.mat === c.mat) { s += g2[y + dy][x + dx]; n++; } }
      c.sh = s / n; } }
  return px;
}
function layers(px) {
  soften(px);
  const base = [], hair = [], cloth = [];
  for (let y = 0; y < H; y++) { const b = [], h = [], c = []; for (let x = 0; x < W; x++) { const q = px[y][x]; b.push('.'); h.push('.'); c.push('.');
      if (!q) continue; const m = q.mat, t = q.sh;
      if (m === 'h') h[x] = String(tone(t, TH.h));
      else if (m === 'o') c[x] = String(tone(t, TH.o));
      else if ('gxqr'.includes(m)) c[x] = m === 'g' ? (t > .62 ? 'g' : t > .4 ? 'G' : 'H') : m === 'x' ? 'k' : m;
      else if (m === 'S') c[x] = 'abcdef'[tone(t, TH.o)];
      else if (m === 'T') c[x] = 'uuvvww'[tone(t, TH.o)];
      else if (m === 's') { b[x] = String(tone(t, TH.s)); if (q.shadow) h[x] = 's'; }
      else if (m === 'w') b[x] = t > .52 ? 'w' : 'W';
      else if (m === 'i') b[x] = t > .5 ? 'i' : 'I';
      else if (m === 'p') b[x] = m;
      else if (m === 'm') b[x] = String(Math.min(5, tone(t, TH.s) + 1));
      else if (m === 'f') b[x] = t > .55 ? 'f' : 'F';
      else if (m === 'R') b[x] = String(Math.min(5, tone(t, TH.s) + 1));
      else if (m === 'M') b[x] = tone(t, TH.s) <= 2 ? 'M' : 'N';
      else if (m === 'z') b[x] = t > .55 ? 'z' : 'Z';
      else if (m === 'l' || m === 'L') b[x] = String(tone(t, TH.s));
      else if (m === 'n') b[x] = String(Math.min(4, tone(t, TH.s) + 1));
    } base.push(b); hair.push(h); cloth.push(c); }
  // ciglia: riga superiore dell'occhio
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) if ('wWiIp'.includes(base[y][x]) && /[0-5fF]/.test(base[y - 1][x])) base[y][x] = 'e';
  for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) if (base[y][x] === 'p' && 'iI'.includes(base[y - 1][x - 1]) && !base[y].slice(x - 3, x).includes('h')) base[y - 1][x - 1] = 'h';
  // contorni: bordo di ogni strato verso il vuoto o verso uno strato più lontano (salto di profondità)
  const owner = (x, y) => { const q = px[y] && px[y][x]; if (!q) return null; return hair[y][x] !== '.' && hair[y][x] !== 's' ? 'h' : cloth[y][x] !== '.' ? 'c' : 'b'; };
  const grids = { b: base, h: hair, c: cloth };
  // un salto interno alla pelle (naso sulla guancia, orecchio) non è un contorno: lo è solo verso il vuoto o un altro strato
  const inner = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => { const yy = y + dy, xx = x + dx; return yy >= 0 && xx >= 0 && yy < H && xx < W && owner(xx, yy) === 'b'; });
  const outl = { b: [], h: [], c: [] };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = owner(x, y); if (!o) continue; const q = px[y][x];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; const o2 = (xx < 0 || yy < 0 || xx >= W || yy >= H) ? null : owner(xx, yy);
      const q2 = o2 && px[yy][xx];
      if (!o2 || (o2 !== o && q.z - q2.z > 1.2) || (o === 'c' && o2 === 'b' && !'gGHqr'.includes(cloth[y][x]))) { outl[o].push([x, y, 0]); break; } if (o2 === o && q.z - q2.z > (dy > 0 ? 3.0 : 3.6) && !(o === 'b' && 'mabcdLl'.includes(base[y][x]))) { outl[o].push([x, y, dy > 0 ? 1 : 0]); break; } } }
  for (const o of 'bhc') for (const [x, y, soft] of outl[o]) grids[o][y][x] = (soft || (o === 'b' && px[y][x] && px[y][x].mat !== 's' ? false : o === 'b' && inner(x, y))) && /[0-4]/.test(grids[o][y][x]) ? String(Math.min(5, +grids[o][y][x] + 1)) : 'k';
  return { base: base.map(r => r.join('')), hair: hair.map(r => r.join('')), cloth: cloth.map(r => r.join('')) };
}

const V = { F: 0 };
const RITOCCHI = (() => { try { return require('./ritocchi.cjs'); } catch (e) { return {}; } })();
function ritocca(rows, list) { if (!list) return rows; const g = rows.map(r => r.split('')); for (const [x, y, ch] of list) g[y][x] = ch; return g.map(r => r.join('')); }
const HAIR_M = ['corti', 'rasati', 'ricci', 'coda'], HAIR_F = ['lunghi', 'caschetto', 'raccolti', 'cortif'];
// barba: il bordo superiore sulle guance diventa ombra di barba (2-3 pixel), senza contorno netto
function sfuma(L, base) { const g = L.map(r => r.split('')), n = Math.round(1.5 * SC);
  for (let x = 0; x < g[0].length; x++) for (let y = 1; y < g.length; y++) {
    if (g[y][x] !== '.' && g[y][x] !== 's' && g[y - 1][x] === '.' && /[0-5RfF]/.test(base[y - 1][x] || '')) for (let k = 0; k < n && y + k < g.length; k++) if (/[0-5k]/.test(g[y + k][x])) g[y + k][x] = k < n - 1 ? 's' : g[y + k][x] === 'k' ? '4' : g[y + k][x]; }
  return g.map(r => r.join('')); }
// bocca disegnata sulla base: rima di un pixel che segue la curva (sorriso, serietà, bocca storta),
// labbro superiore con arco di Cupido, inferiore più chiaro con luce al centro, ombra sotto, fossette agli angoli
function disegnaBocca(rows, P) {
  const g = rows.map(r => r.split('')), cx = 30, cy = 24.5, fem = !!P.fem, lw = P.lipW || 1, sm = P.smile || 0;
  const half = (3.9 + Math.max(0, sm) * .5) * lw, halfL = half * .8;
  const dk = c => (/[0-4]/.test(c) ? String(+c + 1) : c);
  const rowOf = xw => Math.round((mouthCurve(P, Math.abs(xw), xw) + cy) * SC - .5);
  for (let px = 0; px < W; px++) { const xw = (px + .5) / SC - cx, ax = Math.abs(xw); if (ax > half + 1.2 / SC + .4) continue;
    const yl = rowOf(xw);
    if (ax > half) { if (/[0-5]/.test(g[yl][px])) g[yl][px] = dk(g[yl][px]); if (sm > .2 && /[0-5]/.test(g[yl - 1][px])) g[yl - 1][px] = dk(g[yl - 1][px]); continue; }
    const t = ax / half;
    if ('zZ'.includes(g[yl][px])) continue;
    g[yl][px] = 'm';
    // labbro superiore
    const tu = Math.max(1, Math.round(SC * (.75 + (P.lipU || 0) * .9 + (fem ? .3 : 0)) * (1 - t * t * .65)));
    for (let k = 1; k <= tu; k++) { const top = k === tu; if ('zZ'.includes(g[yl - k][px])) continue;
      if (top && ax < .55 && tu > 1) { g[yl - k][px] = 'c'; continue; } // arco di Cupido: centro più chiaro, senza buco
      g[yl - k][px] = top || t > .82 ? 'd' : 'c'; }
    // labbro inferiore
    if (ax <= halfL) { const u = ax / halfL, tl = Math.max(1, Math.round(SC * (1 + (P.lipL || 0) * .9 + (fem ? .3 : 0)) * (1 - u * u * .55)));
      for (let k = 1; k <= tl; k++) if (!'zZ'.includes(g[yl + k][px])) g[yl + k][px] = (k === 1 || k === tl || u > .75) ? 'b' : (u < .45 ? 'a' : 'b');
      if (u < .72) { const y = yl + tl + 1; if (/[0-5]/.test(g[y][px])) g[y][px] = dk(g[y][px]); } }
  }
  return g.map(r => r.join(''));
}
function cuoci(nome) {
  const P = TESTE[nome], out = { teste: {}, capelli: {}, barbe: {}, abiti: {} }, k = nome + 'F', cx = 30;
  const B = layers(bake(P, 0, null, null, { cx }));
  out.teste[k] = ritocca(P.kind ? B.base : disegnaBocca(B.base, P), RITOCCHI[k]);
  if (!P.kind) for (const [e, sm] of [['sorriso', .5], ['serio', -.3]]) { const Pe = Object.assign({}, P, { smile: sm }); out.teste[k + ':' + e] = disegnaBocca(layers(bake(Pe, 0, null, null, { cx })).base, Pe); }
  if (process.env.SOLO_TESTE) return out;
  if (process.env.SOLO_CAPELLI) { for (const h of (P.dome || P.kind ? [] : P.fem ? HAIR_F : HAIR_M)) out.capelli[k + ':' + h] = layers(bake(P, 0, HAIR[h], null, { cx })).hair; return out; }
  if (process.env.SOLO_ABITI) { for (const o of process.env.SOLO_ABITI.split(',')) out.abiti[k + ':' + o] = layers(bake(P, 0, null, OUTFIT[o], { cx, y0: 40 * SC })).cloth; return out; }
  for (const h of (P.dome || P.kind ? [] : P.fem ? HAIR_F : HAIR_M)) out.capelli[k + ':' + h] = layers(bake(P, 0, HAIR[h], null, { cx })).hair;
  if (!P.fem && !P.kind) for (const [b, fn] of Object.entries(BEARD)) { let L = layers(bake(P, 0, fn, null, { cx })).hair;
    if (fn(P).ombra) L = L.map(r => r.replace(/[0-5k]/g, 's')); else L = sfuma(L, B.base); out.barbe[k + ':' + b] = L; }
  for (const o of Object.keys(OUTFIT)) out.abiti[k + ':' + o] = layers(bake(P, 0, null, OUTFIT[o], { cx, y0: 40 * SC })).cloth;
  out.accessori = {};
  for (const [n, fn] of Object.entries(ACCESSORI)) { let L = layers(bake(P, 0, null, fn, { cx })).cloth;
    if (fn(P).scar) L = L.map(r => r.replace(/[0-5k]/g, 's')); out.accessori[k + ':' + n] = L; }
  return out;
}
module.exports = { TESTE, HAIR, BEARD, OUTFIT, ACCESSORI, bake, headSDF, eyeOf, risoluzione, LIGHT, TH, len };
if (require.main !== module) return;
if (process.argv[2] === '--testa') { process.stdout.write(JSON.stringify(cuoci(process.argv[3]))); return; }
// cottura in parallelo, una testa per processo
const { execFile } = require('child_process');
const nomi = process.argv[2] ? process.argv[2].split(',') : Object.keys(TESTE);
const prev = (() => { try { const t = fs.readFileSync(path.join(__dirname, 'basi.js'), 'utf8'); const o = JSON.parse(t.slice(t.indexOf('TESTE_BASI=') + 11).replace(/;\s*$/, '')); for (const sez of Object.values(o)) for (const k of Object.keys(sez)) sez[k] = sez[k].map(r => r.replace(/(.)~(\d+);/g, (m, c, n) => c.repeat(+n))); return (o.teste && Object.values(o.teste)[0][0].length === W) ? o : null; } catch (e) { return null; } })();
const out = prev && prev.barbe && process.argv[2] ? prev : { teste: {}, capelli: {}, barbe: {}, abiti: {}, accessori: {} };
out.accessori = out.accessori || {};
let i = 0;
const run = () => new Promise(res => { const next = () => { if (i >= nomi.length) return res(); const n = nomi[i++];
  execFile(process.execPath, [__filename, '--testa', n], { maxBuffer: 1 << 28 }, (e, so) => { if (e) throw e; const o = JSON.parse(so); for (const s of Object.keys(o)) Object.assign(out[s] = out[s] || {}, o[s]); console.log(n); next(); }); }; next(); });
Promise.all([run(), run(), run(), run()]).then(() => {
  const rle = r => r.replace(/(.)\1{3,}/g, (m, c) => c + '~' + m.length + ';');
  for (const sez of Object.values(out)) for (const k of Object.keys(sez)) sez[k] = sez[k].map(rle);
  fs.writeFileSync(path.join(__dirname, 'basi.js'), '// Basi ' + W + 'x' + H + ' cotte da scolpisci.cjs, righe compresse (c~n; = n volte c). Indici: vedi teste.js\nconst TESTE_BASI=' + JSON.stringify(out) + ';\n');
  console.log('scritto basi.js', (fs.statSync(path.join(__dirname, 'basi.js')).size / 1024 | 0) + ' kB');
});
