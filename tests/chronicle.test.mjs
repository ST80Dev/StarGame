/* Cronaca salvata come dati (passo D2c, Revisione 2026).
   - il testo generato dai dati è identico a quello che produceva il codice
     vecchio (baseline tests/golden/chronicle-text.json, catturata da main
     prima del cambio: 174 kind × 4 varianti + eventi reali di 3 partite);
   - nel save vivono solo dati (nessun HTML), il round-trip non cambia nulla;
   - le letture di stato mutabile sono congelate all'emissione. */
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const MAIN_SRC = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');

const require = createRequire(import.meta.url);
const F = require('./chronicle-fixture.cjs');
const base = require('./golden/chronicle-text.json');

/* Bug preesistente: queste voci (emesse da reputation.js) non avevano testo
   e la cronaca mostrava "undefined". Ora hanno una frase: unica differenza
   visibile voluta di D2c. */
const NEW_TEXT = new Set(['rep-threshold', 'icg-threshold']);

/* Deep scan: nessuna stringa con markup nei dati salvati. */
function findMarkup(v, path, out) {
  if (typeof v === 'string') { if (/[<>]/.test(v)) out.push(path + ' = ' + v); return out; }
  if (v && typeof v === 'object') for (const k of Object.keys(v)) findMarkup(v[k], path + '.' + k, out);
  return out;
}

