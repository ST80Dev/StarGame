/* Regressione: esecuzione del tradimento di un'IA alleata (diplomacy.js,
   tickBetrayals). Prima della correzione il ramo usava `civ` (non definita)
   al posto di `c` → ReferenceError nel tick: relazione già in guerra ma
   niente calo di reputazione, trattato di passaggio intatto, nessun evento,
   e l'Impulso (con il resto del batch) si interrompeva.
   + controllo statico: nessun js/*.js usa un nome locale fuori dal suo scope. */
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { load } = require('./harness.cjs');
const { freeIdentifiers } = require('./free-identifiers.cjs');

/* Due IA alleate con trattato di passaggio e preavviso di tradimento.
   `expired`: preavviso già scaduto al primo Impulso; altrimenti appena
   aperto (partita di controllo, stessa identica situazione). */
function setup(expired) {
  const { ORION: O } = load();
  const game = O.newgame.create('betrayal-test', {});
  const CFG = O.diplomacy.CFG;
  const allies = game.civs.filter(c => c && c.alive).slice(0, 2);
  expect(allies.length).toBe(2);
  for (const c of allies) {
    O.relations.setRelation(c, 'alliance');
    c.allianceSince = 0;
    c.passageTreaty = { since: 0 };
    c.allianceWarning = { since: expired ? -CFG.BETRAY_GRACE_I : 1, kind: 'betrayal' };
  }
  return { O, game, CFG, allies };
}

describe('tradimento di un\'IA alleata (tickBetrayals)', () => {
  it('preavviso scaduto → guerra, reputazione −REP_ON_BREAK_ALLIANCE, trattato rotto, eventi, nessuna eccezione', () => {
    const t = setup(true);
    const ctl = setup(false);
    let res;
    expect(() => { res = t.O.time.advance(t.game, 1); }).not.toThrow();
    ctl.O.time.advance(ctl.game, 1);

    for (const c of t.allies) {
      expect(t.O.diplomacy.effectiveRelation(t.game, c)).toBe('war');
      expect(c.allianceWarning).toBe(null);
      expect(c.allianceSince).toBe(null);
      expect(c.passageTreaty).toBe(null);
      const kinds = res.events.filter(e => e.civId === c.id).map(e => e.kind);
      expect(kinds).toEqual(expect.arrayContaining(['diplo-passage-broken', 'diplo-betrayed', 'diplo-war']));
      const rec = t.game.repHistory.find(h => h.label === 'Tradimento di ' + c.name);
      expect(rec && rec.delta).toBe(t.CFG.REP_ON_BREAK_ALLIANCE);
    }
    /* Rispetto alla partita di controllo (preavviso non scaduto) l'unica
       differenza di reputazione è il calo per i due tradimenti. */
    expect(t.game.reputation - ctl.game.reputation).toBeCloseTo(2 * t.CFG.REP_ON_BREAK_ALLIANCE, 9);
    for (const c of ctl.allies) {
      expect(ctl.O.diplomacy.effectiveRelation(ctl.game, c)).toBe('alliance');
      expect(c.passageTreaty).not.toBe(null);
    }
  });

  it('il tick completa i passi successivi e il batch prosegue', () => {
    const t = setup(true);
    const calls = { research: 0, dispatch: 0, phenomena: 0 };
    for (const k of Object.keys(calls)) {
      const orig = t.O[k].tick;
      t.O[k].tick = function () { calls[k]++; return orig.apply(this, arguments); };
    }
    const res = t.O.time.advance(t.game, 3);
    expect(res.impulsi).toBe(3);
    expect(t.game.timeImpulsi).toBe(3);
    expect(calls).toEqual({ research: 3, dispatch: 3, phenomena: 3 });
    /* Un solo tradimento per civiltà, al primo Impulso. */
    expect(res.events.filter(e => e.kind === 'diplo-betrayed').length).toBe(2);
    expect(res.events.filter(e => e.kind === 'diplo-betrayed').every(e => e.impulso === 1)).toBe(true);
  });
});

describe('identificatori locali usati fuori dal loro scope', () => {
  /* Un nome libero (non visibile nel punto d'uso) che il file dichiara
     altrove come variabile/parametro/funzione è quasi sempre un refuso:
     a runtime è un ReferenceError. Eccezione: i globali del browser che
     un file ombreggia altrove con un nome locale (es. `const alert`). */
  const BROWSER_GLOBALS = new Set(['alert', 'confirm', 'prompt', 'window', 'document',
    'navigator', 'location', 'history', 'screen', 'name', 'status', 'event', 'top',
    'parent', 'self', 'origin', 'requestAnimationFrame', 'cancelAnimationFrame',
    'localStorage', 'sessionStorage', 'getComputedStyle', 'matchMedia', 'Image']);
  const isGlobal = n => BROWSER_GLOBALS.has(n) || typeof globalThis[n] !== 'undefined';

  it('nessun js/*.js riferisce un nome locale non visibile', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { parseAst } = await import('rollup/parseAst');
    const dir = new URL('../js/', import.meta.url).pathname;
    const bad = [];
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const r of freeIdentifiers(parseAst(src))) {
        if (isGlobal(r.name)) continue;
        bad.push(file + ':' + src.slice(0, r.pos).split('\n').length + ' ' + r.name);
      }
    }
    expect(bad).toEqual([]);
  });

  it('l\'analisi trova il bug originale del tradimento', async () => {
    const { parseAst } = await import('rollup/parseAst');
    const src = 'function f(civ) { return civ; }\n' +
      'function g(cs) { for (let i = 0; i < cs.length; i++) { const c = cs[i]; h(civ && civ.name); } }';
    expect(freeIdentifiers(parseAst(src)).map(r => r.name)).toEqual(['civ', 'civ']);
  });
});
