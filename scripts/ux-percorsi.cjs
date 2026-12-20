/* Misura dei percorsi operativi della UI (docs/UX_PERCORSI.md).
   Playwright su dist/, seed fisso come scripts/smoke.cjs. Ogni percorso parte
   da una partita nuova portata a uno stato di metà partita (fixture sotto:
   strutture, navi, equipaggi, una seconda colonia, un contatto) e conta:
   - clic: ogni clic su bottone/linguetta = 1; un <select> = 2 (apri + scegli);
     i clic su canvas (mappa, vista sistema) sono emulati con l'API della vista
     (selectSystem/selectBody/selectAnomaly) e valgono 1;
   - schermate: firma "vista centrale / linguetta dx / dialog aperto";
   - bottoni disabilitati incontrati, con il motivo e dove sta (testo visibile,
     solo tooltip `title`, nessuno).
   Solo misura: non modifica il gioco. La fixture muta lo stato nella pagina
   per arrivare in fretta a una situazione realistica (non è un percorso).

   Uso: npm run build && node scripts/ux-percorsi.cjs [dist] [--size 1024x768]
        [--shots <dir>] [--only a2,b]
   Uscita: una riga JSON per percorso + un riepilogo ordinato per clic. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const argVal = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const dir = path.resolve(argv[0] && !argv[0].startsWith('--') ? argv[0] : 'dist');
const [VW, VH] = (argVal('--size') || '1920x1080').split('x').map(Number);
const SHOTS = argVal('--shots');
const ONLY = argVal('--only') ? argVal('--only').split(',') : null;
const SEED = 'smoke-2026';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const DLG_SEL = '[role=dialog], [aria-modal=true], .attack-overlay, .confirm-modal, [data-bind$="-modal"]';

async function newGame(browser) {
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  page.setDefaultTimeout(5000);
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    let f = path.join(dir, decodeURIComponent(u.pathname));
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.split('\n')[0]));
  await page.goto('http://orion.test/index.html');
  await page.click('[data-action="menu-new"]');
  await page.fill('[data-bind="menu-seed"]', SEED);
  await page.uncheck('[data-bind="menu-tutorial"]');
  await page.click('[data-action="menu-start"]');
  await page.click('[data-action="menu-pick-random"]');
  await page.click('[data-action="emp-start"]');
  await page.waitForFunction(() => window.ORION && window.ORION.game && document.querySelector('[data-lp-tab]'));
  await page.waitForSelector('[data-cinematic-overlay]', { state: 'visible', timeout: 3000 }).catch(() => {});
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); }
  await fixture(page);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); }
  /* Punto di partenza comune: vista Pianeta della capitale, plancia "Hub". */
  await page.evaluate(() => ORION.ui.openPlanet(91, 'b3'));
  await page.click('[data-lp-tab="roster"]');
  await page.waitForTimeout(200);
  return { page, errors };
}

/* Stato di metà partita (solo per la misura). Seed smoke-2026: capitale
   Carminio 91:b3 (Karakann); seconda colonia 92:b1 (Fomalhaut II, 1 salto). */
const fixture = page => page.evaluate(() => {
  const g = ORION.game;
  const home = g.colonies[g.homePlanetKey];
  const S = (c, ids) => ids.forEach(id => { c.structures[id] = { level: 1, hp: 100 }; });
  S(home, ['cantiere-navale', 'accademia-militare', 'laboratorio', 'miniera', 'mercato']);
  Object.assign(home.stock, { met: 900, en: 900, food: 600, water: 600 });
  Object.assign(home.ships, { explorer: 1, estrattore: 1, caccia: 2, coloniale: 1 });
  for (let i = 0; i < 6; i++) home.crews.explorer.push({ id: ORION.idSeq.nextCrewId(g), xp: 0 });
  if (home.phase === 'settling') home.phase = 'operational';
  ORION.ui.openPlanet(92, 'b1');
  const c2 = g.colonies['92:b1'];
  ORION.colonyEcon.completeColonization(g, c2, '92:b1', null, [], { seedLevels: 2 });
  c2.phase = 'operational';
  S(c2, ['cantiere-navale']);
  if (ORION.fleet.ensureColonyShipKinds) ORION.fleet.ensureColonyShipKinds(c2);
  c2.ships.estrattore = 1; c2.ships.explorer = 1;
  c2.crews = c2.crews || { explorer: [] }; c2.crews.explorer = c2.crews.explorer || [];
  for (let i = 0; i < 2; i++) c2.crews.explorer.push({ id: ORION.idSeq.nextCrewId(g), xp: 0 });
  g.state.discovery[92] = 2; g.state.discovery[32] = 2;
  const civ = g.civs.find(c => /Yldor/.test(c.name));
  ORION.ai.bumpKnowledge(civ, 'contacted'); civ.intelLevel = 'partial'; civ.intelProgress = 1.5;
  /* Bersaglio di ricognizione: il sistema di Yldor più vicino, reso rilevato. */
  const hs = Number(g.homePlanetKey.split(':')[0]);
  let best = null;
  civ.systems.forEach(s => { const p = ORION.fleet.computePath(g.galaxy, hs, s); if (p && (!best || p.length < best.len)) best = { s, len: p.length }; });
  if (best) g.state.discovery[best.s] = Math.max(g.state.discovery[best.s] || 0, 2);
  window.__uxRecon = best ? { sys: best.s, hops: best.len - 1 } : null;
  if (ORION.ui.renderLeftPanel) ORION.ui.renderLeftPanel();
});