describe('cronaca a dati · testo identico al codice precedente', () => {
  it('synth: ogni kind × 4 varianti', () => {
    const { ctx, O, game } = F.setup();
    const CT = O.chronicleText;
    const evs = F.synthEvents(O, game);
    expect(evs.length).toBe(base.synth.length);
    const bad = [];
    evs.forEach((it, i) => {
      const b = base.synth[i];
      expect([it.ev.kind, it.v]).toEqual([b.kind, b.v]);
      if (NEW_TEXT.has(b.kind)) return;
      /* 1) testo del ramo (anche per i kind "rumore", mai salvati) */
      let r = null, err = null;
      const e = CT.capture(it.ev);
      try { r = CT.render(e, game, { live: true, src: it.ev }); } catch (x) { err = x; }
      if (b.err) { if (!err && r) bad.push(b.kind + ':' + b.v + ' doveva fallire'); return; }
      if (b.html === undefined) { if (r) bad.push(b.kind + ':' + b.v + ' non doveva avere testo'); return; }
      if (!r || r.html !== b.html || r.mod !== b.mod) { bad.push(b.kind + ':' + b.v + ' → ' + (r && r.html)); return; }
      /* 2) dopo JSON (= dopo un save) il testo non cambia */
      const back = JSON.parse(JSON.stringify(e));
      if (CT.render(back, game).html !== b.html) bad.push(b.kind + ':' + b.v + ' cambia dopo JSON');
      /* 3) percorso completo chronicleEvent → game.chronicle */
      game.chronicle = [];
      ctx.chronicleEvent(it.ev);
      const saved = game.chronicle[0];
      if (!!saved !== !!b.saved) { bad.push(b.kind + ':' + b.v + ' salvata=' + !!saved); return; }
      if (saved) {
        if (saved.cat !== b.cat || saved.mod !== b.mod) bad.push(b.kind + ':' + b.v + ' cat/mod');
        if (JSON.stringify(saved.target || null) !== JSON.stringify(b.target || null)) bad.push(b.kind + ':' + b.v + ' target');
        if (CT.html(saved, game) !== b.html) bad.push(b.kind + ':' + b.v + ' html salvata');
      }
    });
    expect(bad).toEqual([]);
    /* copertura: tutti i kind gestiti hanno almeno una variante con testo */
    const kinds = new Set(base.synth.filter(b => b.html).map(b => b.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(170);
  });

  for (const seed of F.LIVE_SEEDS) {
    it('live: eventi reali · ' + seed, () => {
      const exp = base.live[seed];
      const got = [];
      F.runLive(seed, F.LIVE_TICKS, (events, { ctx, O, game }) => {
        for (const ev of events) {
          game.chronicle = [];
          ctx.chronicleEvent(ev);
          for (const s of game.chronicle.slice().reverse()) {
            got.push({ t: game.timeImpulsi, kind: ev.kind, h: F.sha(O.chronicleText.html(s, game)), mod: s.mod, cat: s.cat, target: s.target || null });
          }
        }
      });
      expect(got.length).toBe(exp.length);
      const diff = got.filter((g, i) => JSON.stringify(g) !== JSON.stringify(exp[i]));
      expect(diff.slice(0, 5)).toEqual([]);
    });
  }

  it('soglie reputazione/ICG: frase al posto di "undefined"', () => {
    const { O, game } = F.setup();
    const CT = O.chronicleText;
    const e = { kind: 'rep-threshold', impulso: 10, cat: 'galaxy', mod: 'reputation', data: { fromBand: 'Neutrale', toBand: 'Stima', direction: 'up', value: 30 } };
    expect(CT.html(e, game)).toContain('Reputazione sale: fascia <strong>Neutrale</strong> → <strong>Stima</strong>.');
    const i = { kind: 'icg-threshold', impulso: 10, cat: 'galaxy', mod: 'reputation', data: { fromBand: 'Tensione', toBand: 'Stabile', direction: 'down', value: 10 } };
    expect(CT.html(i, game)).toContain('Indice di crisi (ICG) scende: fascia <strong>Tensione</strong> → <strong>Stabile</strong>.');
    const bare = { kind: 'rep-threshold', impulso: 10, cat: 'galaxy', mod: 'reputation', data: {} };
    expect(CT.html(bare, game)).toContain('Reputazione: fascia <strong>—</strong> → <strong>—</strong>.');
    /* voci reali emesse da reputation.js durante il tick */
    const env = F.setup();
    env.game.chronicle = [];
    env.O.reputation.change(env.game, 'rep', 200, 'test');
    const rep = env.game.chronicle.filter(x => x.kind === 'rep-threshold');
    expect(rep.length).toBeGreaterThan(0);
    for (const x of rep) expect(CT.html(x, env.game)).toMatch(/^.+ — Reputazione (sale|scende): fascia <strong>\S+<\/strong> → <strong>\S+<\/strong>\.$/);
  });
});

describe('cronaca a dati · nessuna voce mostra "undefined"', () => {
  it('eventi reali, kind sintetici con campi pieni, azioni e soglie', () => {
    const bad = [];
    const check = (h, what) => { if (/undefined|NaN|\[object/.test(h)) bad.push(what + ' → ' + h); };
    for (const seed of F.LIVE_SEEDS) {
      F.runLive(seed, F.LIVE_TICKS, (events, { ctx, O, game }) => {
        for (const ev of events) {
          game.chronicle = [];
          ctx.chronicleEvent(ev);
          for (const s of game.chronicle) check(O.chronicleText.html(s, game), seed + ' ' + s.kind);
        }
      });
    }
    /* sintetici: varianti 0 e 2 (campi pieni). La 1 ha res 'met' per
       gov-supply-falling e la 3 è vuota: casi che il tick non produce, e lì
       il vecchio testo aveva già "undefined" (identico, vedi baseline). */
    const { ctx, O, game } = F.setup();
    for (const it of F.synthEvents(O, game)) {
      if (it.v === 1 || it.v === 3) continue;
      /* nel tick `action` di un dispaccio è un id (es. 'propose-peace'), non l'oggetto del Consiglio */
      if (it.ev.kind === 'diplo-offer' || it.ev.kind === 'diplo-counter') it.ev = Object.assign({}, it.ev, { action: 'propose-peace' });
      game.chronicle = [];
      try { ctx.chronicleEvent(it.ev); } catch (e) { continue; }
      for (const s of game.chronicle) check(O.chronicleText.html(s, game), 'synth ' + s.kind + ':' + it.v);
    }
    expect(bad).toEqual([]);
  });
});

describe('cronaca a dati · save', () => {
  /* Partita headless: eventi reali + azioni del giocatore + voci di reputazione. */
  function play(seed, ticks) {
    let env;
    F.runLive(seed, ticks, (events, e) => {
      env = e;
      for (const ev of events) e.ctx.chronicleEvent(ev);
    });
    const { ctx, O, game } = env;
    ctx.chronicleAction('cmd-fleet-return', { fleetName: 'Segugio 1' });
    ctx.chronicleAction('cmd-fleet-recall', { count: 2, destKey: game.homePlanetKey });
    ctx.chronicleAction('cmd-mekhari-rumor', { added: 3, repCost: 1.25 });
    ctx.chronicleAction('cmd-victory-focus', { track: 'conquista' });
    game.chronicle.unshift({ kind: 'icg-threshold', impulso: game.timeImpulsi, cat: 'galaxy', mod: 'reputation', data: { fromBand: 'Stabile', toBand: 'Tesa', direction: 'down', value: 40 } });
    return env;
  }

  it('nel save nessun HTML: solo { kind, impulso, cat, mod, data, snap?, target? }', () => {
    const { O, game } = play('chron-save', 2500);
    const payload = JSON.parse(JSON.stringify(O.save.serialize(game)));
    expect(payload.chronicle.length).toBeGreaterThan(10);
    const keys = new Set(['kind', 'impulso', 'cat', 'mod', 'data', 'snap', 'target']);
    for (const e of payload.chronicle) {
      for (const k of Object.keys(e)) expect(keys.has(k), 'chiave ' + k + ' in ' + e.kind).toBe(true);
      expect(typeof e.kind).toBe('string');
      expect(e.cat === 'galaxy' || e.cat === 'colony').toBe(true);
    }
    expect(findMarkup(payload.chronicle, 'chronicle', [])).toEqual([]);
    /* dimensione per voce contenuta (niente riferimenti vivi serializzati) */
    for (const e of payload.chronicle) expect(JSON.stringify(e).length, e.kind).toBeLessThan(1200);
  });

  it('round-trip: stessa cronaca e stesso testo dopo save → load', () => {
    const { O, game } = play('chron-rt', 1800);
    const payload = JSON.parse(JSON.stringify(O.save.serialize(game)));
    const before = game.chronicle.map(e => O.chronicleText.html(e, game));
    const back = O.newgame.create(payload.seed, { payload });
    O.game = game;
    expect(back.chronicle).toEqual(payload.chronicle);
    expect(back.chronicle.map(e => O.chronicleText.html(e, back))).toEqual(before.slice(0, back.chronicle.length));
    expect(JSON.stringify(O.save.serialize(back).chronicle)).toBe(JSON.stringify(payload.chronicle));
  });

  it('voci HTML pre-D2c scartate al caricamento', () => {
    const { O, game } = play('chron-old', 300);
    const payload = JSON.parse(JSON.stringify(O.save.serialize(game)));
    const n = payload.chronicle.length;
    payload.chronicle.unshift({ html: '0·1 — <strong>vecchia</strong>', mod: 'system', cat: 'colony' });
    payload.chronicle.push({ kind: 'rep-threshold', cat: 'galaxy', mod: 'reputation', impulso: 3, fromBand: 'a', toBand: 'b' });
    const back = O.newgame.create(payload.seed, { payload });
    O.game = game;
    expect(back.chronicle.length).toBe(n);
    expect(back.chronicle.every(e => O.chronicleText.isDataEntry(e))).toBe(true);
  });
});

describe('cronaca a dati · congelamento dello stato mutabile', () => {
  it('una civiltà ignota resta velata nella voce anche dopo il contatto', () => {
    const { ctx, O, game } = F.setup();
    const civ = game.civs[2];
    civ.knowledge = 'unknown';
    game.chronicle = [];
    ctx.chronicleEvent({ kind: 'civ-expand', impulso: game.timeImpulsi, civName: civ.name, regionLabel: 'Braccio Esterno' });
    const e = game.chronicle[0];
    const h0 = O.chronicleText.html(e, game);
    expect(h0).toContain('una potenza ignota');
    civ.knowledge = 'contacted';
    const copy = JSON.parse(JSON.stringify(e));     /* niente cache: come dopo un load */
    expect(O.chronicleText.html(copy, game)).toBe(h0);
    expect(e.snap).toEqual({ ['rank:' + civ.name]: 0 });
  });

  it('il consigliere citato resta quello in carica al momento dell\'evento', () => {
    const { ctx, O, game } = F.setup();
    game.chronicle = [];
    ctx.chronicleEvent({ kind: 'council-proposal', impulso: game.timeImpulsi, role: 'difesa', action: { type: 'research', techName: 'Scudi' } });
    const e = JSON.parse(JSON.stringify(game.chronicle[0]));
    const h0 = O.chronicleText.html(e, game);
    const who = e.snap['who:difesa'];
    expect(typeof who).toBe('string');
    const e2 = JSON.parse(JSON.stringify(e));         /* copia: html() ha una cache per voce */
    e2.snap['who:difesa'] = 'Ammiraglio Diverso';
    expect(O.chronicleText.html(e2, game)).toBe(h0.replace(who, 'Ammiraglio Diverso'));
  });
});

describe('cronaca a dati · azioni del giocatore (cmd-*)', () => {
  it('ogni kind ha testo, etichetta e scelta di auto-pausa', () => {
    const { ctx, O, game } = F.setup();
    const CT = O.chronicleText;
    const key = game.homePlanetKey;
    const sid = Number(key.split(':')[0]);
    const sample = {
      'game-start': { startDS: '0·0·0·0', count: 120, homeName: 'Vega', homeAcronym: 'VLV' },
      'cmd-capital-declare': { planetName: 'Zaffiro', sysId: sid, groupName: 'Gruppo', duration: 20 },
      'cmd-figure-release': { colKey: key },
      'cmd-council-elevate': { name: 'Ilya', originLabel: 'colonia', roleLabel: 'Consigliere' },
      'cmd-figure-assign': { name: 'Capo Ilya', roleLabel: 'Governatore', colKey: key },
      'cmd-colonize': { fleetName: 'Coloniale 1', planetName: 'Zaffiro', sysId: sid, intra: false, jumps: 2 },
      'cmd-colonize-cohesion': { sysId: sid, hits: 2 },
      'cmd-fleet-dissolve': { fleetName: 'F' }, 'cmd-fleet-return': { fleetName: 'F' },
      'cmd-expedition-launch': { sysId: sid, crewLabel: 'Reclute', eta: 6 },
      'cmd-trade-route': { src: key, dst: key, resource: 'food', rate: 2 },
      'cmd-victory-focus': { track: 'conquista' }, 'cmd-victory-unfocus': {},
      'cmd-mekhari-hunter': { sysId: sid, credits: 40 },
      'cmd-mekhari-smuggle': { lot: 25, resource: 'met', colKey: key, priceLabel: '12', repCost: 1.5 },
      'cmd-mekhari-locate': { civName: 'Lega', revealed: 3, repCost: 2 },
      'cmd-mekhari-profile': { civName: null, repCost: 2 },
      'cmd-mekhari-rumor': { added: 2, repCost: 0.5 },
      'cmd-siege-tribute': { colonyKey: key, truceI: 10 },
      'cmd-colony-evacuate': { recovered: { met: 3, en: 0 } },
      'cmd-fleet-recall': { count: 2, destKey: key },
      'cmd-crisis-choice': { title: 'Crisi', label: 'Aiuta' },
      'cmd-waste-deal': { civName: 'Lega', mode: 'sell', colKey: key },
      'cmd-trade-agreement': { civName: 'Lega', flow: 2, giveRes: 'met', getRes: 'en', ratio: 1.25 },
      'cmd-fleet-convoy': { count: 2, sysName: 'Vega' },
      'cmd-fleet-reverse': { fleetName: 'F', to: sid, eta: 3 },
      'cmd-officer-assign': { rank: 'Capitano', name: 'Kael', fleetName: 'F' },
      'cmd-officer-release': { fleetName: 'F' },
      'cmd-fleet-garrison': { fleetName: 'F', target: 'Vega', sysId: sid },
      'cmd-fleet-recon': { fleetName: 'F', civName: 'Lega', sysId: sid },
      'cmd-fleet-attack': { fleetName: 'F', target: 'Vega', sysId: sid, civName: null },
      'rep-threshold': { fromBand: 'a', toBand: 'b' }, 'icg-threshold': { fromBand: 'a', toBand: 'b' }
    };
    const ap = O.appLoop.DEFAULT_AUTOPAUSE;
    const mainSrc = MAIN_SRC;
    for (const k of CT.ACTION_KINDS) {
      expect(sample[k], 'campione per ' + k).toBeTruthy();
      const e = CT.entry(k, game.timeImpulsi, sample[k]);
      const h = CT.html(e, game);
      expect(h.length, k).toBeGreaterThan(10);
      expect(h, k).not.toMatch(/undefined|NaN|\[object/);
      expect(e.cat === 'galaxy' || e.cat === 'colony', k).toBe(true);
      expect(k in ap, 'DEFAULT_AUTOPAUSE ' + k).toBe(true);
      expect(mainSrc.includes("'" + k + "':"), 'KIND_LABELS ' + k).toBe(true);
    }
    /* voce di benvenuto: sezione Galassia (come prima di D2c) */
    ctx.resetChronicle(game.galaxy, game.startDS);
    expect(game.chronicle.length).toBe(1);
    expect(game.chronicle[0]).toMatchObject({ kind: 'game-start', cat: 'galaxy', mod: 'system' });
    expect(CT.html(game.chronicle[0], game)).toContain(game.startDS + ' — Galassia generata: ');
    /* chronicleAction scrive in testa alla cronaca */
    game.chronicle = [];
    ctx.chronicleAction('cmd-fleet-return', { fleetName: 'Rientro <1>' });
    expect(game.chronicle[0].data.fleetName).toBe('Rientro <1>');
    expect(CT.html(game.chronicle[0], game)).toContain('<strong>Rientro &lt;1&gt;</strong> in rientro alla base.');
  });

  it('main.js non compone più HTML di cronaca: nessuna pushChronicle(stringa)', () => {
    const src = MAIN_SRC;
    const calls = src.match(/pushChronicle\([^,)]*/g) || [];
    expect(calls.filter(c => !/^pushChronicle\((entry|ORION\.chronicleText\.entry\(kind)$/.test(c))).toEqual([]);
  });
});
