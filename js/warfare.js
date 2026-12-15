/* =====================================================================
   ORION EMPIRES — warfare.js
   Guerra (M09 Fase A/B, #49): stato di guerra (morale/pressione), sorveglianza
   garrison, scaramucce lampo, incursioni, raid pirata, difesa autonoma delle
   stazioni (M16 #81), sconfitta/evacuazione/rimozione colonia, ICG di guerra.

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  /* Stato di guerra d'impero (decisione #49) — lazy init, serializzato come
     game.warState (bump schema 9 in save.js). `morale` 0.6..1 modula la
     produzione globale; `pressure` 0..1 alza la frequenza delle razzie. */
  function ensureWarState(game) {
    if (!game.warState || typeof game.warState !== 'object') {
      game.warState = { morale: 1.0, pressure: 0 };
    }
    if (game.warState.morale == null) game.warState.morale = 1.0;
    if (game.warState.pressure == null) game.warState.pressure = 0;
    return game.warState;
  }
  /* Moltiplicatore di produzione dal morale d'impero (1.0 = nessun malus). */
  function warMalus(game) {
    const ws = game && game.warState;
    if (!ws) return 1;
    return Math.max(CFG.WAR_MORALE_FLOOR, Math.min(1, ws.morale || 1));
  }
  /* Registra un evento negativo (perdita) sullo stato di guerra: cala il
     morale, sale la pressione. Bounded. */
  function warRegisterLoss(game, moraleHit, pressureHit) {
    const ws = ensureWarState(game);
    ws.morale = Math.max(0.3, ws.morale - (moraleHit || 0));
    ws.pressure = Math.min(1, ws.pressure + (pressureHit || 0));
  }
  /* Registra una vittoria: piccolo recupero morale (leva attiva di recovery). */
  function warRegisterWin(game) {
    const ws = ensureWarState(game);
    ws.morale = Math.min(1, ws.morale + CFG.WAR_MORALE_PER_WIN);
  }

  /* Decisione #66: nave coloniale persa in scaramuccia/imboscata. Refund
     50% del costo coloniale + 50% del costo colonizzazione pagato. La
     colonizzazione viene annullata (se foundation in corso, pulisce
     colony.colonizing). L'ordine della flotta torna a idle.
     Recovery-friendly (#22): il giocatore non perde tutto, può rimettersi
     in piedi. Le risorse vengono restituite alla colonia origine (payerKey
     salvato in fleet._colonizePaidCost al setOrder). */
  function handleColonialLost(game, fleet, events, popLost) {
    const memo = fleet._colonizePaidCost;
    if (!memo) return;
    const payer = game.colonies && game.colonies[memo.payerKey];
    /* Decisione utente 2026-06-26: i coloni a bordo NON si salvano più in
       scialuppa — cadono con la nave coloniale distrutta (la morte è già
       applicata nel writeback di combat.js → fleet.popOnboard ridotto). Qui
       resta la leva recovery-friendly (#22): refund 50% di costo nave +
       colonizzazione. Azzeriamo per sicurezza i coloni residui (nessun
       vettore superstite). */
    const colonistsLost = popLost || 0;
    fleet.popOnboard = 0;
    if (payer && payer.stock) {
      const refund = {};
      ['met', 'en', 'food', 'water'].forEach(function (k) {
        const colCost = (memo.colonization && memo.colonization[k]) || 0;
        const shipCost = (memo.coloniale && memo.coloniale[k]) || 0;
        refund[k] = Math.round((colCost + shipCost) * 0.5);
        payer.stock[k] = (payer.stock[k] || 0) + refund[k];
      });
      events.push({
        kind: 'fleet-colonize-failed',
        fleetId: fleet.id, fleetName: fleet.name,
        systemId: fleet.location ? fleet.location.systemId : null,
        bodyKey: fleet.orders && fleet.orders.bodyKey,
        reason: 'coloniale-lost',
        refund: refund,
        popLost: colonistsLost,
        payerKey: memo.payerKey,
        impulso: game.timeImpulsi
      });
    }
    /* Se il foundation era già iniziato, libera la colonia (annulla). */
    if (fleet.orders && fleet.orders.type === 'colonize') {
      const bk = fleet.orders.bodyKey;
      const sysId = fleet.orders.toSysId;
      if (bk != null && sysId != null) {
        const colKey = sysId + ':' + bk;
        const colony = game.colonies && game.colonies[colKey];
        if (colony && colony.colonizing && colony.colonizing.fleetId === fleet.id) {
          colony.colonizing = null;
        }
      }
    }
    /* Reset ordine flotta. */
    if (fleet.orders) fleet.orders = { type: 'idle' };
    fleet._colonizePaidCost = null;
  }

  /* Decisione intra-sistema: sorveglianza per le flotte in `garrison`.
     A ogni tick, per ogni flotta che osserva un pianeta, verifica se nel
     sistema target è apparsa una presenza ostile (covo pirata, civ AI
     ostile, incursione inbound già visibile). Se sì emette
     `garrison-threat-detected` UNA SOLA VOLTA per minaccia distinta
     (anti-spam tramite `fleet._garrisonNotified`).
     L'evento è ON in auto-pausa di default (decisione #31): l'utente
     decide il da farsi via overlay (Ingaggia / Ritira / Resta).
     Recovery-friendly: nessun ingaggio automatico, nessun fail-state. */
  function processGarrisonThreats(game, events) {
    if (!Array.isArray(game.fleets) || !game.fleets.length) return;
    const CO = root.ORION.combat;
    if (!CO || !CO.hostilePresenceAt) return;
    for (let i = 0; i < game.fleets.length; i++) {
      const f = game.fleets[i];
      if (!f || !f.orders || f.orders.type !== 'garrison') continue;
      if (!f.location || f.location.status === 'in-transit') continue;
      const sysId = f.location.systemId;
      if (sysId == null) continue;
      const hostile = CO.hostilePresenceAt(game, sysId);
      const key = String(sysId);
      if (!hostile) {
        /* Minaccia rientrata → resetta il flag così una nuova minaccia
           riavvisa l'utente. */
        if (f._garrisonNotified && f._garrisonNotified[key]) {
          delete f._garrisonNotified[key];
        }
        continue;
      }
      if (!f._garrisonNotified) f._garrisonNotified = {};
      if (f._garrisonNotified[key]) continue;
      f._garrisonNotified[key] = game.timeImpulsi || 0;
      events.push({
        kind: 'garrison-threat-detected',
        fleetId: f.id, fleetName: f.name,
        systemId: sysId, bodyKey: f.location.bodyKey || (f.orders && f.orders.bodyKey) || null,
        impulso: game.timeImpulsi
      });
    }
  }

  /* ==================================================================
     M09 Fase A (decisione #49) — COMBATTIMENTO
     Tre trigger: scaramuccia anti-pirata [lampo], scaramuccia offensiva
     vs AI [lampo], assedio pirata a una colonia [multi-Impulso].
     Tutto deterministico (RNG seedato), recovery-friendly bounded.
     ================================================================== */

  function playerColonyKeyForSystem(game, sysId) {
    const cols = game.colonies || {};
    const keys = Object.keys(cols);
    for (let i = 0; i < keys.length; i++) {
      const c = cols[keys[i]];
      if (c && c.colonized && c.systemId === sysId) return keys[i];
    }
    return null;
  }
  function pirateNestAt(game, sysId) {
    const nests = game.piracy && game.piracy.nests;
    if (!nests) return null;
    for (let i = 0; i < nests.length; i++) if (nests[i].sysId === sysId) return nests[i];
    return null;
  }
  /* Flotte del giocatore presenti (docked/orbiting, non in transito) in un
     sistema, con almeno una nave armata. */
  function fleetsPresentAt(game, sysId) {
    const out = [];
    const fleets = game.fleets || [];
    for (let i = 0; i < fleets.length; i++) {
      const f = fleets[i];
      if (!f || !f.location) continue;
      if (f.location.systemId !== sysId) continue;
      if (f.location.status === 'in-transit') continue;
      out.push(f);
    }
    return out;
  }
  function fleetHasGuns(fleet) {
    const F = root.ORION.combat;
    if (!F) return false;
    const force = F.forceFromFleet(null, fleet, 'A');
    return F.totalFp(force) > 0;
  }

  /* 6e) Scaramucce LAMPO: una flotta del giocatore appena giunta (orbiting)
        in un sistema con presenza ostile (covo pirata o sistema AI ostile,
        ma NON una colonia del giocatore → quello è un assedio). Risolte in
        1 Impulso. Flag `combatResolvedAt` evita di rifare lo scontro mentre
        la flotta staziona; si azzera quando riparte (gestito in fleet.tick
        non serve: ricontrolliamo systemId). */
  function processSkirmishes(game, events) {
    const C = root.ORION.combat;
    if (!C) return;
    const fleets = game.fleets || [];
    for (let i = 0; i < fleets.length; i++) {
      const fleet = fleets[i];
      if (!fleet || !fleet.location) continue;
      if (fleet.location.status === 'in-transit') { fleet.combatResolvedAt = null; continue; }
      const sysId = fleet.location.systemId;
      if (fleet.combatResolvedAt === sysId) continue;     // già risolto qui
      if (!fleetHasGuns(fleet)) continue;
      // niente scaramuccia nel proprio sistema-colonia (è zona sicura / assedio)
      if (playerColonyKeyForSystem(game, sysId) != null) continue;

      const nest = pirateNestAt(game, sysId);
      /* Decisione intra-sistema: se l'attack ha `attackBodyKey`, cerca la
         civ che possiede QUEL pianeta specifico (sistemi condivisi #52).
         Fallback su `civForSystem` per attacchi che non specificano il body. */
      let civ = null;
      if (fleet.attackBodyKey && root.ORION.ai && root.ORION.ai.civForPlanet) {
        civ = root.ORION.ai.civForPlanet(game, sysId, fleet.attackBodyKey);
      }
      if (!civ) {
        civ = (root.ORION.ai && root.ORION.ai.civForSystem) ? root.ORION.ai.civForSystem(game, sysId) : null;
      }
      /* La flotta ingaggia una civiltà se questa è già ostile OPPURE se il
         giocatore ha dato un ordine d'attacco esplicito su questo sistema
         (M09 — decisione #49: aggressione offensiva, anche contro neutrali). */
      const civAttacked = civ && civ.alive && fleet.attackTarget === sysId;
      const civHostile = civ && civ.alive && (civ.disposition <= -40);

      let enemy = null, enemyKind = null;
      if (nest) { enemy = C.forceFromPirateNest(nest); enemyKind = 'pirate'; }
      else if ((civHostile || civAttacked) && root.ORION.ai.materialize) {
        enemy = C.forceFromMaterialized(root.ORION.ai.materialize(game, civ, sysId), 'B');
        enemyKind = 'ai';
        /* Aggressione contro una civiltà non già ostile: la relazione si
           deteriora (la diplomazia piena è M11). */
        if (civAttacked && !civHostile) ORION.relations.setDisposition(civ, Math.max(-100, civ.disposition - 25));
        /* Coesione #54: attaccare un membro di un sistema coeso indispone
           anche gli ALTRI proprietari (solidarietà locale, −15 ciascuno). */
        if (civAttacked && root.ORION.cohesion && root.ORION.cohesion.applyAttackPenalty) {
          const nSolid = root.ORION.cohesion.applyAttackPenalty(game, sysId, civ.id);
          if (nSolid > 0) {
            events.push({ kind: 'cohesion-attack-backlash', sysId: sysId,
              attackedName: civ.name, count: nSolid, impulso: game.timeImpulsi });
          }
        }
      }
      /* M16 Fase B (#81): RICONQUISTA di una stazione catturata. Una flotta
         armata che ATTACCA esplicitamente il sistema ingaggia il presidio AI;
         vincendo riprende la stazione (recovery-friendly). */
      let retakeTarget = null;
      if (!enemy && root.ORION.station && root.ORION.station.capturedStationAt) {
        const capSt = root.ORION.station.capturedStationAt(game, sysId);
        if (capSt && fleet.attackTarget === sysId) {
          enemy = C.forceFromStation(game, capSt, 'B');
          enemyKind = 'captured-station';
          retakeTarget = capSt;
        }
      }
      if (!enemy) {
        if (fleet.attackTarget === sysId) { fleet.attackTarget = null; fleet.attackBodyKey = null; }
        continue;
      }

      fleet.combatResolvedAt = sysId;
      const A = C.forceFromFleet(game, fleet, 'A');
      /* M16 (#81): una tua STAZIONE nel sistema combatte al fianco della
         flotta (chokepoint fortificato). Le sue piattaforme si aggiungono
         al lato A; l'hp residuo è riscritto dopo lo scontro. */
      let coStation = null;
      if (root.ORION.station && root.ORION.station.playerStationAt) {
        const ms = root.ORION.station.playerStationAt(game, sysId);
        if (ms && ms.phase !== 'building' && ms.level >= 1) {
          const sf = C.forceFromStation(game, ms, 'A');
          if (sf.combatants.length) { A.combatants = A.combatants.concat(sf.combatants); coStation = ms; }
        }
      }
      const battleId = (game.timeImpulsi || 0) + ':' + sysId + ':' + fleet.id;
      const report = C.resolve(game, battleId, A, enemy);
      report.kind = 'skirmish';
      report.systemId = sysId;
      report.enemyKind = enemyKind;

      // Decisione #66: snapshot pre-combat per detection nave coloniale persa.
      const hadColonial = fleet._colonizePaidCost &&
        fleet.ships && fleet.ships.some(function (s) { return s.kind === 'coloniale'; });
      // Applica esito alla flotta del giocatore (perdite permanenti, +xp)
      const fleetOutcome = C.applyOutcomeToFleet(game, fleet, A);
      // M16 (#81): scrivi l'hp residuo / distruzione della stazione co-combattente
      if (coStation) { applyStationCombatOutcome(game, coStation, report._A, events); coStation._defendedAt = game.timeImpulsi; }
      const playerWon = (report.winner === 'A');
      /* Servizio (decisione utente 2026-06-11): scaramuccia vinta → +1 xp
         all'equipaggio aderente alla flotta sopravvissuta. */
      if (playerWon && root.ORION.fleet && root.ORION.fleet.awardCrewXp) {
        root.ORION.fleet.awardCrewXp(game, fleet, 1, events, 'combat');
      }
      /* M14 (#75) → M15: tutte le figure di flotta maturano in battaglia (§12.3). */
      if (playerWon && root.ORION.commander && root.ORION.commander.grantFleetXp) {
        root.ORION.commander.grantFleetXp(game, fleet, 1, events);
      }
      // Decisione #66: refund 50% se la coloniale è stata persa nel scontro.
      if (hadColonial) {
        const stillColonial = fleet.ships && fleet.ships.some(function (s) { return s.kind === 'coloniale'; });
        if (!stillColonial) handleColonialLost(game, fleet, events, fleetOutcome.colonistsLost);
      }

      // M16 Fase B (#81): riconquista riuscita → la stazione torna tua
      if (retakeTarget && playerWon && root.ORION.station) {
        root.ORION.station.retakeStation(retakeTarget);
        if (fleet.attackTarget === sysId) { fleet.attackTarget = null; fleet.attackBodyKey = null; }
        events.push({ kind: 'station-retaken', stationId: retakeTarget.id, name: retakeTarget.name,
          systemId: sysId, impulso: game.timeImpulsi });
      }

      // Effetti per tipo nemico
      if (enemyKind === 'pirate') {
        if (playerWon) {
          /* M10 Fase E: raid riuscito su un covo → TAGLIA (risorse) alla
             colonia origine della flotta. Bottino maggiore se il covo è
             sgominato (level → 0). Recovery-friendly: ricompensa positiva. */
          const lvlBefore = nest.level || 1;
          nest.level = lvlBefore - 1;
          const cleared = nest.level <= 0;
          grantPirateBounty(game, fleet, lvlBefore, cleared, sysId, events);
          if (cleared) {
            game.piracy.nests = game.piracy.nests.filter(function (n) { return n !== nest; });
          }
        }
      } else if (enemyKind === 'ai' && root.ORION.ai.demobilize) {
        // indebolisce la civiltà (la perdita di potenza vive in demobilize)
        root.ORION.ai.demobilize(game, civ, { winner: playerWon ? 'player' : 'civ', report: report });
        /* M09 Fase B (decisione #49): se il giocatore VINCE in un sistema
           POSSEDUTO dalla civiltà, ne arretra il confine (il sistema torna
           neutrale — l'occupazione vera è M11/M12). Verbo morale
           (ALIGNMENT_IMPACT #23): liberare un sistema da una civiltà MALIGNA
           è "light"; aggredire una buona/neutrale è "dark". */
        if (playerWon && civ.systems.indexOf(sysId) >= 0) {
          /* M13 B-2 (decisione #93): la perdita è MIRATA al body attaccato.
             Decisione 2026-06-26 (feedback utente): la perdita di un pianeta
             scatta SOLO se il giocatore ha ESPLICITAMENTE attaccato un BODY
             preciso — ossia esiste un ordine d'attacco su QUESTO sistema
             (`civAttacked`) CON `attackBodyKey`. Una scaramuccia incidentale
             con una flotta ostile nel sistema NON deve più radere un pianeta
             "a caso" (rimosso il fallback al primo pianeta). La presenza
             militare sul sistema si dichiara col PRESIDIO (ORION.garrison).
             Verbo morale (#23): liberare un body da una civ maligna è
             "light"; aggredire una buona/neutrale è "dark". */
          const deliberate = !!(civAttacked && fleet.attackBodyKey);
          const targetBodyKey = deliberate ? fleet.attackBodyKey : null;
          let removedAny = false;
          if (deliberate && root.ORION.ai && root.ORION.ai.removePlanet) {
            const planetKey = sysId + ':' + targetBodyKey;
            if ((civ.planets || []).indexOf(planetKey) >= 0) {
              root.ORION.ai.removePlanet(civ, planetKey);
              removedAny = true;
            }
          }
          if (removedAny) {
            civ.power = Math.max(0, civ.power - 4);
            const impact = (civ.alignment === 'male') ? 'light' : 'dark';
            if (root.ORION.victory && root.ORION.victory.applyAlignment) {
              root.ORION.victory.applyAlignment(game, impact, 1);
            }
            if (impact === 'light') bumpIcg(game, -1, 'Colpo inferto a ' + (civ.name || 'una civiltà ostile'));
            else bumpIcg(game, 2, 'Attacco a ' + (civ.name || 'una civiltà'));
            report.alignmentImpact = impact;
            report.bodyLost = targetBodyKey;
            /* La colonia nemica viene RAZZIATA, non occupata: il corpo torna
               libero (vergine). Il flag alimenta la cronaca esplicativa. */
            report.bodyRazed = true;
          }
          if ((civ.planets || []).length === 0) {
            civ.alive = false;
            events.push({ kind: 'civ-fallen', civName: civ.name, conqueror: 'le tue forze', impulso: game.timeImpulsi });
          }
          /* M13 B-2 (decisione #93): tentativo di cattura tech. Chance
             maggiore se il vittorioso ha raidato un body specifico (più
             vicino ai laboratori); altrimenti scaramuccia spaziale. */
          if (root.ORION.research && root.ORION.research.tryCaptureTech) {
            const captureKind = removedAny ? 'raid' : 'skirmish';
            root.ORION.research.tryCaptureTech(game, civ, captureKind, events);
          }
        }
      }

      // Stato di guerra d'impero (catena di sconfitte → spirale)
      if (fleetOutcome.lost > 0) warRegisterLoss(game, fleetOutcome.lost * CFG.WAR_MORALE_PER_SHIP, fleetOutcome.lost * CFG.WAR_PRESSURE_PER_LOSS);
      if (playerWon) warRegisterWin(game);
      else warRegisterLoss(game, CFG.WAR_MORALE_PER_DEFEAT, CFG.WAR_PRESSURE_PER_LOSS);

      // Se la flotta è sopravvissuta ma ha perso → rientra alla base
      if (!playerWon && fleet.ships.length > 0 && root.ORION.fleet) {
        root.ORION.fleet.setOrder(game, fleet, { type: 'return' });
      }
      // Se la flotta è stata annientata → rimuovila
      if (fleet.ships.length === 0) {
        /* Le figure si salvano (scialuppa, come il crew M07): tornano nel
           pool d'Impero invece di perdersi (recovery-friendly #22). */
        if (root.ORION.commander && root.ORION.commander.releaseAllFromFleet) {
          root.ORION.commander.releaseAllFromFleet(game, fleet);
        }
        game.fleets = game.fleets.filter(function (f) { return f !== fleet; });
      }

      // L'intento offensivo è stato consumato
      if (fleet.attackTarget === sysId) { fleet.attackTarget = null; fleet.attackBodyKey = null; }

      events.push({
        kind: 'battle-skirmish', report: report,
        fleetId: fleet.id, fleetName: fleet.name,
        playerWon: playerWon, lost: fleetOutcome.lost, promoted: fleetOutcome.promoted,
        crewLost: fleetOutcome.crewLost,
        systemId: sysId, impulso: game.timeImpulsi
      });
    }
  }

  /* 6f) Incursioni pirata INBOUND (§17.5): forze in viaggio verso una colonia
        del giocatore. Spawn in ai.js (gated dalla pressione). Qui le ticchiamo:
        all'arrivo creano un ASSEDIO (battaglia persistente). */
  function processIncursions(game, events) {
    if (!Array.isArray(game.incursions) || !game.incursions.length) return;
    const C = root.ORION.combat;
    const still = [];
    for (let i = 0; i < game.incursions.length; i++) {
      const inc = game.incursions[i];
      inc.eta = (inc.eta || 0) - 1;
      if (inc.eta > 0) { still.push(inc); continue; }
      /* M10 Fase E: i raider non assediano una colonia — colpiscono una
         flotta esposta (scaramuccia lampo). Risolto e tolto dalla coda. */
      if (inc.kind === 'pirate-raider') { resolvePirateRaider(game, inc, events); continue; }
      if (!C) continue;
      /* M16 Fase B (#81): bersaglio STAZIONE — l'incursione apre un assedio
         multi-round contro la stazione (anziché una colonia). */
      const ST = root.ORION.station;
      const targetStation = (inc.targetStationId && ST) ? ST.stationById(game, inc.targetStationId) : null;
      const colonyKey = inc.targetStationId ? null : playerColonyKeyForSystem(game, inc.targetSysId);
      // bersaglio sparito (colonia persa o stazione distrutta/catturata) → svanisce
      if (inc.targetStationId) {
        if (!targetStation || !ST.isPlayerStation(targetStation) || targetStation.systemId !== inc.targetSysId) continue;
      } else if (!colonyKey) {
        continue;
      }
      /* Forza attaccante: pirati (Fase A) o civiltà AI materializzata (Fase B).
         Gli AI possono CONQUISTARE/RADERE; i pirati solo saccheggiare. */
      let atkForce, attackerKind, attackerCiv = null;
      if (inc.kind === 'ai' && root.ORION.ai && root.ORION.ai.materialize) {
        const civ = ORION.util.civById(game, inc.civId);
        const desc = root.ORION.ai.materialize(game, civ || { power: (inc.level || 1) * 30, civName: inc.civName, color: inc.civColor }, inc.targetSysId);
        atkForce = C.forceFromMaterialized(desc, 'A');
        atkForce.formation = 'balanced';
        attackerKind = 'ai'; attackerCiv = inc.civId;
      } else {
        atkForce = C.forceFromPirateNest({ level: inc.level || 1 });
        atkForce.formation = 'balanced';    // i predoni si sganciano se mauled
        attackerKind = 'pirate';
      }
      const battle = {
        id: inc.id, kind: (attackerKind === 'ai') ? 'siege-ai' : 'siege-pirate',
        attackerKind: attackerKind, attackerCiv: attackerCiv,
        systemId: inc.targetSysId, colonyKey: colonyKey,
        stationId: inc.targetStationId || null,   // M16 Fase B (#81)
        attacker: { name: atkForce.name, color: atkForce.color, formation: 'balanced',
                    combatants: atkForce.combatants },
        startAttackerHp: C.totalHp(atkForce),
        round: 0, nextRoundAt: (game.timeImpulsi || 0) + C.CFG.ROUND_EVERY_I,
        status: 'active', log: []
      };
      if (!Array.isArray(game.battles)) game.battles = [];
      game.battles.push(battle);
      events.push({
        kind: 'siege-begin', battleId: battle.id,
        systemId: inc.targetSysId, colonyKey: colonyKey, stationId: inc.targetStationId || null,
        impulso: game.timeImpulsi
      });
    }
    game.incursions = still;
  }

  /* M10 Fase E: taglia per aver colpito un covo pirata. Le risorse vanno
     alla colonia origine della flotta (o, se sparita, alla capitale / a una
     colonia qualsiasi). Bottino ∝ livello del covo + bonus se sgominato. */
  function grantPirateBounty(game, fleet, lvlBefore, cleared, sysId, events) {
    let colonyKey = fleet && fleet.ownerColonyKey;
    let colony = colonyKey && game.colonies && game.colonies[colonyKey];
    if (!colony || !colony.colonized) {
      // fallback: prima colonia colonizzata disponibile
      colonyKey = null; colony = null;
      const keys = Object.keys(game.colonies || {});
      for (let i = 0; i < keys.length; i++) {
        const c = game.colonies[keys[i]];
        if (c && c.colonized) { colonyKey = keys[i]; colony = c; break; }
      }
    }
    const reward = {
      met: 25 * lvlBefore + (cleared ? 40 : 0),
      en:  12 * lvlBefore + (cleared ? 20 : 0)
    };
    if (colony && colony.stock) {
      colony.stock.met = (colony.stock.met || 0) + reward.met;
      colony.stock.en = (colony.stock.en || 0) + reward.en;
    }
    events.push({
      kind: cleared ? 'pirate-cleared' : 'pirate-raid-won',
      colonyKey: colonyKey, reward: reward, level: lvlBefore,
      systemId: sysId, impulso: game.timeImpulsi
    });
  }

  /* M10 Fase E: risoluzione di un RAIDER pirata contro una flotta del
     giocatore (scaramuccia lampo all'arrivo). Se la preda non è più in orbita
     nel sistema bersaglio, il raider svanisce (recovery-friendly #22).

     Partecipazione "per presenza nel sistema" (docs/FLEET_FLOW §Combattimento):
     a difendere il bersaglio scendono in campo ANCHE le altre tue flotte ARMATE
     presenti nel sistema (una scorta da battaglia protegge l'estrattore preso
     di mira). Le flotte disarmate non vengono trascinate nello scontro (#22). */
  function resolvePirateRaider(game, inc, events) {
    const C = root.ORION.combat;
    if (!C) return;
    const fleet = (game.fleets || []).filter(function (f) {
      return f && f.id === inc.targetFleetId && f.location &&
             f.location.systemId === inc.targetSysId && f.location.status === 'orbiting';
    })[0];
    if (!fleet) {                       // preda fuggita → raider a vuoto
      events.push({ kind: 'raider-fizzle', targetSysId: inc.targetSysId, impulso: game.timeImpulsi });
      return;
    }
    // Difensori = bersaglio + altre flotte armate presenti nel sistema.
    const participants = [fleet];
    const present = fleetsPresentAt(game, inc.targetSysId);
    for (let i = 0; i < present.length; i++) {
      const f = present[i];
      if (f === fleet || !fleetHasGuns(f)) continue;
      participants.push(f);
    }
    const raider = C.forceFromPirateNest({ level: inc.level || 1 });
    raider.side = 'A'; raider.formation = 'balanced';
    /* Forza difensiva combinata: i bonus (comandante/ammiraglia/tech) sono già
       cotti per-nave da forceFromFleet, quindi basta concatenare i combattenti;
       il writeback per-flotta resta corretto perché gli id nave sono univoci.
       firstStrike = il miglior Stratega fra le flotte schierate. */
    const combatants = [];
    let firstStrike = 0;
    for (let i = 0; i < participants.length; i++) {
      const ff = C.forceFromFleet(game, participants[i], 'B');
      firstStrike = Math.max(firstStrike, ff.firstStrike || 0);
      for (let j = 0; j < ff.combatants.length; j++) combatants.push(ff.combatants[j]);
    }
    const B = {
      side: 'B', name: fleet.name, color: '#5fa8ff', immobile: false,
      formation: fleet.formation || 'balanced', firstStrike: firstStrike,
      combatants: combatants
    };
    const battleId = 'raider:' + inc.id;
    const report = C.resolve(game, battleId, raider, B);
    report.kind = 'raider'; report.systemId = inc.targetSysId; report.enemyKind = 'pirate';
    const playerWon = (report.winner === 'B');
    /* Esito su OGNI flotta partecipante (writeback per-nave via id univoci). */
    let totalLost = 0; let totalCrewLost = 0; const promoted = []; const allies = [];
    for (let i = 0; i < participants.length; i++) {
      const pf = participants[i];
      const oc = C.applyOutcomeToFleet(game, pf, B);
      totalLost += oc.lost;
      totalCrewLost += (oc.crewLost || 0);
      for (let j = 0; j < oc.promoted.length; j++) promoted.push(oc.promoted[j]);
      /* Servizio (decisione utente 2026-06-11): raider respinto → +1 xp crew,
         a tutte le flotte che hanno difeso e sono sopravvissute. */
      if (playerWon && pf.ships.length) {
        if (root.ORION.fleet && root.ORION.fleet.awardCrewXp) root.ORION.fleet.awardCrewXp(game, pf, 1, events, 'combat');
        if (root.ORION.commander && root.ORION.commander.grantFleetXp) root.ORION.commander.grantFleetXp(game, pf, 1, events);
      }
      if (pf !== fleet) allies.push(pf.name);
    }
    if (totalLost > 0) warRegisterLoss(game, totalLost * CFG.WAR_MORALE_PER_SHIP, totalLost * CFG.WAR_PRESSURE_PER_LOSS);
    if (playerWon) warRegisterWin(game);
    else warRegisterLoss(game, CFG.WAR_MORALE_PER_DEFEAT, CFG.WAR_PRESSURE_PER_LOSS);
    // flotte annientate → figure in salvo, rimuovi
    for (let i = 0; i < participants.length; i++) {
      const pf = participants[i];
      if (pf.ships.length === 0) {
        if (root.ORION.commander && root.ORION.commander.releaseAllFromFleet) {
          root.ORION.commander.releaseAllFromFleet(game, pf);
        }
        game.fleets = game.fleets.filter(function (x) { return x !== pf; });
      }
    }
    events.push({
      kind: 'raider-hit', report: report,
      fleetId: fleet.id, fleetName: fleet.name,
      allies: allies.length ? allies : null,
      playerWon: playerWon, lost: totalLost, promoted: promoted,
      crewLost: totalCrewLost,
      systemId: inc.targetSysId, impulso: game.timeImpulsi
    });
  }

  function isCapitalColony(game, colonyKey) {
    if (!game.capitals) return false;
    const gids = Object.keys(game.capitals);
    for (let i = 0; i < gids.length; i++) if (game.capitals[gids[i]] === colonyKey) return true;
    return false;
  }

  /* Rimozione di una colonia dal gioco (conquista/rasa/evacuazione).
     Pulisce il mapping capitale e le incursioni/assedi che la puntavano.
     Recovery-friendly: le flotte NON vengono distrutte (restano operative,
     orfane della base).
     M18 bridge: se la colonia aveva una figura assegnata, emette evento
     cronaca 'figure-lost' e applica −3 reputazione (la figura "muore in
     servizio"). La figura non rientra nel pool d'Impero. */
  function removeColony(game, colonyKey, events) {
    if (game.colonies && game.colonies[colonyKey] && game.colonies[colonyKey].figure) {
      const CF = root.ORION && root.ORION.colonyFigure;
      if (CF && CF.onColonyLost) CF.onColonyLost(game, game.colonies[colonyKey], colonyKey, events);
    }
    if (game.capitals) {
      Object.keys(game.capitals).forEach(function (gid) {
        if (game.capitals[gid] === colonyKey) delete game.capitals[gid];
      });
    }
    if (game.colonies) delete game.colonies[colonyKey];
    game.incursions = (game.incursions || []).filter(function (inc) { return inc.targetColonyKey !== colonyKey; });
    game.battles = (game.battles || []).filter(function (b) { return b.colonyKey !== colonyKey || b.status === 'done'; });
  }

  /* ICG da eventi di guerra: passa dall'unico punto di scrittura e va nello
     storico con il motivo (decisione utente 2026-11-21). */
  function bumpIcg(game, n, label) {
    if (typeof game.icg !== 'number') game.icg = 20;
    const R = root.ORION.reputation;
    if (R && R.change) { R.change(game, 'icg', n, 'war', label || 'Evento di guerra'); return; }
    game.icg = Math.max(0, Math.min(100, game.icg + n));
  }

  /* M09 Fase B: rilevamento sconfitta. 0 colonie operative → "esilio"
     (default, partita infinita) o "gameover" (se mode.modifiers.gameOver,
     es. preset Incubo). Emette empire-fallen una sola volta. */
  function checkDefeat(game, events) {
    if (game.defeated) return;
    const cols = game.colonies || {};
    let alive = 0;
    Object.keys(cols).forEach(function (k) {
      const c = cols[k];
      if (c && (c.colonized || c.colonizing)) alive++;
    });
    if (alive > 0) return;
    const hard = !!(game.mode && game.mode.modifiers && game.mode.modifiers.gameOver);
    game.defeated = hard ? 'gameover' : 'exile';
    bumpIcg(game, 6, 'Impero caduto');
    events.push({ kind: 'empire-fallen', hard: hard, impulso: game.timeImpulsi });
  }

  /* M09 Fase B — leva di recovery "Evacua colonia" (scelta utente):
     abbandono volontario. Recupera una frazione dello stock verso la
     capitale (o la prima colonia disponibile), poi rimuove la colonia
     (sistema neutrale). Recovery-friendly: niente perdita di flotte. */
  function evacuateColony(game, colonyKey) {
    const colony = game.colonies && game.colonies[colonyKey];
    if (!colony) return { ok: false, reason: 'Colonia inesistente' };
    // destinazione: una capitale diversa, altrimenti la prima colonia diversa
    let destKey = null;
    if (game.capitals) {
      Object.keys(game.capitals).forEach(function (gid) {
        const ck = game.capitals[gid];
        if (ck && ck !== colonyKey && game.colonies[ck]) destKey = destKey || ck;
      });
    }
    if (!destKey) {
      Object.keys(game.colonies).forEach(function (k) {
        if (k !== colonyKey && game.colonies[k] && game.colonies[k].colonized) destKey = destKey || k;
      });
    }
    const recovered = {};
    if (destKey) {
      const dest = game.colonies[destKey];
      ['met', 'en', 'food', 'water'].forEach(function (kk) {
        const amt = Math.floor((colony.stock[kk] || 0) * 0.5);   // recuperi metà
        dest.stock[kk] = (dest.stock[kk] || 0) + amt;
        recovered[kk] = amt;
      });
    }
    removeColony(game, colonyKey);
    return { ok: true, destKey: destKey, recovered: recovered };
  }

  /* Decadimento dello stato di guerra (recovery passivo) + riparazione
     passiva delle strutture danneggiate (quando non sotto attacco). */
  function processWarState(game) {
    const ws = ensureWarState(game);
    ws.morale = Math.min(1, ws.morale + CFG.WAR_MORALE_RECOVER);
    ws.pressure = Math.max(0, ws.pressure - CFG.WAR_PRESSURE_DECAY);
  }
  /* ------------------------------------------------------------------
     M16 (#81) — STAZIONI spaziali.
     ------------------------------------------------------------------ */
  /* Scrive l'hp residuo della stazione co-combattente; se la sua piattaforma
     è stata distrutta nello scontro → rimuove la stazione (recovery-friendly:
     si ricostruisce). */
  function applyStationCombatOutcome(game, station, force, events) {
    let survived = null;
    for (let i = 0; i < (force.combatants || []).length; i++) {
      const c = force.combatants[i];
      if (c.src && c.src.type === 'station' && c.src.station === station) { survived = c; break; }
    }
    if (survived) {
      station.hp = Math.max(1, Math.round(survived.hp));
      station._underAttack = true;   // sospende riparazione passiva del tick
    } else {
      // piattaforma abbattuta → stazione distrutta
      game.stations = (game.stations || []).filter(function (s) { return s !== station; });
      events.push({ kind: 'station-destroyed', stationId: station.id, name: station.name,
        systemId: station.systemId, impulso: game.timeImpulsi });
    }
  }

  /* Difesa autonoma della stazione: se una forza ostile è presente nel suo
     sistema e nessuna flotta del giocatore ha già risolto lì questo tick,
     la stazione combatte da sola (lampo, con cooldown per dare tempo di
     reagire — recovery-friendly #22). Perdendo viene distrutta (la
     conquista AI vera è Fase B). */
  function stationSiegeActive(game, stationId) {
    const b = game.battles;
    if (!Array.isArray(b)) return false;
    for (let i = 0; i < b.length; i++) if (b[i] && b[i].status === 'active' && b[i].stationId === stationId) return true;
    return false;
  }
  function processStationDefense(game, events) {
    const C = root.ORION.combat, ST = root.ORION.station;
    if (!C || !ST) return;
    const list = ST.listOf(game);
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (!st || st.phase === 'building' || st.level < 1) continue;
      if (!ST.isPlayerStation(st)) continue;                      // catturata → non difende per te
      // se c'è un assedio multi-round in corso su questa stazione, salta (lo
      // gestisce processBattles, non la difesa lampo)
      if (stationSiegeActive(game, st.id)) continue;
      if (st._defendedAt === game.timeImpulsi) continue;          // già difesa via flotta
      // cooldown anti-spam: una battaglia ogni STATION_DEFENSE_COOLDOWN Ι
      if (st._lastDefenseI != null && (game.timeImpulsi - st._lastDefenseI) < CFG.STATION_DEFENSE_COOLDOWN) continue;
      const sysId = st.systemId;
      if (!C.hostilePresenceAt(game, sysId)) { st._sieged = false; continue; }
      // costruisci la forza ostile (covo pirata o AI ostile materializzata)
      const nest = pirateNestAt(game, sysId);
      let enemy = null, enemyKind = null, civ = null;
      if (nest) { enemy = C.forceFromPirateNest(nest); enemyKind = 'pirate'; }
      else if (root.ORION.ai) {
        civ = root.ORION.ai.civForSystem ? root.ORION.ai.civForSystem(game, sysId) : null;
        if (civ && civ.alive && root.ORION.ai.materialize) {
          enemy = C.forceFromMaterialized(root.ORION.ai.materialize(game, civ, sysId), 'B');
          enemyKind = 'ai';
        }
      }
      if (!enemy || !enemy.combatants.length) continue;

      st._underAttack = true;
      st._lastDefenseI = game.timeImpulsi;
      const def = C.forceFromStation(game, st, 'A');
      if (!def.combatants.length) continue;
      const battleId = (game.timeImpulsi || 0) + ':station:' + st.id;
      const report = C.resolve(game, battleId, def, enemy);
      const won = (report.winner === 'A');
      /* Avviso (auto-pausa) solo alla PRIMA battaglia di un assedio continuo:
         un covo persistente raid ogni cooldown → niente spam di pause. */
      if (!st._sieged) {
        st._sieged = true;
        events.push({ kind: 'station-attacked', stationId: st.id, name: st.name,
          systemId: sysId, enemyKind: enemyKind, won: won, report: report, impulso: game.timeImpulsi });
      }
      // esito sull'ostile (pirati: attrito al covo)
      if (won && enemyKind === 'pirate' && nest) {
        nest.level = (nest.level || 1) - 1;
        if (nest.level <= 0 && game.piracy) {
          game.piracy.nests = game.piracy.nests.filter(function (n) { return n !== nest; });
        }
      } else if (enemyKind === 'ai' && civ && root.ORION.ai.demobilize) {
        root.ORION.ai.demobilize(game, civ, { winner: won ? 'player' : 'civ', report: report });
      }
      // writeback hp / distruzione della stazione
      applyStationCombatOutcome(game, st, report._A, events);
    }
  }

  ORION.warfare = {
    ensureWarState: ensureWarState,
    warMalus: warMalus,
    warRegisterLoss: warRegisterLoss,
    warRegisterWin: warRegisterWin,
    handleColonialLost: handleColonialLost,
    processGarrisonThreats: processGarrisonThreats,
    playerColonyKeyForSystem: playerColonyKeyForSystem,
    pirateNestAt: pirateNestAt,
    fleetsPresentAt: fleetsPresentAt,
    fleetHasGuns: fleetHasGuns,
    processSkirmishes: processSkirmishes,
    processIncursions: processIncursions,
    grantPirateBounty: grantPirateBounty,
    resolvePirateRaider: resolvePirateRaider,
    isCapitalColony: isCapitalColony,
    removeColony: removeColony,
    bumpIcg: bumpIcg,
    checkDefeat: checkDefeat,
    evacuateColony: evacuateColony,
    processWarState: processWarState,
    applyStationCombatOutcome: applyStationCombatOutcome,
    stationSiegeActive: stationSiegeActive,
    processStationDefense: processStationDefense
  };
})(typeof window !== 'undefined' ? window : this);
