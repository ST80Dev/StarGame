/* Test mirati della simulazione (headless, contesto vm isolato per test). */
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { load } = require('./harness.cjs');

function fresh(seed) {
  const ctx = load();
  const O = ctx.ORION;
  const game = O.newgame.create(seed || 'sim-test', {});
  return { O, game };
}

/* Round-trip save: serialize → JSON → create(payload). */
function reload(O, game) {
  const payload = JSON.parse(JSON.stringify(O.save.serialize(game)));
  const back = O.newgame.create(payload.seed, { payload });
  /* create() imposta ORION.game: ripristina l'originale, che alcuni moduli
     leggono ancora dal global (debito noto). */
  O.game = game;
  return back;
}

describe('save round-trip', () => {
  it('B1: i presidi sopravvivono al salvataggio', () => {
    const { O, game } = fresh();
    game.garrisons = { 7: { sysId: 7, fleetId: 'f-1', status: 'active', compromisedSince: null, sinceI: 0 } };
    const back = reload(O, game);
    expect(back.garrisons).toEqual(game.garrisons);
  });

  it('B2: lo stato zombie occupations non è più nel save', () => {
    const { O, game } = fresh();
    expect(O.save.serialize(game)).not.toHaveProperty('occupations');
  });

  /* Salvare e ricaricare non deve cambiare lo stato: se qualcosa viene
     "normalizzato" solo al load, la partita si comporta in modo diverso
     prima e dopo un reload. */
  for (const seed of ['rt-alpha', 'rt-beta', 'rt-gamma']) {
    it('il round-trip preserva lo stato serializzato · ' + seed, () => {
      const { O, game } = fresh(seed);
      for (const t of [50, 500, 2000]) {
        O.time.advance(game, t - game.timeImpulsi);
        const a = O.save.serialize(game);
        const b = O.save.serialize(reload(O, game));
        const diff = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
        expect(diff, 'Impulso ' + t).toEqual([]);
      }
    });
  }
});

describe('viaggi', () => {
  it("B3: l'Iperguida del giocatore non accelera le flotte IA", () => {
    const { O, game } = fresh('b3-seed');
    const g = game.galaxy;
    const [a, b] = [0, g.systems[0].links ? g.systems[0].links[0] : 1];
    const aiBefore = O.aifleet.legEta(game, a, b, 1);
    const playerBefore = O.fleet.tempoLeg(g, a, b, 1);
    game.research.unlocked.push('iperguida');
    expect(O.research.hyperMul(game)).toBeLessThan(1);
    expect(O.fleet.tempoLeg(g, a, b, 1)).toBeLessThan(playerBefore);   // il giocatore accelera
    expect(O.aifleet.legEta(game, a, b, 1)).toBe(aiBefore);            // l'IA no
  });
});

describe('pagatori', () => {
  it('B5: la ricerca addebita la capitale del gruppo natale', () => {
    const { O, game } = fresh('b5-seed');
    const cap = O.capital.getOf(game, game.galaxy.homeGroupId);
    expect(O.research.payerColonyKey(game)).toBe(cap);
    /* Se la capitale non coincide con la home, vince la capitale. */
    const fake = '999:b1';
    game.colonies[fake] = Object.assign({}, game.colonies[game.homePlanetKey]);
    game.capitals[game.galaxy.homeGroupId] = fake;
    expect(O.capital.getOf(game, game.galaxy.homeGroupId)).toBe(fake);
    expect(O.research.payerColonyKey(game)).toBe(fake);
  });
});

describe('schema save (Revisione 2026)', () => {
  it('rifiuta i save pre-reset con un messaggio chiaro', () => {
    const { O } = fresh();
    const old = { schema: 32, seed: 'x', colonies: {} };
    expect(O.save.isCompatible(old)).toBe(false);
    expect(O.save.incompatibilityReason(old)).toMatch(/Revisione 2026/);
    expect(O.save.parseImport(JSON.stringify(old)).ok).toBe(false);
  });

  it('serialize contiene esattamente i campi dichiarati in STATE_FIELDS', () => {
    const { O, game } = fresh();
    const keys = Object.keys(O.save.serialize(game)).sort();
    const want = ['schema', 'seed', 'discovery', ...O.save.STATE_FIELDS.map(f => f[0])].sort();
    expect(keys).toEqual(want);
  });
});

