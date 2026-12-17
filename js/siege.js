/* =====================================================================
   ORION EMPIRES — siege.js
   Motore d'assedio unico (colonia e stazione, cap SIEGE_MAX_ROUNDS round):
   round multi-Impulso, saccheggio/conquista/rasa, cattura stazione, veteranità.

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  const WAR = ORION.warfare;   // caricato prima (src/entry.js)
  /* 6g) Assedi in corso: avanza 1 round ogni ROUND_EVERY_I Impulsi. Il
        difensore viene RICOSTRUITO dallo stato vivo (difese + flotte presenti)
        → rinforzi/ritirate fra i round contano (decisione #49). */
  function processBattles(game, events) {
    if (!Array.isArray(game.battles) || !game.battles.length) return;
    const C = root.ORION.combat;
    if (!C) return;
    const still = [];
    for (let bi = 0; bi < game.battles.length; bi++) {
      const battle = game.battles[bi];
      if (battle.status !== 'active') continue;
      /* M16 Fase B (#81): assedio a una STAZIONE — difensore = forza stazione
         + flotte presenti, esito cattura/distruzione. */
      const target = battle.stationId ? stationSiegeTarget(game, battle) : colonySiegeTarget(game, battle);
      if (runSiegeRound(game, battle, target, events) === 'ongoing') still.push(battle);
      continue;
    }
    game.battles = still;
  }

  function grantSiegeVeterancy(game, fleets, events) {
    const C = root.ORION.combat;
    if (!C) return;
    for (let i = 0; i < fleets.length; i++) {
      C.grantVeterancy(game, fleets[i]);
      /* Servizio (decisione utente 2026-06-11): assedio respinto → +1 xp
         all'equipaggio delle flotte che hanno difeso la colonia. */
      if (root.ORION.fleet && root.ORION.fleet.awardCrewXp) {
        root.ORION.fleet.awardCrewXp(game, fleets[i], 1, events, 'combat');
      }
      if (root.ORION.commander && root.ORION.commander.grantFleetXp) {
        root.ORION.commander.grantFleetXp(game, fleets[i], 1, events);
      }
    }
  }

  /* Saccheggio di una colonia (bounded, recovery-friendly #22/#49): ruba una
     frazione dello stock, danneggia una struttura, perde 1 pop. Niente
     distruzione totale in Fase A (la conquista/rasa è Fase B). */
  function applyLoot(game, colony, colonyKey, events) {
    const looted = {};
    ['met', 'en', 'food', 'water'].forEach(function (k) {
      const amt = Math.floor((colony.stock[k] || 0) * CFG.PIRATE_RAID_LOOT_FRAC);
      colony.stock[k] = Math.max(0, (colony.stock[k] || 0) - amt);
      looted[k] = amt;
    });
    // danneggia una struttura (deterministico: la prima per chiave)
    const ids = Object.keys(colony.structures || {});
    if (ids.length) {
      ids.sort();
      const st = colony.structures[ids[0]];
      st.hp = Math.max(5, (st.hp != null ? st.hp : 100) - CFG.PIRATE_RAID_STRUCT_DMG);
    }
    // perdita pop
    if (colony.pop && colony.pop.total > 1) {
      const old = colony.pop.total;
      colony.pop.total -= CFG.PIRATE_RAID_POP_LOSS;
      const ratio = colony.pop.total / old;
      Object.keys(colony.pop.classes).forEach(function (k) {
        colony.pop.classes[k] = (colony.pop.classes[k] || 0) * ratio;
      });
    }
    WAR.warRegisterLoss(game, CFG.WAR_MORALE_PER_LOOT, CFG.WAR_PRESSURE_PER_LOSS);
    events.push({ kind: 'colony-looted', colonyKey: colonyKey, colony: colony, looted: looted, impulso: game.timeImpulsi });
  }

  /* M09 Fase B (decisione #49): esito di una vittoria attaccante. I pirati
     SACCHEGGIANO (non tengono territorio); le civiltà AI CONQUISTANO o
     RADONO secondo l'allineamento (predoni → rasa; altri → conquista).
     Ritorna l'outcome ('looted'|'conquered'|'razed'). */
  function applySiegeWin(game, battle, colony, colonyKey, events) {
    if (battle.attackerKind === 'ai') {
      const civ = ORION.util.civById(game, battle.attackerCiv);
      /* M10 Fase C (decisione #47): l'assedio AI è andato a segno → intel
         "sconfitta subita" nel dossier (perdita dal punto di vista del giocatore). */
      if (root.ORION.ai && root.ORION.ai.recordBattle) {
        root.ORION.ai.recordBattle(game, battle.attackerCiv, 'loss', 'siege-attack', colony.systemId);
      }
      const wasCapital = WAR.isCapitalColony(game, colonyKey);
      const sysId = colony.systemId;
      const raze = civ && civ.trait === 'predoni';
      // morale crollo (catena della spirale C): doppio + extra se capitale
      WAR.warRegisterLoss(game, CFG.WAR_MORALE_PER_LOOT * 2 + (wasCapital ? 0.10 : 0), CFG.WAR_PRESSURE_PER_LOSS * 1.5);
      if (raze) {
        WAR.removeColony(game, colonyKey, events);
        WAR.bumpIcg(game, 3, 'Colonia rasa al suolo');
        events.push({ kind: 'colony-razed', colonyKey: colonyKey, systemId: sysId,
          civName: civ ? civ.name : battle.attacker.name, wasCapital: wasCapital, impulso: game.timeImpulsi });
        return 'razed';
      }
      // conquista: il pianeta conquistato passa alla civiltà (#52: civ.planets canonical)
      if (civ && civ.alive) {
        const bodyKey = (colonyKey && colonyKey.indexOf(':') > 0)
          ? colonyKey.slice(colonyKey.indexOf(':') + 1) : 'b0';
        if (root.ORION.ai && root.ORION.ai.addPlanet) {
          root.ORION.ai.addPlanet(civ, sysId, bodyKey);
        } else {
          civ.systems = civ.systems || [];
          if (civ.systems.indexOf(sysId) < 0) civ.systems.push(sysId);
        }
        civ.power += 15;
      }
      WAR.removeColony(game, colonyKey, events);
      WAR.bumpIcg(game, 4, 'Colonia conquistata');
      events.push({ kind: 'colony-conquered', colonyKey: colonyKey, systemId: sysId,
        civName: civ ? civ.name : battle.attacker.name, wasCapital: wasCapital, impulso: game.timeImpulsi });
      return 'conquered';
    }
    // pirati → saccheggio
    applyLoot(game, colony, colonyKey, events);
    return 'looted';
  }

  /* ------------------------------------------------------------------
     MOTORE D'ASSEDIO UNICO (Revisione 2026, Fase 2 — decisione utente).
     Prima colonia e stazione avevano due copie quasi identiche con due
     divergenze; ora un solo motore + un adattatore per bersaglio.
       - presenza difensori: colonia = flotte AL CORPO assediato; stazione =
         flotte nel sistema (la stazione orbita il sistema). Differenza voluta.
       - limite 12 round: stessa regola per entrambi → vince chi ha più hp
         (prima la stazione cadeva sempre al cap, anche in netto vantaggio).
     Adattatore: { valid, ref, name, color, preRound(), defenders(),
     writeback(def, r), fallen(def), fallenFirst, onAttackerWin(), present }.
     ------------------------------------------------------------------ */
  const SIEGE_MAX_ROUNDS = 12;

  function colonySiegeTarget(game, battle) {
    const C = root.ORION.combat, F = root.ORION.fleet;
    const colonyKey = battle.colonyKey;
    const colony = game.colonies && game.colonies[colonyKey];
    const valid = !!(colony && colony.colonized && colony.systemId === battle.systemId);
    const bodyKey = (function () {
      const parts = String(colonyKey).split(':');
      return parts.length === 2 ? parts[1] : null;
    })();
    const t = {
      valid: valid,
      ref: { colonyKey: colonyKey },
      /* Difensori = difese della colonia + flotte AL CORPO assediato (in porto
         o in orbita a quel corpo). Una flotta che lavora su un altro corpo del
         sistema resta al suo posto: tocca al giocatore richiamarla (#22). */
      defenders: function () {
        t.present = WAR.fleetsPresentAt(game, battle.systemId).filter(function (f) {
          const bk = (F && F.fleetCurrentBodyKey) ? F.fleetCurrentBodyKey(game, f) : null;
          return bk != null && bk === bodyKey;
        });
        const base = C.forceFromDefenses(game, colony, colonyKey, 'B').combatants;
        return { name: colony.name || 'Colonia', color: '#3fcaa0', base: base };
      },
      writeback: function (def, r) {
        return C.applyDefenderWriteback(game, colony, def.combatants, r.destroyedB);
      },
      fallen: function (def) { return def.combatants.length === 0; },
      onAttackerWin: function () { return applySiegeWin(game, battle, colony, colonyKey, events_); }
    };
    let events_ = null;
    t.bindEvents = function (ev) { events_ = ev; };
    return t;
  }

  function stationSiegeTarget(game, battle) {
    const C = root.ORION.combat, ST = root.ORION.station;
    const st = ST && ST.stationById(game, battle.stationId);
    const valid = !!(st && ST.isPlayerStation(st) && st.systemId === battle.systemId);
    let events_ = null;
    const t = {
      valid: valid,
      fallenFirst: true,
      ref: { stationId: battle.stationId },
      preRound: function () { st._underAttack = true; },
      /* Difensori = piattaforma + tutte le flotte nel sistema. */
      defenders: function () {
        t.present = WAR.fleetsPresentAt(game, battle.systemId);
        return { name: st.name, color: '#7fc4ff', base: C.forceFromStation(game, st, 'B').combatants };
      },
      writeback: function (def, r) {
        /* hp della piattaforma (combatant sopravvissuto) + perdite navi. */
        for (let i = 0; i < def.combatants.length; i++) {
          const c = def.combatants[i];
          if (c.src && c.src.type === 'station') st.hp = Math.max(1, Math.round(c.hp));
        }
        const isShip = function (c) { return c.src && c.src.type === 'ship'; };
        return C.applyDefenderWriteback(game, null, def.combatants.filter(isShip), r.destroyedB.filter(isShip));
      },
      /* La PIATTAFORMA caduta = stazione caduta (le flotte presenti restano). */
      fallen: function (def) {
        return !def.combatants.some(function (c) { return c.src && c.src.type === 'station'; });
      },
      onAttackerWin: function () { return applyStationSiegeWin(game, battle, st, events_); },
      bindEvents: function (ev) { events_ = ev; }
    };
    return t;
  }

  /* Un round d'assedio. Ritorna 'ongoing' | 'done'. */
  function runSiegeRound(game, battle, target, events) {
    const C = root.ORION.combat;
    target.bindEvents(events);
    const endEv = function (outcome) {
      return Object.assign({ kind: 'siege-end', battleId: battle.id, outcome: outcome },
        target.ref, { systemId: battle.systemId, impulso: game.timeImpulsi });
    };
    if (!target.valid) {
      /* bersaglio sparito o non più nel sistema → l'assedio decade */
      events.push(endEv('lifted'));
      return 'done';
    }
    if ((game.timeImpulsi || 0) < battle.nextRoundAt) return 'ongoing';
    battle.round++;
    battle.nextRoundAt = (game.timeImpulsi || 0) + C.CFG.ROUND_EVERY_I;
    if (target.preRound) target.preRound();

    const atk = {
      side: 'A', name: battle.attacker.name, color: battle.attacker.color,
      immobile: false, formation: battle.attacker.formation || 'balanced',
      combatants: battle.attacker.combatants
    };
    const d = target.defenders();
    const present = target.present || [];
    const defShips = [];
    for (let i = 0; i < present.length; i++) {
      const ff = C.forceFromFleet(game, present[i], 'B');
      for (let j = 0; j < ff.combatants.length; j++) defShips.push(ff.combatants[j]);
    }
    const def = {
      side: 'B', name: d.name, color: d.color,
      immobile: defShips.length === 0,   // con flotte presenti la difesa può ritirarle
      formation: 'defensive',
      combatants: d.base.concat(defShips)
    };

    /* niente difensori → vittoria attaccante diretta */
    if (def.combatants.length === 0) {
      events.push(endEv(target.onAttackerWin()));
      return 'done';
    }

    const rng = ORION.rng.makeRng((game.seed || '') + ':battle:' + battle.id + ':' + battle.round);
    const startAtkHp = C.totalHp(atk);
    const r = C.resolveRound(rng, atk, def);
    const wb = target.writeback(def, r);
    if (wb.shipsLost > 0) WAR.warRegisterLoss(game, wb.shipsLost * CFG.WAR_MORALE_PER_SHIP, wb.shipsLost * CFG.WAR_PRESSURE_PER_LOSS);
    /* l'hp residuo dell'attaccante è già persistito (stesso array di oggetti) */

    battle.log.push({ round: battle.round, lostDef: r.destroyedB.length, lostAtk: r.destroyedA.length,
      atkHp: Math.round(C.totalHp(atk)), defHp: Math.round(C.totalHp(def)) });
    events.push(Object.assign({ kind: 'siege-round', battleId: battle.id, round: battle.round },
      target.ref, {
        systemId: battle.systemId,
        atk: C.totalHp(atk), def: C.totalHp(def),
        lostDef: r.destroyedB.length, lostAtk: r.destroyedA.length,
        crewLost: wb.crewLost, colonistsLost: wb.colonistsLost,
        impulso: game.timeImpulsi
      }));

    const repel = function () {
      WAR.warRegisterWin(game);
      if (battle.attackerKind === 'ai' && root.ORION.ai && root.ORION.ai.recordBattle) {
        root.ORION.ai.recordBattle(game, battle.attackerCiv, 'win', 'siege-defense', battle.systemId);
      }
      events.push(endEv('repelled'));
      grantSiegeVeterancy(game, present, events);
      return 'done';
    };

    /* Se nello stesso round cadono entrambi: la colonia considera prima la
       ritirata/annientamento dell'attaccante, la stazione prima la caduta
       della piattaforma (comportamento storico conservato). */
    const atkOut = atk.combatants.length === 0 || C.checkRetreat(atk, startAtkHp);
    if (target.fallenFirst && target.fallen(def)) { events.push(endEv(target.onAttackerWin())); return 'done'; }
    if (atkOut) return repel();
    if (target.fallen(def)) { events.push(endEv(target.onAttackerWin())); return 'done'; }
    if (battle.round >= SIEGE_MAX_ROUNDS) {
      if (C.totalHp(def) >= C.totalHp(atk)) return repel();
      events.push(endEv(target.onAttackerWin()));
      return 'done';
    }
    return 'ongoing';
  }

  /* Esito di un assedio-stazione vinto dall'attaccante: AI → CATTURA
     (la stazione passa alla civiltà, riconquistabile), pirata → DISTRUZIONE.
     Recovery-friendly: catturata si riconquista, distrutta si ricostruisce. */
  function applyStationSiegeWin(game, battle, st, events) {
    const ST = root.ORION.station;
    WAR.warRegisterLoss(game, CFG.WAR_MORALE_PER_LOOT, CFG.WAR_PRESSURE_PER_LOSS);
    if (battle.attackerKind === 'ai') {
      const civ = ORION.util.civById(game, battle.attackerCiv);
      if (root.ORION.ai && root.ORION.ai.recordBattle) {
        root.ORION.ai.recordBattle(game, battle.attackerCiv, 'loss', 'siege-attack', battle.systemId);
      }
      if (civ && civ.alive) {
        ST.captureStation(st, civ.id);
        WAR.bumpIcg(game, 2, 'Stazione catturata');
        events.push({ kind: 'station-captured', stationId: st.id, name: st.name,
          systemId: battle.systemId, civName: civ.name, civColor: civ.color, impulso: game.timeImpulsi });
        return 'captured';
      }
    }
    // pirati (o civ sparita) → distruzione
    game.stations = ST.listOf(game).filter(function (s) { return s !== st; });
    events.push({ kind: 'station-destroyed', stationId: st.id, name: st.name,
      systemId: battle.systemId, impulso: game.timeImpulsi });
    return 'looted';
  }

  function colonyUnderSiege(game, colonyKey) {
    const bs = game.battles || [];
    for (let i = 0; i < bs.length; i++) {
      if (bs[i].status === 'active' && bs[i].colonyKey === colonyKey) return true;
    }
    return false;
  }

  ORION.siege = {
    processBattles: processBattles,
    grantSiegeVeterancy: grantSiegeVeterancy,
    applyLoot: applyLoot,
    applySiegeWin: applySiegeWin,
    SIEGE_MAX_ROUNDS: SIEGE_MAX_ROUNDS,
    colonySiegeTarget: colonySiegeTarget,
    stationSiegeTarget: stationSiegeTarget,
    runSiegeRound: runSiegeRound,
    applyStationSiegeWin: applyStationSiegeWin,
    colonyUnderSiege: colonyUnderSiege
  };
})(typeof window !== 'undefined' ? window : this);
