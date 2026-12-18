// Strumento di authoring (fuori dal gioco): scolpisce testa, capelli e abito come volumi 3D (SDF),
// li illumina e li cuoce in matrici 60x72 di caratteri-indice di tavolozza, uno strato per parte.
// Il risultato (basi.js) è fisso: il gioco ricolora le matrici, non ricalcola nulla.
// Uso: node prototipi/ritratti/teste/scolpisci.cjs   → scrive basi.js accanto
'use strict';
const fs = require('fs'), path = require('path');
const W = 60, H = 72;

// ---------- primitive SDF ----------
const len = (x, y, z) => Math.hypot(x, y, z);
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
const eyeOf = P => { const r = P.eyeR ?? 3; return { x: P.eyeX ?? 5.5, y: P.eyeY ?? .2, z: 10.4 - (r - 3) * .6, r, tilt: P.tilt ?? .03 }; };
const HEAD_DEF = { cheekY: 3.6, cheekS: 1, hump: 0, lipW: 1, age: 0 };
function headSDF(P) {
  P = Object.assign({}, HEAD_DEF, P);
  const EYE = eyeOf(P), mY = P.mouthY || 0;
  return function (p) {
    const ax = Math.abs(p[0]), q = [ax, p[1], p[2]], pm = [p[0], p[1] - mY, p[2]], qm = [ax, p[1] - mY, p[2]];
    let d = ell(p, [0, -5.5, -1], [P.skW, 14.6, 15.6]);                       // cranio
    d = smin(d, ell(p, [0, 4.5, 2.6], [P.faceW, 12.4, 11.3]), 6);               // massa del viso
    d = smin(d, ell(q, [P.jawX, 12.6, .5], [P.jawR, 6.0, 7.6]), 9);              // mandibola
    d = smin(d, sph(p, [0, P.chinY, 8.4], P.chinR), 7.5);                        // mento
    d = smin(d, ell(q, [7.4, P.cheekY, 8.6], [4 * P.cheekS, 2.8 * P.cheekS, 3.2 * P.cheekS]), 4.5);                  // zigomi
    d = smin(d, ell(q, [5.2, 9.6, 10.4], [3.2, 3.4, 2.6]), 2.4);               // guance accanto al naso (piega naso-labiale)
    d = smin(d, cap(q, [2.2, -3.4, 11.6], [9.4, -3.6, 8.8], P.brow), 3);       // arcata sopracciliare
    d = smax(d, -sph(q, [EYE.x, EYE.y, 13.9], 3.7), 2.2);                      // orbite
    d = smin(d, cap(p, [0, -1.6, 13.4], [0, P.noseY - .9, 18.4 + P.noseZ], P.noseW), 1.8); // dorso del naso
    d = smin(d, sph(p, [0, P.noseY, 17.8 + P.noseZ], P.tipR), 1.3);
    if (P.hump) d = smin(d, sph(p, [0, 3.2, 15.6 + P.noseZ * .6], 1.5 + .25 * P.hump), 1.2);     // gobba del naso            // punta
    d = smin(d, sph(q, [2.4, P.noseY + .9, 14.6 + P.noseZ * .5], 1.75), 1.3);    // ali del naso
    d = smin(d, ell(pm, [0, 12.2, 12.4], [4.4 * P.lipW, 1.35 + P.lipU, 2.2]), 1.5);     // labbro sup.
    d = smin(d, ell(pm, [0, 14.3, 11.6], [3.9 * P.lipW, 1.45 + P.lipL, 2.3]), 1.5);     // labbro inf.
    d = smax(d, -cap(qm, [0, 13.2, 14.5], [4.5, 13, 11.3], .36), .55);            // rima della bocca
    d = smin(d, ell(q, [P.earX, 2.6, -1.4], [2.1, 4.5, 3.1]), 1.2);            // orecchie
    d = smin(d, cap(p, [0, 16, -2.2], [0, 34, -3.2], P.neck), 2.6);              // collo
    const ec = [EYE.x, EYE.y, EYE.z];
    const lidU = smax(sph(q, ec, EYE.r + .35), (p[1] - ec[1]) - (P.lidU + EYE.tilt * (ax - ec[0])), .45);
    const lidL = smax(sph(q, ec, EYE.r + .2), -((p[1] - ec[1]) - P.lidL), .45);
    return smin(d, Math.min(lidU, lidL), .35);
  };
}
const eyeSDFof = P => { const E = eyeOf(P); return p => sph([Math.abs(p[0]), p[1], p[2]], [E.x, E.y, E.z], E.r); };
const lipSDF = (p, mY = 0) => { p = [p[0], p[1] - mY, p[2]]; return Math.min(ell(p, [0, 12.2, 12.4], [4.6, 1.8, 2.5]), ell(p, [0, 14.3, 11.6], [4.1, 2, 2.6])); };