describe('comandi (livello comandi, Revisione 2026)', () => {
  function withColonialFleet(seed) {
    const { O, game } = fresh(seed);
    O.time.advance(game, 80);
    const key = game.homePlanetKey, home = game.colonies[key];
    Object.assign(home.stock, { met: 5000, en: 5000, food: 5000, water: 5000 });
    home.ships.coloniale = 1;
    const fleet = O.fleet.createFleet(game, key, null).fleet;
    expect(O.fleet.assignShips(game, fleet, key, 'coloniale', 1).ok).toBe(true);
    for (let i = 0; i < 4; i++) home.crews.explorer.push({ id: O.idSeq.nextCrewId(game), xp: 1 });
    expect(O.fleet.assignCrew(game, fleet, key, 4).ok).toBe(true);
    /* Bersaglio: un altro corpo del sistema natale. */
    const sys = O.system.generate(game.galaxy, game.galaxy.homeId);
    const body = sys.bodies.find(b => game.galaxy.homeId + ':' + b.key !== key && b.type !== 'cintura' && b.type !== 'gassoso');
    const planet = O.planet.generate(game.galaxy, sys, body.key);
    game.colonies[planet.systemId + ':' + planet.bodyKey] = O.planet.createColony(planet);
    return { O, game, home, fleet, planet };
  }

  it('colonize: paga il costo, imposta l\'ordine e ribattezza la flotta', () => {
    const { O, game, home, fleet, planet } = withColonialFleet('cmd-col');
    const before = Object.assign({}, home.stock);
    const cost = O.commands.colonizeCost(game, planet, fleet, 0).totalCost;
    const r = O.commands.colonize(game, planet, fleet, 0);
    expect(r.ok).toBe(true);
    expect(fleet.orders.type).toBe('colonize');
    expect(fleet.name).toMatch(/^Pioniere \d+$/);
    for (const k of ['met', 'en', 'food', 'water']) expect(home.stock[k]).toBe(before[k] - cost[k]);
    /* La colonia nasce davvero avanzando il tempo. */
    O.time.advance(game, 200);
    expect(game.colonies[planet.systemId + ':' + planet.bodyKey].colonized).toBe(true);
  });

  it('colonize: risorse insufficienti → nessun effetto', () => {
    const { O, game, home, fleet, planet } = withColonialFleet('cmd-col2');
    Object.assign(home.stock, { met: 0, en: 0, food: 0, water: 0 });
    const r = O.commands.colonize(game, planet, fleet, 0);
    expect(r).toEqual({ ok: false, reason: 'Risorse insufficienti' });
    expect(fleet.orders == null || fleet.orders.type !== 'colonize').toBe(true);
  });

  it('payTribute: revoca l\'assedio, scala le risorse, tregua con la civiltà AI', () => {
    const { O, game } = fresh('cmd-trib');
    O.time.advance(game, 80);
    const key = game.homePlanetKey, home = game.colonies[key];
    Object.assign(home.stock, { met: 1000, en: 1000 });
    const civ = game.civs.find(c => c.alive);
    game.battles.push({ id: 'b1', attackerKind: 'ai', attackerCiv: civ.id, colonyKey: key, systemId: game.galaxy.homeId,
      attacker: { combatants: [{ hp: 100 }, { hp: 50 }] }, status: 'active', round: 1, nextRoundAt: 999, log: [] });
    const r = O.commands.payTribute(game, 'b1');
    expect(r.ok).toBe(true);
    expect(r.cost).toEqual({ met: 90, en: 45 });
    expect(home.stock.met).toBe(910);
    expect(game.battles.length).toBe(0);
    expect(civ.truceUntil).toBe(game.timeImpulsi + 200);
  });

  /* Passo D2b: ogni comando rifiutato lascia lo stato identico. */
  const snap = (O, game) => JSON.stringify(O.save.serialize(game));

  it('colonize rifiutato: stato invariato', () => {
    const { O, game, home, fleet, planet } = withColonialFleet('cmd-col3');
    Object.assign(home.stock, { met: 0, en: 0, food: 0, water: 0 });
    const before = snap(O, game);
    expect(O.commands.colonize(game, planet, fleet, 0).ok).toBe(false);
    expect(snap(O, game)).toBe(before);
  });

  it('payTribute rifiutato (risorse/assedio assente): stato invariato', () => {
    const { O, game } = fresh('cmd-trib2');
    O.time.advance(game, 80);
    const key = game.homePlanetKey, home = game.colonies[key];
    Object.assign(home.stock, { met: 0, en: 0 });
    game.battles.push({ id: 'b1', attackerKind: 'ai', attackerCiv: game.civs[0].id, colonyKey: key, systemId: game.galaxy.homeId,
      attacker: { combatants: [{ hp: 100 }] }, status: 'active', round: 1, nextRoundAt: 999, log: [] });
    const before = snap(O, game);
    expect(O.commands.payTribute(game, 'b1')).toEqual({ ok: false, reason: 'Risorse insufficienti per il tributo' });
    expect(O.commands.payTribute(game, 'nope')).toEqual({ ok: false, reason: 'gone' });
    expect(snap(O, game)).toBe(before);
  });

  function withHangar(seed) {
    const { O, game } = fresh(seed);
    O.time.advance(game, 80);
    const key = game.homePlanetKey, home = game.colonies[key];
    home.ships.coloniale = 1;
    for (let i = 0; i < 4; i++) home.crews.explorer.push({ id: O.idSeq.nextCrewId(game), xp: 1 });
    return { O, game, key, home };
  }

  it('assembleColonialFleet: 1 Pioniere + 4 equipaggi in una flotta nuova', () => {
    const { O, game, key, home } = withHangar('cmd-asm');
    const nFleets = game.fleets.length, crewBefore = home.crews.explorer.length;
    const r = O.commands.assembleColonialFleet(game, key);
    expect(r.ok).toBe(true);
    expect(game.fleets.length).toBe(nFleets + 1);
    expect(O.fleet.fleetHasColonial(r.fleet)).toBe(true);
    expect(r.fleet.crew.length).toBe(4);
    expect(home.ships.coloniale).toBe(0);
    expect(home.crews.explorer.length).toBe(crewBefore - 4);
  });

  it('assembleColonialFleet rifiutato: niente Pioniere / equipaggio / colonia → stato invariato', () => {
    const { O, game, key, home } = withHangar('cmd-asm2');
    let before = snap(O, game);
    expect(O.commands.assembleColonialFleet(game, 'x:y')).toEqual({ ok: false, reason: 'Colonia origine non valida' });
    expect(snap(O, game)).toBe(before);
    home.crews.explorer.length = 3;
    before = snap(O, game);
    expect(O.commands.assembleColonialFleet(game, key)).toEqual({ ok: false, reason: 'Equipaggio insufficiente in accademia' });
    expect(snap(O, game)).toBe(before);
    home.ships.coloniale = 0;
    before = snap(O, game);
    expect(O.commands.assembleColonialFleet(game, key)).toEqual({ ok: false, reason: 'Pioniere non più disponibile in hangar' });
    expect(snap(O, game)).toBe(before);
  });

  it('renameFleet: rifila spazi, tronca a 40; vuoto → rifiutato, stato invariato', () => {
    const { O, game, fleet } = withColonialFleet('cmd-ren');
    const r = O.commands.renameFleet(game, fleet, '  Ala Nord  ');
    expect(r).toEqual({ ok: true, name: 'Ala Nord' });
    expect(fleet.name).toBe('Ala Nord');
    expect(O.commands.renameFleet(game, fleet, 'x'.repeat(60)).name.length).toBe(40);
    const before = snap(O, game);
    expect(O.commands.renameFleet(game, fleet, '   ')).toEqual({ ok: false, reason: 'Nome vuoto' });
    expect(O.commands.renameFleet(game, null, 'A')).toEqual({ ok: false, reason: 'Flotta non trovata' });
    expect(snap(O, game)).toBe(before);
  });

  it('nessun handler di main.js assegna fleet.name o ricalcola canPay/costo di colonizzazione a mano', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/fleet\.name\s*=[^=]/);
    expect(src).not.toMatch(/stockHome\.\w+\s*>=/);
    /* Le anteprime "Colonizza" usano la regola del comando, non un moltiplicatore proprio. */
    expect(src).not.toMatch(/costMul\s*=\s*\(homeColonized/);
    expect((src.match(/ORION\.commands\.colonizeCost\(g, planet, null\)/g) || []).length).toBe(4);
  });
});