function tracker(page, id, label) {
  const T = { id, label, clicks: 0, steps: [], screens: [], disabled: [], lookups: [], notes: [], ok: false };
  const sig = () => page.evaluate(sel => {
    const v = (window.ORION && ORION._currentView) || '?';
    const tab = document.querySelector('[data-bind="dx-content"] [data-tab].is-active, [data-tab].is-active');
    const dl = [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().width > 0 && !e.closest('[hidden]') && !e.hidden);
    const d = dl.pop();
    const h = d && d.querySelector('h2, h3, header, [class*="title"]');
    return v + (tab ? '/' + tab.dataset.tab : '') + (d ? ' + «' + (h ? h.innerText : d.className).trim().replace(/\s+/g, ' ').slice(0, 40) + '»' : '');
  }, DLG_SEL);
  /* Bottoni disabilitati visibili nel dialog aperto (o nello stage): motivo
     visibile a schermo, solo nel title, o assente. */
  const scanDisabled = () => page.evaluate(sel => {
    const dl = [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().width > 0 && !e.closest('[hidden]') && !e.hidden);
    const root = dl.pop() || document.querySelector('[data-view-stage]');
    if (!root) return [];
    return [...root.querySelectorAll('button[disabled]')].filter(b => b.offsetParent).map(b => {
      const t = (b.title || '').trim();
      const txt = root.innerText;
      const where = !t ? 'nessun motivo' : (txt.includes(t.slice(0, 25)) ? 'testo visibile' : 'solo tooltip');
      return (b.innerText.trim().replace(/\s+/g, ' ').slice(0, 30) || b.getAttribute('aria-label') || '?') + ' → ' + (t ? t.slice(0, 90) : '—') + ' [' + where + ']';
    });
  }, DLG_SEL);
  const after = async what => {
    await page.waitForTimeout(120);
    const s = await sig();
    if (T.screens[T.screens.length - 1] !== s) T.screens.push(s);
    for (const d of await scanDisabled()) if (!T.disabled.includes(d)) T.disabled.push(d);
    T.steps.push(what);
  };
  return Object.assign(T, {
    page,
    async start() { T.screens.push(await sig()); },
    async click(sel, what) {
      const loc = page.locator(sel).filter({ visible: true }).first();
      if (await loc.isDisabled()) throw new Error('disabilitato: ' + (what || sel) + ' — ' + (await loc.getAttribute('title')));
      await loc.click(); T.clicks++; await after(what || sel);
    },
    async choose(sel, value, what) {
      await page.locator(sel).filter({ visible: true }).first().selectOption(String(value)); T.clicks += 2; await after(what || sel);
    },
    async canvas(what, fn, arg) { await page.evaluate(fn, arg); T.clicks++; await after(what + ' (canvas)'); },
    lookup(what) { T.lookups.push(what); },
    note(what) { T.notes.push(what); },
    async text(sel) { return (await page.locator(sel).filter({ visible: true }).first().innerText()).replace(/\s+/g, ' '); },
    async shot(name) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '-' + VW + 'x' + VH + '.png') }); } },
  });
}