const UOMO = { fem: 0, skW: 14.4, faceW: 12.2, jawX: 5.2, jawR: 6.2, chinY: 17.4, chinR: 4.6, brow: 2.0, noseY: 8.6, noseZ: 0, noseW: 1.65, tipR: 2.2,
  lipU: 0, lipL: 0, earX: 14, neck: 7.4, lidU: -1.65, lidL: 1.5 };
const DONNA = { fem: 1, skW: 13.8, faceW: 11.4, jawX: 4.4, jawR: 5.4, chinY: 16.4, chinR: 4.0, brow: 1.6, noseY: 8.2, noseZ: -.7, noseW: 1.3, tipR: 1.9,
  lipU: .3, lipL: .5, earX: 12.6, neck: 6.3, lidU: -1.95, lidL: 1.55 };
const m = o => Object.assign({}, UOMO, o), f = o => Object.assign({}, DONNA, o);
// 6 teste maschili e 6 femminili: forme del viso, nasi, labbra, età
const TESTE = {
  m1: m({}),                                                                                                   // equilibrato
  m2: m({ lipW: .9, browTh: .8, browArch: .3, eyeX: 5.3, eyeY: -.3, eyeR: 2.9, tilt: .06, mouthY: .8, faceW: 11.6, jawX: 4.8, jawR: 5.6, chinY: 18.4, chinR: 4.4, noseY: 9.2, noseZ: .6, tipR: 2.0, cheekY: 3.2, lidU: -1.5 }), // lungo e magro
  m3: m({ lipW: 1.12, browTh: 1.25, browArch: .1, eyeX: 6.1, eyeR: 2.7, lidU: -1.4, mouthY: -.2, skW: 15, faceW: 12.9, jawX: 6, jawR: 6.8, chinY: 17.2, chinR: 5, noseW: 1.9, tipR: 2.6, neck: 8.4, brow: 2.4, lipU: .15, lipL: .2, earX: 14.5 }), // largo
  m4: m({ browTilt: .3, lipW: .95, eyeX: 5.6, eyeR: 2.9, tilt: .16, age: 1, noseY: 9, tipR: 2.4, lidU: -1.35, lipU: -.15, lipL: -.1, cheekY: 4.2 }),                      // anziano
  m5: m({ browArch: 1.6, lipW: .95, eyeX: 5.4, eyeY: .5, eyeR: 3.25, mouthY: -.3, faceW: 12.4, jawX: 4.8, chinY: 16.9, chinR: 4.4, noseZ: -.5, tipR: 2.0, noseW: 1.5, brow: 1.7, lipL: .25, lidU: -1.8 }), // giovane
  m6: m({ browTilt: -.5, browTh: 1.1, lipW: .88, eyeX: 5.0, eyeR: 2.9, tilt: -.07, hump: 1, noseZ: .8, noseY: 9.0, cheekS: 1.2, cheekY: 3, faceW: 11.9, lidU: -1.4, brow: 2.3 }),        // naso aquilino, zigomi alti
  f1: f({}),                                                                                                   // equilibrata
  f2: f({ browArch: 1.5, lipW: .9, eyeX: 5.7, eyeR: 3.15, tilt: -.06, jawX: 3.8, jawR: 5, chinR: 3.5, chinY: 16.6, cheekY: 3.0, cheekS: 1.15, faceW: 11.6 }),                // viso a cuore
  f3: f({ lipW: 1.08, eyeX: 5.9, eyeY: .5, eyeR: 3.1, mouthY: -.4, faceW: 12, jawX: 4.6, chinY: 16, chinR: 4.2, noseZ: -1, tipR: 1.8, lipU: .4, lipL: .6 }),             // tonda
  f4: f({ browTh: .8, browTilt: .2, tilt: .13, age: 1, lipU: .1, lipL: .3, lidU: -1.6, cheekY: 4, noseY: 8.6 }),                                     // matura
  f5: f({ lipW: .92, browArch: .7, eyeX: 5.3, eyeY: -.4, mouthY: .9, tilt: 0, chinY: 17.4, faceW: 11.1, noseY: 8.8, noseZ: -.2, tipR: 2.0, cheekY: 3.4 }),                          // lunga
  f6: f({ browTilt: -.45, browTh: 1.15, lipW: 1.1, eyeR: 2.85, lidU: -1.7, tilt: -.1, jawX: 4.9, jawR: 5.8, brow: 1.9, lipU: .45, lipL: .65, noseW: 1.45, faceW: 11.7 }),                   // decisa
};