describe('viaggi: durata unica e rischio (Revisione 2026, A+B)', () => {
  function farTarget(O, game, hops) {
    const g = game.galaxy;
    for (let t = 0; t < g.systems.length; t++) {
      const p = O.galaxy.bfsPath(g, g.homeId, t);
      if (p && p.length - 1 === hops) return { t, p };
    }
    throw new Error('nessun bersaglio a ' + hops + ' hop');
  }

  it("l'ingegnere (Navigatore) accorcia la stima E il rischio d'incidente", () => {
    const { O, game } = fresh('trav-nav');
    const { t, p } = farTarget(O, game, 2);
    const base = { ships: [{ kind: 'explorer' }], crew: [{ xp: 0 }], route: p, orders: { toSysId: t }, location: { systemId: game.galaxy.homeId } };
    const nav = Object.assign({}, base, { officers: [{ id: 'o1', role: 'ingegnere', xp: 0 }] });
    expect(O.fleet.routeImpulsi(game.galaxy, nav, p)).toBeLessThan(O.fleet.routeImpulsi(game.galaxy, base, p));
  });

  it('la stima coincide con la durata reale assegnata al viaggio', () => {
    const { O, game } = fresh('trav-real');
    O.time.advance(game, 70);
    const key = game.homePlanetKey, home = game.colonies[key];
    const { t, p } = farTarget(O, game, 1);
    home.ships.explorer = (home.ships.explorer || 0) + 1;
    const fleet = O.fleet.createFleet(game, key, null).fleet;
    O.fleet.assignShips(game, fleet, key, 'explorer', 1);
    O.fleet.assignCrew(game, fleet, key, 1);
    const est = O.fleet.routeImpulsi(game.galaxy, fleet, p);
    expect(O.fleet.setOrder(game, fleet, { type: 'move', toSysId: t }).ok).toBe(true);
    O.time.advance(game, 1);
    expect(fleet.legTotal).toBe(est);
  });

  it('gli esiti stimati sommano alla probabilità di incidente', () => {
    const { O, game } = fresh('trav-out');
    for (const hops of [1, 3, 5]) {
      const { t } = farTarget(O, game, hops);
      const r = O.fleet.estimateTravelOutcome(game, game.galaxy.homeId, t, { crewXp: 0 });
      expect(r.delay + r.wear + r.shipLoss + r.bonus).toBeCloseTo(r.chance, 10);
      expect(r.shipLoss).toBeLessThanOrEqual(r.chance * 0.15 + 1e-12);
    }
  });
});