/* Clicca chip equipaggio finché il compositore non segna "eq. ok". */
async function fillCrew(T) {
  for (let i = 0; i < 8; i++) {
    const need = await T.page.evaluate(() => { const c = document.querySelector('.fdetail__foot .is-warn, .fdetail__foot [class*="warn"]'); return !!c; });
    if (!need) return;
    const chip = T.page.locator('[data-draft-crew-toggle]:not(.is-selected):not([disabled])').filter({ visible: true }).first();
    if (!(await chip.count())) { T.note('equipaggio insufficiente e nessun chip da aggiungere'); return; }
    await chip.click(); T.clicks++; T.steps.push('imbarca un equipaggio (chip)');
  }
}
/* Vista Galassia: la Dashboard Impero (preferenza, aperta di default) copre la
   mappa → la si chiude (1 clic, una tantum). Doppio clic sul nodo = openSystem. */
async function toSystem(T, sysId, name) {
  await T.click('[data-bind="left-panel"] [data-view="galaxy"]', 'vista Galassia');
  if (await T.page.evaluate(() => !!ORION.empireDeckOpen)) {
    await T.click('[data-action="edeck-close"], .edeck__close, [data-edeck-action="close"], .edeck [aria-label^="Chiudi"]', 'chiudi Dashboard Impero sopra la mappa');
  }
  await T.canvas('doppio clic su ' + name + ' (entra nel sistema)', id => ORION.ui.openSystem(id), sysId);
}
/* Modale di conferma generico (confirm-modal): il bottone d'azione. */
const confirmOk = (T, what) => T.click('.confirm-modal [data-confirm-action]:not([data-confirm-action="cancel"]) >> nth=-1', what || 'conferma');
const goView = async (T, tab, view, what) => {
  await T.click('[data-lp-tab="' + tab + '"]', 'plancia: ' + tab);
  await T.click('[data-bind="left-panel"] [data-view="' + view + '"]', what || ('vista ' + view));
};
const originOf = T => T.page.evaluate(() => { const s = document.querySelector('[data-bind="new-colony"]'); return s && s.value; });