// ---------- capelli ----------
const HAIR = {
  // corti, pettinati all'indietro e di lato: guscio sul cranio, attaccatura alla fronte, basette, nuca corta
  corti: (P) => ({
    sdf: p => {
      const ax = Math.abs(p[0]);
      let d = ell(p, [0, -6.3, -1.2], [P.skW + 1.4, 15.1, 16.5]);
      d = smin(d, ell(p, [-1.5, -15.6, 2], [10.5, 4.2, 10]), 4);
      const front = -10.6 - .045 * ax * ax + (p[0] > 2 ? .4 : 0);
      const zf = sstep(-1, 7, p[2]);
      const side = lerp(7.5, front, zf) + (ax > 10.5 && p[2] > -2 && p[2] < 4.5 ? 4.8 : 0);
      return smax(d, (p[1] - side) * .8, 1.1);
    },
    // ciocche: pettinate dalla riga (x=-4) verso destra e all'indietro
    tex: p => { const u = p[0] + 4, a = Math.atan2(p[2] + 2, u) * 5.2 + p[1] * .25; return .07 * Math.sin(a * 2.1) + .04 * Math.sin(p[0] * 1.9 + p[2] * .7); },
  }),
  // lunghi alle spalle con riga in mezzo: calotta, bande che incorniciano il viso e si aprono in basso
  lunghi: (P) => ({
    sdf: p => {
      const ax = Math.abs(p[0]), q = [ax, p[1], p[2]];
      let d = ell(p, [0, -6.4, -1.4], [P.skW + 1.1, 15.3, 16.3]);
      // attaccatura: riga in mezzo, i capelli scendono sulle tempie
      const front = -10.6 + 1.1 * Math.max(0, 1.2 - ax) + sstep(3, 12.5, ax) * 6.5;
      d = smax(d, (p[1] - lerp(30, front, sstep(4, 10, p[2]))) * .8, 1.2);
      // bande: aderenti alle tempie, si staccano dal viso sotto gli zigomi e si aprono sulle spalle
      let band = cap(q, [11.6, -6, 3.2], [13.2, 7, 2.2], 3.2);
      band = smin(band, cap(q, [13.2, 7, 2.2], [16, 22, -.8], 3.4), 3.2);
      d = smin(d, band, 2.6);
      d = smin(d, cap(q, [13, -5, -2.2], [15.4, 20, -5], 3.6), 3);     // dietro l'orecchio
      d = smin(d, ell(p, [0, 8, -7.8], [15.4, 20, 7.6]), 5);
      return smax(d, p[1] - (24.5 + 1.4 * Math.sin(ax * 1.15 + 1)), 1.4);
    },
    tex: p => .07 * Math.sin(p[0] * 1.5 + Math.sin(p[1] * .3) * 1.4) + .04 * Math.sin(p[0] * 3.1 + p[1] * .25),
  }),
  // rasati: guscio sottile, attaccatura netta
  rasati: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      const d = ell(p, [0, -5.9, -1.1], [P.skW + .55, 14.9, 15.9]);
      const front = -10.8 - .045 * ax * ax, side = lerp(8, front, sstep(-1, 7, p[2])) + (ax > 10.5 && p[2] > -2 && p[2] < 4 ? 3 : 0);
      return smax(d, (p[1] - side) * .8, .8); },
    tex: p => .05 * Math.sin(p[0] * 3.1 + p[1] * 2.7) + .04 * Math.sin(p[2] * 2.9 - p[1] * 1.7),
  }),
  // ricci: volume con superficie mossa
  ricci: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      let d = ell(p, [0, -7, -1.4], [P.skW + 3.2, 16.4, 17.8]) - .9 * Math.sin(p[0] * 1.25) * Math.sin(p[1] * 1.25) * Math.sin(p[2] * 1.25);
      const front = -10.2 - .04 * ax * ax, side = lerp(8, front, sstep(-1, 7, p[2])) + (ax > 10.5 && p[2] > -2 && p[2] < 4 ? 3.5 : 0);
      return smax(d, (p[1] - side) * .8, 1.2); },
    tex: p => .2 * Math.sin(p[0] * 2.3 + Math.sin(p[1] * 2.1) * 2) * Math.sin(p[1] * 2.3 + p[2] * 1.4),
  }),
  // tirati indietro con coda bassa
  coda: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      let d = ell(p, [0, -6.1, -1.3], [P.skW + .95, 15, 16.2]);
      const front = -11 - .035 * ax * ax, side = lerp(9, front, sstep(-1, 7, p[2]));
      d = smax(d, (p[1] - side) * .8, 1);
      return smin(d, cap(p, [0, -1, -15.5], [0, 13, -14.5], 2.1), 2); },
    tex: p => .08 * Math.sin(p[0] * 2.4) + .03 * Math.sin(p[1] * 3),
  }),
  // caschetto con frangia
  caschetto: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      let d = ell(p, [0, -3.5, -1.4], [P.skW + 1.7, 18.6, 16.8]);
      d = smax(d, -ell(p, [0, 5.4, 12], [11.4, 13.6, 15]), 1.4);   // apertura del viso, sotto la frangia
      return smax(d, p[1] - (14.8 + .8 * Math.sin(ax * 1.4)), 1.2); },
    tex: p => .07 * Math.sin(p[0] * 1.8 + p[1] * .15) + .04 * Math.sin(p[0] * 3.6),
  }),
  // raccolti in uno chignon
  raccolti: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      let d = ell(p, [0, -6.2, -1.3], [P.skW + .9, 15.2, 16.2]);
      const front = -10.5 + .9 * Math.max(0, 1.2 - ax) + sstep(4, 12, ax) * 4, side = lerp(5, front, sstep(-1, 8, p[2]));
      d = smax(d, (p[1] - side) * .8, 1);
      return smin(d, sph(p, [0, -11, -14], 4.6), 2.2); },
    tex: p => .07 * Math.sin(Math.atan2(p[1] + 11, p[2] + 14) * 9) * (p[2] < -10 ? 1 : 0) + .06 * Math.sin(p[0] * 1.6 + p[2] * .4),
  }),
  // corti con ciuffo laterale
  cortif: (P) => ({
    sdf: p => { const ax = Math.abs(p[0]);
      let d = ell(p, [0, -6.2, -1.2], [P.skW + 1.4, 15.2, 16.4]);
      d = smin(d, ell(p, [-2.5, -11, 10.4], [8, 3.2, 3.4]), 2.5);                         // ciuffo sulla fronte
      const front = (p[0] < 2 ? -8.4 + .25 * p[0] : -10.6) - .03 * ax * ax, side = lerp(10, front, sstep(-1, 7, p[2])) + (ax > 10 && p[2] > -3 && p[2] < 4 ? 8 : 0);
      return smax(d, (p[1] - side) * .8, 1.2); },
    tex: p => .07 * Math.sin((p[0] + 6) * 1.3 + p[1] * .6) + .04 * Math.sin(p[0] * 3.1 + p[2]),
  }),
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
const OUTFIT = {
  // uniforme con colletto alto, abbottonatura a destra, spalline e mostrina
  uniforme: (P) => {
    const nr = P.neck + 1.7;
    const collar = p => { const r = len(p[0], 0, p[2] + 2.9) - nr; return smax(r, Math.abs(p[1] - (28.6 + .14 * (p[2] + 2.9))) - 2.8, .7); };
    const ep = p => { const q = [Math.abs(p[0]), p[1], p[2]]; return cap(q, [12.5, 30.4, -3.6], [21.5, 34.6, -3.6], 1.5) - .2; }; // spalline
    const sdf = p => Math.min(smin(torsoSDF(p), collar(p), 2.2), ep(p));
    const detail = (p) => {
      const ax = Math.abs(p[0]);
      const top = 28.6 + .14 * (p[2] + 2.9) - 2.8;
      if (len(p[0], 0, p[2] + 2.9) < nr + 1.2 && Math.abs(p[1] - top) < .65) return 'g';                    // filo del colletto
      if (ep(p) < .05) return 'g';                                                                        // spalline
      if (Math.abs(p[0] - 4.2) < .42 && p[1] > 31.5 && p[2] > 0) return 'x';                                // abbottonatura
      if (Math.abs(p[0] - 6) < .65 && p[1] > 34 && ((p[1] - 35) % 5 + 5) % 5 < 1.15 && p[2] > 0) return 'g'; // bottoni
      if (p[0] < -6 && p[0] > -12.6 && p[1] > 37.5 && p[1] < 39.8 && p[2] > 0) return (Math.floor((-p[0] - 6) / 2.2) % 2) ? 'r' : 'q'; // mostrina
      return null;
    };
    return { sdf, detail, tex: () => 0 };
  },
};

