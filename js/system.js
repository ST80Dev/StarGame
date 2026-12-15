/* =====================================================================
   ORION EMPIRES — system.js
   Modulo M03: generazione procedurale dell'INTERNO di un sistema
   stellare (GDD §6).

   Coerente con la strategia seed+delta (decisione #5): la struttura
   dell'interno è interamente DERIVATA dal seed della galassia + l'id del
   sistema (`<seed>:sys:<id>`), quindi NON va salvata — si rigenera
   identica. Nessun costo di salvataggio.

   La stella deriva dal tipo già scelto in M02 (`galaxy.systems[id].star`:
   gialla/arancione/rossa/bianca/blu/binaria), così la vista interna è
   coerente con il colore del nodo sulla mappa.

   Scope M03: struttura + dati base dei corpi (§6.1/§6.3). La gestione e
   la colonizzazione del pianeta (popolazione, risorse, edifici) è M04.
   ===================================================================== */
'use strict';

(function (root) {
  const makeRng = root.ORION.rng.makeRng;

  const SCHEMA_VERSION = 1;

  /* Numerali romani per la designazione dei corpi (Vega I, Vega II…). */
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const MOON_LETTERS = ['A', 'B', 'C', 'D'];

  /* ------------------------------------------------------------------
     Caratteristiche fisiche delle stelle (mappa dai tipi M02).
     `rel` = raggio relativo; `world` lo scala in unità-mondo (orbite ≤ 1).
     ------------------------------------------------------------------ */
  const STAR_PHYS = {
    yellow: { label: 'Nana gialla',    color: '#ffd86b', rel: 1.00 },
    orange: { label: 'Nana arancione', color: '#ffae5c', rel: 0.86 },
    red:    { label: 'Gigante rossa',  color: '#ff6f5c', rel: 1.70 },
    white:  { label: 'Nana bianca',    color: '#dfe9ff', rel: 0.52 },
    blue:   { label: 'Stella blu',     color: '#7fb6ff', rel: 1.45 }
  };

  /* ------------------------------------------------------------------
     Tipi di corpo celeste (§6.3) — vantaggi/svantaggi dal GDD + palette
     per la resa procedurale (NASA/Visions, decisione #8).
       cat: rocky | gas | moon | belt
     ------------------------------------------------------------------ */
  const BODY_TYPES = {
    terrestre: {
      label: 'Pianeta terrestre', cat: 'rocky', habitable: true,
      vantaggi: 'Agricoltura, popolazione alta', svantaggi: 'Risorse minerali medie',
      palette: { sea: '#27598f', land: '#3f8a55', accent: '#6fb56a', atmosphere: '#aee0ff' }
    },
    desertico: {
      label: 'Pianeta desertico', cat: 'rocky', habitable: true,
      vantaggi: 'Minerali abbondanti, rarità', svantaggi: 'Cibo scarso, caldo estremo',
      palette: { sea: '#a96f38', land: '#c98a4b', accent: '#e6b878', atmosphere: '#ffdca0' }
    },
    oceanico: {
      label: 'Pianeta oceanico', cat: 'rocky', habitable: true,
      vantaggi: 'Acqua abbondante, biochimica', svantaggi: 'Costruzioni costose',
      palette: { sea: '#1f5aa0', land: '#2f74c0', accent: '#7fc6ea', atmosphere: '#bfe6ff' }
    },
    ghiacciato: {
      label: 'Pianeta ghiacciato', cat: 'rocky', habitable: true,
      vantaggi: 'Risorse criogeniche, rarità', svantaggi: 'Energia costosa, lento',
      palette: { sea: '#a9c9e6', land: '#cfe6f5', accent: '#ffffff', atmosphere: '#eaf6ff', iceCaps: true }
    },
    vulcanico: {
      label: 'Pianeta vulcanico', cat: 'rocky', habitable: true,
      vantaggi: 'Energia geotermica, metalli pesanti', svantaggi: 'Instabile, pericoloso',
      palette: { sea: '#3a1813', land: '#5a241c', accent: '#ff6a2a', atmosphere: '#ff8a4c', lava: true }
    },
    forestale: {
      label: 'Pianeta forestale', cat: 'rocky', habitable: true,
      vantaggi: 'Biomassa, farmaceutici', svantaggi: 'Minerali scarsi',
      palette: { sea: '#1f5a39', land: '#2f7a44', accent: '#7fbf5c', atmosphere: '#cfeec0' }
    },
    gassoso: {
      label: 'Gigante gassoso', cat: 'gas', habitable: false,
      vantaggi: 'Elio-3, gas rari', svantaggi: 'Non abitabile, solo estrazione orbitale',
      palette: { bands: true }   // colore scelto per-corpo (varianti sotto)
    },
    /* Redesign lune 2026 (richiesta utente): la luna NON è più colonizzabile.
       Competeva male coi pianeti (14 slot, pop cap 3) ed era una brutta copia
       di un mondo vero. Ora è un GIACIMENTO A PANIERE non abitabile — si estrae
       (flotta estrattore o stazione ancorata) un paniere proporzionale a tutti
       i suoi potenziali, più uno strato di risorse avanzate sbloccato dallo
       scan dell'Osservatorio. `habitable:false` è lo switch unico: disattiva
       il bottone Colonizza (main.js), il flag colonizable (fleet-target.js) e
       mostra il badge "Non abitabile". L'estrazione passa da anomaly.js
       (BODY_GIACIMENTO.luna). I corpi prime d'origine restano rocky-only
       (galaxy.pickBestHabitableBody), quindi nessun impatto su home/AI. */
    luna: {
      label: 'Luna', cat: 'moon', habitable: false,
      vantaggi: 'Estrazione a paniere (tutte le risorse in proporzione)', svantaggi: 'Non colonizzabile, gravità bassa',
      palette: { sea: '#7c8290', land: '#9aa0ad', accent: '#c2c8d2', craters: true }
    },
    cintura: {
      label: 'Cintura asteroidale', cat: 'belt', habitable: false,
      vantaggi: 'Minerali puri, metalli rari', svantaggi: 'Solo estrazione, non abitabile',
      palette: { rock: '#b6a888' }
    }
  };

  /* Varianti cromatiche dei giganti gassosi (tan / salmone / verdino). */
  const GAS_VARIANTS = [
    { base: '#c8ad77', alt: '#a98a56', spot: '#e6d3a2' },
    { base: '#c08a72', alt: '#9a5e50', spot: '#e8b6a0' },
    { base: '#8fae9a', alt: '#5f8474', spot: '#cfe6d6' },
    { base: '#b59ac8', alt: '#7d5e96', spot: '#e0cdf0' }
  ];

  /* Anomalie spaziali opzionali (§6.1). */
  const ANOMALY_KINDS = {
    detriti: { label: 'Campo di detriti', desc: 'Relitti e frammenti in deriva: insidie alla navigazione, possibili recuperi.' },
    nebulosa: { label: 'Nebulosa locale', desc: 'Gas denso che acceca i sensori: effetti su scansioni ed esplorazione.' },
    reliquie: { label: 'Reliquie antiche', desc: 'Tracce di una civiltà perduta: potenziali tecnologie uniche.' }
  };

  /* ------------------------------------------------------------------
     CONFIGURAZIONI DI SISTEMA (decisione #52 §6.1, algoritmo V2).
     8 archetipi con frequenze tarate (somma = 100). Determina la
     composizione dei corpi del sistema dalla generazione, prima del
     placement orbitale. La preferenza di zona resta morbida (70/30):
     ogni body riceve PRIMA un "ruolo" dalla config, POI una posizione
     orbitale dove il 70% delle volte rispetta la preferenza fisica e il
     30% ammette anomalia (vulcanico esterno, ghiacciato interno, ecc.).
     ------------------------------------------------------------------ */
  const SYSTEM_CONFIGS = {
    'single-prime':      { weight: 45, label: 'Standard single-prime', desc: '1 abitabile + estrattivi + gassosi' },
    'prime-marginal':    { weight: 25, label: 'Prime + marginale',     desc: '1 prime + 1 marginale (×0.75 slot/pop)' },
    'double-prime':      { weight: 8,  label: 'Doppio prime',          desc: '2 abitabili distinti' },
    'triple-prime':      { weight: 2,  label: 'Triplo prime (raro)',   desc: 'Sistema "paradiso", bersaglio strategico' },
    'no-prime':          { weight: 10, label: 'Senza prime',           desc: 'Solo estrattivi/gassosi' },
    'metalliferous':     { weight: 5,  label: 'Metallifero anomalo',   desc: '4-6 vulcanici/desertici, +50% potenziali metallo' },
    'mist-system':       { weight: 3,  label: 'Sistema delle nebbie',  desc: '3-5 gassosi + lune' },
    'physical-oddity':   { weight: 2,  label: 'Stranezza fisica',      desc: 'Configurazione irregolare' }
  };
  const PRIME_TYPES = ['terrestre', 'oceanico', 'forestale'];   /* candidati per i prime/marginali §6.3 */
  const EXTRACTIVE_TYPES = ['desertico', 'vulcanico', 'ghiacciato'];
  const FILLER_TYPES = ['gassoso', 'cintura'];

  /* Pesco una configurazione deterministicamente dal RNG. */
  function pickSystemConfig(rng) {
    let total = 0;
    const keys = Object.keys(SYSTEM_CONFIGS);
    for (let i = 0; i < keys.length; i++) total += SYSTEM_CONFIGS[keys[i]].weight;
    let r = rng.float() * total;
    for (let i = 0; i < keys.length; i++) {
      r -= SYSTEM_CONFIGS[keys[i]].weight;
      if (r <= 0) return keys[i];
    }
    return 'single-prime';
  }

  /* Compone l'elenco dei "ruoli" (tipi-corpo + flag marginale) per una
     configurazione. La posizione orbitale viene assegnata dopo. Ritorna un
     array di { type, marginal?:bool, role:string } di lunghezza 5-10. */
  function composeBodies(config, rng) {
    const out = [];
    function pushPrime(marginal) {
      out.push({ type: PRIME_TYPES[rng.int(0, PRIME_TYPES.length - 1)], marginal: !!marginal, role: marginal ? 'marginal' : 'prime' });
    }
    function pushExtractive() {
      out.push({ type: EXTRACTIVE_TYPES[rng.int(0, EXTRACTIVE_TYPES.length - 1)], role: 'extractive' });
    }
    function pushFiller() {
      out.push({ type: FILLER_TYPES[rng.int(0, FILLER_TYPES.length - 1)], role: 'filler' });
    }

    switch (config) {
      case 'single-prime': {
        const n = rng.int(5, 8);
        pushPrime(false);
        for (let i = 1; i < n; i++) {
          if (i <= 2 || rng.chance(0.5)) pushExtractive();
          else pushFiller();
        }
        break;
      }
      case 'prime-marginal': {
        const n = rng.int(6, 9);
        pushPrime(false);
        pushPrime(true);
        for (let i = 2; i < n; i++) {
          if (rng.chance(0.6)) pushExtractive(); else pushFiller();
        }
        break;
      }
      case 'double-prime': {
        const n = rng.int(6, 9);
        pushPrime(false);
        pushPrime(false);
        for (let i = 2; i < n; i++) {
          if (rng.chance(0.55)) pushExtractive(); else pushFiller();
        }
        break;
      }
      case 'triple-prime': {
        const n = rng.int(7, 10);
        pushPrime(false);
        pushPrime(false);
        pushPrime(false);
        for (let i = 3; i < n; i++) {
          if (rng.chance(0.5)) pushExtractive(); else pushFiller();
        }
        break;
      }
      case 'no-prime': {
        const n = rng.int(5, 8);
        for (let i = 0; i < n; i++) {
          if (rng.chance(0.55)) pushExtractive(); else pushFiller();
        }
        break;
      }
      case 'metalliferous': {
        const n = rng.int(4, 6);
        for (let i = 0; i < n; i++) {
          out.push({ type: rng.chance(0.6) ? 'vulcanico' : 'desertico', role: 'extractive', metalRich: true });
        }
        break;
      }
      case 'mist-system': {
        const n = rng.int(3, 5);
        for (let i = 0; i < n; i++) {
          out.push({ type: 'gassoso', role: 'filler' });
        }
        // pad a min 5 con qualche luna implicita? No, le lune escono dal moonCount
        break;
      }
      case 'physical-oddity': {
        /* Es. tutti ghiacciati attorno a stella calda, o tutti vulcanici in
           giro a una nana bianca: configurazione "rotta" → 5-9 tutti dello
           stesso tipo "fuori posto". */
        const odd = rng.pick(['ghiacciato', 'vulcanico', 'forestale']);
        const n = rng.int(5, 9);
        for (let i = 0; i < n; i++) {
          out.push({ type: odd, role: 'oddity', physOddity: true });
        }
        break;
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------
     Stella/e centrali. Le binarie (§6.1) sono due componenti attorno al
     baricentro comune; i pianeti orbitano il baricentro (circumbinari).
     ------------------------------------------------------------------ */
  function buildStars(rng, starKind) {
    if (starKind === 'binary') {
      const comps = ['yellow', 'orange', 'red', 'white', 'blue'];
      const a = rng.pick(comps);
      let b = rng.pick(comps);
      const A = STAR_PHYS[a], B = STAR_PHYS[b];
      return {
        binary: true,
        label: 'Binaria · ' + A.label + ' + ' + B.label,
        sep: rng.range(0.07, 0.11),
        members: [
          { kind: a, label: A.label, color: A.color, radius: 0.050 * A.rel },
          { kind: b, label: B.label, color: B.color, radius: 0.050 * B.rel }
        ]
      };
    }
    const P = STAR_PHYS[starKind] || STAR_PHYS.yellow;
    return {
      binary: false,
      label: P.label,
      sep: 0,
      members: [{ kind: starKind, label: P.label, color: P.color, radius: 0.075 * P.rel }]
    };
  }

  /* Raggi orbitali crescenti e spaziati, normalizzati nell'intervallo
     [0.18, 0.95] dello spazio-mondo del sistema. */
  function orbitRadii(rng, n) {
    const raw = [];
    let r = 0;
    for (let i = 0; i < n; i++) { r += rng.range(0.09, 0.17); raw.push(r); }
    const lo = raw[0], hi = raw[n - 1];
    const span = hi - lo || 1;
    return raw.map(function (x) { return 0.18 + ((x - lo) / span) * (0.95 - 0.18); });
  }

  /* ==================================================================
     GENERAZIONE DELL'INTERNO (immutabile, derivata dal seed)

     Decisione #52 §6.1: 5-10 corpi per 8 configurazioni di sistema
     + marginali + 70/30 preferenze orbitali. (L'algoritmo V1 per i save
     legacy è stato rimosso con il reset dello schema, Revisione 2026.)
     ================================================================== */
  function generate(galaxy, systemId, opts) {
    return generateV2(galaxy, systemId, opts);
  }

  /* --- V2 (decisione #52 §6.1): 5-10 corpi con 8 configurazioni +
     marginali (×0.75 in planet.js) + 70/30 preferenze orbitali. --- */
  function generateV2(galaxy, systemId, opts) {
    const sys = galaxy.systems[systemId];
    const seedBase = galaxy.seed + ':sys:' + systemId;
    const rng = makeRng(seedBase);
    const stars = buildStars(rng, sys.star);

    /* Pesca la configurazione. Il sistema d'origine forza single-prime per
       garantire un mondo ospitale §5.1/§6.2 (eredità V1). `opts.forceHome`
       consente all'anteprima della scelta colonia (M06.5) di generare il
       candidato ESATTAMENTE come sarà in-game una volta diventato home —
       così nomi/corpi/bodyKey coincidono (decisione #64 / fix WYSIWYG). */
    const isHome = (opts && opts.forceHome) || systemId === galaxy.homeId;
    const config = isHome ? 'single-prime' : pickSystemConfig(rng);
    const configDef = SYSTEM_CONFIGS[config];

    /* Componi i corpi (ruoli + tipi astratti). */
    let bodyDescs = composeBodies(config, rng);
    /* Cap pad: assicurati di stare nel range 5-10. */
    while (bodyDescs.length < 5) {
      bodyDescs.push({ type: rng.chance(0.6) ? 'cintura' : 'gassoso', role: 'filler' });
    }
    if (bodyDescs.length > 10) bodyDescs = bodyDescs.slice(0, 10);

    /* Placement orbitale con 70/30: 70% delle volte rispetta la preferenza
       per zona orbitale del tipo, 30% lo lascia "fuori posto" (anomalia
       fisica). Strategia: ordino i corpi in modo che i tipi "interni" stiano
       avanti e gli "esterni" dietro per il 70% dei casi; per il 30% li
       shufflo. */
    if (rng.chance(0.7)) {
      bodyDescs.sort(function (a, b) {
        return zonePreferenceOrder(a.type) - zonePreferenceOrder(b.type);
      });
    } else {
      bodyDescs = rng.shuffle(bodyDescs.slice());
    }

    const count = bodyDescs.length;
    const radii = orbitRadii(rng, count);
    const themePack = root.ORION.names.bodyNamesForSystem(rng);

    let habitableSlot = -1, bestHabT = Infinity;
    const bodies = [];
    for (let i = 0; i < count; i++) {
      const desc = bodyDescs[i];
      const def = BODY_TYPES[desc.type];
      const t = count > 1 ? i / (count - 1) : 0.5;
      const childSeed = seedBase + ':b' + i;
      const properName = themePack.names[i % themePack.names.length];
      const body = {
        key: 'b' + i,
        index: i,
        type: desc.type,
        name: properName,
        designation: ROMAN[i],
        systemName: sys.name,
        orbit: radii[i],
        angle: rng.range(0, Math.PI * 2),
        seed: childSeed,
        moons: [],
        role: desc.role,
        marginal: !!desc.marginal,
        metalRich: !!desc.metalRich,
        physOddity: !!desc.physOddity
      };
      if (def.cat === 'belt') {
        body.beltWidth = rng.range(0.03, 0.06);
        body.radius = 0;
      } else if (def.cat === 'gas') {
        body.radius = rng.range(0.046, 0.072);
        body.variant = rng.int(0, GAS_VARIANTS.length - 1);
        body.tilt = rng.range(-0.18, 0.18);
      } else {
        /* I marginali sono più piccoli (×0.75 visivamente). */
        const baseR = rng.range(0.022, 0.040);
        body.radius = desc.marginal ? baseR * 0.75 : baseR;
        body.tilt = rng.range(0, Math.PI * 2);
      }
      /* Lune (§6.1). */
      let moonCount = 0;
      if (def.cat === 'gas') moonCount = rng.int(1, 3);
      else if (def.cat === 'rocky' && rng.chance(0.38)) moonCount = 1;
      for (let m = 0; m < moonCount; m++) {
        body.moons.push({
          key: body.key + 'm' + m,
          index: m,
          type: 'luna',
          name: body.name + ' L-' + MOON_LETTERS[m],
          designation: ROMAN[i] + ' L-' + MOON_LETTERS[m],
          systemName: sys.name,
          parentKey: body.key,
          moonOrbit: body.radius + 0.026 + m * 0.022 + rng.range(0, 0.02),
          angle: rng.range(0, Math.PI * 2),
          radius: rng.range(0.010, 0.018),
          seed: childSeed + ':m' + m
        });
      }
      if (def.habitable && def.cat === 'rocky') {
        const dH = Math.abs(t - 0.45);
        if (dH < bestHabT) { bestHabT = dH; habitableSlot = i; }
      }
      bodies.push(body);
    }

    /* Home garantisce un mondo ospitale. */
    if (isHome) {
      const slot = habitableSlot >= 0 ? habitableSlot : Math.floor(count / 2);
      const b = bodies[slot];
      if (BODY_TYPES[b.type].cat !== 'rocky' || !BODY_TYPES[b.type].habitable) {
        b.type = 'terrestre';
        b.radius = Math.max(b.radius || 0, 0.03);
        b.beltWidth = undefined;
        b.marginal = false;
        b.role = 'prime';
      }
      b.homeWorld = true;
    }

    /* Anomalie (§6.1) — invariato. La 'stranezza fisica' del sistema NON è
       una anomalia di mappa, è una configurazione di corpi. */
    const anomalies = [];
    if (rng.chance(0.6)) {
      const kinds = Object.keys(ANOMALY_KINDS);
      const nA = rng.int(1, 2);
      for (let a = 0; a < nA; a++) {
        const kind = rng.pick(kinds);
        anomalies.push({
          kind: kind, label: ANOMALY_KINDS[kind].label, desc: ANOMALY_KINDS[kind].desc,
          orbit: rng.range(0.22, 0.96), angle: rng.range(0, Math.PI * 2),
          radius: kind === 'nebulosa' ? rng.range(0.12, 0.22) : rng.range(0.04, 0.08),
          seed: seedBase + ':a' + a
        });
      }
    }

    /* Posizione leggibile delle anomalie (fix UI 2026-12): orbita/angolo
       estratti sopra possono cadere sulla cintura, su un pianeta o sopra
       un'altra anomalia (marker ed etichette sovrapposti, clic ambiguo).
       Correzione a valle, deterministica e SENZA altre chiamate rng (il
       numero e l'ordine delle estrazioni restano identici: golden replay). La
       simulazione usa delle anomalie solo kind/seed, non la posizione. */
    placeAnomalies(anomalies, bodies);

    sys.bodyCount = bodies.length;

    return {
      schemaVersion: SCHEMA_VERSION,
      algVersion: 2,
      id: systemId,
      seedBase: seedBase,
      name: sys.name,
      realName: sys.realName,
      starKind: sys.star,
      stars: stars,
      bodies: bodies,
      anomalies: anomalies,
      danger: sys.danger,
      dangerTier: sys.dangerTier,
      isHome: isHome,
      theme: themePack.theme,
      themeLabel: themePack.themeLabel,
      config: config,
      configLabel: configDef.label,
      configDesc: configDef.desc
    };
  }

  /* Distanze minime (unità mondo: orbita massima ≈ 1). Margini pensati per
     il marker a rombo + la sua etichetta alla scala di inquadramento. */
  const AN_CLEAR_BELT = 0.06;    // dal bordo della fascia della cintura
  const AN_CLEAR_BODY = 0.07;    // dal bordo del pianeta (lune incluse)
  const AN_CLEAR_ANOM = 0.16;    // tra due marker anomalia
  const AN_ORBIT_MIN = 0.22, AN_ORBIT_MAX = 0.96;

  /* Ostacoli (cinture come anelli, corpi come dischi con le loro lune) in
     forma piatta, calcolati una volta per sistema. */
  function anomalyObstacles(bodies) {
    const rings = [], discs = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.beltWidth) { rings.push(b.orbit, b.beltWidth / 2 + AN_CLEAR_BELT); continue; }
      let ext = b.radius || 0;
      for (let k = 0; k < b.moons.length; k++) ext = Math.max(ext, b.moons[k].moonOrbit + b.moons[k].radius);
      discs.push(Math.cos(b.angle) * b.orbit, Math.sin(b.angle) * b.orbit, ext + AN_CLEAR_BODY);
    }
    return { rings: rings, discs: discs, anoms: [] };
  }

  /* Margine (>0 = libero) di un punto rispetto agli ostacoli: il minimo. */
  function anomalyMargin(orbit, x, y, ob) {
    let m = Infinity;
    const R = ob.rings, D = ob.discs, A = ob.anoms;
    for (let i = 0; i < R.length; i += 2) m = Math.min(m, Math.abs(orbit - R[i]) - R[i + 1]);
    for (let i = 0; i < D.length; i += 3) m = Math.min(m, Math.hypot(x - D[i], y - D[i + 1]) - D[i + 2]);
    for (let i = 0; i < A.length; i += 2) m = Math.min(m, Math.hypot(x - A[i], y - A[i + 1]) - AN_CLEAR_ANOM);
    return m;
  }

  /* Sposta ogni anomalia nel punto libero più vicino alla posizione estratta
     (griglia orbita × angolo in ordine fisso → deterministico). Se nessun
     punto è libero, sceglie quello col margine migliore. Costo solo per le
     anomalie in conflitto (~1 su 5). */
  function placeAnomalies(anomalies, bodies) {
    if (!anomalies.length) return;
    const ob = anomalyObstacles(bodies);
    for (let i = 0; i < anomalies.length; i++) {
      const an = anomalies[i];
      const x0 = Math.cos(an.angle) * an.orbit, y0 = Math.sin(an.angle) * an.orbit;
      if (anomalyMargin(an.orbit, x0, y0, ob) < 0) {
        let bestFree = null, bestFreeD = Infinity, bestAny = null, bestAnyM = -Infinity;
        for (let k = 0; k < 36; k++) {
          const ang = an.angle + k * (Math.PI / 18);
          const c = Math.cos(ang), sn = Math.sin(ang);
          for (let o = AN_ORBIT_MIN; o <= AN_ORBIT_MAX + 1e-9; o += 0.02) {
            const x = c * o, y = sn * o;
            const d = Math.hypot(x - x0, y - y0);
            if (d >= bestFreeD) continue;                 // non può migliorare
            const mg = anomalyMargin(o, x, y, ob);
            if (mg >= 0) { bestFreeD = d; bestFree = [o, ang]; }
            else if (!bestFree && mg > bestAnyM + 1e-12) { bestAnyM = mg; bestAny = [o, ang]; }
          }
        }
        const pick = bestFree || bestAny;
        if (pick) {
          an.orbit = Math.round(pick[0] * 1000) / 1000;
          an.angle = pick[1] % (Math.PI * 2);
        }
      }
      ob.anoms.push(Math.cos(an.angle) * an.orbit, Math.sin(an.angle) * an.orbit);
    }
  }

  /* Ordinamento di preferenza zonale: 0 = molto interno (vulcanico, desertico),
     1 = interno-medio, 2 = abitabile centrale, 3 = esterno freddo, 4 = molto esterno. */
  function zonePreferenceOrder(type) {
    switch (type) {
      case 'vulcanico': return 0;
      case 'desertico': return 1;
      case 'terrestre': case 'oceanico': case 'forestale': return 2;
      case 'cintura': return 2.5;
      case 'ghiacciato': return 3;
      case 'gassoso': return 4;
      default: return 2;
    }
  }

  /* Cerca un corpo (pianeta o luna) per chiave. Tollera input non-generato
     (es. stub di galassia con bodies undefined): ritorna null senza esplodere. */
  function findBody(system, key) {
    if (!system || !Array.isArray(system.bodies)) return null;
    for (let i = 0; i < system.bodies.length; i++) {
      const b = system.bodies[i];
      if (b.key === key) return b;
      const moons = b.moons;
      if (!Array.isArray(moons)) continue;
      for (let m = 0; m < moons.length; m++) {
        if (moons[m].key === key) return moons[m];
      }
    }
    return null;
  }

  /* Posizione-mondo di un corpo (centrata sulla stella 0,0). Le lune
     orbitano relative al genitore. Sorgente unica della geometria
     intra-sistema (riusata da fleet.js, system-view.js, main.js). */
  function bodyWorldPos(system, body) {
    if (!body) return { x: 0, y: 0 };
    if (body.parentKey) {
      const parent = findBody(system, body.parentKey);
      const p = parent ? bodyWorldPos(system, parent) : { x: 0, y: 0 };
      return {
        x: p.x + Math.cos(body.angle) * (body.moonOrbit || 0),
        y: p.y + Math.sin(body.angle) * (body.moonOrbit || 0)
      };
    }
    return {
      x: Math.cos(body.angle) * (body.orbit || 0),
      y: Math.sin(body.angle) * (body.orbit || 0)
    };
  }

  /* Distanza fittizia in Ι tra due corpi dello stesso sistema (spostamento
     intra-sistema, decisione utente "viaggio reale"). Euclidea × INTRA_FACTOR
     (allineato al placeholder GDD §13, base 4-12 Ι). fromKey/toKey null → la
     stella (centro). Stesso corpo o distanza nulla → 0 (istantaneo). */
  const INTRA_FACTOR = 6;
  function intraImpulsi(system, fromKey, toKey) {
    if (!system) return 0;
    if (fromKey != null && toKey != null && fromKey === toKey) return 0;
    const a = fromKey != null ? findBody(system, fromKey) : null;
    const b = toKey != null ? findBody(system, toKey) : null;
    const pa = bodyWorldPos(system, a);
    const pb = bodyWorldPos(system, b);
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= 0) return 0;
    return Math.max(1, Math.round(d * INTRA_FACTOR));
  }

  root.ORION = root.ORION || {};
  root.ORION.system = {
    generate: generate,
    findBody: findBody,
    bodyWorldPos: bodyWorldPos,
    intraImpulsi: intraImpulsi,
    INTRA_FACTOR: INTRA_FACTOR,
    BODY_TYPES: BODY_TYPES,
    PRIME_TYPES: PRIME_TYPES,
    STAR_PHYS: STAR_PHYS,
    ANOMALY_KINDS: ANOMALY_KINDS,
    GAS_VARIANTS: GAS_VARIANTS,
    SCHEMA_VERSION: SCHEMA_VERSION,
    /* M10 Fase B punto 3 (decisione #52 §6.1): configurazioni V2. */
    SYSTEM_CONFIGS: SYSTEM_CONFIGS,
    pickSystemConfig: pickSystemConfig
  };
})(typeof window !== 'undefined' ? window : this);
