/* =====================================================================
   ORION EMPIRES — planet-view.js
   Modulo M04: vista PIANETA su Canvas 2D (GDD §6.2/§7/§8/§9/§10).

   È il livello "Pianeta" della navigazione gerarchica (§5.5, decisione
   #9). Si monta sopra lo stage come SystemView in M03 (un layer dentro
   `.galaxy-root`), così breadcrumb e pannello destro restano coerenti.

   Resa (decisione #16, evoluzione di system-view.js):
     - per ogni corpo si BAKERIA una sfera procedurale su offscreen canvas:
         · noise 3D hash-based (FBM) campionato sulla posizione 3D del
           punto sul guscio sferico → texture diversa per ogni pianeta,
           deterministica dal seed del corpo (passo A2: niente lat/lon);
         · lighting diffuso (N·L) + specular su mari/ghiacciai + leggero
           limb darkening + dettagli per tipo (nuvole, tempeste su
           gassosi, crepe di lava, calotte e creste sul ghiacciato,
           crateri irregolari sulla luna);
         · bordo atmosfera e terminatore "morbido" (gradient).
     - il bake si fa UNA VOLTA all'apertura e si blitta a runtime con
       `drawImage` (costo zero, render on-demand).
     - le lune del pianeta si vedono in piccolo in orbita statica
       attorno al pianeta nel medesimo canvas.

   Vincoli costanti (decisione #6): Canvas responsivo (ResizeObserver +
   devicePixelRatio) e input unificato mouse/touch (Pointer Events).
   ===================================================================== */
'use strict';