// ---------- rendering ----------
const LIGHT = (() => { const a = [-.68, -.44, .6], n = len(...a); return a.map(v => v / n); })();
const rotY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; };

function bake(P, yaw, hairFn, outfitFn, opt = {}) {
  const head = headSDF(P), hairO = hairFn ? hairFn(P) : null, hair = hairO && hairO.sdf, outfit = outfitFn ? outfitFn(P) : null;
  const cx = opt.cx ?? 30, cy = opt.cy ?? 24.5;
  const EYE = eyeOf(P), mY = P.mouthY || 0, eyeSDF = eyeSDFof(P);
  const parts = p => { const a = head(p), e = eyeSDF(p), h = hair ? hair(p) : 1e9, o = outfit ? outfit.sdf(p) : 1e9; return { a, e, h, o, d: Math.min(a, e, h, o) }; };
  const toModel = w => rotY(w, -yaw);
  const sceneD = w => parts(toModel(w)).d;
  const normal = w => { const e = .04, g = i => { const a = w.slice(), b = w.slice(); a[i] += e; b[i] -= e; return sceneD(a) - sceneD(b); }; const n = [g(0), g(1), g(2)], l = len(...n); return n.map(v => v / l); };
  const hairOnly = w => hair ? hair(toModel(w)) : 1e9;
  const gazeModel = rotY(rotY([0, 0, 1], yaw * .6), -yaw);
  const SS = 3, out = [];
  for (let y = 0; y < H; y++) { const row = [];
    for (let x = 0; x < W; x++) {
      let hits = 0; const acc = {}, cnt = {}; let zsum = 0, shadowN = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const wx = x + (sx + .5) / SS - cx, wy = y + (sy + .5) / SS - cy;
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
        else if (mn === pr.o) m = outfit.detail(p) || 'o';
        else if (mn === pr.e) {
          const v = [p[0] - Math.sign(p[0]) * EYE.x, p[1] - EYE.y, p[2] - EYE.z], vl = len(...v);
          const c = (v[0] * gazeModel[0] + v[1] * gazeModel[1] + v[2] * gazeModel[2]) / vl;
          m = c > .965 ? 'p' : c > .84 ? 'i' : 'w';
        } else {
          m = 's';
          if (lipSDF(p, mY) < .2) m = 'l';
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
          if (Math.abs(p[1] - 13.1 - mY) < .5 && Math.abs(p[0]) < 4.2 * (P.lipW || 1) && p[2] > 10) m = 'm';
          if (Math.hypot(Math.abs(p[0]) - 1.35, p[1] - (P.noseY + 1.75)) < .7 && n[1] > .25) m = 'n';
          // ombra portata dei capelli sulla pelle
          if (hair) { let t = .6, s = 0; for (let i = 0; i < 40; i++) { const q = [hit[0] + LIGHT[0] * t, hit[1] + LIGHT[1] * t, hit[2] + LIGHT[2] * t]; const d = hairOnly(q); if (d < .02) { s = 1; break; } t += Math.max(d, .1); if (t > 12) break; } if (s) shadowN++; }
        }
        cnt[m] = (cnt[m] || 0) + 1; acc[m] = (acc[m] || 0) + sh; zsum += hit[2];
      }
      if (hits < SS * SS / 2) { row.push(null); continue; }
      const mat = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      row.push({ sh: acc[mat] / cnt[mat], mat, z: zsum / hits, shadow: shadowN > hits / 2 });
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
      else if (m === 's') { b[x] = String(tone(t, TH.s)); if (q.shadow) h[x] = 's'; }
      else if (m === 'w') b[x] = t > .52 ? 'w' : 'W';
      else if (m === 'i') b[x] = t > .5 ? 'i' : 'I';
      else if (m === 'p' || m === 'm') b[x] = m;
      else if (m === 'f') b[x] = t > .55 ? 'f' : 'F';
      else if (m === 'R') b[x] = String(Math.min(5, tone(t, TH.s) + 1));
      else if (m === 'l') b[x] = 'abcdd'[Math.min(4, Math.max(0, tone(t, TH.s) - 1))];
      else if (m === 'n') b[x] = '5';
    } base.push(b); hair.push(h); cloth.push(c); }
  // ciglia: riga superiore dell'occhio
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) if ('wWiIp'.includes(base[y][x]) && /[0-5fF]/.test(base[y - 1][x])) base[y][x] = 'e';
  for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) if (base[y][x] === 'p' && 'iI'.includes(base[y - 1][x - 1]) && !base[y].slice(x - 3, x).includes('h')) base[y - 1][x - 1] = 'h';
  // contorni: bordo di ogni strato verso il vuoto o verso uno strato più lontano (salto di profondità)
  const owner = (x, y) => { const q = px[y] && px[y][x]; if (!q) return null; return hair[y][x] !== '.' && hair[y][x] !== 's' ? 'h' : cloth[y][x] !== '.' ? 'c' : 'b'; };
  const grids = { b: base, h: hair, c: cloth };
  const outl = { b: [], h: [], c: [] };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = owner(x, y); if (!o) continue; const q = px[y][x];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; const o2 = (xx < 0 || yy < 0 || xx >= W || yy >= H) ? null : owner(xx, yy);
      const q2 = o2 && px[yy][xx];
      if (!o2 || (o2 !== o && q.z - q2.z > 1.2)) { outl[o].push([x, y, 0]); break; } if (o2 === o && q.z - q2.z > (dy > 0 ? 3.0 : 3.6)) { outl[o].push([x, y, dy > 0 ? 1 : 0]); break; } } }
  for (const o of 'bhc') for (const [x, y, soft] of outl[o]) grids[o][y][x] = soft && /[0-4]/.test(grids[o][y][x]) ? '5' : 'k';
  return { base: base.map(r => r.join('')), hair: hair.map(r => r.join('')), cloth: cloth.map(r => r.join('')) };
}