describe('reputazione e ICG: unico punto di scrittura (Revisione 2026)', () => {
  it('una deriva senza motivo non va nello storico ma fa scattare la soglia', () => {
    const { O, game } = fresh('rep-drift');
    game.reputation = 71; O.reputation.ensure(game);
    const hist = game.repHistory.length;
    O.reputation.change(game, 'rep', -2);                 // 71 → 69: attraversa 70
    expect(game.repHistory.length).toBe(hist);
    expect(game.chronicle.some(e => e && e.kind === 'rep-threshold')).toBe(true);
  });

  it('una variazione con motivo va nello storico', () => {
    const { O, game } = fresh('rep-label');
    O.diplomacy.adjustReputation(game, -4, 'mekhari', 'Servizio Mekhari');
    expect(game.repHistory[0]).toMatchObject({ kind: 'rep', source: 'mekhari', label: 'Servizio Mekhari' });
  });

  it('la soglia superata da una deriva non si perde con un ricaricamento', () => {
    const { O, game } = fresh('rep-reload');
    game.icg = 59; O.reputation.ensure(game);
    O.reputation.change(game, 'icg', 2);                  // 59 → 61: attraversa 60
    const payload = JSON.parse(JSON.stringify(O.save.serialize(game)));
    expect(payload.chronicle.some(e => e && e.kind === 'icg-threshold')).toBe(true);
  });
});

describe('forza militare IA: stima = battaglia (docs/AI_FORZA_MILITARE.md, opzione A)', () => {
  it('la stima "se attacchi" coincide con la forza schierata in battaglia', () => {
    const { O, game } = fresh('ai-force');
    O.time.advance(game, 600);
    let checked = 0;
    for (const c of game.civs) {
      if (!c.alive || !c.planets || !c.planets.length) continue;
      const pk = c.planets[0];
      const sid = Number(pk.split(':')[0]);
      const est = O.ai.aiCombatPowerAt(game, c, 'colony', pk);
      const force = O.combat.forceFromMaterialized(O.ai.materialize(game, c, sid), 'B');
      const p = force.combatants.reduce((x, k) => x + k.hp + k.fp * 8, 0);
      expect(est.total).toBe(p);
      expect(est.total).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });
});

describe('vista pianeta (Fase 4)', () => {
  it('i parametri della sfera (CPU e shader) sono deterministici dal seed e non toccano lo stato', () => {
    const { O, game } = fresh('planet-gpu');
    const before = JSON.stringify(O.save.serialize(game));
    const light = [0.6, -0.4, 0.69];
    const luna = { type: 'luna', seed: 'pv:luna', name: 'L', tilt: 0.4 };
    const a = O.planetTex.sphereParams({ seed: 'pv:luna:planet' }, luna, light, {});
    const b = load().ORION.planetTex.sphereParams({ seed: 'pv:luna:planet' }, luna, light, {});
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.craters.length).toBeGreaterThanOrEqual(8);
    expect(a.craters.length).toBeLessThanOrEqual(16);   // lo shader ne accetta al massimo 16
    /* A2: crateri come versori sul guscio + soglia precalcolata; rumore per tipo (8 valori per campo) */
    for (const c of a.craters) {
      expect(Math.abs(Math.hypot(c.x, c.y, c.z) - 1)).toBeLessThan(1e-9);
      expect(c.cosOuter).toBeCloseTo(Math.cos(c.r * c.rim), 12);
    }
    expect(a.noiseA.length).toBe(8);
    expect(a.noiseB.length).toBe(8);
    const gas = O.planetTex.sphereParams({ seed: 'pv:g' }, { type: 'gassoso', seed: 'pv:g', variant: 2 }, light, {});
    expect(gas.gasBase).toEqual([0x8f, 0xae, 0x9a]);
    expect(gas.clouds).toBe(false);
    expect(JSON.stringify(O.save.serialize(game))).toBe(before);
  });
});