/* =================== percorsi =================== */
const PATHS = {
  /* (a1) Estrazione, percorso descritto dall'utente: colonia → verifica navi →
     mappa per il nome della meta → Flotte → Crea flotta → imposta tutto. */
  async a1(T) {
    await T.click('[data-tab="forze"]', 'colonia: linguetta Forze (quante navi/equipaggi?)');
    T.lookup('quante navi e quali (Forze della colonia)'); T.lookup('quanti equipaggi a terra');
    await toSystem(T, 92, 'Fomalhaut II');
    await T.canvas('seleziona la cintura per leggerne il nome', () => ORION.systemView.selectBody('b3'));
    T.lookup('nome del sistema e del corpo-meta (vista Sistema)');
    await goView(T, 'fleet', 'fleet', 'vista Flotte');
    await T.click('[data-action="fleet-create"]', 'Crea flotta');
    await T.choose('[data-bind="dest-system"]', 92, 'destinazione: sistema');
    await T.click('.tgt-picker__trigger', 'apri elenco obiettivi');
    await T.click('[data-tgt-pick$="b3"]', 'obiettivo: la cintura');
    T.note('origine proposta: ' + await originOf(T));
    if (await originOf(T) !== '92:b1') await T.choose('[data-bind="new-system"]', 92, 'origine: sistema (corregge la proposta)');
    await T.click('[data-draft-ship-add="estrattore"]', 'aggiungi Estrattore');
    await fillCrew(T);
    await T.click('[data-mission="extract"]', 'missione Estrai');
    await T.shot('a1-compositore');
    await T.click('[data-act="create"]', 'Crea e parti');
    T.ok = await T.page.evaluate(() => (ORION.game.fleets || []).some(f => f.orders && f.orders.type === 'survey'));
  },
  /* (a2) Estrazione "dalla meta" (ingresso esistente): mappa → corpo → Manda flotta qui. */
  async a2(T) {
    await toSystem(T, 92, 'Fomalhaut II');
    T.note('barra contestuale nel sistema senza corpo selezionato: [' + (await T.page.locator('.actionbar__btn').filter({ visible: true }).allInnerTexts()).map(x => x.trim()).join(' | ') + ']');
    await T.canvas('seleziona la cintura (giacimento)', () => ORION.systemView.selectBody('b3'));
    await T.shot('a2-barra-contestuale');
    await T.click('[data-action="ctx-send-fleet"]', 'Manda flotta qui');
    await T.click('[data-fc-new]', 'Nuova flotta da colonia');
    const o = await originOf(T); T.note('origine proposta: ' + o + (o === '92:b1' ? '' : ' (la colonia nello stesso sistema, 92:b1, ha hangar+estrattore+equipaggi)'));
    T.note('missione preselezionata: ' + await T.page.evaluate(() => { const a = document.querySelector('[data-mission].is-active'); return a && a.dataset.mission; }));
    await T.shot('a2-compositore');
    T.note('compositore: ' + await T.page.evaluate(() => {
      const b = document.querySelector('.fdetail__body'); if (!b) return '?';
      const br = b.getBoundingClientRect();
      const vis = sel => { const e = document.querySelector(sel); if (!e) return 'assente'; const r = e.getBoundingClientRect(); return r.top >= br.top && r.bottom <= br.bottom ? 'visibile' : 'serve scorrere'; };
      return 'corpo ' + Math.round(b.scrollHeight) + 'px su ' + Math.round(b.clientHeight) + 'px visibili; missione: ' + vis('[data-mission]') + '; equipaggio: ' + vis('[data-draft-crew-toggle]');
    }));
    if (o !== '92:b1') await T.choose('[data-bind="new-system"]', 92, 'origine: sistema (corregge la proposta)');
    T.note('origine dopo correzione: ' + await originOf(T));
    await T.click('[data-draft-ship-add="estrattore"]', 'aggiungi Estrattore');
    await fillCrew(T);
    await T.click('[data-mission="extract"]', 'missione Estrai');
    await T.click('[data-act="create"]', 'Crea e parti');
    T.ok = await T.page.evaluate(() => (ORION.game.fleets || []).some(f => f.orders && f.orders.type === 'survey'));
  },
  /* (a3) Estrazione su corona di detriti (anomalia di sistema) dalla mappa. */
  async a3(T) {
    await toSystem(T, 32, 'Altair II');
    await T.canvas('seleziona la corona di detriti', () => { const A = ORION.systemView.system.anomalies || []; const i = A.findIndex(a => a.kind === 'detriti'); ORION.systemView.selectAnomaly(i); });
    const btns = await T.page.locator('.actionbar__btn').filter({ visible: true }).allInnerTexts();
    T.note('barra contestuale con detriti selezionati: [' + btns.map(s => s.trim()).join(' | ') + ']');
    await T.shot('a3-detriti-selezionati');
    T.note('vicolo cieco: nessun "Manda flotta qui" per un\'anomalia di sistema → si ripiega su Economia');
    await goView(T, 'economy', 'econ-anomalies', 'Economia → Anomalie & sfruttamenti');
    await T.click('[data-action="econ-anom-send"][data-sys="32"][data-kind="detriti"]', 'Invia sui detriti di Altair II');
    T.note('origine proposta: ' + await originOf(T));
    T.note('missione preselezionata: ' + await T.page.evaluate(() => { const a = document.querySelector('[data-mission].is-active'); return a && (a.dataset.mission + (a.disabled ? ' (disabilitata)' : '')); }));
    await T.click('[data-draft-ship-add="estrattore"]', 'aggiungi Estrattore');
    await fillCrew(T);
    const act = await T.page.evaluate(() => { const a = document.querySelector('[data-mission].is-active'); return a && a.dataset.mission; });
    if (act !== 'extract') await T.click('[data-mission="extract"]', 'missione Estrai');
    await T.click('[data-act="create"]', 'Crea e parti');
    T.ok = await T.page.evaluate(() => (ORION.game.fleets || []).some(f => f.orders && f.orders.type === 'survey'));
  },
  /* (b) Colonizzare un pianeta libero dalla mappa. */
  async b(T) {
    await toSystem(T, 92, 'Fomalhaut II');
    await T.canvas('seleziona il pianeta oceanico Pleione (b2)', () => ORION.systemView.selectBody('b2'));
    await T.shot('b-sistema-pleione');
    await T.click('[data-action="ctx-colonize-body"]', 'Colonizza (barra contestuale, vista sistema)');
    const opened = await T.page.locator('[data-colonize-overlay]').count();
    if (!opened) {
      T.note('vicolo cieco silenzioso: "Colonizza" in vista sistema non apre nulla (la colonia-bozza del pianeta non esiste finché non lo si apre)');
      await T.click('[data-action="ctx-open-body"]', 'Apri Pleione (vista pianeta)');
      await T.click('[data-action="ctx-colonize"]', 'Colonizza (vista pianeta)');
    }
    await T.shot('b-picker-colonizza');
    T.note('picker: ' + (await T.text('[data-colonize-overlay]')).slice(0, 260));
    await T.click('[data-colonize-overlay] [data-create-fleet]', 'Spedizione coloniale da Carminio');
    T.ok = await T.page.evaluate(() => (ORION.game.fleets || []).some(f => f.orders && f.orders.type === 'colonize'));
  },
  /* (c) Costruire una nave (Caccia) nella capitale. */
  async c(T) {
    await T.click('[data-tab="forze"]', 'colonia: linguetta Forze e reclutamento');
    await T.click('[data-bind="dx-content"] .ship-picker__trigger', 'apri selettore classe nave');
    await T.click('[data-bind="dx-content"] [data-ship-pick="caccia"]', 'scegli Caccia stellare');
    await T.click('[data-bind="dx-content"] [data-build-ship]', 'Costruisci');
    await confirmOk(T, 'conferma Costruisci');
    T.ok = await T.page.evaluate(() => (ORION.game.colonies[ORION.game.homePlanetKey].assets.shipQueue || []).length > 0);
  },
  /* (d) Addestrare un equipaggio e assegnarlo a una flotta (ferma in porto). */
  async d(T) {
    await T.click('[data-tab="forze"]', 'colonia: linguetta Forze e reclutamento');
    await T.click('[data-bind="dx-content"] [data-build-crew]', '+ Equipaggio');
    await confirmOk(T, 'conferma Forma');
    T.ok = await T.page.evaluate(() => (ORION.game.colonies[ORION.game.homePlanetKey].assets.crewQueue || []).length > 0);
    T.note('assegnazione: non esiste "assegna a flotta" dalla colonia; l\'equipaggio si imbarca solo dal compositore/dettaglio flotta (chip per grado)');
    await goView(T, 'fleet', 'fleet', 'vista Flotte');
    await T.click('[data-action="fleet-create"]', 'Crea flotta');
    await T.click('[data-draft-ship-add="caccia"]', 'aggiungi Caccia');
    await fillCrew(T);
    T.note('equipaggio imbarcato via chip nel compositore');
  },
  /* (e) Formare una flotta armata e mandarla in ricognizione su un sistema. */
  async e(T) {
    const R = await T.page.evaluate(() => window.__uxRecon);
    T.note('bersaglio: sistema ' + R.sys + ' di Yldor, ' + R.hops + ' salti');
    await toSystem(T, R.sys, 'sistema di Yldor');
    const body = await T.page.evaluate(sys => { const S = ORION.systemView.system; const b = (S.bodies || []).find(b => ORION.ai.civForPlanet(ORION.game, sys, b.key)) || (S.bodies || [])[0]; return b && b.key; }, R.sys);
    T.note('a livello sistema senza corpo la barra non offre "Manda flotta qui": si deve scegliere un corpo');
    await T.canvas('seleziona il pianeta della civiltà', k => ORION.systemView.selectBody(k), body);
    await T.shot('e-barra-civilta');
    T.note('barra contestuale: [' + (await T.page.locator('.actionbar__btn').filter({ visible: true }).allInnerTexts()).map(x => x.trim()).join(' | ') + ']');
    await T.click('[data-action="ctx-send-fleet"]', 'Manda flotta qui');
    await T.click('[data-fc-new]', 'Nuova flotta da colonia');
    T.note('origine proposta: ' + await originOf(T));
    await T.click('[data-draft-ship-add="caccia"]', 'aggiungi Caccia');
    await T.click('[data-draft-ship-add="caccia"]', 'aggiungi Caccia');
    await fillCrew(T);
    T.note('missioni: ' + (await T.page.evaluate(() => [...document.querySelectorAll('[data-mission]')].map(b => b.dataset.mission + (b.disabled ? '(off)' : '')).join(' '))));
    const rec = T.page.locator('[data-mission="recon"]').filter({ visible: true });
    if (await rec.count()) await T.click('[data-mission="recon"]', 'missione Ricognizione');
    await T.click('[data-act="create"]', 'Crea e parti');
    T.ok = await T.page.evaluate(() => (ORION.game.fleets || []).some(f => f.orders && f.orders.type === 'recon'));
  },
  /* (f) Avviare una ricerca. */
  async f(T) {
    await goView(T, 'launcher', 'research', 'Sale e moduli → Ricerca');
    await T.click('[data-view-stage] [data-action="research-pick"]', 'Ricerca (prima tech)');
    T.ok = await T.page.evaluate(() => { const r = ORION.game.research; return !!(r && r.activeProject); });
  },
  /* (g) Azione diplomatica verso una civiltà contattata. */
  async g(T) {
    await goView(T, 'launcher', 'civ', 'Sale e moduli → Diplomazia');
    await T.click('[data-view-stage] [data-civ-detail] >> text=Yldor', 'scheda Confederazione di Yldor');
    const acts = await T.page.locator('[data-view-stage] [data-dip-act]').filter({ visible: true }).allInnerTexts();
    T.note('azioni diplomatiche visibili: ' + (acts.length ? acts.map(s => s.trim().replace(/\s+/g, ' ')).join(' | ') : 'nessuna'));
    if (acts.length) { await T.click('[data-view-stage] [data-dip-act]', 'prima azione: ' + acts[0].trim().replace(/\s+/g, ' ')); await confirmOk(T, 'conferma Proponi'); }
    T.ok = acts.length > 0;
    await T.shot('g-diplomazia');
  },
  /* (h) Scambio commerciale: rotta tra due colonie (serve un mercantile). */
  async h(T) {
    await goView(T, 'economy', 'econ-market', 'Economia → Mercato & rotte');
    T.note('la vista dice "le rotte si creano dalla tab Rotte di una colonia" ma non ha un bottone per andarci');
    await T.click('[data-bind="left-panel"] [data-view="planet"]', 'torna alla vista Pianeta');
    await T.click('[data-tab="rotte"]', 'colonia: linguetta Rotte commerciali');
    await T.click('[data-bind="dx-content"] [data-action="merc-build"]', 'costruisci Cargo leggero');
    T.note('testo della conferma: ' + await T.text('.confirm-modal'));
    await confirmOk(T, 'conferma Costruisci');
    T.note('+ Nuova rotta resta disabilitata finché il mercantile non è varato (attesa di Impulsi)');
    await T.page.evaluate(() => { const c = ORION.game.colonies[ORION.game.homePlanetKey]; c.assets.shipQueue = []; c.merchants = c.merchants || {}; });
    T.ok = true;
  },
};