const V = { F: 0, Q: .68 };
const RITOCCHI = (() => { try { return require('./ritocchi.cjs'); } catch (e) { return {}; } })();
function ritocca(rows, list) { if (!list) return rows; const g = rows.map(r => r.split('')); for (const [x, y, ch] of list) g[y][x] = ch; return g.map(r => r.join('')); }
const HAIR_M = ['corti', 'rasati', 'ricci', 'coda'], HAIR_F = ['lunghi', 'caschetto', 'raccolti', 'cortif'];
function cuoci(nome) {
  const P = TESTE[nome], out = { teste: {}, capelli: {}, barbe: {}, abiti: {} };
  for (const [v, yaw] of Object.entries(V)) {
    const cx = v === 'Q' ? 31.5 : 30, k = nome + v;
    const B = layers(bake(P, yaw, null, OUTFIT.uniforme, { cx }));
    out.teste[k] = ritocca(B.base, RITOCCHI[k]); out.abiti[k + ':uniforme'] = B.cloth;
    for (const h of P.fem ? HAIR_F : HAIR_M) { let L = layers(bake(P, yaw, HAIR[h], OUTFIT.uniforme, { cx })).hair;
      out.capelli[k + ':' + h] = L; }
    if (!P.fem) for (const [b, fn] of Object.entries(BEARD)) { let L = layers(bake(P, yaw, fn, OUTFIT.uniforme, { cx })).hair;
      if (fn(P).ombra) L = L.map(r => r.replace(/[0-5k]/g, 's')); out.barbe[k + ':' + b] = L; }
  }
  return out;
}
if (process.argv[2] === '--testa') { process.stdout.write(JSON.stringify(cuoci(process.argv[3]))); return; }
// cottura in parallelo, una testa per processo
const { execFile } = require('child_process');
const nomi = process.argv[2] ? process.argv[2].split(',') : Object.keys(TESTE);
const prev = (() => { try { const t = fs.readFileSync(path.join(__dirname, 'basi.js'), 'utf8'); return JSON.parse(t.slice(t.indexOf('=') + 1).replace(/;\s*$/, '')); } catch (e) { return null; } })();
const out = prev && prev.barbe && process.argv[2] ? prev : { teste: {}, capelli: {}, barbe: {}, abiti: {} };
let i = 0;
const run = () => new Promise(res => { const next = () => { if (i >= nomi.length) return res(); const n = nomi[i++];
  execFile(process.execPath, [__filename, '--testa', n], { maxBuffer: 1 << 28 }, (e, so) => { if (e) throw e; const o = JSON.parse(so); for (const s of Object.keys(o)) Object.assign(out[s], o[s]); console.log(n); next(); }); }; next(); });
Promise.all([run(), run(), run(), run()]).then(() => {
  fs.writeFileSync(path.join(__dirname, 'basi.js'), '// Basi 60x72 cotte da scolpisci.cjs (poi ritoccabili a mano). Indici: vedi teste.js\nconst TESTE_BASI=' + JSON.stringify(out) + ';\n');
  console.log('scritto basi.js', (fs.statSync(path.join(__dirname, 'basi.js')).size / 1024 | 0) + ' kB');
});