describe('pagamenti: API unica ORION.stock (passo D1)', () => {
  const col = (s) => ({ stock: Object.assign({}, s) });
  it('canPay: costo assente → true, colonia assente → false, confronto per voce', () => {
    const { O } = fresh();
    const S = O.stock;
    expect(S.canPay(null, null)).toBe(true);
    expect(S.canPay(null, { met: 1 })).toBe(false);
    expect(S.canPay(col({ met: 5 }), { met: 5 })).toBe(true);
    expect(S.canPay(col({ met: 5 }), { met: 5, en: 1 })).toBe(false);
  });
  it('pay: senza clamp lo stock può andare sotto zero, con clamp si ferma a 0', () => {
    const { O } = fresh();
    const a = col({ met: 3, en: 10 });
    O.stock.pay(a, { met: 5, en: 4 });
    expect(a.stock).toEqual({ met: -2, en: 6 });
    const b = col({ met: 3 });
    O.stock.pay(b, { met: 5, food: 1 }, { clamp: true });
    expect(b.stock).toEqual({ met: 0, food: 0 });
  });
  it('refund: importo esatto senza rate, floor(costo × rate) con rate', () => {
    const { O } = fresh();
    const a = col({ met: 1 });
    O.stock.refund(a, { met: 7, en: 3 });
    expect(a.stock).toEqual({ met: 8, en: 3 });
    O.stock.refund(a, { met: 7, en: 3 }, 0.5);
    expect(a.stock).toEqual({ met: 11, en: 4 });
    O.stock.refund(null, { met: 7 });          // colonia sparita: nessun effetto, nessun errore
  });
  it('equivalenza con le vecchie varianti (planet/station/commands) su input misti', () => {
    const { O } = fresh();
    const oldPay = (c, cost) => Object.keys(cost).forEach(k => { c.stock[k] = (c.stock[k] || 0) - cost[k]; });
    const oldPayClamp = (c, cost) => { for (const k in cost) c.stock[k] = Math.max(0, (c.stock[k] || 0) - cost[k]); };
    const oldRefund = (c, cost, r) => Object.keys(cost).forEach(k => { c.stock[k] = (c.stock[k] || 0) + Math.floor(cost[k] * r); });
    for (let i = 0; i < 200; i++) {
      const st = { met: (i * 7) % 23, en: (i * 5) % 17, food: (i * 3) % 11 };
      const cost = { met: (i * 11) % 19, en: (i * 13) % 7, water: i % 4 };
      const a = col(st), b = col(st);
      oldPay(a, cost); O.stock.pay(b, cost); expect(b.stock).toEqual(a.stock);
      const c = col(st), d = col(st);
      oldPayClamp(c, cost); O.stock.pay(d, cost, { clamp: true }); expect(d.stock).toEqual(c.stock);
      const e = col(st), f = col(st), r = [0.5, 0.7, 0.8][i % 3];
      oldRefund(e, cost, r); O.stock.refund(f, cost, r); expect(f.stock).toEqual(e.stock);
    }
  });
  it('payerKey: capitale, poi ripiego operativo (dispacci) o home (ricerca)', () => {
    const { O, game } = fresh();
    const home = game.homePlanetKey;
    expect(O.stock.payerKey(game)).toBe(home);
    expect(O.stock.payerKey(game, { fallback: 'home' })).toBe(home);
    expect(O.dispatch.payColonyKey(game)).toBe(O.stock.payerKey(game));
    const g2 = { colonies: { a: { colonized: true, phase: 'settling' }, b: { colonized: true } }, homePlanetKey: 'x' };
    expect(O.stock.payerKey(g2)).toBe('b');                       // salta l'Insediamento
    expect(O.stock.payerKey(g2, { fallback: 'home' })).toBe('a');  // home assente → prima colonizzata
    g2.colonies.x = { colonized: false };
    expect(O.stock.payerKey(g2, { fallback: 'home' })).toBe('x');  // home presente anche se non colonizzata (come prima)
  });
});

describe('disposizione/relazione: façade unica ORION.relations (passo D1)', () => {
  it('shiftDisposition: limiti espliciti, default −100..100', () => {
    const { O } = fresh();
    const R = O.relations;
    const c = { disposition: 95 };
    R.shiftDisposition(c, 10); expect(c.disposition).toBe(100);
    R.shiftDisposition(c, 10, { max: null }); expect(c.disposition).toBe(110);
    const d = { disposition: -95 };
    R.shiftDisposition(d, -10, { min: null }); expect(d.disposition).toBe(-105);
    const e = {};
    R.shiftDisposition(e, -15, { min: null, max: null }); expect(e.disposition).toBe(-15);
  });
  it('raise/lowerDisposition e setRelation/ensure', () => {
    const { O } = fresh();
    const R = O.relations;
    const c = { disposition: 5 };
    R.raiseDisposition(c, 20); expect(c.disposition).toBe(20);
    R.lowerDisposition(c, -30); expect(c.disposition).toBe(-30);
    const d = {};
    expect(R.ensure(d)).toBe('peace');
    R.setRelation(d, 'war'); expect(R.relation(d)).toBe('war');
    expect(R.disposition(d)).toBe(0);
  });
  it('nessuna scrittura diretta fuori dalla façade nei moduli di simulazione', () => {
    const fs = require('fs'), path = require('path');
    const dir = path.join(path.dirname(require.resolve('./harness.cjs')), '..', 'js');
    const skip = new Set(['relations.js', 'main.js']);
    const bad = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js') || skip.has(f)) continue;
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      src.split('\n').forEach((l, i) => {
        if (/\.(disposition|relation)\s*(=[^=]|\+=|-=|\+\+|--)/.test(l)) bad.push(f + ':' + (i + 1));
      });
    }
    expect(bad).toEqual([]);
  });
});

