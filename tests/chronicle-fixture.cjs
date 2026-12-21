/* Orion Empires — banco di prova della cronaca a dati (passo D2c).
   Costruisce, in modo deterministico, gli stessi eventi per la cattura del
   testo "prima" (codice che componeva l'HTML in main.js) e per il confronto
   "dopo" (testo generato dai dati in js/chronicle-text.js):
   - synth: ogni kind gestito × 4 varianti di campi (campi pieni, civiltà
     avvistata, civiltà ignota, evento quasi vuoto);
   - live: eventi reali di partite headless avanzate 1 Ι alla volta.
   La baseline tests/golden/chronicle-text.json è stata catturata dal codice
   di main@6bb1f7d (prima di D2c): non si rigenera dopo il cambio, perché il
   suo scopo è provare che il testo è rimasto identico. */
'use strict';
const crypto = require('crypto');
const { load } = require('./harness.cjs');

const SEED = 'chron-d2c';
const WARM = 1500;
const LIVE_SEEDS = ['golden-alpha', 'golden-beta', 'golden-gamma'];
const LIVE_TICKS = 3000;

const KINDS = ('agreement-ended agreement-resumed agreement-suspended aifleet-aggression aifleet-approach aifleet-crossed aifleet-destroyed aifleet-detected aifleet-hostile-encounter aifleet-skirmish anomaly-depleted anomaly-relic-found battle-skirmish build-done capital-built capital-declared capital-decommissioned capital-transition-end civ-battle civ-contact civ-emerged civ-expand civ-fallen civ-intel-upgraded civ-spotted civ-war cohesion-attack-backlash colony-conquered colony-done colony-figure-emerged colony-figure-ranked colony-looted colony-razed commander-promoted commander-ranked council-acted council-advice council-constituted council-proposal council-succession crew-formed crisis-lapsed crisis-raised demolish-done diplo-alliance diplo-alliance-broken diplo-betrayal-defused diplo-betrayal-warning diplo-betrayed diplo-counter diplo-distress diplo-distress-aided diplo-distress-ignored diplo-distress-rejected diplo-offer diplo-offer-expired diplo-offer-rejected diplo-passage diplo-passage-broken diplo-peace diplo-rejected diplo-truce-expired diplo-ultimatum diplo-ultimatum-expired diplo-ultimatum-paid diplo-ultimatum-refused diplo-vassal diplo-vassal-broken diplo-vassal-rebel diplo-vassal-released diplo-vassal-tribute diplo-war dispatch-done dispatch-expired dispatch-failed dispatch-offered dispatch-void downgrade-done empire-fallen espionage-result expedition-arrived expedition-discovery expedition-dock-overflow expedition-incident expedition-return expedition-ship-lost federation-broken federation-formed figure-lost figure-retired figure-retired-honored fleet-arrived fleet-colonize-failed fleet-colonize-foundation fleet-colonize-orbit fleet-discovery fleet-intercepted fleet-launched fleet-leg-hop fleet-resupplied fleet-route-complete fleet-supply-critical fleet-supply-low fleet-waypoint-reached follow-lost fsp-ambient fsp-claimed fsp-contact fsp-lost fsp-revealed fsp-scanned garrison-compromised garrison-declared garrison-lapsed garrison-released garrison-restored garrison-threat-detected gov-asset-started gov-build-started gov-expand-started gov-pop-near-cap gov-queue-empty gov-slots-idle gov-supply-falling gov-veterans-idle incursion-inbound luminary-emerged mekhari-contract-done mercantile-built mercantile-promoted pirate-cleared pirate-nest-recon pirate-raid pirate-raid-won pop-crowd pop-crowd-recover pop-loss raider-fizzle raider-hit raider-inbound research-complete scan-done scarcity scarcity-recover settle-done settle-stage ship-built siege-begin siege-end siege-round station-attacked station-built station-captured station-destroyed station-isolated station-resupplied station-retaken station-ship-built station-upgraded system-cohesion-broken system-cohesion-formed tech-captured tech-reaction trade-mercantile-lost trade-raid trade-route-closed trade-route-interrupted trade-route-resumed victory waste waste-deal-closed waste-recover rep-threshold icg-threshold').split(' ');

