/* =====================================================================
   ORION EMPIRES — colony-pop.js
   Popolazione di colonia: alloggi, morale, crescita/fame, mix delle classi.
   Chiamato dalla pipeline di ORION.time.tick (processPopulation).

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  const CLASS_BIAS = ORION.simConfig.CLASS_BIAS;
  function ensureGrowth(colony) {
    if (colony.pop.accum == null) colony.pop.accum = 0;
    return colony.pop;
  }

  /* Capacità abitativa + sovraffollamento — funzione PURA riusata sia da
     `colonyMorale` (calcolo penalità), sia dalla UI (badge tab Popolazione,
     riga esplicita nel pannello, cronaca con isteresi). Estratta per
     evitare duplicazione tra time.js e main.js (single source). */
  function colonyHousing(_game, colony) {
    if (!colony) return { cap: 0, total: 0, crowd: 0, penalty: 1, over: false };
    const structures = colony.structures || {};
    const pop = colony.pop || { total: 0 };
    const habit = (structures['centro-abitativo'] && structures['centro-abitativo'].level) || 0;
    const hosp = (structures['ospedale'] && structures['ospedale'].level) || 0;
    const Sm = root.ORION.structures;
    const cap = CFG.POP_HOUSING_BASE
      + (habit > 0 ? Sm.moduleSum(habit) : 0) * CFG.POP_HOUSING_PER_LEVEL
      + (hosp > 0 ? Sm.moduleSum(hosp) : 0) * CFG.POP_HOSPITAL_HOUSING;
    const total = pop.total || 0;
    const crowd = cap > 0 ? total / cap : 99;
    const penalty = crowd > CFG.POP_CROWD_START
      ? Math.max(0.05, 1 - (crowd - CFG.POP_CROWD_START) * CFG.POP_CROWD_SLOPE)
      : 1;
    return { cap: cap, total: total, crowd: crowd, penalty: penalty, over: crowd > CFG.POP_CROWD_START };
  }

  /* Morale di colonia §9.3 — funzione PURA (nessuna scrittura sullo stato),
     single source of truth riusata sia dal loop crescita popolazione sia
     dalla Dashboard Impero (M07.3, decisione #62). Replica esatta del
     calcolo storico inline: base + pianeta base + centri abitativi (cap),
     malus temporaneo da smantellamento (decadimento lineare), penalità
     "allerta" su cibo/acqua, crollo da sovraffollamento. Read-only: legge
     `colony._scar` senza forzarne la creazione (così una chiamata di display
     non muta lo stato → determinismo #5 preservato). */
  function colonyMorale(game, colony) {
    if (!colony) return 1;
    const scar = colony._scar || { food: { state: 'ok' }, water: { state: 'ok' } };
    const structures = colony.structures || {};
    let morale = 1.0;
    if (colony.isHomeBase) morale += CFG.POP_MORALE_HOMEBASE;
    const habit = (structures['centro-abitativo'] && structures['centro-abitativo'].level) || 0;
    morale += Math.min(CFG.POP_MORALE_MAX - 1.0, habit * CFG.POP_MORALE_HABITATION);
    if (morale > CFG.POP_MORALE_MAX) morale = CFG.POP_MORALE_MAX;
    // malus temporaneo da smantellamento: decadimento lineare (solo se ancora attivo)
    if (colony.moraleMalus && game && game.timeImpulsi < colony.moraleMalus.expiresAt) {
      const mm = colony.moraleMalus;
      const span = mm.expiresAt - mm.startedAt;
      const left = mm.expiresAt - game.timeImpulsi;
      morale -= mm.amount * (left / span);
      if (morale < 0.2) morale = 0.2;
    }
    // penalità "allerta" su cibo/acqua
    if (scar.food.state === 'low' || scar.water.state === 'low') morale *= 0.6;
    // sovraffollamento (cancello strutturale implicito, decisione #37bis):
    // moltiplica per la penalità calcolata da colonyHousing (single source).
    morale *= colonyHousing(game, colony).penalty;
    return morale;
  }

  /* 5) Crescita popolazione §9.3. Recovery-friendly:
        - cresce solo con cibo+acqua disponibili
        - decremento SOLO dopo carestia prolungata (>= POP_FAMINE_AFTER I)
          e a ritmo lento (1 unità ogni POP_FAMINE_RATE I) */
  function processPopulation(game, colony, planet, prod, events) {
    if (!colony.colonized || !prod) return;
    /* M06.5 (decisione #27): durante l'Insediamento la pop è bloccata.
       Niente crescita, niente decremento (il famine timer non scatta
       perché stock parte sopra zero e settling dura poco). Esce dopo
       settlingDuration Impulsi. */
    if (colony.phase === 'settling') return;
    const pop = ensureGrowth(colony);
    const scar = ORION.colonyEcon.ensureScarcity(colony);

    // Decremento da carestia prolungata
    if (scar.famineI >= CFG.POP_FAMINE_AFTER) {
      const overflow = scar.famineI - CFG.POP_FAMINE_AFTER;
      if (overflow > 0 && (overflow % CFG.POP_FAMINE_RATE) === 0 && pop.total > 1) {
        const oldTotal = pop.total;
        pop.total--;
        /* Classi in float: scala TUTTE proporzionalmente per mantenere il
           mix corrente (niente più "tolgo 1 dalla più numerosa", che con i
           float lascerebbe scorie inaspettate). */
        const ratio = pop.total / oldTotal;
        Object.keys(pop.classes).forEach(function (k) {
          pop.classes[k] = (pop.classes[k] || 0) * ratio;
        });
        events.push({
          kind: 'pop-loss', colony: colony, planet: planet, impulso: game.timeImpulsi
        });
      }
    }

    // Crescita: serve cibo&acqua presenti, non in critico
    const canGrow = scar.food.state !== 'crit' && scar.water.state !== 'crit'
                 && colony.stock.food > 0 && colony.stock.water > 0
                 && pop.total < pop.cap;
    if (canGrow) {
      /* Morale (decisione #62): calcolato dall'helper puro `colonyMorale`
         (single source riusata dalla Dashboard Impero). Prima azzeriamo
         l'eventuale malus scaduto — side-effect storico del loop, mantenuto
         qui per preservare il comportamento esatto (l'helper è read-only). */
      if (colony.moraleMalus && game.timeImpulsi >= colony.moraleMalus.expiresAt) {
        colony.moraleMalus = null;
      }
      let morale = colonyMorale(game, colony);
      const CF_civ = root.ORION && root.ORION.colonyFigure;
      if (CF_civ && CF_civ.moraleBonus) morale += CF_civ.moraleBonus(colony);

      let growth = CFG.POP_GROWTH_BASE * morale;
      if (colony.structures['ospedale']) growth *= (1 + CFG.POP_GROWTH_HOSPITAL);
      if (CF_civ && CF_civ.popGrowthMul) growth *= CF_civ.popGrowthMul(colony);

      /* Decisione #66 estensione (sessione 2026-06-09): Bonus Diaspora —
         dopo un imbarco di coloni, la colonia sorgente ha crescita ×2 per
         60 Ι. Compensa il "crollo display" del trasferimento facendo
         risalire rapidamente la pop ai livelli pre-imbarco. Vive in
         colony.diaspora { until, multiplier }. Auto-cleanup a scadenza. */
      if (colony.diaspora && colony.diaspora.until != null) {
        if (game.timeImpulsi <= colony.diaspora.until) {
          growth *= (colony.diaspora.multiplier || 2.0);
        } else {
          colony.diaspora = null;
        }
      }

      /* M13 Fase B (decisione #57): tech biologia = +X% crescita popolazione
         (modificatore passivo, zero nuove strutture). */
      if (root.ORION.research && root.ORION.research.mods) {
        growth *= root.ORION.research.mods(game).popGrowthMul;
      }

      /* Capacità di carico (DECISIONE #45 emenda v3): il consumo pop è
         drenato in processProduction. La crescita NON è gata sul saldo
         istantaneo né su soglie assolute (es. "20 cibo" è banale per pop
         bassa, esaurito in 1 Ι con miliardi) — ma sul RUNWAY: quanti Ι
         di consumo coprono le scorte attuali.
           - runway > POP_RUNWAY_LOW (30 Ι): pieno regime
           - runway POP_RUNWAY_CRIT..POP_RUNWAY_LOW (10..30): rallentato 0.3
           - runway < POP_RUNWAY_CRIT (10 Ι) o stock=0: fermo
         Threshold relativo: scala automaticamente da pop piccola a miliardi.
         Buffer 30 Ι di pop-loss (#22) resta sopra (`scar.famineI`). */
      const drainF = Math.max(0, -(prod.net.food || 0));
      const drainW = Math.max(0, -(prod.net.water || 0));
      const runwayF = drainF > 0 ? (colony.stock.food || 0) / drainF : Infinity;
      const runwayW = drainW > 0 ? (colony.stock.water || 0) / drainW : Infinity;
      const runway = Math.min(runwayF, runwayW);
      let supplyFactor;
      if ((colony.stock.food || 0) <= 0 || (colony.stock.water || 0) <= 0) {
        supplyFactor = 0;
      } else if (runway < CFG.POP_RUNWAY_CRIT) {
        supplyFactor = 0;
      } else if (runway < CFG.POP_RUNWAY_LOW) {
        supplyFactor = 0.3;
      } else {
        supplyFactor = 1;
      }

      growth *= supplyFactor;
      pop.accum += growth;
      /* Freno temporale (decisione #37): ogni livello costa più accumulo del
         precedente — `1 + POP_LEVEL_COST·(pop−1)`. Salire è progressivamente
         più lento anche con risorse abbondanti, ma NON impedisce di raggiungere
         la capacità di carico: la regola decide il *tempo*, le risorse il *dove*.
         Saturare il cap resta un obiettivo di lungo periodo (serve import). */
      let unitCost = 1 + CFG.POP_LEVEL_COST * (pop.total - 1);
      while (pop.accum >= unitCost && pop.total < pop.cap) {
        pop.total++;
        pop.accum -= unitCost;
        // nuovo individuo va nella classe più piccola con bias dalle strutture
        addToBestClass(colony);
        unitCost = 1 + CFG.POP_LEVEL_COST * (pop.total - 1);
      }
    }

    // Shift lento del mix di classi verso il "target" suggerito dalle
    // strutture costruite. Non sposta più di POP_CLASS_SHIFT/Impulso.
    shiftClassMix(colony);

    /* Cronaca sovraffollamento con isteresi (entra ≥ 0.85, esce ≤ 0.78) —
       solo per colonie dove il giocatore *vorrebbe* far crescere la pop:
       mondi-giardino (decisione #38) o colonia con Centro Abitativo costruito
       (segno deliberato di investimento sulla popolazione). Sulle altre il
       sovraffollamento è accettato implicitamente (colonie estrattive) e
       non genera rumore. Stato persistito in `colony.crowdAlert` (additivo,
       lazy-init: undefined → false, niente bump schema). */
    const h = colonyHousing(game, colony);
    const wantsGrowth = isGrowthColony(colony, planet);
    if (wantsGrowth) {
      const wasAlert = !!colony.crowdAlert;
      if (!wasAlert && h.crowd >= CROWD_ALERT_ENTER) {
        colony.crowdAlert = true;
        events.push({
          kind: 'pop-crowd', colony: colony, planet: planet, impulso: game.timeImpulsi,
          crowd: h.crowd, penalty: h.penalty, cap: h.cap, total: h.total
        });
      } else if (wasAlert && h.crowd <= CROWD_ALERT_EXIT) {
        colony.crowdAlert = false;
        events.push({
          kind: 'pop-crowd-recover', colony: colony, planet: planet, impulso: game.timeImpulsi
        });
      }
    } else if (colony.crowdAlert) {
      // Smette di voler crescere (es. centro abitativo smantellato su mondo non-giardino)
      // → spegni l'allerta senza generare evento di "rientro".
      colony.crowdAlert = false;
    }
  }

  /* Soglie isteresi sovraffollamento — separate per evitare ping-pong.
     Entra ≥ 0.85 (pop > 85% del cap → penalità già ~−12%); esce ≤ 0.78
     (sotto la soglia POP_CROWD_START 0.80, con un margine). */
  const CROWD_ALERT_ENTER = 0.85;
  const CROWD_ALERT_EXIT  = 0.78;

  /* Mondo-giardino o colonia con investimento abitativo deliberato? */
  function isGrowthColony(colony, planet) {
    if (!colony || !planet) return false;
    if (planet.type === 'terrestre' || planet.type === 'oceanico' || planet.type === 'forestale') return true;
    const habit = colony.structures && colony.structures['centro-abitativo'];
    return !!(habit && habit.level > 0);
  }

  function targetClassWeights(colony) {
    const w = { operai: 1, scienziati: 0, militari: 0, mercanti: 0, tecnici: 0 };
    Object.keys(colony.structures).forEach(function (id) {
      const bias = CLASS_BIAS[id];
      if (!bias) return;
      const lvl = (colony.structures[id].level || 1);
      Object.keys(bias).forEach(function (k) {
        w[k] = (w[k] || 0) + bias[k] * lvl;
      });
    });
    return w;
  }

  /* Distribuisce una nuova unità (o frazione di unità) sulla popolazione
     proporzionalmente al target. Con classi FRAZIONARIE l'unità non è
     "un singolo lavoratore" ma una porzione del corpo sociale: a target
     57/21/21 una nuova unità diventa operai+=0.57, militari+=0.21,
     tecnici+=0.21. Risultato: il mix mostrato segue subito la vocazione,
     anche a pop bassa (niente più oscillazione tra una classe e l'altra). */
  function addToBestClass(colony, amount) {
    amount = (amount == null) ? 1 : amount;
    const target = targetClassWeights(colony);
    let totalW = 0;
    Object.keys(target).forEach(function (k) { totalW += target[k]; });
    if (totalW <= 0) {
      colony.pop.classes.operai = (colony.pop.classes.operai || 0) + amount;
      return;
    }
    Object.keys(target).forEach(function (k) {
      colony.pop.classes[k] = (colony.pop.classes[k] || 0) + (target[k] / totalW) * amount;
    });
  }

  /* Riallinea continuamente il mix di classi verso la vocazione dedotta
     dalle strutture. Classi in float → spostiamo direttamente la frazione,
     niente più accumulatore intero (che a pop bassa faceva oscillare il mix
     tra una classe e l'altra ogni ~60 Ι, dando l'impressione di un bug). */
  function shiftClassMix(colony) {
    const target = targetClassWeights(colony);
    let totalW = 0;
    Object.keys(target).forEach(function (k) { totalW += target[k]; });
    if (totalW <= 0 || colony.pop.total <= 0) return;
    const total = colony.pop.total;
    let overK = null, overGap = 0, underK = null, underGap = 0;
    Object.keys(target).forEach(function (k) {
      const want = (target[k] / totalW) * total;
      const have = colony.pop.classes[k] || 0;
      const gap = have - want;
      if (gap > overGap) { overGap = gap; overK = k; }
      if (-gap > underGap) { underGap = -gap; underK = k; }
    });
    if (!overK || !underK || overK === underK) return;
    /* Tasso di shift: lento per design (recovery-friendly, decisione #22),
       ma accelerato a pop bassa così la vocazione è visibile da subito. */
    const speedMul = Math.max(1, 5 / Math.max(1, total));
    const move = Math.min(overGap, underGap) * CFG.POP_CLASS_SHIFT * speedMul;
    colony.pop.classes[overK] = Math.max(0, (colony.pop.classes[overK] || 0) - move);
    colony.pop.classes[underK] = (colony.pop.classes[underK] || 0) + move;
  }

  ORION.colonyPop = {
    ensureGrowth: ensureGrowth,
    colonyHousing: colonyHousing,
    colonyMorale: colonyMorale,
    processPopulation: processPopulation,
    CROWD_ALERT_ENTER: CROWD_ALERT_ENTER,
    CROWD_ALERT_EXIT: CROWD_ALERT_EXIT,
    isGrowthColony: isGrowthColony,
    targetClassWeights: targetClassWeights,
    addToBestClass: addToBestClass,
    shiftClassMix: shiftClassMix
  };
})(typeof window !== 'undefined' ? window : this);