describe('tributi diplomatici sulle risorse vere (colony.stock)', () => {
  const sum = (g) => Object.values(g.colonies).filter((c) => c.colonized && c.stock)
    .reduce((a, c) => ({ met: a.met + (c.stock.met || 0), en: a.en + (c.stock.en || 0) }), { met: 0, en: 0 });
  /* Due colonie: la home + una copia, per verificare la ripartizione. */
  function twoColonies() {
    const { O, game } = fresh('tribute-test');
    const home = game.colonies[O.stock.payerKey(game)];
    home.stock.met = 300; home.stock.en = 100;
    game.colonies['zz:test'] = { colonized: true, phase: 'operational', stock: { met: 100, en: 0, food: 0, water: 0 } };
    return { O, game, home, other: game.colonies['zz:test'] };
  }
  it('payTribute scala gli stock in proporzione, totale esatto', () => {
    const { O, game, home, other } = twoColonies();
    O.diplomacy.payTribute(game, 40, 30);
    expect(home.stock.met).toBe(270); expect(other.stock.met).toBe(90);
    expect(home.stock.en).toBe(70); expect(other.stock.en).toBe(0);
  });
  it('payTribute oltre la capienza azzera senza andare sotto zero (#22)', () => {
    const { O, game, home, other } = twoColonies();
    O.diplomacy.payTribute(game, 1000, 1000);
    expect(sum(game)).toEqual({ met: 0, en: 0 });
    expect(home.stock.met).toBe(0); expect(other.stock.en).toBe(0);
  });
  it('receiveTribute accredita la colonia pagatrice (stock.payerKey)', () => {
    const { O, game, home, other } = twoColonies();
    O.diplomacy.receiveTribute(game, 50, 20);
    expect(home.stock.met).toBe(350); expect(home.stock.en).toBe(120);
    expect(other.stock.met).toBe(100);
  });
  it('accettare un ultimatum paga davvero; senza risorse è rifiutato e non scala nulla', () => {
    const { O, game } = twoColonies();
    const civ = game.civs.find((c) => c.alive);
    civ.pendingOffer = { kind: 'ultimatum', payload: { met: 60, en: 20 }, expiresAt: 1e9 };
    expect(O.diplomacy.respondToOffer(game, civ, true, []).ok).toBe(true);
    expect(sum(game)).toEqual({ met: 340, en: 80 });
    civ.pendingOffer = { kind: 'ultimatum', payload: { met: 1000, en: 0 }, expiresAt: 1e9 };
    expect(O.diplomacy.respondToOffer(game, civ, true, []).ok).toBe(false);
    expect(sum(game)).toEqual({ met: 340, en: 80 });
  });
  it('il dono di buona fede (appease) è pagabile con gli stock reali', () => {
    const { O, game } = twoColonies();
    const civ = game.civs.find((c) => c.alive);
    civ.allianceWarning = { since: 0 };
    expect(O.diplomacy.canAppease(game, civ).ok).toBe(true);
    expect(O.diplomacy.appease(game, civ, []).ok).toBe(true);
    expect(sum(game)).toEqual({ met: 250, en: 20 });
    expect(civ.allianceWarning).toBe(null);
  });
});

describe('funzioni della shell condivise: solo via ORION.ui', () => {
  /* Con il bundle Vite main.js è un modulo ES: le sue funzioni non sono più
     globali di window. Un altro modulo che le cerca su window/root/globalThis
     non trova nulla e il clic muore in silenzio (bug Equipaggi, smoke #377). */
  it('nessun modulo chiama funzioni di main.js come globali di window', () => {
    const fs = require('fs'), path = require('path');
    const dir = path.join(path.dirname(require.resolve('./harness.cjs')), '..', 'js');
    const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
    const names = [...main.matchAll(/^(?:async )?function (\w+)/gm)].map((m) => m[1]);
    const re = new RegExp('\\b(?:window|root|globalThis)\\.(' + names.join('|') + ')\\b');
    const bad = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js') || f === 'main.js') continue;
      fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => {
        const m = l.match(re);
        if (m) bad.push(f + ':' + (i + 1) + ' ' + m[1]);
      });
    }
    expect(bad).toEqual([]);
  });
  it('ORION.ui espone le funzioni usate da crew-roster e colony-deck', () => {
    const fs = require('fs'), path = require('path');
    const dir = path.join(path.dirname(require.resolve('./harness.cjs')), '..', 'js');
    const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
    const block = main.match(/ORION\.ui = Object\.assign\(ORION\.ui \|\| \{\}, \{([\s\S]*?)\}\);/);
    expect(block).not.toBe(null);
    const exposed = new Set(block[1].split(',').map((s) => s.trim()).filter(Boolean));
    const used = new Set();
    for (const f of ['crew-roster.js', 'colony-deck.js']) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of src.matchAll(/(?:UI\(\)|ORION\.ui)\.(\w+)/g)) used.add(m[1]);
    }
    expect([...used].filter((n) => !exposed.has(n))).toEqual([]);
    for (const n of exposed) expect(main).toMatch(new RegExp('^function ' + n + '\\b', 'm'));
  });
});