(function (root) {
  const makeRng = root.ORION.rng.makeRng;
  const BODY_TYPES = root.ORION.system.BODY_TYPES;
  const GAS_VARIANTS = root.ORION.system.GAS_VARIANTS;

  const clamp = root.ORION.util.clamp;
  const lerp = root.ORION.util.lerp;
  function smooth(t) { return t * t * (3 - 2 * t); }

  /* ------------------------------------------------------------------
     Noise 3D hash-based (value noise). Hash intero a 32 bit ESATTO
     (Math.imul): identico bit per bit a quello dello shader GLSL
     (src/gpu/planet-sphere.frag.glsl), così bake CPU e GPU disegnano lo
     stesso pianeta. Deterministico dal seed del corpo.
     ------------------------------------------------------------------ */
  /* hash di un vertice del reticolo: `b` = ix·HX + iy·HY + iz·HZ (mod 2^32),
     calcolato una volta per cella; i vertici vicini sommano le costanti. */
  const HX = 374761393, HY = 668265263, HZ = 2147483647;
  function hashU(b, seed) {
    let h = b ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 8) / 16777216;   // [0,1)
  }
  function vnoise3(x, y, z, seed) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const u = smooth(x - ix), v = smooth(y - iy), w = smooth(z - iz);
    const b = (Math.imul(ix, HX) + Math.imul(iy, HY) + Math.imul(iz, HZ)) | 0;
    const bx = (b + HX) | 0, by = (b + HY) | 0, bxy = (bx + HY) | 0;
    const x00 = lerp(hashU(b, seed),               hashU(bx, seed), u);
    const x10 = lerp(hashU(by, seed),              hashU(bxy, seed), u);
    const x01 = lerp(hashU((b + HZ) | 0, seed),    hashU((bx + HZ) | 0, seed), u);
    const x11 = lerp(hashU((by + HZ) | 0, seed),   hashU((bxy + HZ) | 0, seed), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  }
  function fbm3(x, y, z, seed, octaves) {
    let amp = 0.5, freq = 1.0, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * vnoise3(x * freq, y * freq, z * freq, (seed + o * 131) | 0);
      norm += amp;
      amp *= 0.5; freq *= 2.04;
    }
    return norm > 0 ? sum / norm : 0.5;   // [0,1]
  }

  /* Hex → [r,g,b]. */
  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixRgb(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* ------------------------------------------------------------------
     Rumore per tipo (passo A2). Ogni sfera usa al massimo due campi di
     rumore, A (altezza / turbolenza) e B (dettaglio del tipo), campionati
     sulla posizione 3D del punto sul guscio sferico (niente lat/lon →
     niente girandola ai poli né giuntura sul meridiano).
     [scala x, y, z, ottave, offset x, y, z, seed aggiuntivo]
     ------------------------------------------------------------------ */
  const N_NONE = [0, 0, 0, 0, 0, 0, 0, 0];
  const N_HEIGHT = [1.0, 1.0, 1.0, 4, 0, 0, 0, 0];
  const NOISE = {
    gassoso:    [[1.0, 3.2, 1.0, 2, 0, 0.2, 0, 0], [1.1, 1.1, 1.1, 2, 0, 0, 1.7, 999]],
    cintura:    [N_NONE, N_NONE],
    terrestre:  [N_HEIGHT, N_NONE],
    oceanico:   [N_HEIGHT, N_NONE],
    desertico:  [N_HEIGHT, [2.4, 2.4, 2.4, 1, 0, 0, 4, 0]],
    ghiacciato: [N_HEIGHT, [4.8, 4.8, 4.8, 1, 0, 0, 2, 13]],
    vulcanico:  [N_HEIGHT, [5.6, 5.6, 5.6, 2, 0, 0, 3, 71]],
    forestale:  [N_HEIGHT, [6.4, 6.4, 6.4, 1, 0, 0, 5, 19]],
    luna:       [N_HEIGHT, [1.2, 1.2, 1.2, 2, 0, 0, 0.5, 5]]
  };
  function noiseAt(qx, qy, qz, N, seed) {
    if (!N[3]) return 0.5;
    return fbm3(qx * N[0] + N[4], qy * N[1] + N[5], qz * N[2] + N[6], (seed + N[7]) | 0, N[3]);
  }
  const C_DEEP_OCEAN = [0, 8, 32], C_DEEP_SEA = [0, 16, 40];

  /* Colore di superficie per tipo, dati i campi A/B già campionati.
     Ritorna [r, g, b, kSpec, emissive] (rgb 0-255). Gemello del ramo per
     tipo dello shader. */
  function surface(P, qy, A, B) {
    const sea = P.sea, land = P.land, accent = P.accent;
    let rgb, kSpec = 0.05, em = 0;
    switch (P.type) {
      case 'gassoso': {
        const lat = Math.asin(clamp(qy, -1, 1));
        rgb = mixRgb(P.gasBase, P.gasAlt, 0.5 + 0.5 * Math.sin(lat * 8 + A * 2.2));
        if (B > 0.72) rgb = mixRgb(rgb, P.gasSpot, (B - 0.72) * 3);
        break;
      }
      case 'cintura': rgb = [182, 168, 136]; kSpec = 0; break;
      case 'oceanico':
        if (A < 0.62) { rgb = mixRgb(sea, C_DEEP_OCEAN, 0.4 * (0.62 - A)); kSpec = 0.55; }
        else if (A < 0.7) { rgb = mixRgb(sea, accent, 0.6); kSpec = 0.25; }
        else rgb = mixRgb(land, accent, 0.3);
        break;
      case 'desertico': {
        const lat = Math.asin(clamp(qy, -1, 1));
        const streak = Math.sin(lat * 18 + B * 4) * 0.08;
        rgb = mixRgb(mixRgb(sea, land, 0.4 + 0.6 * A), accent, clamp(0.2 + streak, 0, 0.5)); kSpec = 0.04;
        break;
      }
      case 'ghiacciato':
        rgb = mixRgb([200, 220, 240], [240, 248, 255], 0.4 + 0.6 * A);
        if (B > 0.65) rgb = mixRgb(rgb, [120, 160, 200], 0.3);
        kSpec = 0.45;
        break;
      case 'vulcanico':
        if (B > 0.78) { rgb = mixRgb([255, 140, 40], [255, 220, 120], (B - 0.78) * 5); kSpec = 0; em = (B - 0.78) * 2.4; }
        else { rgb = mixRgb([20, 8, 4], [80, 30, 20], A); kSpec = 0.04; }
        break;
      case 'forestale':
        if (A < 0.45) { rgb = mixRgb(sea, land, 0.3); kSpec = 0.35; }
        else {
          const dense = mixRgb([30, 60, 36], [80, 130, 60], A);
          if (B > 0.74) { rgb = mixRgb(dense, [50, 110, 160], 0.5); kSpec = 0.25; }
          else rgb = mixRgb(dense, accent, 0.2);
        }
        break;
      case 'luna':
        rgb = mixRgb([90, 92, 98], [180, 184, 192], A);
        if (B > 0.62) { rgb = mixRgb(rgb, [55, 56, 64], 0.5); kSpec = 0.02; }
        break;
      default:   // terrestre
        if (A < 0.52) { rgb = mixRgb(sea, C_DEEP_SEA, (0.52 - A) * 0.6); kSpec = 0.55; }
        else if (A < 0.58) { rgb = mixRgb(sea, accent, 0.45); kSpec = 0.2; }
        else rgb = mixRgb(land, accent, clamp(0.3 + (A - 0.58) * 1.4, 0, 0.6));
    }
    return [rgb[0], rgb[1], rgb[2], kSpec, em];
  }

  /* Parametri della sfera (seed numerico, palette, rumore, crateri, flag),
     condivisi dal bake CPU e dallo shader GPU (src/gpu/planet-sphere.js):
     un'unica fonte deterministica dal seed del corpo. */
  function sphereParams(planet, body, lightDir, opts) {
    opts = opts || {};
    const def = BODY_TYPES[body.type] || BODY_TYPES.terrestre;
    const palette = def.palette || {};
    const seedNum = (function () {
      // hash del seed string in un intero
      let h = 2166136261;
      const s = planet.seed || body.seed || body.name;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
      return h | 0;
    })();
    // crateri: lista deterministica (per le lune); centro come versore 3D
    const craters = [];
    if (palette.craters) {
      const cRng = makeRng((planet.seed || body.seed) + ':craters');
      const cN = cRng.int(8, 16);
      for (let i = 0; i < cN; i++) {
        const cLat = cRng.range(-1.3, 1.3), cLon = cRng.range(-Math.PI, Math.PI);
        const cR = cRng.range(0.05, 0.14);   // raggio angolare (rad)
        const rim = cRng.range(0.85, 1.05);
        craters.push({
          lat: cLat, lon: cLon, r: cR, rim: rim,
          x: Math.cos(cLat) * Math.sin(cLon), y: Math.sin(cLat), z: Math.cos(cLat) * Math.cos(cLon),
          cosOuter: Math.cos(cR * rim)
        });
      }
    }
    const gas = body.type === 'gassoso' ? GAS_VARIANTS[body.variant || 0] : null;
    const tilt = (body.tilt || 0) % Math.PI;
    const noise = NOISE[body.type] || NOISE.terrestre;
    return {
      type: NOISE[body.type] ? body.type : 'terrestre', seedNum: seedNum, palette: palette,
      tilt: tilt,
      sea: palette.sea ? hexRgb(palette.sea) : [0, 0, 0],
      land: palette.land ? hexRgb(palette.land) : [0, 0, 0],
      accent: hexRgb(palette.accent || palette.land || '#000000'),
      gasBase: gas ? hexRgb(gas.base) : null, gasAlt: gas ? hexRgb(gas.alt) : null, gasSpot: gas ? hexRgb(gas.spot) : null,
      noiseA: noise[0].slice(), noiseB: noise[1].slice(),
      lightDir: lightDir.slice(),
      iceCaps: !!palette.iceCaps,
      craters: craters,
      clouds: (body.type === 'terrestre' || body.type === 'oceanico' || body.type === 'forestale') && !opts.noClouds,
      nightLights: !!opts.nightLights && body.type !== 'gassoso'
    };
  }

  /* Colore di un punto del disco (dx, dy in [-1,1], dentro il cerchio
     unitario). Scrive [r, g, b] 0-255 in `out`. Gemello di main() dello
     shader: stesso ordine di passi, stesse costanti. */
  function shadePixel(P, dx, dy, out) {
    const d2 = dx * dx + dy * dy;
    const dz = Math.sqrt(1 - d2);
    const cs = P._cs, sn = P._sn;
    const qx = dx, qy = dy * cs - dz * sn, qz = dy * sn + dz * cs;
    const seed = P.seedNum;
    const A = noiseAt(qx, qy, qz, P.noiseA, seed);
    const B = noiseAt(qx, qy, qz, P.noiseB, seed);
    const s = surface(P, qy, A, B);
    let r = s[0], g = s[1], b = s[2], kSpec = s[3];
    const em = s[4];

    const cr = P.craters;
    for (let i = 0; i < cr.length && i < 16; i++) {
      const c = cr[i];
      const cd = qx * c.x + qy * c.y + qz * c.z;
      if (cd > c.cosOuter) {
        const t = Math.acos(clamp(cd, -1, 1)) / c.r;
        if (t < 0.85) { const k = 0.55 * (1 - t); r += (40 - r) * k; g += (42 - g) * k; b += (50 - b) * k; }
        else { r += (220 - r) * 0.45; g += (222 - g) * 0.45; b += (230 - b) * 0.45; }
        break;
      }
    }
    const ay = Math.abs(dy);
    if (P.iceCaps && ay > 0.78) {
      const t = clamp((ay - 0.78) / 0.22, 0, 1);
      r += (245 - r) * t; g += (250 - g) * t; b += (255 - b) * t;
      kSpec = 0.35;
    }
    if (P.clouds) {
      const cl = fbm3(qx * 2.6 + 5.7, qy * 2.6, qz * 2.6, (seed + 217) | 0, 2);
      if (cl > 0.6) {
        const a = clamp((cl - 0.6) * 2.0, 0, 0.85);
        r += (250 - r) * a; g += (252 - g) * a; b += (255 - b) * a;
        kSpec = Math.max(kSpec - 0.1, 0);
      }
    }
    const L = P.lightDir;
    const diffuse = Math.pow(Math.max(0, dx * L[0] + dy * L[1] + dz * L[2]), 0.9);
    const light = 0.12 + 0.95 * diffuse;
    let spec = 0;
    if (kSpec > 0 && diffuse > 0) {
      const hx = L[0], hy = L[1], hz = L[2] + 1;
      const hl = Math.max(Math.sqrt(hx * hx + hy * hy + hz * hz), 1e-6);
      spec = Math.pow(Math.max(0, (dx * hx + dy * hy + dz * hz) / hl), 24) * kSpec;
    }
    let nl = 0;
    if (P.nightLights && diffuse < 0.15) {
      const lights = fbm3(qx * 9, qy * 9, qz * 9 + 9, (seed + 333) | 0, 2);
      if (lights > 0.66) nl = (lights - 0.66) * 3.5 * (0.15 - diffuse) * 6;
    }
    const limb = 0.55 + 0.45 * dz;
    out[0] = clamp((r * light + spec * 255 + em * 220 + 220 * nl) * limb, 0, 255);
    out[1] = clamp((g * light + spec * 240 + em * 140 + 180 * nl) * limb, 0, 255);
    out[2] = clamp((b * light + spec * 255 + em * 60 + 90 * nl) * limb, 0, 255);
  }

  /* ------------------------------------------------------------------
     BAKE CPU della sfera (ripiego senza WebGL2). Offscreen canvas `size`
     px con il disco (raggio 0.46 del lato), stessa resa dello shader.
     `lightDir`: versore verso la stella (lz > 0 = verso l'osservatore).
     ------------------------------------------------------------------ */
  function bakeSphere(planet, body, size, lightDir, opts) {
    const P = sphereParams(planet, body, lightDir, opts);
    P._cs = Math.cos(P.tilt); P._sn = Math.sin(P.tilt);
    const off = document.createElement('canvas');
    off.width = size; off.height = size;
    const octx = off.getContext('2d');
    const img = octx.createImageData(size, size);
    const data = img.data;
    const c = size / 2, r = size * 0.46;
    const px3 = [0, 0, 0];
    for (let py = 0; py < size; py++) {
      /* centro del pixel, come gl_FragCoord nello shader */
      const dy = (py + 0.5 - c) / r;
      for (let px = 0; px < size; px++) {
        const dx = (px + 0.5 - c) / r;
        const d2 = dx * dx + dy * dy;
        const idx = (py * size + px) * 4;
        if (d2 >= 1) { data[idx + 3] = 0; continue; }
        shadePixel(P, dx, dy, px3);
        data[idx] = px3[0]; data[idx + 1] = px3[1]; data[idx + 2] = px3[2];
        data[idx + 3] = 255 * clamp((1 - Math.sqrt(d2)) * r, 0, 1);   // antialias ~1 px
      }
    }
    octx.putImageData(img, 0, 0);
    return off;
  }

  /* ==================================================================
     PlanetView
     ================================================================== */
  class PlanetView {
    constructor() {
      this.canvas = null;
      this.ctx = null;
      this.container = null;
      this.system = null;
      this.body = null;
      this.planet = null;
      this.colony = null;
      this.onExit = null;
      this.onSelectMoon = null;
      this._navCdUntil = 0;            // decisione #80: cooldown tra livelli

      this.cssW = 0; this.cssH = 0; this.dpr = 1;
      this.scale = 1;       // moltiplicatore del raggio "fit"
      this.offX = 0; this.offY = 0;
      this.fitR = 1;

      this.tex = null;       // sfera del pianeta: { params, cpu, cache, side }
      this.moonTex = [];     // [{key, name, sphere, radius, orbit, angle}]
      /* Fase 4: 'webgl' (shader, src/gpu/planet-sphere.js) · 'pending'
         (chunk GPU in caricamento) · 'cpu' (bake su canvas 2D, ripiego). */
      this.backend = 'cpu';
      this.lightDir = [0.7, -0.4, 0.59];
      this.dust = [];

      this.pointers = new Map();
      this.dragging = false;
      this.dragMoved = false;
      this.lastPinchDist = 0;
      this.hoverMoonKey = null;

      this._onResize = this.resize.bind(this);
      this._raf = 0;
      this._needsRender = false;
    }

    mount(container, system, body, planet, colony, opts) {
      opts = opts || {};
      this.container = container;
      this.system = system;
      this.body = body;
      this.planet = planet;
      this.colony = colony;
      this.onExit = opts.onExit || null;
      this.onSelectMoon = opts.onSelectMoon || null;

      container.innerHTML = '';
      const canvas = document.createElement('canvas');
      canvas.className = 'planet-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Vista del pianeta ' + body.name);
      canvas.style.touchAction = 'none';
      container.appendChild(canvas);

      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');

      this._computeLightDir();
      this._bake();
      this._buildDust();
      this._bindEvents();

      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(this._onResize);
        this._ro.observe(container);
      } else {
        window.addEventListener('resize', this._onResize);
      }

      this.resize();
      return this;
    }

    destroy() {
      if (this._ro) { this._ro.disconnect(); this._ro = null; }
      else window.removeEventListener('resize', this._onResize);
      if (this._raf) cancelAnimationFrame(this._raf);
      if (this._gestureTimer) { clearTimeout(this._gestureTimer); this._gestureTimer = 0; }
      this._gesture = false;
      if (this.canvas) this.canvas.replaceWith(this.canvas.cloneNode(false));
      this.canvas = null;
      this.ctx = null;
      this._releaseSpheres();
    }

    /* Libera le cache 2D delle sfere (il renderer GPU è condiviso per la
       sessione e non ha risorse per-vista: vedi src/gpu/planet-sphere.js). */
    _releaseSpheres() {
      const free = function (sph) {
        if (!sph) return;
        if (sph.cache) { sph.cache.width = sph.cache.height = 0; sph.cache = null; }
        if (sph.cpu) { sph.cpu.width = sph.cpu.height = 0; sph.cpu = null; }
      };
      free(this.tex);
      for (let i = 0; i < this.moonTex.length; i++) free(this.moonTex[i].sphere);
      this.tex = null;
      this.moonTex = [];
    }

    /* Re-bake (es. quando la colonia abilita luci notturne). */
    refresh(colony) {
      this.colony = colony || this.colony;
      this._bake();
      this.requestRender();
    }

    /* Decisione #66: geometria proiettata della sfera (px, py centrali +
       raggio R + lightDir). Letta dal PlanetOverlay per posizionare i
       marker SVG strutture in coordinate schermo coerenti col bake. */
    getSphereGeometry() {
      const cx = this.cssW / 2;
      const cy = this.cssH / 2 + (this._cyOffset || 0);
      const R = this.fitR * this.scale;
      return {
        px: cx + this.offX,
        py: cy + this.offY,
        R: R,
        cssW: this.cssW,
        cssH: this.cssH,
        lightDir: this.lightDir ? this.lightDir.slice() : [0, 0, 1]
      };
    }

    _computeLightDir() {
      // luce dalla stella verso il pianeta: la direzione 2D nello spazio
      // del sistema è (-px, -py) normalizzata; aggiungiamo una componente
      // z positiva (osservatore davanti) per dare l'illuminazione frontale.
      const wp = (function () {
        const b = this.body;
        if (b.parentKey) {
          const parent = root.ORION.system.findBody(this.system, b.parentKey);
          const px = parent ? Math.cos(parent.angle) * parent.orbit : 0;
          const py = parent ? Math.sin(parent.angle) * parent.orbit : 0;
          return { x: px + Math.cos(b.angle) * b.moonOrbit, y: py + Math.sin(b.angle) * b.moonOrbit };
        }
        return { x: Math.cos(b.angle) * b.orbit, y: Math.sin(b.angle) * b.orbit };
      }).call(this);
      const d = Math.hypot(wp.x, wp.y) || 1;
      const lx = -wp.x / d, ly = -wp.y / d;
      // proiezione 3D: la luce ha una componente z fissa positiva
      const lz = 0.55;
      const ln = Math.sqrt(lx * lx + ly * ly + lz * lz);
      this.lightDir = [lx * 0.85 / ln + lx * 0.0, ly * 0.85 / ln, lz / ln];
      // riscalo per avere modulo 1
      const m = Math.hypot.apply(null, this.lightDir) || 1;
      this.lightDir = [this.lightDir[0] / m, this.lightDir[1] / m, this.lightDir[2] / m];
    }

    _bake() {
      this._releaseSpheres();
      this._chooseBackend();
      const nightLights = !!(this.colony && this.colony.colonized);
      this.tex = this._makeSphere(this.planet, this.body, 360, { nightLights: nightLights });

      // lune (in piccolo) — solo se il corpo principale le ha
      if (this.body.moons && this.body.moons.length) {
        for (let i = 0; i < this.body.moons.length; i++) {
          const m = this.body.moons[i];
          const fakePlanet = { seed: m.seed + ':planet', advanced: [] };
          // luna eredita una palette generica (palette del tipo "luna")
          this.moonTex.push({
            key: m.key, name: m.name,
            sphere: this._makeSphere(fakePlanet, m, 96, { noClouds: true }),
            radius: 0.10 + i * 0.018,             // raggio visivo relativo al pianeta
            orbit: 0.78 + i * 0.18,               // orbita relativa al raggio pianeta
            angle: m.angle
          });
        }
      }
    }

    _makeSphere(planet, body, cpuSize, opts) {
      return {
        planet: planet, body: body, cpuSize: cpuSize, opts: opts,
        params: sphereParams(planet, body, this.lightDir, opts),
        cpu: null, cache: null, side: 0
      };
    }

    _chooseBackend() {
      const gpu = root.ORION.gpu;
      if (gpu && gpu.planet && gpu.planet.available()) { this.backend = 'webgl'; return; }
      if (gpu && gpu.loadPlanet && !gpu.planetError && !(gpu.planet && !gpu.planet.available())) {
        this.backend = 'pending';
        const self = this;
        gpu.loadPlanet().then(function (m) {
          if (!self.canvas || self.backend !== 'pending') return;
          self.backend = (m && m.available()) ? 'webgl' : 'cpu';
          self.requestRender();
        });
        return;
      }
      this.backend = 'cpu';
    }

    /* Immagine della sfera pronta per drawImage, al lato `sidePx` (device px).
       GPU: ridisegna solo se la dimensione cambia molto (zoom), poi copia nella
       cache 2D. CPU: bake una volta a risoluzione fissa (comportamento storico). */
    _sphereImage(sph, sidePx) {
      if (!sph) return null;
      if (this.backend === 'pending') return null;
      if (this.backend === 'webgl') {
        const gpu = root.ORION.gpu && root.ORION.gpu.planet;
        const want = Math.min(gpu ? gpu.maxSide() : 2048, Math.max(16, Math.ceil(sidePx)));
        /* A2: durante un gesto di zoom si scala la cache esistente (nessun
           ridisegno → nessuno scatto); a fine gesto (_settleGesture) si
           ridisegna una volta alla risoluzione giusta, con isteresi. */
        if (sph.cache && (this._gesture || (want <= sph.side * 1.15 && want >= sph.side * 0.6))) return sph.cache;
        const src = gpu ? gpu.renderSphere(sph.params, want) : null;
        if (src) {
          if (!sph.cache) sph.cache = document.createElement('canvas');
          sph.cache.width = want; sph.cache.height = want;
          const cctx = sph.cache.getContext('2d');
          cctx.clearRect(0, 0, want, want);
          cctx.drawImage(src, 0, 0, want, want);
          sph.side = want;
          return sph.cache;
        }
        this.backend = 'cpu';   // contesto perso o renderer assente → ripiego
      }
      if (!sph.cpu) sph.cpu = bakeSphere(sph.planet, sph.body, sph.cpuSize, this.lightDir, sph.opts);
      return sph.cpu;
    }

    _buildDust() {
      const rng = makeRng((this.planet.seed || this.body.seed) + ':vbg');
      this.dust = [];
      for (let i = 0; i < 220; i++) {
        const m = Math.pow(rng.float(), 3);
        this.dust.push({
          x: rng.range(-1.6, 1.6), y: rng.range(-1.0, 1.0),
          size: 0.4 + m * 1.4, alpha: 0.10 + m * 0.55,
          warm: rng.chance(0.35)
        });
      }
    }

    resize() {
      if (!this.canvas || !this.container) return;
      const rect = this.container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const hadFit = this.cssW > 0;
      this.cssW = w; this.cssH = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      /* M07.2 iter 3: la sfera si dimensiona sull'altezza EFFETTIVA della
         scena (centrale) — sottrae top breadcrumb (~56px) e bottom band
         del deck (popolazione+strutture+cronaca, ~190px) se il deck è
         montato. cy viene shiftato verso l'alto della metà del reserve
         così la sfera resta visivamente al centro della porzione visibile.
         Misura il deck via DOM se presente. */
      const topReserve = 56;
      let bottomReserve = 0;
      const deck = document.querySelector('.colony-deck:not([hidden])');
      if (deck) {
        const struct = deck.querySelector('.deck-structures');
        if (struct) bottomReserve = struct.getBoundingClientRect().height + 18;
        else bottomReserve = 190; /* fallback se misurazione non disponibile */
      }
      const effH = Math.max(140, h - topReserve - bottomReserve);
      this.fitR = Math.min(w, effH) * 0.36;
      this._cyOffset = -bottomReserve / 2 + topReserve / 2;
      if (!hadFit) this.resetView();
      this.requestRender();
    }

    resetView() {
      this.scale = 1;
      this.offX = 0; this.offY = 0;
      this.requestRender();
    }

    /* ---- input ---- */
    _bindEvents() {
      const c = this.canvas;
      c.addEventListener('pointerdown', this._onPointerDown.bind(this));
      c.addEventListener('pointermove', this._onPointerMove.bind(this));
      c.addEventListener('pointerup', this._onPointerUp.bind(this));
      c.addEventListener('pointercancel', this._onPointerUp.bind(this));
      c.addEventListener('pointerleave', this._onPointerLeave.bind(this));
      c.addEventListener('wheel', this._onWheel.bind(this), { passive: false });
      c.addEventListener('dblclick', this._onDblClick.bind(this));
    }
    _localPos(e) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    _onPointerDown(e) {
      this.canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, this._localPos(e));
      this.dragging = true; this.dragMoved = false;
      if (this.pointers.size === 2) this.lastPinchDist = this._pinchDist();
    }
    _onPointerMove(e) {
      const p = this._localPos(e);
      if (!this.pointers.has(e.pointerId)) {
        const mk = this._pickMoon(p.x, p.y);
        if (mk !== this.hoverMoonKey) {
          this.hoverMoonKey = mk;
          this.canvas.style.cursor = mk ? 'pointer' : 'grab';
          this.requestRender();
        }
        return;
      }
      const prev = this.pointers.get(e.pointerId);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) {
        const d = this._pinchDist();
        if (this.lastPinchDist > 0) {
          const k = d / this.lastPinchDist;
          /* decisione #80 — pinch-out contro il muro → risali al sistema. */
          if (k < 1 && this.scale <= 0.5 + 1e-3 && this._navReady() && this.onExit) {
            this._armNavCd(); this.onExit(); return;
          }
          this.scale = clamp(this.scale * k, 0.5, 3.5);
          this._markGesture();
        }
        this.lastPinchDist = d;
        this.dragMoved = true;
        this.requestRender();
        return;
      }
      const dx = p.x - prev.x, dy = p.y - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 1) this.dragMoved = true;
      this.offX += dx; this.offY += dy;
      this.requestRender();
    }
    _onPointerUp(e) {
      const p = this._localPos(e);
      const wasDrag = this.dragMoved;
      this.pointers.delete(e.pointerId);
      if (this.canvas.hasPointerCapture && this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      if (this.pointers.size < 2) this.lastPinchDist = 0;
      if (this.pointers.size === 0) this.dragging = false;
      if (!wasDrag) {
        const mk = this._pickMoon(p.x, p.y);
        if (mk && this.onSelectMoon) this.onSelectMoon(mk);
      }
    }
    _onPointerLeave() { if (this.hoverMoonKey) { this.hoverMoonKey = null; this.requestRender(); } }
    _navReady() { return this._now() >= this._navCdUntil; }
    _armNavCd() { this._navCdUntil = this._now() + 450; }
    _now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

    /* A2: segna un gesto di zoom in corso; 180 ms dopo l'ultimo evento il
       gesto è finito e un solo render ridisegna la sfera alla risoluzione
       giusta. Timer singolo, niente loop rAF. */
    _markGesture() {
      this._gesture = true;
      if (this._gestureTimer) clearTimeout(this._gestureTimer);
      this._gestureTimer = setTimeout(this._settleGesture.bind(this), 180);
    }
    _settleGesture() {
      this._gestureTimer = 0;
      this._gesture = false;
      if (this.canvas) this.requestRender();
    }

    _onWheel(e) {
      e.preventDefault();
      this._markGesture();
      const k = Math.pow(1.0015, -e.deltaY);
      /* decisione #80 — contro il muro dello zoom OUT → risali al sistema. */
      if (k < 1 && this.scale <= 0.5 + 1e-3 && this._navReady() && this.onExit) {
        this._armNavCd(); this.onExit(); return;
      }
      this.scale = clamp(this.scale * k, 0.5, 3.5);
      this.requestRender();
    }
    _onDblClick(e) {
      e.preventDefault();
      const p = this._localPos(e);
      const mk = this._pickMoon(p.x, p.y);
      if (mk && this.onSelectMoon) { this.onSelectMoon(mk); return; }
      if (this.onExit) this.onExit();
    }
    _pinchDist() {
      const pts = Array.from(this.pointers.values());
      const dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
      return Math.sqrt(dx * dx + dy * dy);
    }
    _pickMoon(sx, sy) {
      if (!this.moonTex.length) return null;
      const r = this.fitR * this.scale;
      const cx = this.cssW / 2 + this.offX, cy = this.cssH / 2 + (this._cyOffset || 0) + this.offY;
      for (let i = 0; i < this.moonTex.length; i++) {
        const m = this.moonTex[i];
        const mx = cx + Math.cos(m.angle) * r * m.orbit;
        const my = cy + Math.sin(m.angle) * r * m.orbit;
        const mr = r * m.radius;
        const dx = sx - mx, dy = sy - my;
        if (dx * dx + dy * dy <= (mr + 8) * (mr + 8)) return m.key;
      }
      return null;
    }

    /* ---- render ---- */
    requestRender() {
      if (this._needsRender) return;
      this._needsRender = true;
      this._raf = requestAnimationFrame(this.render.bind(this));
    }

    render() {
      this._needsRender = false;
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.cssW, this.cssH);

      // sfondo: polvere stellare. cy shiftato verso l'alto in base al
      // reserve del deck (M07.2 iter 3) — la sfera resta al centro della
      // porzione visibile, non del canvas raw.
      const cx = this.cssW / 2, cy = this.cssH / 2 + (this._cyOffset || 0);
      for (let i = 0; i < this.dust.length; i++) {
        const d = this.dust[i];
        const x = cx + d.x * this.fitR * 1.6;
        const y = cy + d.y * this.fitR * 1.6;
        ctx.fillStyle = d.warm ? hexA('#ffe6b0', d.alpha) : hexA('#cfe0ff', d.alpha);
        ctx.fillRect(x, y, d.size, d.size);
      }

      // raggio del pianeta (fit + zoom + offset)
      const R = this.fitR * this.scale;
      const px = cx + this.offX, py = cy + this.offY;

      // bagliore stellare verso la luce (sfondo)
      this._starGlow(ctx, px, py, R);

      // anello atmosferico esterno (alone) per i corpi con atmosfera
      const palette = (BODY_TYPES[this.body.type] || {}).palette || {};
      if (palette.atmosphere) {
        const ag = ctx.createRadialGradient(px, py, R * 0.95, px, py, R * 1.18);
        ag.addColorStop(0, hexA(palette.atmosphere, 0.45));
        ag.addColorStop(1, hexA(palette.atmosphere, 0));
        ctx.fillStyle = ag;
        ctx.beginPath(); ctx.arc(px, py, R * 1.18, 0, Math.PI * 2); ctx.fill();
      }

      // pianeta (blit della sfera: cache GPU o bake CPU)
      if (this.tex) {
        const sz = R * 2 / 0.92;   // il bake usa r=size*0.46 → riscala perché 2R = diametro
        const img = this._sphereImage(this.tex, sz * this.dpr);
        if (img) ctx.drawImage(img, px - sz / 2, py - sz / 2, sz, sz);
        else this._placeholderDisc(ctx, px, py, R);
      }

      // anelli (gassosi grandi) — opzionali deterministici
      if (this.body.type === 'gassoso' && (this.body.variant != null && this.body.variant % 2 === 1)) {
        this._drawRings(ctx, px, py, R);
      }

      // lune in orbita
      for (let i = 0; i < this.moonTex.length; i++) {
        const m = this.moonTex[i];
        const mx = px + Math.cos(m.angle) * R * m.orbit;
        const my = py + Math.sin(m.angle) * R * m.orbit;
        const mR = R * m.radius;
        // orbita sottile
        ctx.strokeStyle = 'rgba(120,150,220,0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(px, py, R * m.orbit, 0, Math.PI * 2); ctx.stroke();
        const msz = mR * 2 / 0.92;
        const mimg = this._sphereImage(m.sphere, msz * this.dpr);
        if (mimg) ctx.drawImage(mimg, mx - msz / 2, my - msz / 2, msz, msz);
        else this._placeholderDisc(ctx, mx, my, mR);
        // label
        if (m.key === this.hoverMoonKey || mR > 18) {
          ctx.fillStyle = m.key === this.hoverMoonKey ? 'rgba(255,200,120,0.95)' : 'rgba(216,226,255,0.75)';
          ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 3;
          ctx.fillText(m.name, mx, my + mR + 13);
          ctx.shadowBlur = 0;
        }
      }

      /* M07.2 polish (decisione #44): nome pianeta + tipo + stato colonia
         vivono ora nella breadcrumb estesa e nei widget della Plancia.
         I badge canvas (titleBadge/infoBadge) sono stati rimossi per
         evitare ridondanza visiva. Le funzioni restano definite ma non
         più chiamate da render(). */

      /* Decisione #66: dopo ogni render notifica l'overlay SVG così
         riallinea marker e ring alla nuova geometria (resize/pan/zoom). */
      if (root.ORION && root.ORION.planetOverlay && root.ORION.planetOverlay.sync) {
        root.ORION.planetOverlay.sync();
      }
    }

    /* Disco piatto mentre il chunk GPU finisce di caricare (raro: è
       precaricato a riposo dopo il boot). */
    _placeholderDisc(ctx, x, y, R) {
      ctx.fillStyle = 'rgba(60,70,84,0.55)';
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    }

    _starGlow(ctx, px, py, R) {
      // direzione verso la stella nello schermo: la luce viene da (lx,ly,…)
      const sx = px + this.lightDir[0] * R * 5;
      const sy = py + this.lightDir[1] * R * 5;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 6);
      g.addColorStop(0, 'rgba(255,230,170,0.16)');
      g.addColorStop(1, 'rgba(255,230,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, R * 6, 0, Math.PI * 2); ctx.fill();
    }

    _drawRings(ctx, cx, cy, R) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.body.tilt || 0.35);
      ctx.scale(1, 0.32);
      const ringInner = R * 1.25, ringOuter = R * 1.85;
      const rng = makeRng(this.body.seed + ':rings');
      for (let i = 0; i < 22; i++) {
        const r0 = lerp(ringInner, ringOuter, i / 22);
        const r1 = lerp(ringInner, ringOuter, (i + 0.7) / 22);
        ctx.strokeStyle = 'rgba(' + (180 + rng.int(0, 40)) + ',' + (165 + rng.int(0, 30)) + ',' + (130 + rng.int(0, 30)) + ',' + rng.range(0.18, 0.55) + ')';
        ctx.lineWidth = (r1 - r0);
        ctx.beginPath(); ctx.arc(0, 0, (r0 + r1) / 2, -Math.PI, 0); ctx.stroke();
      }
      // anteriore (sopra il pianeta) — un sottile arco
      for (let i = 0; i < 22; i++) {
        const r0 = lerp(ringInner, ringOuter, i / 22);
        const r1 = lerp(ringInner, ringOuter, (i + 0.7) / 22);
        ctx.strokeStyle = 'rgba(' + (180 + rng.int(0, 40)) + ',' + (165 + rng.int(0, 30)) + ',' + (130 + rng.int(0, 30)) + ',' + rng.range(0.10, 0.35) + ')';
        ctx.lineWidth = (r1 - r0);
        ctx.beginPath(); ctx.arc(0, 0, (r0 + r1) / 2, 0, Math.PI); ctx.stroke();
      }
      ctx.restore();
    }

    _titleBadge(ctx, x, y) {
      ctx.font = '600 14px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(216,226,255,0.95)';
      ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 4;
      ctx.fillText(this.body.name, x, y);
      ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = 'rgba(154,166,204,0.85)';
      const def = BODY_TYPES[this.body.type] || {};
      ctx.fillText(def.label || this.body.type, x, y + 16);
      ctx.shadowBlur = 0;
    }

    _infoBadge(ctx) {
      const lines = [];
      const col = this.colony;
      if (col && col.colonized) lines.push(col.isHomeBase ? '★ PIANETA BASE' : '◉ COLONIZZATO');
      else lines.push('○ NON COLONIZZATO');
      lines.push('Slot: ' + this.planet.slots);
      if (this.planet.popCap > 0) lines.push('Cap demografico: ' + this.planet.popCap + ' livelli');
      else lines.push('Solo estrazione');

      ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      const pad = 10, x = 14, y = 14;
      const w = 170, h = lines.length * 16 + pad * 2 - 4;
      ctx.fillStyle = 'rgba(8,11,26,0.55)';
      ctx.strokeStyle = 'rgba(120,150,220,0.3)';
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      ctx.fillStyle = 'rgba(216,226,255,0.92)';
      for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x + pad, y + pad + i * 16);
    }
  }

  root.ORION = root.ORION || {};
  root.ORION.PlanetView = PlanetView;
  root.ORION.planetTex = { bakeSphere: bakeSphere, sphereParams: sphereParams };   // esposta per debug/bench
})(typeof window !== 'undefined' ? window : this);
