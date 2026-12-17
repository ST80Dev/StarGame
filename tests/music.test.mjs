/* Colonna sonora (js/music.js + js/music-catalog.js): catalogo valido e
   shuffle bag senza ripetizioni. Nessun audio reale: solo la logica. */
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { load } = require('./harness.cjs');

const LICENSES = {
  'CC0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC-BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC-BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
};

describe('colonna sonora', () => {
  it('catalogo: id unici, licenze ammesse, crediti completi', () => {
    const O = load().ORION;
    const c = O.musicCatalog;
    expect(c).toBeTruthy();
    expect(c.tracks.length).toBeGreaterThan(0);
    const ids = new Set();
    for (const t of c.tracks) {
      expect(ids.has(t.id), t.id).toBe(false);
      ids.add(t.id);
      expect(t.file).toMatch(/^[a-z0-9-]+$/);
      expect(LICENSES[t.license], t.id + ' ' + t.license).toBe(t.licenseUrl);
      expect(t.title && t.author, t.id).toBeTruthy();
      expect(t.source, t.id).toMatch(/^https:\/\/opengameart\.org\/content\//);
      expect(t.duration, t.id).toBeGreaterThan(30);
      expect(t.src.url, t.id).toMatch(/^https:\/\/opengameart\.org\/sites\/default\/files\//);
      expect(t.src.sha256, t.id).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('shuffle bag: nessuna ripetizione finché non sono passati tutti; nessun doppione al cambio sacchetto', () => {
    const ctx = load();
    const O = ctx.ORION;
    O.musicCatalog = { tracks: 'abcdefghij'.split('').map(id => ({ id })) };
    ctx.localStorage.setItem('orion.music', JSON.stringify({ seed: 12345 }));
    const p = O.music._loadPrefs();
    let last = null;
    const seq = [];
    for (let i = 0; i < 30; i++) {
      const id = O.music._pickNext(last);
      if (p.played.indexOf(id) < 0) p.played.push(id);
      seq.push(id);
      last = id;
    }
    for (let b = 0; b < 3; b++) {
      expect(new Set(seq.slice(b * 10, b * 10 + 10)).size).toBe(10);
    }
    expect(seq[10]).not.toBe(seq[9]);
    expect(seq[20]).not.toBe(seq[19]);
  });

  it('ordine derivato dal seme (stesso seme → stesso ordine) e scartati esclusi', () => {
    const ctx = load();
    const O = ctx.ORION;
    O.musicCatalog = { tracks: 'abcdef'.split('').map(id => ({ id })) };
    expect(O.music._bagOrder(7, ['a', 'b', 'c', 'd'])).toEqual(O.music._bagOrder(7, ['d', 'c', 'b', 'a']));
    ctx.localStorage.setItem('orion.music', JSON.stringify({ seed: 99, discarded: ['a', 'b', 'c', 'd', 'e'] }));
    O.music._loadPrefs();
    expect(O.music._pickNext(null)).toBe('f');
  });
});