describe('chiamate a funzioni locali fuori dalla loro closure', () => {
  /* Bug trovato in D2b: main.js chiamava render() in due handler dove nessuna
     funzione render era visibile (esiste solo dentro altre viste) → ReferenceError
     dopo aver già salvato. Il controllo: ogni chiamata f() a un nome dichiarato
     come funzione annidata da qualche parte nel file deve vedere una
     dichiarazione di f nella propria catena di scope. */
  it('nessun js/*.js chiama una funzione annidata non visibile', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { parseAst } = await import('rollup/parseAst');
    const dir = new URL('../js/', import.meta.url).pathname;
    const bad = [];
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
      const ast = parseAst(fs.readFileSync(path.join(dir, file), 'utf8'));
      const nested = new Set();
      const declared = node => {
        const out = new Set();
        const add = pat => {
          if (!pat) return;
          if (pat.type === 'Identifier') out.add(pat.name);
          else if (pat.type === 'ObjectPattern') pat.properties.forEach(p => add(p.value || p.argument));
          else if (pat.type === 'ArrayPattern') pat.elements.forEach(add);
          else if (pat.type === 'AssignmentPattern') add(pat.left);
          else if (pat.type === 'RestElement') add(pat.argument);
        };
        (node.params || []).forEach(add);
        if (node.type === 'FunctionExpression' && node.id) out.add(node.id.name);
        if (node.type === 'CatchClause') add(node.param);
        const body = node.type === 'CatchClause' ? node.body.body
          : node.body && Array.isArray(node.body.body) ? node.body.body
          : Array.isArray(node.body) ? node.body : [];
        for (const st of body) {
          if (st.type === 'FunctionDeclaration') out.add(st.id.name);
          else if (st.type === 'VariableDeclaration') st.declarations.forEach(d => add(d.id));
          else if (st.type === 'ClassDeclaration') out.add(st.id.name);
        }
        /* var/function annidati in blocchi: hoisting a livello di funzione (approssimato). */
        return out;
      };
      const calls = [];
      const walk = (node, scopes, depth) => {
        if (!node || typeof node.type !== 'string') return;
        let sc = scopes;
        const isFn = /Function/.test(node.type) || node.type === 'Program';
        if (isFn || node.type === 'BlockStatement' || node.type === 'CatchClause' || node.type === 'SwitchCase') {
          const d = node.type === 'BlockStatement' ? declared({ body: node.body })
            : node.type === 'SwitchCase' ? declared({ body: node.consequent }) : declared(node);
          sc = scopes.concat([d]);
        }
        if (node.type === 'FunctionDeclaration' && depth > 0) nested.add(node.id.name);
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
          calls.push({ name: node.callee.name, scopes: sc, pos: node.start });
        }
        for (const k of Object.keys(node)) {
          const v = node[k];
          if (Array.isArray(v)) v.forEach(c => walk(c, sc, depth + (isFn && node.type !== 'Program' ? 1 : 0)));
          else if (v && typeof v.type === 'string') walk(v, sc, depth + (isFn && node.type !== 'Program' ? 1 : 0));
        }
      };
      /* I moduli IIFE hanno il corpo in una funzione: la profondità 1 è il "top level" del modulo. */
      const iife = ast.body.length && ast.body.every(st => st.type !== 'FunctionDeclaration');
      walk(ast, [], iife ? -1 : 0);
      for (const c of calls) {
        if (!nested.has(c.name)) continue;
        if (c.scopes.some(s => s.has(c.name))) continue;
        bad.push(file + ':' + c.name + '@' + c.pos);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('ciclo di gioco lato app (passo D2a)', () => {
  it('ORION.time espone solo l\'orchestratore e nessun file usa gli alias rimossi', () => {
    const fs = require('fs'), path = require('path');
    const root = path.join(path.dirname(require.resolve('./harness.cjs')), '..');
    const KEEP = ['tick', 'advance', 'advanceToNextEvent', 'nextEventImpulsi'];
    const { ORION } = load();
    expect(Object.keys(ORION.time).sort()).toEqual([...KEEP].sort());
    /* Qualunque `<x>.time.<nome>` (ORION.time, O.time, root.ORION.time) con
       un nome fuori dall'orchestratore è un alias del passo D1 rimasto. */
    const re = /\b(?:ORION|O)\.time\.(\w+)/g;
    const bad = [];
    const scan = (dir) => {
      for (const f of fs.readdirSync(path.join(root, dir))) {
        if (!/\.(js|cjs|mjs)$/.test(f)) continue;
        const src = fs.readFileSync(path.join(root, dir, f), 'utf8');
        for (const m of src.matchAll(re)) if (!KEEP.includes(m[1])) bad.push(dir + '/' + f + ' ' + m[1]);
      }
    };
    ['js', 'src', 'tests', 'tests/golden', 'tests/legacy', 'scripts'].forEach(scan);
    expect(bad).toEqual([]);
  });

  it('autosave: un avanzamento = una scrittura, e il save è all\'ultimo Impulso', () => {
    const ctx = load({ main: true });
    const O = ctx.ORION;
    O.newgame.create('d2a-autosave', {});
    const before = O.appLoop.stats.autosaveWrites;
    const N = 12;
    for (let i = 0; i < N; i++) O.appLoop.runAdvance(1);
    expect(O.appLoop.stats.autosaveWrites - before).toBe(N);
    const store = JSON.parse(ctx.localStorage.getItem('orion.saves.v4'));
    expect(store.autosave.payload.timeImpulsi).toBe(O.game.timeImpulsi);
    expect(O.game.timeImpulsi).toBe(N);
    /* "Prossimo evento": un solo avanzamento di più Impulsi = una scrittura. */
    const w = O.appLoop.stats.autosaveWrites;
    O.appLoop.runAdvance(null);
    expect(O.appLoop.stats.autosaveWrites - w).toBe(1);
    expect(JSON.parse(ctx.localStorage.getItem('orion.saves.v4')).autosave.payload.timeImpulsi)
      .toBe(O.game.timeImpulsi);
  });
});

describe('etichette della mappa galassia: sprite robusti', () => {
  it('sprite su CPU e cache rifatta su perdita di contesto, ritorno visibile, webfont', () => {
    const fs = require('fs'), path = require('path');
    const src = fs.readFileSync(path.join(path.dirname(require.resolve('./harness.cjs')), '..', 'js', 'galaxy-map.js'), 'utf8');
    const spr = src.slice(src.indexOf('    _sprite(key, w, h, draw) {'), src.indexOf('    _measure(font, text) {'));
    expect(spr).toMatch(/getContext\('2d', \{ willReadFrequently: true \}\)/);
    expect(spr).toMatch(/addEventListener\('contextlost', this\._onSprStale\)/);
    for (const ev of ['contextlost', 'contextrestored', 'visibilitychange', 'loadingdone']) {
      expect(src).toContain("addEventListener('" + ev + "'");
    }
  });
});

describe('origine proposta del compositore (UX_PERCORSI §6.2)', () => {
  function setup() {
    const { O, game } = fresh('origin-rank');
    const F = O.fleet;
    const H = Number(String(game.homePlanetKey).split(':')[0]);
    let N = null;
    for (let i = 0; i < game.galaxy.systems.length && N == null; i++) {
      const p = i !== H ? F.computePath(game.galaxy, H, i) : null;
      if (p && p.length === 2) N = i;
    }
    expect(N).not.toBe(null);
    const crew = n => ({ explorer: Array.from({ length: n }, (_, i) => ({ id: 'c' + i, xp: 0 })) });
    const cols = {
      far: { key: H + ':zz', col: { ships: { estrattore: 1 }, crews: crew(2) } },
      near: { key: N + ':zz', col: { ships: { caccia: 2 }, crews: crew(2) } },
      empty: { key: N + ':zy', col: { ships: { caccia: 1 }, crews: crew(0) } }
    };
    Object.keys(cols).forEach(k => { game.colonies[cols[k].key] = cols[k].col; });
    const keys = [cols.empty.key, cols.near.key, cols.far.key];
    return { O, game, N, H, cols, keys };
  }

  it('prima la colonia che può fare la missione, anche se più lontana', () => {
    const { O, game, N, cols, keys } = setup();
    const r = O.fleet.rankOriginColonies(game, keys, N, { mission: 'extract' });
    expect(r[0].key).toBe(cols.far.key);
    expect(r[0].tier).toBe(2);
    expect(r[0].hops).toBe(1);
    expect(r[1].key).toBe(cols.near.key);
    expect(r[r.length - 1].key).toBe(cols.empty.key);   // navi senza equipaggio → in fondo
  });

  it('a parità di capacità vince la più vicina alla meta', () => {
    const { O, game, N, cols, keys } = setup();
    const r = O.fleet.rankOriginColonies(game, keys, N, { mission: 'move' });
    expect(r[0].key).toBe(cols.near.key);
    expect(r[0].hops).toBe(0);
    const att = O.fleet.rankOriginColonies(game, keys, N, { mission: 'attack' });
    expect(att[0].key).toBe(cols.near.key);              // solo i caccia hanno fuoco
  });

  it('gate forzato a null (reliquie) e funzione pura: stato invariato', () => {
    const { O, game, N, cols, keys } = setup();
    const before = JSON.stringify(game.colonies);
    const r = O.fleet.rankOriginColonies(game, keys, N, { mission: 'extract', gate: null });
    expect(r[0].key).toBe(cols.near.key);
    expect(JSON.stringify(game.colonies)).toBe(before);
    expect(O.fleet.rankOriginColonies(game, [], N, {})).toEqual([]);
  });
});
