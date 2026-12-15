/* =====================================================================
   ORION EMPIRES — colony-econ.js
   Economia di colonia per Impulso: coda strutture, produzione, scarsità §7.4,
   rifiuti #48, asset (scafi/equipaggi), riparazione strutture, osservatorio,
   Insediamento M06.5, completamento colonizzazione (#66), fattori di
   produzione per la UI. Chiamato dalla pipeline di ORION.time.tick.

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  /* Stato di scarsità di default (idempotente, creato lazy). */
  function ensureScarcity(colony) {
    if (!colony._scar) {
      colony._scar = {
        met:   { state: 'ok', recover: 0 },
        en:    { state: 'ok', recover: 0 },
        food:  { state: 'ok', recover: 0 },
        water: { state: 'ok', recover: 0 },
        famineI: 0,    // I consecutivi di cibo/acqua a zero
        announced: {}  // {state: true} per evitare spam in cronaca
      };
    }
    return colony._scar;
  }

  /* Stato rifiuti (decisione #48) — lazy init, NESSUN bump di schema:
     `colony.waste` (senza underscore) viene auto-serializzato come parte
     di game.colonies, i save vecchi caricano con waste undefined e lo
     ricreano al primo tick (pattern già usato per governor/commanders). */
  function ensureWaste(colony) {
    if (!colony.waste) {
      colony.waste = { stock: 0, saturation: 0, capacity: 0, net: 0, state: 'ok', announced: {} };
    }
    return colony.waste;
  }

  /* Capacità di contenimento rifiuti: base + moduli impianto di riciclo,
     amplificati dal moltiplicatore di riciclo (#48 Fase 1: tipo di mondo
     ostile × tech Ecologia/Riciclo), calcolato da processWaste e memorizzato
     in colony.waste.recycleMul (default 1 → save vecchi / pre-tick). */
  function wasteCapacity(colony) {
    let cap = CFG.WASTE_BASE_CAPACITY;
    const S = root.ORION.structures;
    const rmul = (colony.waste && colony.waste.recycleMul) || 1;
    Object.keys(colony.structures || {}).forEach(function (id) {
      const def = S.get(id);
      if (def && def.wasteCapacity) {
        cap += def.wasteCapacity * S.moduleSum(colony.structures[id].level || 1) * rmul;
      }
    });
    return cap;
  }
  /* #48 Fase 1: bonus di riciclo per tipo di corpo ostile (× su capacità e
     trattamento dell'impianto di riciclo). */
  function recycleBodyBonus(planet) {
    if (!planet) return 1;
    return CFG.WASTE_RECYCLE_BODY_BONUS[planet.type] || 1;
  }

  /* Malus di produzione da rifiuti — PROGRESSIVO (il "deperimento"):
     0 fino alla soglia di guardia, poi cresce linearmente fino a
     WASTE_MALUS_SAT a saturazione 1.0, e oltre (overflow) fino a
     WASTE_MALUS_CRIT a saturazione 2.0. Cappato: mai oltre il crit,
     mai un fail-state (decisione #22). */
  function wasteMalus(waste) {
    if (!waste) return 1;
    const sat = waste.saturation || 0;
    if (sat <= CFG.WASTE_SAT_WARN) return 1;
    if (sat < 1.0) {
      const t = (sat - CFG.WASTE_SAT_WARN) / (1.0 - CFG.WASTE_SAT_WARN);
      return 1 - CFG.WASTE_MALUS_SAT * t;
    }
    const over = Math.min(1, sat - 1.0);   // overflow: 0→1 da sat 1.0 a 2.0
    return 1 - (CFG.WASTE_MALUS_SAT + (CFG.WASTE_MALUS_CRIT - CFG.WASTE_MALUS_SAT) * over);
  }

  /* Helper di lettura per la UI (robusto anche prima del primo tick:
     ricalcola la capacità sullo stato corrente). */
  function wasteStatus(colony) {
    const w = colony.waste || { stock: 0, net: 0, energyGain: 0 };
    const cap = wasteCapacity(colony);
    const sat = cap > 0 ? (w.stock || 0) / cap : 0;
    let state = 'ok';
    if (sat >= 1.0) state = 'critico';
    else if (sat >= CFG.WASTE_SAT_WARN) state = 'saturo';
    return {
      stock: w.stock || 0, net: w.net || 0,
      capacity: cap, saturation: sat, state: state,
      energyGain: w.energyGain || 0   // en/Ι recuperata dal riciclo (finché brucia)
    };
  }

  /* Calcola il malus globale di produzione in base alla scarsità.
     Restituisce un fattore moltiplicativo (1.0 = nessun malus). */
  function scarcityMalus(scar) {
    let worst = 0;
    ['met', 'en', 'food', 'water'].forEach(function (k) {
      const s = scar[k].state;
      if (s === 'crit' && worst < 2) worst = 2;
      else if (s === 'low' && worst < 1) worst = 1;
    });
    if (worst === 2) return 1 - CFG.PROD_MALUS_CRIT;
    if (worst === 1) return 1 - CFG.PROD_MALUS_LOW;
    return 1;
  }

  /* ==================================================================
     SOTTOFASI DEL TICK (una colonia, un Impulso)
     ================================================================== */

  /* 1) Coda di costruzione: decrementa duration, completa quelle a 0. */
  function processQueue(game, colony, planet, events) {
    if (!colony.queue || !colony.queue.length) return;
    /* M06.5 (decisione #27): durante l'Insediamento la PRIMA entry in
       coda matura il 50% più in fretta (bonus "moduli avanguardia"
       della fondazione). Decremento 1.5 invece di 1.0 sulla prima.
       Il display usa Math.ceil sulla duration per non mostrare frazioni
       (decisione di sessione, vedi PR build-progress). */
    const settling = (colony.phase === 'settling');
    /* M13 Fase B (decisione #57): tech costruzione = la coda matura più in
       fretta (modificatore passivo, zero nuove strutture). */
    const buildMul = (root.ORION.research && root.ORION.research.mods)
      ? root.ORION.research.mods(game).buildSpeedMul : 1;
    const stillQueued = [];
    for (let i = 0; i < colony.queue.length; i++) {
      const q = colony.queue[i];
      const dec = ((settling && i === 0) ? 1.5 : 1) * buildMul;
      q.duration = (q.duration || 0) - dec;
      if (q.duration <= 0) {
        const def = root.ORION.structures.get(q.id);
        if (!def) continue;
        if (q.target === 'demolish') {
          /* Smantellamento completato (decisione #66 + recovery-friendly #22):
             - se la struttura è a livello ≥ 2 → DOWNGRADE: rimuove solo il
               modulo superiore (level -= 1), rimborso = stepCost del livello
               appena smantellato × refundRate (50% / 70% sulla natale).
               Simmetrico a cancelBuild che rimborsa lo step interrotto.
             - se è a livello 1 → DEMOLIZIONE COMPLETA: rimuove la struttura,
               rimborso = costo BASE × refundRate (comportamento storico).
             - sempre malus morale -0.10 per 30 Ι (decadimento lineare in
               processPopulation). Mai fail-state.
             Se l'osservatorio smantellato era l'origine della scansione e va
             a livello 0, interrompe la scansione in corso (riavviabile). */
          const struct = colony.structures[q.id];
          const lvlBefore = struct ? (struct.level || 0) : 0;
          const refundRate = colony.isHomeBase ? 0.7 : 0.5;
          const isDowngrade = lvlBefore >= 2;
          let refundDef;
          if (isDowngrade) {
            refundDef = root.ORION.structures.stepCost(def, lvlBefore);
            struct.level = lvlBefore - 1;
          } else {
            refundDef = def.cost || {};
            delete colony.structures[q.id];
          }
          Object.keys(refundDef || {}).forEach(function (k) {
            colony.stock[k] = (colony.stock[k] || 0) + Math.floor((refundDef[k] || 0) * refundRate);
          });
          colony.moraleMalus = {
            amount: 0.10,
            startedAt: game.timeImpulsi,
            expiresAt: game.timeImpulsi + 30
          };
          if (q.id === 'osservatorio' && !colony.scanned.active && !isDowngrade) {
            colony.scanned.progress = 0;
          }
          events.push({
            kind: isDowngrade ? 'downgrade-done' : 'demolish-done',
            colony: colony, planet: planet,
            structId: q.id, structName: def.name,
            refundRate: refundRate,
            fromLevel: lvlBefore,
            toLevel: isDowngrade ? lvlBefore - 1 : 0,
            impulso: game.timeImpulsi
          });
        } else {
          // Completa la struttura (oppure upgrade futuro M13)
          colony.structures[q.id] = colony.structures[q.id] || { level: 0, hp: 100 };
          colony.structures[q.id].level = (colony.structures[q.id].level || 0) + 1;
          // Osservatorio: avvia la finestra di osservazione (M05)
          if (q.id === 'osservatorio' && !colony.scanned.active) {
            colony.scanned.progress = 0;
          }
          events.push({
            kind: 'build-done',
            colony: colony, planet: planet,
            structId: q.id, structName: def.name,
            impulso: game.timeImpulsi
          });
        }
      } else {
        stillQueued.push(q);
      }
    }
    colony.queue = stillQueued;
  }



  /* Decisione #66: helper esportato per completare la colonizzazione
     (stock+pop iniziali coerenti). Chiamato da fleet.tickColonizePhase
     (legacy path) sia da fleet.tickColonizePhase (foundation done).
     Idempotente: se già colonizzata, no-op.
     Recovery-friendly: applica il contratto minimo M05. */
  function completeColonization(game, colony, colonyKey, planet, events, opts) {
    if (!colony) return;
    if (colony.colonized) return;
    colony.colonized = true;
    colony.colonizedDS = ORION.calendar.currentDS(game);
    colony.pop = colony.pop || { total: 0, cap: 0, classes: { operai: 0, scienziati: 0, militari: 0, mercanti: 0, tecnici: 0 } };
    /* Decisione #66 estensione (sessione 2026-06-09): seedLevels permette
       di nascere con più di 1 livello se la nave coloniale ha trasportato
       coloni. Default = 1 (founding cold). Capped al popCap del pianeta. */
    const seed = (opts && opts.seedLevels) ? Math.max(1, opts.seedLevels | 0) : 1;
    const cap = (colony.pop.cap || (planet && planet.popCap) || seed);
    colony.pop.total = Math.min(seed, Math.max(1, cap));
    ORION.colonyPop.addToBestClass(colony, colony.pop.total);
    colony.stock = { met: 40, en: 30, food: 20, water: 20 };
    colony.colonizing = null;
    if (events) {
      events.push({
        kind: 'colony-done',
        colony: colony, planet: planet,
        colKey: colonyKey || null,
        seedLevels: colony.pop.total,
        impulso: game.timeImpulsi
      });
    }
  }

  /* 3) Produzione/consumo per Impulso con malus di scarsità.
        M06.5 (decisione #27): durante `settling` la produzione è al 50%
        ("atterraggio, scarico moduli"). Recovery-friendly: finisce sola.

        DECISIONE #45 (emenda #37): la popolazione drena DAVVERO lo stock
        di cibo/acqua (POP_FOOD_PER_UNIT / POP_WATER_PER_UNIT per unità).
        La carestia è restaurata: se la produzione locale non copre il
        consumo, lo stock scende → low/crit triggerano normalmente.
        Il buffer 30 Ι prima del decremento pop (decisione #22, recovery-
        friendly) resta intatto: il giocatore ha sempre il tempo di reagire. */
  function processProduction(colony, planet, scar, game, colonyKey) {
    if (!colony.colonized) return null;
    const out = root.ORION.planet.structureOutput(colony, planet, game, colonyKey);
    const malus = scarcityMalus(scar);
    /* Decisione #48: la saturazione di rifiuti del tick precedente abbatte
       la produzione in modo progressivo (recovery-friendly, mai fail-state). */
    const wMalus = wasteMalus(colony.waste);
    /* Decisione #49: il morale d'impero in calo (catena di sconfitte)
       abbatte la produzione globale — il "declino a spirale". */
    const warM = ORION.warfare.warMalus(game);
    const settling = (colony.phase === 'settling') ? 0.5 : 1.0;
    const stock = colony.stock;
    const pop = colony.pop || { total: 0 };
    /* Drenaggio cibo/acqua da popolazione: solo in fase operational
       (durante settling la pop è bloccata e i moduli avanguardia sono
       autosufficienti, decisione #27). */
    const popFoodDemand  = (colony.phase !== 'settling') ? (pop.total || 0) * CFG.POP_FOOD_PER_UNIT  : 0;
    const popWaterDemand = (colony.phase !== 'settling') ? (pop.total || 0) * CFG.POP_WATER_PER_UNIT : 0;
    /* Bilanciamento 2026-06-16: drenaggio met/en da popolazione (servizi
       residenziali). Solo in fase operational, come food/water. */
    const popEnDemand  = (colony.phase !== 'settling') ? (pop.total || 0) * CFG.POP_EN_PER_UNIT  : 0;
    const popMetDemand = (colony.phase !== 'settling') ? (pop.total || 0) * CFG.POP_MET_PER_UNIT : 0;
    /* Decisione utente 2026-06-11: manutenzione navi PARCHEGGIATE all'Hangar
       (riparazione/mantenimento) → drain metalli sulla colonia. Le navi
       dispiegate non pagano qui (riserva di viaggio a 4 risorse, viveri). */
    const F = root.ORION && root.ORION.fleet;
    /* Decisione utente 2026-06-17: durante l'Insediamento lo scafo di partenza
       (e qualunque altra nave eventualmente presente) NON paga manutenzione,
       speculare al crewPortConsumption già gated più sotto. La fase coincide
       con la stabilizzazione della colonia: niente drain di metalli/energia
       finché phase === 'settling'. */
    const settlingNow = (colony.phase === 'settling');
    const shipMetMaint = (!settlingNow && F && F.portMaintenance) ? F.portMaintenance(game, colony) : 0;
    /* Bilanciamento 2026-06-16: manutenzione energetica delle navi capitali al
       porto (incrociatore/dreadnought/ammiraglia). 0 se nessuna capitale. */
    const shipEnMaint = (!settlingNow && F && F.portMaintenanceEn) ? F.portMaintenanceEn(game, colony) : 0;
    /* Riparazione navi al porto (richiesta utente 2026-06-16): le flotte
       ferme al sistema di una colonia con Hangar recuperano wear nel
       tempo. Il costo metalli è proporzionale al wear effettivamente
       riparato, sommato al normale shipMetMaint sopra. Se wear=0 ovunque,
       costo=0 (niente drain inutile). */
    const shipRepairMet = (!settlingNow && F && F.tickPortRepair) ? F.tickPortRepair(game, colony) : 0;
    /* Razioni equipaggio al porto (decisione 2026-06-15): drain cibo/acqua
       sulla colonia per crews idle + crews di flotte parcheggiate. Solo
       operational (durante settling, decisione #27, gli equipaggi non sono
       ancora a regime). */
    const E = root.ORION && root.ORION.expedition;
    const crewPort = (E && E.crewPortConsumption && colony.phase !== 'settling')
      ? E.crewPortConsumption(game, colony) : { food: 0, water: 0 };
    const CF_yield = root.ORION && root.ORION.colonyFigure;
    const yieldM = (CF_yield && CF_yield.yieldMul) ? CF_yield.yieldMul(colony) : 1;
    const net = {};
    ['met', 'en', 'food', 'water'].forEach(function (k) {
      let r = (out.rates[k] || 0) * malus * wMalus * warM * settling;
      if ((k === 'met' || k === 'en') && yieldM !== 1) r *= yieldM;
      const u = out.upkeep[k] || 0;
      let n = r - u;
      if (k === 'met')   n -= shipMetMaint + shipRepairMet + popMetDemand;
      if (k === 'en')    n -= shipEnMaint  + popEnDemand;
      if (k === 'food')  n -= popFoodDemand  + crewPort.food;
      if (k === 'water') n -= popWaterDemand + crewPort.water;
      net[k] = n;
      stock[k] = (stock[k] || 0) + net[k];
      if (stock[k] < 0) stock[k] = 0;     // i negativi diventano "carestia"
    });
    // Ricerca: accumulo lifetime (pista Ascensione tech §23) + finanziamento
    // del progetto attivo (M13, decisione #57). Il tasso modulato dalla
    // scarsità (come l'accumulo storico) alimenta il pool d'impero.
    if (out.rates.research) {
      /* M13 Fase B (decisione #57): tech informatica = +X% velocità ricerca
         (modificatore passivo). Applicato uniformemente a funding + ETA +
         accumulo lifetime per coerenza. */
      const researchMul = (root.ORION.research && root.ORION.research.mods)
        ? root.ORION.research.mods(game).researchMul : 1;
      const research = out.rates.research * malus * researchMul;
      colony.researchAccum = (colony.researchAccum || 0) + research;
      if (root.ORION.research) {
        root.ORION.research.fund(game, research);
        if (game.research) game.research._rateAccum = (game.research._rateAccum || 0) + research;
      }
    }
    if (out.rates.exotic) {
      colony.exoticAccum = (colony.exoticAccum || 0) + out.rates.exotic * malus;
    }
    // popCap dinamica da centri abitativi
    if (out.rates.popCap) {
      colony.pop.cap = planet.popCap + Math.round(out.rates.popCap);
    } else {
      colony.pop.cap = planet.popCap;
    }
    return { net: net, rates: out.rates, upkeep: out.upkeep, malus: malus };
  }

  /* 4) Aggiorna stato di scarsità per ogni risorsa base.
     Recovery automatico dopo N Impulsi di rete positiva.

     DECISIONE #45 emenda v3: le soglie sono RELATIVE al consumo (runway in Ι)
     non più assolute. Una soglia 20 cibo è banale per pop bassa e si esaurisce
     in 1 Ι con miliardi di abitanti — non scalabile. Ora:
       - crit: stock = 0 (esaurito) E saldo neg
       - low:  runway < POP_RUNWAY_LOW (30 Ι) E saldo neg
     Coerente con processPopulation (stesso threshold runway).
     Per metalli/energia, il drain è l'upkeep strutture: stesso meccanismo. */
  function processScarcity(game, colony, planet, prod, events) {
    if (!prod) return;
    const scar = ensureScarcity(colony);
    const stock = colony.stock;
    const net = prod.net;
    ['met', 'en', 'food', 'water'].forEach(function (k) {
      const cur = scar[k];
      const s = stock[k];
      const n = net[k];
      const drain = n < 0 ? -n : 0;
      const runway = drain > 0 ? s / drain : Infinity;
      // Crit: stock a 0 e ancora in negativo
      if (s <= 0 && n < 0) {
        if (cur.state !== 'crit') {
          cur.state = 'crit';
          cur.recover = 0;
          if (!scar.announced['crit:' + k]) {
            scar.announced['crit:' + k] = true;
            events.push({
              kind: 'scarcity', sev: 'crit', res: k,
              colony: colony, planet: planet, impulso: game.timeImpulsi
            });
          }
        }
      } else if (runway < CFG.POP_RUNWAY_LOW && n < 0) {
        if (cur.state === 'ok') {
          cur.state = 'low';
          cur.recover = 0;
          if (!scar.announced['low:' + k]) {
            scar.announced['low:' + k] = true;
            events.push({
              kind: 'scarcity', sev: 'low', res: k,
              colony: colony, planet: planet, impulso: game.timeImpulsi
            });
          }
        }
      }
      // Recovery: netto positivo per N I → torno a OK
      if (cur.state !== 'ok' && n >= 0) {
        cur.recover++;
        if (cur.recover >= CFG.RECOVERY_IMPULSI) {
          const prevState = cur.state;
          cur.state = 'ok';
          cur.recover = 0;
          // permetto un nuovo annuncio se ricade, ma non ne genero qui
          delete scar.announced['low:' + k];
          delete scar.announced['crit:' + k];
          events.push({
            kind: 'scarcity-recover', from: prevState, res: k,
            colony: colony, planet: planet, impulso: game.timeImpulsi
          });
        }
      } else if (n < 0) {
        cur.recover = 0;
      }
    });
    // Contatore di carestia (cibo o acqua a 0 con netto neg)
    const famish = (stock.food <= 0 && net.food < 0) || (stock.water <= 0 && net.water < 0);
    scar.famineI = famish ? scar.famineI + 1 : 0;
  }

  /* 5b) Rifiuti (decisione #48, Fase 0). Eseguito DOPO la produzione/pop:
     genera rifiuti da popolazione + industria, li tratta con gli impianti di
     riciclo (recuperando energia), aggiorna stock/saturazione/stato e
     accumula i rifiuti non trattati. Niente durante l'Insediamento (pop
     bloccata, attività ridotta). Determinismo: zero RNG. */
  function processWaste(game, colony, planet, events) {
    if (!colony.colonized) return;
    if (colony.phase === 'settling') return;
    const waste = ensureWaste(colony);
    const S = root.ORION.structures;

    /* #48 Fase 1: modificatori passivi dalla ricerca (Ecologia → meno
       generazione; Riciclo avanzato → più trattamento/capacità) + bonus per
       mondo ostile. recycleMul (eff tech × bonus corpo) è memorizzato per
       wasteCapacity/UI. */
    const eco = (root.ORION.research && root.ORION.research.mods) ? root.ORION.research.mods(game) : null;
    const genMul = eco ? (eco.wasteGenMul || 1) : 1;   // <1 con Ecologia
    const effMul = eco ? (eco.wasteEffMul || 1) : 1;   // >1 con Riciclo avanzato
    const recycleMul = effMul * recycleBodyBonus(planet);
    waste.recycleMul = recycleMul;

    // 1) Generazione (popolazione SUPER-LINEARE K·pop²) + 2) industria/trattamento
    //    Super-lineare: a pop bassa è trascurabile, conta solo vicino al cap.
    const pt = colony.pop.total || 0;
    let gen = pt * pt * CFG.WASTE_POP_K;
    let process = 0;
    let recyLevel = 0;   // livello dell'impianto di riciclo (per l'efficienza energia)
    Object.keys(colony.structures || {}).forEach(function (id) {
      const def = S.get(id);
      if (!def) return;
      const lvl = colony.structures[id].level || 1;
      const msum = S.moduleSum(lvl);
      const wcat = CFG.WASTE_BY_CAT[def.cat];
      if (wcat) gen += wcat * msum;
      if (def.wasteProcess) { process += def.wasteProcess * msum * recycleMul; if (lvl > recyLevel) recyLevel = lvl; }
    });
    gen *= genMul;

    const before = waste.stock || 0;
    let after = before + gen - process;
    if (after < 0) after = 0;
    // energia recuperata = rifiuti EFFETTIVAMENTE trattati × resa.
    // Resa cresce col livello del riciclo (+WASTE_EFF_PER_LEVEL/livello, decisione #48):
    // un impianto più potenziato estrae più energia per unità bruciata.
    const processed = Math.max(0, (before + gen) - after);
    const effYield = CFG.WASTE_ENERGY_YIELD * (1 + CFG.WASTE_EFF_PER_LEVEL * Math.max(0, recyLevel - 1));
    const energyGain = (processed > 0 && effYield > 0) ? processed * effYield : 0;
    if (energyGain > 0) {
      colony.stock.en = (colony.stock.en || 0) + energyGain;
    }
    waste.stock = after;
    waste.net = gen - process;
    /* Guadagno energia temporaneo da riciclo, finché ci sono rifiuti da
       bruciare — esposto alla UI (decisione #48). */
    waste.energyGain = energyGain;

    // 3) Saturazione → stato (progressivo, recovery-friendly)
    const cap = wasteCapacity(colony);
    waste.capacity = cap;
    const sat = cap > 0 ? after / cap : 0;
    waste.saturation = sat;
    const prev = waste.state;
    let state = 'ok';
    if (sat >= 1.0) state = 'critico';
    else if (sat >= CFG.WASTE_SAT_WARN) state = 'saturo';
    waste.state = state;

    // eventi (anti-spam come la scarsità)
    if (!waste.announced) waste.announced = {};
    if (state !== 'ok' && state !== prev && !waste.announced[state]) {
      waste.announced[state] = true;
      events.push({ kind: 'waste', sev: state, colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
    if (state === 'ok' && prev !== 'ok') {
      waste.announced = {};
      events.push({ kind: 'waste-recover', from: prev, colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
  }

  /* 6b) M07 — code asset (scafi Hangar / equipaggi Accademia).
        Decisione #37: counter scafi e array equipaggi separati dalla
        coda strutture; produzione 1/Ι (no malus scarsità — il loop le
        considera prodotti di "qualità", non risorse di flusso). */
  function processAssets(game, colony, planet, events) {
    if (!colony.assets) return;
    /* Scafi */
    const sq = colony.assets.shipQueue;
    if (Array.isArray(sq) && sq.length) {
      const still = [];
      for (let i = 0; i < sq.length; i++) {
        const q = sq[i];
        q.duration = (q.duration || 0) - 1;
        if (q.duration <= 0) {
          /* M08 Fase A: il counter incrementa il KIND completato (default
             'explorer' per retro-compat con shipQueue legacy senza kind). */
          colony.ships = colony.ships || { explorer: 0 };
          const k = q.kind || 'explorer';
          colony.ships[k] = (colony.ships[k] || 0) + 1;
          /* M15: il varo di una nave capitale è un evento notevole (auto-pausa
             ON), il resto resta frequente/silenzioso (ship-built OFF). */
          const isCapital = (k === 'incrociatore' || k === 'dreadnought' || k === 'ammiraglia');
          events.push({
            kind: isCapital ? 'capital-built' : 'ship-built',
            colony: colony, planet: planet,
            shipKind: k,
            impulso: game.timeImpulsi
          });
        } else {
          still.push(q);
        }
      }
      colony.assets.shipQueue = still;
    }
    /* Equipaggi */
    const cq = colony.assets.crewQueue;
    if (Array.isArray(cq) && cq.length) {
      const still = [];
      for (let i = 0; i < cq.length; i++) {
        const q = cq[i];
        q.duration = (q.duration || 0) - 1;
        if (q.duration <= 0) {
          colony.crews = colony.crews || { explorer: [] };
          if (!Array.isArray(colony.crews.explorer)) colony.crews.explorer = [];
          colony.crews.explorer.push({
            id: ORION.time.nextCrewId(game),
            xp: 0
          });
          events.push({
            kind: 'crew-formed',
            colony: colony, planet: planet,
            crewKind: q.kind || 'explorer',
            impulso: game.timeImpulsi
          });
        } else {
          still.push(q);
        }
      }
      colony.assets.crewQueue = still;
    }
  }

  function processStructRepair(game, colony, colonyKey) {
    if (ORION.siege.colonyUnderSiege(game, colonyKey)) return;   // niente riparazione sotto assedio
    const structs = colony.structures || {};
    Object.keys(structs).forEach(function (id) {
      const st = structs[id];
      if (st.hp != null && st.hp < 100) {
        st.hp = Math.min(100, st.hp + CFG.STRUCT_REPAIR_PER_I);
      }
    });
  }

  /* 6) Osservatorio: avanza scansione, sblocca avanzate al traguardo. */
  function processObservatory(game, colony, planet, events) {
    const obs = colony.structures['osservatorio'];
    if (!obs || colony.scanned.active) return;
    colony.scanned.progress = (colony.scanned.progress || 0) + 1 * (obs.level || 1);
    if (colony.scanned.progress >= CFG.SCAN_OBSERVATION_I) {
      root.ORION.planet.applyScan(colony, planet);
      events.push({
        kind: 'scan-done', colony: colony, planet: planet, impulso: game.timeImpulsi
      });
    }
  }

  /* M06.5 (decisione #27): scriptata della fase Insediamento.
     Voci di cronaca emerse ai tick 0/20/40/fine + transizione automatica
     a `operational`. Niente RNG: tutto deterministico.
     Recovery-friendly (decisione #22): la fase finisce SEMPRE da sola,
     non c'è azione utente che possa bloccarla. */
  function processSettling(game, colony, planet, events) {
    if (colony.phase !== 'settling') return;
    if (colony.settlingStart == null) return;
    const elapsed = game.timeImpulsi - colony.settlingStart;
    const dur = Math.max(1, colony.settlingDuration || 60);

    /* Voci scriptate a frazioni della durata (0%, ~33%, ~66%, 100%).
       Frazioni invece di tick fissi così le voci scalano coi preset
       (Speedrun 30 I, Incubo 90 I, Lungo respiro 120 I). */
    if (!colony._settlingMilestones) colony._settlingMilestones = {};
    const milestones = colony._settlingMilestones;
    const tick33 = Math.floor(dur * 0.33);
    const tick66 = Math.floor(dur * 0.66);

    if (elapsed === 1 && !milestones.start) {
      milestones.start = true;
      events.push({ kind: 'settle-stage', stage: 'landing',  colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
    if (elapsed === tick33 && !milestones.mid1) {
      milestones.mid1 = true;
      events.push({ kind: 'settle-stage', stage: 'founding', colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
    if (elapsed === tick66 && !milestones.mid2) {
      milestones.mid2 = true;
      events.push({ kind: 'settle-stage', stage: 'civic',    colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
    if (elapsed >= dur) {
      colony.phase = 'operational';
      colony._settlingMilestones = null;
      events.push({ kind: 'settle-done', colony: colony, planet: planet, impulso: game.timeImpulsi });
    }
  }

  /* DISPLAY — single source of truth dei moltiplicatori applicati a OGNI
     Impulso in processProduction. La UI (tab Risorse, deck colonia, dashboard
     impero) deve mostrare la PRODUZIONE REALE in qualunque condizione, inclusi
     i malus temporanei: Insediamento (×0.5), scarsità §7.4, rifiuti §48,
     morale di guerra §49. Prima questi pannelli mostravano i tassi teorici
     "nudi" → l'utente vedeva "+2.98 energia" durante l'Insediamento mentre la
     realtà era ≈0 (la metà della produzione meno l'upkeep pieno).

     PURO read-only: legge `colony._scar`/`colony.waste`/`game.warState` senza
     forzarne la creazione (come colonyMorale), così chiamarlo dalla UI non
     muta lo stato e non rompe il determinismo del replay.

     `prodMul` va applicato AI SOLI TASSI (rates). Upkeep e drenaggio pop NON
     sono scalati — coerente con processProduction (`n = r*mul - u - pop`). */
  function productionFactors(game, colony) {
    if (!colony) {
      return { prodMul: 1, settling: 1, scarcity: 1, waste: 1, war: 1,
        popFood: 0, popWater: 0, popMet: 0, popEn: 0 };
    }
    const sc = colony._scar ? scarcityMalus(colony._scar) : 1;
    const wa = wasteMalus(colony.waste);
    const wr = ORION.warfare.warMalus(game);
    const st = (colony.phase === 'settling') ? 0.5 : 1.0;
    const op = colony.phase !== 'settling';
    const pop = (colony.pop && colony.pop.total) || 0;
    /* Razioni equipaggio al porto (2026-06-15): drain di cibo/acqua per crews
       parcheggiati (idle + flotte ferme), specchio di popFood/popWater. */
    const E = root.ORION && root.ORION.expedition;
    const crewPort = (op && E && E.crewPortConsumption)
      ? E.crewPortConsumption(game, colony) : { food: 0, water: 0 };
    return {
      prodMul: sc * wa * wr * st,
      settling: st, scarcity: sc, waste: wa, war: wr,
      popFood:  op ? pop * CFG.POP_FOOD_PER_UNIT  : 0,
      popWater: op ? pop * CFG.POP_WATER_PER_UNIT : 0,
      popMet:   op ? pop * CFG.POP_MET_PER_UNIT   : 0,
      popEn:    op ? pop * CFG.POP_EN_PER_UNIT    : 0,
      crewFood:  crewPort.food,
      crewWater: crewPort.water
    };
  }

  ORION.colonyEcon = {
    ensureScarcity: ensureScarcity,
    ensureWaste: ensureWaste,
    wasteCapacity: wasteCapacity,
    recycleBodyBonus: recycleBodyBonus,
    wasteMalus: wasteMalus,
    wasteStatus: wasteStatus,
    scarcityMalus: scarcityMalus,
    processQueue: processQueue,
    completeColonization: completeColonization,
    processProduction: processProduction,
    processScarcity: processScarcity,
    processWaste: processWaste,
    processAssets: processAssets,
    processStructRepair: processStructRepair,
    processObservatory: processObservatory,
    processSettling: processSettling,
    productionFactors: productionFactors
  };
})(typeof window !== 'undefined' ? window : this);