function setup() {
  const ctx = load({ main: true });
  const O = ctx.ORION;
  const game = O.newgame.create(SEED, {});
  O.game = game;
  for (let i = 0; i < WARM; i++) O.time.advance(game, 1);
  /* Ranghi di conoscenza fissi: la misteriosità (#34) dipende da questi. */
  game.civs[0].knowledge = 'contacted';
  game.civs[1].knowledge = 'spotted';
  game.civs[2].knowledge = 'unknown';
  return { ctx, O, game };
}

/* Varianti: 0 = campi pieni/esiti positivi, 1 = civiltà avvistata ed esiti
   negativi, 2 = civiltà ignota e rami alternativi, 3 = evento quasi vuoto. */
function synthEvents(O, game) {
  const g = game.galaxy;
  const homeKey = game.homePlanetKey;
  const hp = homeKey.split(':');
  const homeSys = Number(hp[0]);
  const sys = O.system.generate(g, homeSys);
  const planet = O.planet.generate(g, sys, hp[1]);
  const colony = game.colonies[homeKey];
  const otherSys = (homeSys + 3) % g.systems.length;
  const civs = game.civs;
  const out = [];
  const V = [
    { civ: civs[0], won: true, outcome: 'captured', op: 'infiltrate', reason: 'noroute', sev: 'crit', attackerKind: 'ai',
      enemyKind: 'ai', captureKind: 'raid', alignment: 'male', scope: 'colony', inc: 'delay', stage: 'landing', track: 'conquista',
      to: 'partial', from: 'fragmentary', res: 'food', effect: 'iperguida', topic: 'incursion-inbound', act: 'diplo' },
    { civ: civs[1], won: false, outcome: 'looted', op: 'sabotage', reason: 'presence', sev: 'low', attackerKind: 'pirate',
      enemyKind: 'pirate', captureKind: 'skirmish', alignment: 'buono', scope: 'fleet', inc: 'wear', stage: 'founding', track: 'scienza',
      to: 'complete', from: 'partial', res: 'met', effect: null, topic: 'scarcity-crit', act: 'trade-route' },
    { civ: civs[2], won: false, outcome: 'repelled', op: 'steal', reason: 'interrupted-route', sev: 'critico', attackerKind: 'ai',
      enemyKind: 'ai', captureKind: 'raid', alignment: 'male', scope: 'colony', inc: 'critical', stage: 'civic', track: 'xx',
      to: 'deep', from: null, res: 'water', effect: 'scudi', topic: 'research-idle', act: 'research' },
    null
  ];
  for (const kind of KINDS) {
    for (let v = 0; v < V.length; v++) {
      const p = V[v];
      let ev;
      if (!p) {
        ev = { kind: kind, impulso: game.timeImpulsi };
      } else {
        const cn = p.civ.name;
        ev = {
          kind: kind, impulso: game.timeImpulsi - v * 7,
          planet: planet, colony: colony, systemId: v === 2 ? otherSys : homeSys, sysId: homeSys,
          targetSysId: homeSys, colonyKey: homeKey, targetColonyKey: v === 1 ? homeKey : null,
          stationId: v === 1 ? 'st-none' : null, targetStationId: v === 1 ? 'st-none' : null,
          civName: cn, civId: p.civ.id, winner: cn, loser: civs[(v + 1) % 3].name, conqueror: civs[(v + 2) % 3].name,
          attacker: cn, defender: civs[3].name, regionLabel: 'Braccio <Orientale> & co',
          fleetName: 'Flotta <Alfa> ' + v, targetFleetName: 'Scorta "B"', name: 'Nome & ' + v, title: 'Titolo <' + v + '>',
          reason: p.reason, outcome: p.outcome, op: p.op, ok: v !== 2, won: p.won, playerWon: p.won, shipLost: !p.won,
          sev: p.sev, attackerKind: p.attackerKind, enemyKind: p.enemyKind, captureKind: p.captureKind,
          alignment: p.alignment, scope: p.scope, stage: p.stage, track: p.track, to: p.to, from: p.from, res: p.res,
          effect: p.effect, techId: v === 1 ? 'nonexistent-tech' : 'iperguida', structId: 'mine', structName: 'Miniera',
          shipKind: v === 2 ? 'ammiraglia' : 'explorer', tier: 1, level: 3, toLevel: 2, fromLevel: 3, refundRate: 0.5,
          seedLevels: v + 1, crowd: 1.15, penalty: 0.85, ratio: 92, free: 2, count: v + 1, bound: 3, docks: 2,
          vocation: 'industria', rank: 'Capitano', role: v === 2 ? 'scienza' : 'difesa', topic: p.topic, ref: homeKey,
          toName: 'Nuovo <Nome>', fromFigure: 'Vecchio', roleLabel: v === 1 ? '' : 'Ammiraglio', traitLabel: 'Audace',
          missionLabel: 'esplorazione', compKnown: v === 0, nearColony: v !== 1, shipsHit: v, dispoPen: 5, repPen: 2,
          lost: v, lostA: 2, lostB: 3, rounds: 4, round: 2, def: 12.6, atk: 9.2, crewLost: v, colonistsLost: v, popLost: v,
          eta: 5, viveri: 3.4, wear: 12.7, resource: 'en', graceI: v ? 40 : 0, wasCapital: v === 0, hard: v === 0,
          courtship: v === 0, sourceName: 'Fonte <x>', choiceLabel: 'Attendere', boss: v === 0, sysName: 'Sis <A>',
          className: 'Classe Ω', text: 'Testo <libero>', faction: v ? 'una <fazione>' : null, fedName: 'Federazione Æ',
          attackedName: 'Vittima', fromCivName: cn, wpIdx: 1, wpTotal: v === 0 ? 3 : 1, wasCapitalX: false,
          systemName: 'Sistema <S>', direction: v ? 'down' : 'up', fromBand: 'Neutrale', toBand: 'Rispettata', value: 12,
          owners: [{ name: 'A<1>' }, { name: 'B' }], memberNames: ['M1', 'M<2>'], allies: v === 0 ? ['Al<1>', 'Al2'] : [],
          payload: { met: 10 + v, en: 5 }, reward: v === 2 ? {} : { met: 7, en: 3.6, food: 1 }, loot: v === 1 ? null : 42,
          looted: { met: 3, en: 0, food: 2, water: v }, reveal: v === 0 ? { betrayalRisk: true, betrayal: { level: 'imminent' } } : { betrayalRisk: v === 1 },
          incident: { kind: p.inc, amount: 3 }, expedition: { targetSystemId: otherSys },
          commander: { id: 'cmd-x', name: 'Kael <V>', rank: 'Comandante', raceLabel: v ? '' : 'Umani', traitLabel: 'Freddo', role: 'tattico' },
          figure: { id: 'fig-x', name: 'Ilya & Co', role: 'governatore', roleLabel: 'Governatore', traitLabel: 'Pragmatica' },
          action: p.act === 'diplo' ? { type: 'diplo', civName: cn } :
                  p.act === 'trade-route' ? { type: 'trade-route', resource: 'food', src: homeKey, dst: otherSys + ':b1' } :
                  { type: 'research', techName: 'Scudi <II>' },
          report: v === 0 ? { rolledBackSystem: 4, alignmentImpact: 'light', bodyRazed: true, bodyLost: hp[1], rounds: [1, 2, 3] }
                  : v === 1 ? { rolledBackSystem: 2, alignmentImpact: 'dark', bodyRazed: true, bodyLost: null } : null
        };
      }
      out.push({ v: v, ev: ev });
    }
  }
  return out;
}

function sha(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16); }

/* Eventi reali: callback(ev, game) per ogni evento di ogni Impulso. */
function runLive(seed, ticks, onTick) {
  const ctx = load({ main: true });
  const O = ctx.ORION;
  const game = O.newgame.create(seed, {});
  O.game = game;
  for (let i = 0; i < ticks; i++) {
    const res = O.time.advance(game, 1);
    onTick(res.events || [], { ctx, O, game });
  }
  return { ctx, O, game };
}

module.exports = { setup, synthEvents, runLive, sha, KINDS, LIVE_SEEDS, LIVE_TICKS };
