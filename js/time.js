/* =====================================================================
   ORION EMPIRES — time.js
   Modulo M05: TEMPO E AVANZAMENTO (GDD §4).

   Cuore del game loop: l'Impulso (I) è l'unità atomica del tempo. Tutto
   ciò che il GDD descrive come "tasso per Impulso" o "durata in Impulsi"
   viene processato qui.

   ORION.time esposto:
     - advance(impulsi)            avanza N Impulsi, processa code/produzione
     - advanceToNextEvent()        salta al prossimo evento notevole
     - tick(game)                  un singolo Impulso (esposto per test)
     - format(absImpulsi, mode)    formatta nel "Calendario del Faro" (#30):
                                     mode 'full'     → "Ω1·Φ87·Κ6·Ι47"
                                     mode 'compact'  → "1·87·6·47" (default)
                                     mode 'duration' → "2Κ·20Ι" (omette zeri di testa)
     - currentDS(game)             Data Stellare corrente del game (compatta)

   Struttura (Revisione 2026, passo D1): time.js è l'ORCHESTRATORE. Il tick
   è una pipeline in ordine fisso; i blocchi tematici vivono in moduli
   propri, caricati prima (src/entry.js):
     sim-config.js   costanti di bilanciamento (CFG, CLASS_BIAS)
     calendar.js     Calendario del Faro (format, currentDS)
     colony-econ.js  coda, produzione, scarsità, rifiuti, asset, osservatorio,
                     Insediamento, completamento colonizzazione
     colony-pop.js   popolazione, morale, alloggi, mix classi
     warfare.js      stato di guerra, scaramucce, incursioni, raid, difesa
                     stazioni, sconfitta/evacuazione
     siege.js        motore d'assedio unico (colonia/stazione)
   Gli altri sottosistemi (ai, fleet, trade, diplomacy, …) espongono già il
   proprio tick/process, chiamato dalla pipeline.

   Determinismo / idempotenza:
     - Nessun RNG dipendente da Math.random nel loop. Se servisse stocastica
       (M07/M10), il seed sarà `game.seed + ':tick:' + game.timeImpulsi`.
     - Lo stato è interamente nel delta (game.timeImpulsi, colony.*):
       passare N Impulsi una volta è equivalente a passarne N (per ora,
       senza eventi narrativi e senza AI — M10/M17).

   Filosofia di bilanciamento (decisione M05):
     - La scarsità (§7.4) è SEMPRE recuperabile. Niente fail-state qui:
       solo frizione che svanisce appena il giocatore reagisce.
     - Una crisi non lascia "marchi permanenti": stato ripristinato dopo
       3 Impulsi di rete positiva.
     - La pop può scendere solo per fame/sete prolungata, e lentamente
       (1 unità ogni 30 I), così c'è sempre tempo di reagire.
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  const CAL = ORION.calendar;
  /* Moduli della pipeline (caricati prima di time.js, vedi src/entry.js). */
  const EC = ORION.colonyEcon, POP = ORION.colonyPop, WAR = ORION.warfare, SIEGE = ORION.siege;

  /* Counter monotono persistente per gli id "umani" delle entità
     (equipaggi, scafi, ecc.). Vive in `game.idSeq` come delta — lazy
     init, NESSUN bump di schema. Sostituisce i counter module-level
     `_assetCounter`/`_expCounter` che, essendo runtime-local, si
     resettavano a 0 ad ogni reload del save → collisione di ID e
     duplicati visivi "Equipaggio 1" nel roster. */
  function nextSeqId(game, prefix) {
    if (!game.idSeq) game.idSeq = {};
    const cur = (game.idSeq[prefix] | 0) + 1;
    game.idSeq[prefix] = cur;
    return prefix + '-' + cur;
  }
  /* Helper esposto: condiviso con expedition.js (vedi root.ORION.time). */
  function nextCrewId(game) { return nextSeqId(game, 'crew'); }

  /* 6d) M08 Fase A — flotte mobili. Itera game.fleets[] facendo avanzare
        gli ordini di movimento (idle/move/explore/patrol/return). NIENTE
        rimozione automatica: le flotte sono entità persistenti, vengono
        sciolte solo esplicitamente via ORION.fleet.dissolveFleet. */
  function processFleets(game, events) {
    if (!Array.isArray(game.fleets) || !game.fleets.length) return;
    if (!root.ORION.fleet || !root.ORION.fleet.tick) return;
    for (let i = 0; i < game.fleets.length; i++) {
      root.ORION.fleet.tick(game, game.fleets[i], events);
    }
  }

  /* Avanza costruzione/upkeep/riparazione di tutte le stazioni. */
  function processStations(game, events) {
    if (root.ORION.station && root.ORION.station.tick) root.ORION.station.tick(game, events);
  }

  /* ==================================================================
     TICK & ADVANCE
     ================================================================== */

  function tick(game, events) {
    game.timeImpulsi = (game.timeImpulsi || 0) + 1;
    /* M13 (decisione #57): azzera l'accumulatore del tasso di ricerca del
       tick — viene riempito da processProduction e usato per l'ETA del
       progetto attivo (etaImpulsi). */
    if (root.ORION.research) {
      root.ORION.research.ensure(game);
      game.research._rateAccum = 0;
    }
    const colonies = game.colonies || {};
    const keys = Object.keys(colonies);
    for (let i = 0; i < keys.length; i++) {
      const colony = colonies[keys[i]];
      if (!colony) continue;
      const parts = keys[i].split(':');
      const sysId = Number(parts[0]);
      const bodyKey = parts[1];
      const system = root.ORION.system.generate(game.galaxy, sysId);
      const planet = root.ORION.planet.generate(game.galaxy, system, bodyKey);
      if (!planet) continue;

      EC.processQueue(game, colony, planet, events);
      if (!colony.colonized) continue;

      const scar = EC.ensureScarcity(colony);
      EC.ensureWaste(colony);
      const prod = EC.processProduction(colony, planet, scar, game, keys[i]);
      EC.processScarcity(game, colony, planet, prod, events);
      POP.processPopulation(game, colony, planet, prod, events);
      EC.processWaste(game, colony, planet, events);
      EC.processObservatory(game, colony, planet, events);
      EC.processAssets(game, colony, planet, events);
      /* M12 Fase A1 (decisione #53, §15.6): matura la coda di costruzione
         dei mercantili dell'Hangar (parallela a scafi/equipaggi). */
      if (root.ORION.trade && root.ORION.trade.processColonyAssets) {
        root.ORION.trade.processColonyAssets(game, colony, planet, events);
      }
      EC.processSettling(game, colony, planet, events);
      /* M09 (decisione #49, §10.2): riparazione passiva delle strutture
         danneggiate in battaglia, sospesa mentre la colonia è sotto assedio. */
      EC.processStructRepair(game, colony, keys[i]);
      /* M14 Fase B1 (decisione #77): figure di colonia. La colonia operativa
         matura amministrativamente → a soglia emerge una figura (Governatore
         di sector / Ingegnere capo). La figura assegnata accumula xp servendo. */
      if (root.ORION.colonyFigure) {
        root.ORION.colonyFigure.maybeEmerge(game, colony, keys[i], events);
        root.ORION.colonyFigure.serveTick(game, colony, events);
      }
    }
    /* M08 Fase A: flotte mobili (movimento + ordini). */
    processFleets(game, events);
    /* Decisione intra-sistema: sorveglianza garrison (notifica + auto-pausa
       quando una minaccia ostile entra nel sistema osservato). */
    WAR.processGarrisonThreats(game, events);
    /* M12 Fase A1 (decisione #53, §15.2): rotte commerciali interne —
       flusso passivo di risorse colonia→colonia entro il budget di
       throughput dei Mercati, maturazione xp dei mercantili, interruzioni
       recovery-friendly. Dopo la produzione (lo stock è già aggiornato). */
    if (root.ORION.trade && root.ORION.trade.processRoutes) {
      root.ORION.trade.processRoutes(game, events);
    }
    /* M12 Fase A2 (decisione #56 §15.3): accordi commerciali con le AI —
       flusso passivo risorsa↔risorsa, gate diplomatico (pace/alleanza),
       sospensione in guerra/tregua, durata. Dopo le rotte interne. */
    if (root.ORION.agreements && root.ORION.agreements.process) {
      root.ORION.agreements.process(game, events);
    }
    /* #48 Fase 2b: export rifiuti verso le AI (smaltimento a pagamento /
       vendita a chi li valorizza). Dopo gli accordi commerciali. */
    if (root.ORION.trade && root.ORION.trade.processWasteDeals) {
      root.ORION.trade.processWasteDeals(game, events);
    }
    /* M09 Fase A (decisione #49): combattimento. Scaramucce lampo (flotte
       co-locate con presenza ostile), incursioni pirata inbound, assedi in
       corso (1 round ogni ROUND_EVERY_I), poi decadimento dello stato di
       guerra (recovery passivo). L'AI (sotto) può lanciare nuove incursioni. */
    WAR.processSkirmishes(game, events);
    WAR.processIncursions(game, events);
    SIEGE.processBattles(game, events);
    /* M16 (#81): difesa autonoma delle stazioni (dopo le scaramucce, così le
       flotte hanno la prima occasione di ripulire la minaccia) + avanzamento
       costruzione/upkeep/riparazione delle stazioni. */
    WAR.processStationDefense(game, events);
    processStations(game, events);
    /* M13 B-2 (decisione #93): manutenzione presidi militari (cadenza
       TICK_EVERY_I interna). Decade compromised → lapsed se non rinforzato. */
    if (root.ORION.garrison && root.ORION.garrison.tick &&
        (game.timeImpulsi % root.ORION.garrison.CFG.TICK_EVERY_I) === 0) {
      root.ORION.garrison.tick(game, events);
    }
    WAR.processWarState(game);
    /* M09 Fase B: rilevamento sconfitta (0 colonie → esilio/gameover). */
    WAR.checkDefeat(game, events);
    /* Decisione #45: Capitale di Gruppo — avanza timer di transizione
       (pre-capital → capital · decommissioning → null). Emette eventi
       a fine transizione. */
    if (root.ORION.capital && root.ORION.capital.tick) {
      root.ORION.capital.tick(game, events);
    }
    /* M07.1 (decisione #40): Governatore coloniale — Tier 1 "Vigile".
       Letture sullo stato già aggiornato del tick corrente; non agisce,
       emette solo eventi `gov-*` che la chronicle/auto-pause gestiscono
       come tutti gli altri. */
    if (root.ORION.governor && root.ORION.governor.tick) {
      root.ORION.governor.tick(game, events);
    }
    /* M14 Fase B2 (decisione #78): Consiglio della Civiltà §9.4 — i 3
       consiglieri (Militare/Economico/Scientifico) emettono suggerimenti
       testuali periodici (non ogni Ι, self-rate-limited), letti sullo stato
       già aggiornato del tick. Solo consigli (auto-pausa OFF). */
    if (root.ORION.council && root.ORION.council.tick) {
      root.ORION.council.tick(game, events);
    }
    /* M14 Fase B3 (decisione #79): Luminari emergono dall'output di ricerca
       + ricambio automatico delle figure operative (congedo a fine mandato,
       solo notifica). Ambiente, nessuna azione forzata. */
    if (root.ORION.council && root.ORION.council.maybeEmergeLuminary) {
      root.ORION.council.maybeEmergeLuminary(game, events);
    }
    if (root.ORION.commander && root.ORION.commander.retireOld) {
      root.ORION.commander.retireOld(game, events);
    }
    if (root.ORION.colonyFigure && root.ORION.colonyFigure.retireOld) {
      root.ORION.colonyFigure.retireOld(game, events);
    }
    /* Contatto-da-presenza (2026-06-17): una flotta player nel sistema di
       una civ (o di un covo) formalizza il contatto in pochi Ι, e il grado
       di intel dipende dalla composizione della flotta. Gira ogni Ι (non al
       passo AI_EVERY_I) perché 3-4 Ι è la finestra desiderata. */
    if (root.ORION.ai && root.ORION.ai.processPresence) {
      root.ORION.ai.processPresence(game, events);
    }
    /* M19 Fase A (spionaggio): risolve le operazioni coperte armate quando
       la flotta-vettore ha mantenuto la presenza per CFG.DURATION_I Ι.
       Gira subito dopo processPresence così la presenza è aggiornata. */
    if (root.ORION.espionage && root.ORION.espionage.process) {
      root.ORION.espionage.process(game, events);
    }
    /* M10 Fase A (decisione #47): civiltà AI in background. Simulazione
       AGGREGATA a cadenza interna (ogni AI_EVERY_I Impulsi, dopo il warm-up):
       espansione, guerre AI-vs-AI, nascita/morte (roster vivo), ICG §5.4,
       disposizione emergente verso il giocatore, pirati atmosferici.
       Determinismo: RNG derivato da seed+Impulso, zero Math.random. */
    if (root.ORION.ai && root.ORION.ai.tick) {
      root.ORION.ai.tick(game, events);
    }
    /* M18.x (richiesta utente 2026-06-18): flotte ambientali AI fisiche
       (esploratori/estrattori/trasporti) che viaggiano sulla mappa fin
       dall'early game + rilevamento via sensori di colonie/flotte. Strato
       LEGGERO separato dalle incursioni ostili (sopra). Movimento ogni
       Impulso; spawn a cadenza interna. Determinismo: RNG da seed. */
    if (root.ORION.aifleet && root.ORION.aifleet.tick) {
      root.ORION.aifleet.tick(game, events);
    }
    /* M11 Fase A (decisione #51): diplomazia. Deriva lenta della reputazione
       verso il target morale (light/dark) + scadenza tregue → guerra.
       Determinismo: zero RNG. */
    if (root.ORION.diplomacy && root.ORION.diplomacy.tick) {
      root.ORION.diplomacy.tick(game, events);
    }
    /* M13 (decisione #57): ricerca tecnologica. Il progetto attivo è stato
       finanziato in processProduction; qui registriamo il tasso del tick (per
       l'ETA) e controlliamo il completamento (sblocco + evento). */
    if (root.ORION.research) {
      game.research._lastRate = game.research._rateAccum || 0;
      root.ORION.research.tick(game, events);
    }
    /* M17 Fase A (decisione #83): motore eventi / Dispacci & Missioni.
       Genera offerte (rare/calme, deterministiche), traccia gli obiettivi
       delle missioni attive sui verbi esistenti (covi sgominati, flotte
       presenti) e ne risolve l'esito. La Memoria Storica viene registrata
       in runAdvance (main.js) per ogni evento. */
    if (root.ORION.dispatch && root.ORION.dispatch.tick) {
      root.ORION.dispatch.tick(game, events);
    }
    /* M17 Fase C (#83): anomalie esplorabili §17.3 — raccolta ricorrente
       (detriti/nebulosa) + reliquie one-time, mentre una flotta orbita. */
    if (root.ORION.anomaly && root.ORION.anomaly.tick) {
      root.ORION.anomaly.tick(game, events);
    }
    /* FSP §17.7: scoperta di prossimità dei Fenomeni di Spazio Profondo +
       passivo dei nodi posseduti e presidiati. */
    if (root.ORION.phenomena && root.ORION.phenomena.tick) {
      root.ORION.phenomena.tick(game, events);
    }
  }

  /* Multi-pista (decisione #23): chiama victory.check ogni N Impulsi,
     emette evento "victory" alla prima pista chiusa. */
  function maybeCheckVictory(game, events) {
    if (!root.ORION.victory) return false;
    if ((game.timeImpulsi % CFG.VICTORY_CHECK_EVERY_I) !== 0) return false;
    const results = root.ORION.victory.check(game);
    let won = null;
    for (let i = 0; i < results.length; i++) {
      if (results[i].won) { won = results[i]; break; }
    }
    if (won) {
      events.push({
        kind: 'victory',
        track: won.track,
        score: won.score,
        impulso: game.timeImpulsi
      });
      return true;
    }
    return false;
  }

  /* Avanza N Impulsi raccogliendo gli eventi notevoli. Lo "snap" visuale
     a fine batch è gestito dal chiamante (main.js → refreshHud).
     Decisione #23: applica `mode.modifiers.tsgSpeed` (×1/×2/×4): in M05
     ne moltiplichiamo solo il count di Impulsi processati (semantica
     "il tempo scorre più veloce a parità di click"). M20 rifinirà se
     servirà una semantica diversa (es. scalare i rates a parità di tick). */
  /* Revisione 2026: firma esplicita advance(game, impulsi). La forma legacy
     advance(impulsi) legge ORION.game (compat transitoria). */
  function advance(gameOrImpulsi, maybeImpulsi) {
    let game, impulsi;
    if (gameOrImpulsi && typeof gameOrImpulsi === 'object') { game = gameOrImpulsi; impulsi = maybeImpulsi; }
    else { game = ORION.game; impulsi = gameOrImpulsi; }
    if (!game) return { events: [], impulsi: 0 };
    impulsi = Math.max(0, Math.floor(impulsi || 0));
    const speed = (game.mode && game.mode.modifiers && game.mode.modifiers.tsgSpeed) || 1;
    const effective = impulsi * Math.max(1, speed | 0);
    const events = [];
    for (let i = 0; i < effective; i++) {
      tick(game, events);
      if (maybeCheckVictory(game, events)) break;   // stop alla prima pista chiusa
      if (game.defeated === 'gameover') break;        // M09 Fase B: fine partita (hard)
    }
    /* M17 (decisione #83): Memoria Storica — registra le milestone da ogni
       evento. Prima avveniva in main.js (runAdvance) DOPO il tick: spostato
       qui perché è stato di simulazione (headless = UI). Idempotente. */
    if (ORION.dispatch && ORION.dispatch.recordMemoria) {
      for (let i = 0; i < events.length; i++) ORION.dispatch.recordMemoria(game, events[i]);
    }
    return { events: events, impulsi: effective };
  }

  /* Trova il prossimo Impulso "interessante": minimo dei timer attivi. */
  function nextEventImpulsi(game) {
    if (!game || !game.colonies) return CFG.NEXT_EVENT_FALLBACK;
    let best = Infinity;
    Object.keys(game.colonies).forEach(function (k) {
      const c = game.colonies[k];
      if (!c) return;
      // costruzioni in coda
      if (c.queue && c.queue.length) {
        for (let i = 0; i < c.queue.length; i++) {
          const d = c.queue[i].duration || 0;
          if (d > 0 && d < best) best = d;
        }
      }
      // colonizzazione in corso
      if (c.colonizing && c.colonizing.duration > 0 && c.colonizing.duration < best) {
        best = c.colonizing.duration;
      }
      // osservatorio in scansione
      if (c.structures && c.structures['osservatorio'] && !c.scanned.active) {
        const lvl = c.structures['osservatorio'].level || 1;
        const rem = Math.ceil((CFG.SCAN_OBSERVATION_I - (c.scanned.progress || 0)) / lvl);
        if (rem > 0 && rem < best) best = rem;
      }
      // M06.5: fase Insediamento in corso (decisione #27)
      if (c.phase === 'settling' && c.settlingStart != null) {
        const end = c.settlingStart + (c.settlingDuration || 60);
        const rem = end - (game.timeImpulsi || 0);
        if (rem > 0 && rem < best) best = rem;
      }
      // Decisione #48: rifiuti in accumulo verso la prossima soglia
      // (guardia o overflow), così "Prossimo evento" si ferma prima del
      // deperimento. Solo se i rifiuti stanno effettivamente salendo.
      if (c.colonized && c.phase !== 'settling' && c.waste && c.waste.net > 0 && c.waste.capacity > 0) {
        const cap = c.waste.capacity;
        const warn = cap * CFG.WASTE_SAT_WARN;
        const st = c.waste.stock || 0;
        let tgt = null;
        if (st < warn) tgt = warn;
        else if (st < cap) tgt = cap;
        if (tgt != null) {
          const rem = Math.ceil((tgt - st) / c.waste.net);
          if (rem > 0 && rem < best) best = rem;
        }
      }
      // M07: scafi/equipaggi in costruzione
      if (c.assets) {
        const sq = c.assets.shipQueue || [];
        for (let i = 0; i < sq.length; i++) {
          const d = sq[i].duration || 0;
          if (d > 0 && d < best) best = d;
        }
        const cq = c.assets.crewQueue || [];
        for (let i = 0; i < cq.length; i++) {
          const d = cq[i].duration || 0;
          if (d > 0 && d < best) best = d;
        }
      }
    });
    /* M12 Fase A1: mercantili in costruzione (coda Hangar). */
    if (root.ORION.trade && root.ORION.trade.minQueueDuration) {
      const d = root.ORION.trade.minQueueDuration(game);
      if (d > 0 && d < best) best = d;
    }
    /* M12 Fase A2: accordi commerciali AI in scadenza. */
    if (root.ORION.agreements && root.ORION.agreements.minDuration) {
      const d = root.ORION.agreements.minDuration(game);
      if (d > 0 && d < best) best = d;
    }
    /* M13 (decisione #57): progetto di ricerca in completamento. */
    if (root.ORION.research && root.ORION.research.etaImpulsi) {
      const d = root.ORION.research.etaImpulsi(game);
      if (d > 0 && d < best) best = d;
    }
    /* M16 (#81): stazione in costruzione/upgrade. */
    if (root.ORION.station && root.ORION.station.minBuildLeft) {
      const d = root.ORION.station.minBuildLeft(game);
      if (d > 0 && d < best) best = d;
    }
    /* M17 (#83): scadenza più vicina di un incarico (offerta o deadline)
       → il fast-forward si ferma prima che un'opportunità scada o una
       missione fallisca silenziosamente. */
    if (root.ORION.dispatch && root.ORION.dispatch.nextEventDelta) {
      const d = root.ORION.dispatch.nextEventDelta(game);
      if (d > 0 && d < best) best = d;
    }
    if (root.ORION.anomaly && root.ORION.anomaly.nextEventDelta) {
      const d = root.ORION.anomaly.nextEventDelta(game);
      if (d > 0 && d < best) best = d;
    }
    /* M08 Fase A: flotte in transito + Decisione #66: fasi orbit/foundation
       di colonize (la flotta è orbiting con phaseLeft countdown). */
    if (Array.isArray(game.fleets)) {
      for (let i = 0; i < game.fleets.length; i++) {
        const f = game.fleets[i];
        if (!f || !f.location) continue;
        if (f.location.status === 'in-transit') {
          const d = f.etaImpulsi || 0;
          if (d > 0 && d < best) best = d;
        } else if (f.location.status === 'orbiting' && f.orders &&
                   f.orders.type === 'colonize' &&
                   (f.orders.phase === 'orbit' || f.orders.phase === 'foundation')) {
          const d = f.orders.phaseLeft || 0;
          if (d > 0 && d < best) best = d;
        }
        /* Decisione #69: prossima soglia viveri (avviso/critico) per le
           flotte lontane da un porto amico → "Prossimo evento" si ferma
           prima del rientro forzato. */
        if (root.ORION.fleet && root.ORION.fleet.viveriNextEventDelta) {
          const dv = root.ORION.fleet.viveriNextEventDelta(game, f);
          if (dv > 0 && dv < best) best = dv;
        }
      }
    }
    /* Decisione #45: transizioni capitale in corso. */
    if (root.ORION.capital && root.ORION.capital.nextTransitionDelta) {
      const d = root.ORION.capital.nextTransitionDelta(game);
      if (d > 0 && d < best) best = d;
    }
    /* M09 Fase A: incursioni pirata inbound + prossimo round d'assedio. */
    if (Array.isArray(game.incursions)) {
      for (let i = 0; i < game.incursions.length; i++) {
        const d = game.incursions[i].eta || 0;
        if (d > 0 && d < best) best = d;
      }
    }
    if (Array.isArray(game.battles)) {
      for (let i = 0; i < game.battles.length; i++) {
        const b = game.battles[i];
        if (b.status !== 'active') continue;
        const d = (b.nextRoundAt || 0) - (game.timeImpulsi || 0);
        if (d > 0 && d < best) best = d;
      }
    }
    if (!isFinite(best)) return CFG.NEXT_EVENT_FALLBACK;
    return Math.min(CFG.NEXT_EVENT_HARD_CAP, Math.max(1, best));
  }

  function advanceToNextEvent(game) {
    game = game || ORION.game;
    if (!game) return { events: [], impulsi: 0 };
    return advance(game, nextEventImpulsi(game));
  }

  ORION.time = {
    CFG: CFG,
    tick: tick,
    advance: advance,
    advanceToNextEvent: advanceToNextEvent,
    nextEventImpulsi: nextEventImpulsi,
    nextSeqId: nextSeqId,
    nextCrewId: nextCrewId,
    /* Alias di compatibilità (passo D1): le funzioni vivono ora nei moduli
       della pipeline; main.js e la UI usano ancora questi nomi (da migrare
       al passo D2). Stessi riferimenti, nessuna copia. */
    CLASS_BIAS: ORION.simConfig.CLASS_BIAS,
    format: CAL.format,
    currentDS: CAL.currentDS,
    currentDSHtml: CAL.currentDSHtml,
    splitFaro: CAL.splitFaro,
    I_PER_K: CAL.I_PER_K, I_PER_PHI: CAL.I_PER_PHI, I_PER_OMEGA: CAL.I_PER_OMEGA,
    targetClassWeights: POP.targetClassWeights,
    colonyMorale: POP.colonyMorale,
    colonyHousing: POP.colonyHousing,
    productionFactors: EC.productionFactors,
    ensureScarcity: EC.ensureScarcity,
    ensureWaste: EC.ensureWaste,
    wasteCapacity: EC.wasteCapacity,
    wasteMalus: EC.wasteMalus,
    wasteStatus: EC.wasteStatus,
    completeColonization: EC.completeColonization,
    evacuateColony: WAR.evacuateColony,
    ensureWarState: WAR.ensureWarState
  };
})(typeof window !== 'undefined' ? window : this);