(async () => {
  const browser = await chromium.launch();
  const out = [];
  const labels = { a1: 'Estrazione — percorso dell\'utente (colonia → mappa → Flotte)', a2: 'Estrazione — dalla meta (Manda flotta qui su un corpo)', a3: 'Estrazione — corona di detriti (anomalia di sistema)', b: 'Colonizzare un pianeta', c: 'Costruire una nave', d: 'Addestrare un equipaggio e assegnarlo', e: 'Flotta in ricognizione', f: 'Avviare una ricerca', g: 'Azione diplomatica', h: 'Rotta commerciale' };
  for (const id of Object.keys(PATHS)) {
    if (ONLY && !ONLY.includes(id)) continue;
    const { page, errors } = await newGame(browser);
    const T = tracker(page, id, labels[id]);
    await T.start();
    try { await PATHS[id](T); } catch (e) { T.note('INTERROTTO: ' + e.message.split('\n')[0]); }
    T.errors = errors;
    const distinct = [...new Set(T.screens.map(s => s.replace(/ \+ .*/, '')))];
    out.push({ id, label: T.label, ok: T.ok, clicks: T.clicks, screens: T.screens.length, views: distinct.length, lookups: T.lookups.length, steps: T.steps, screensSeq: T.screens, lookupsList: T.lookups, disabled: T.disabled, notes: T.notes, errors });
    console.log(JSON.stringify(out[out.length - 1]));
    await page.close();
  }
  await browser.close();
  console.log('\nRIEPILOGO ' + VW + 'x' + VH + ' (ordinato per clic)');
  out.slice().sort((a, b) => b.clicks - a.clicks).forEach(r => console.log(String(r.clicks).padStart(3) + ' clic · ' + String(r.screens).padStart(2) + ' schermate · ' + r.lookups + ' info altrove · ' + (r.ok ? 'ok ' : 'NO ') + ' ' + r.id + ' ' + r.label));
})();
