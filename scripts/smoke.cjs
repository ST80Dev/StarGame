/* Smoke test end-to-end (Playwright, Chromium preinstallato).
   Serve una cartella (default: dist/) via route http intercettata — niente
   server locale — e percorre TUTTE le viste, le linguette della plancia e i
   modali del gioco, con una partita a seed fisso. Rete di sicurezza per i
   refactor della UI (passo D2: scomposizione di main.js).

   Uso: node scripts/smoke.cjs [cartella] [--shots <dir>] [--size 1024x768]
                               [--no-webgl] [--strict] [--verbose]
   --no-webgl: getContext('webgl'/'webgl2') restituisce null → verifica il ripiego
     della vista pianeta sul bake CPU (Fase 4).
   --strict:  anche i problemi elencati in KNOWN_ISSUES fanno fallire lo smoke.
   --verbose: stampa l'elenco dei controlli eseguiti.

   Per ogni vista / pannello / modale controlla:
   - nessun errore in console né pageerror (attribuito al passo in cui compare);
   - la vista centrale non è vuota; nessun testo o bottone visibile a misura zero;
   - nessuna sovrapposizione fra testi/bottoni visibili (clip degli antenati con
     overflow incluso) e nessuno scroll orizzontale della pagina;
   - ogni modale si apre (compare un dialog) e si chiude con X, Esc e clic sullo
     scrim (le tre vie richieste da UI_GUIDE).
   Uscita: una riga JSON di riepilogo; exit 1 se c'è almeno un problema non noto. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const argVal = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const argDir = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'dist';
const dir = path.resolve(argDir);
const shots = argVal('--shots');
const [vw, vh] = (argVal('--size') || '1920x1080').split('x').map(Number);
const STRICT = argv.includes('--strict');
const VERBOSE = argv.includes('--verbose');
const SEED = 'smoke-2026';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
};

/* Problemi reali già noti nel gioco, tollerati (ma sempre stampati) finché
   non vengono corretti. `id` è confrontato con l'identificativo del problema
   (`<passo>: <dettaglio>`). Togliere la voce quando il bug è risolto; con
   --strict falliscono comunque. */
const KNOWN_ISSUES = [
  { id: /^crews: /, ref: 'Equipaggi: js/crew-roster.js chiama window.navigateView / renderLeftPanel / openSystem / openPlanet / saveUiPrefs / planetForColony / crewShortLabel, che con il bundle Vite (Fase 1) non sono più globali: "Apri Roster" e i clic sulle righe non fanno nulla. Stesso difetto per window.bodyTagHtml in js/colony-deck.js. Segnalato nella PR dello smoke esteso.' },
  { id: /^modale salvataggi \(x\): /, ref: 'Salvataggi: la X (index.html, data-action="save-close") chiude solo se il clic cade sul bottone e non sull\'icona: initSaveControls (js/main.js) controlla e.target.matches(\'[data-action="save-close"]\') invece di closest(). Al centro della X il bersaglio è lo <span data-icon="close">, quindi non succede nulla.' },
  { id: /^modale (manda flotta|nuova flotta|invio a anomalia) \(esc\): /, ref: 'Wizard flotta (openFleetDetail, js/main.js): nessun gestore di Esc; si chiude solo con X o scrim.' },
  { id: /sovrapposti: .*(breadcrumb__type|crumb-chip)/, ref: 'Vista Pianeta a 1024×768: il titolo del corpo (span.breadcrumb__type «Pianeta forestale») e il chip di stato (span.crumb-chip) si sovrappongono alle voci del breadcrumb (Galassia › gruppo › sistema): testo illeggibile in cima alla colonna centrale. A 1920×1080 non succede.' },
  { id: /sovrapposti: span\.deck-res__label .* × span\.po-(label|glyph)/, ref: 'Vista Pianeta a 1024×768: le card risorse della plancia colonia (deck-res) coprono le etichette dell\'overlay del pianeta (po-label / po-glyph, es. «Insediamento»).' },
];

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  page.setDefaultTimeout(5000);
  if (argv.includes('--no-webgl')) await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind) {
      return /webgl/i.test(kind) ? null : orig.apply(this, arguments);
    };
  });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'orion.test') return route.abort();
    let f = path.join(dir, decodeURIComponent(u.pathname));
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  });

  /* ---------- raccolta problemi ---------- */
  const problems = [];      /* { id, known } */
  const checks = [];        /* etichette dei controlli eseguiti */
  let pending = [];         /* errori JS non ancora attribuiti a un passo */
  page.on('pageerror', e => pending.push('pageerror: ' + e.message.split('\n')[0]));
  page.on('console', m => {
    if (m.type() === 'error' && !/supabase|Failed to load resource|ERR_FAILED/i.test(m.text())) pending.push('console: ' + m.text().split('\n')[0]);
  });
  const report = (where, msg) => {
    const id = where + ': ' + msg;
    const k = KNOWN_ISSUES.find(x => x.id.test(id));
    problems.push({ id, known: k ? k.ref : null });
    if (VERBOSE) console.log('  ! ' + id);
  };
  const flushErrors = where => { pending.forEach(e => report(where, e)); pending = []; };
  const slow = [];          /* passi oltre i 3 s (diagnostica dei tempi) */
  const step = async (name, fn) => {
    const ts = Date.now();
    try { await fn(); } catch (e) {
      /* Playwright mette la causa (chi intercetta il clic, ecc.) nel log. */
      const m = e.message.split('\n');
      const why = [...m].reverse().find(l => /intercepts pointer|not visible|not stable|outside of the viewport|waiting for locator/.test(l));
      report(name, m[0] + (why ? ' — ' + why.trim().replace(/\u001b\[\d+m/g, '').slice(0, 160) : ''));
      await shot('fail-' + name).catch(() => {});
    }
    flushErrors(name);
    if (Date.now() - ts > 3000) slow.push(name + ' ' + ((Date.now() - ts) / 1000).toFixed(1) + 's');
  };
  const shot = async n => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, n.replace(/[^\w.-]+/g, '_') + '.png') });
  };
  /* Due frame: il render è on-demand (rAF), basta lasciarlo girare. */
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  /* ---------- controlli di layout, eseguiti nella pagina ---------- */
  /* scope: selettore della radice da ispezionare (default: tutta la shell).
     Ritorna una lista di stringhe-problema. */
  const layoutIssues = scope => page.evaluate(sel => {
    const roots = sel ? [...document.querySelectorAll(sel)] : [document.body];
    const out = [];
    const shown = el => el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : !!el.offsetParent;
    const name = el => {
      const c = (typeof el.className === 'string' && el.className.trim().split(/\s+/)[0]) || '';
      const d = [...el.attributes].find(a => /^data-(action|bind|view|lp-tab|tab)$/.test(a.name));
      return el.tagName.toLowerCase() + (c ? '.' + c : '') + (d ? '[' + d.name + '=' + d.value + ']' : '') +
        ' «' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24) + '»';
    };
    /* Rettangolo visibile: box intersecato con gli antenati che tagliano
       (overflow ≠ visible) e con la finestra. */
    const visRect = (el, r0) => {
      let L = r0.left, T = r0.top, R = r0.right, B = r0.bottom;
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          const q = a.getBoundingClientRect();
          if (cs.overflowX !== 'visible') { L = Math.max(L, q.left); R = Math.min(R, q.right); }
          if (cs.overflowY !== 'visible') { T = Math.max(T, q.top); B = Math.min(B, q.bottom); }
        }
        if (cs.position === 'fixed') break;
      }
      L = Math.max(L, 0); T = Math.max(T, 0); R = Math.min(R, innerWidth); B = Math.min(B, innerHeight);
      return R - L > 0.5 && B - T > 0.5 ? { L, T, R, B } : null;
    };
    const stickyOf = el => { for (let a = el; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'sticky') return a; return null; };
    const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
    const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]';
    const items = [];
    for (const root of roots) {
      if (!shown(root)) continue;
      root.querySelectorAll('*').forEach(el => {
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') return;
        const inter = el.matches(INTERACTIVE);
        const txt = !inter && ownText(el);
        if (!inter && !txt) return;
        /* Toast: notifiche transitorie che per design passano sopra il resto. */
        if (el.closest('[data-bind=toast]')) return;
        if (!shown(el)) return;
        const r = el.getBoundingClientRect();
        if (r.width < 0.5 || r.height < 0.5) {
          /* Zero-size: testo o bottone "visibile" che non occupa spazio. */
          if (getComputedStyle(el).display !== 'contents' && !el.closest('.sr-only, .visually-hidden')) out.push('misura zero: ' + name(el));
          return;
        }
        /* Per i testi contano i box delle righe di testo, non il blocco che
           le contiene (un inline a capo occupa due righe, non un rettangolo). */
        let boxes = [r];
        if (txt) {
          const rg = document.createRange(); rg.selectNodeContents(el);
          const lines = [...rg.getClientRects()].filter(b => b.width > 0.5 && b.height > 0.5);
          if (lines.length) boxes = lines;
        }
        for (const b of boxes) { const v = visRect(el, b); if (v) items.push({ el, v }); }
      });
    }
    /* Sovrapposizioni fra elementi non annidati (sweep per x). */
    items.sort((a, b) => a.v.L - b.v.L);
    const seen = new Set();
    for (let i = 0; i < items.length && out.length < 40; i++) {
      const a = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        if (b.v.L >= a.v.R - 2) break;
        const w = Math.min(a.v.R, b.v.R) - Math.max(a.v.L, b.v.L);
        const h = Math.min(a.v.B, b.v.B) - Math.max(a.v.T, b.v.T);
        /* Soglia: i box dei glifi sporgono dall'interlinea di qualche px
           anche fra righe impilate correttamente; una collisione vera copre
           almeno il 30% dell'altezza della riga più bassa. */
        if (w <= 2 || h <= Math.max(2, 0.3 * Math.min(a.v.B - a.v.T, b.v.B - b.v.T))) continue;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        /* Un'intestazione sticky copre per design il contenuto che le scorre sotto. */
        if (stickyOf(a.el) !== stickyOf(b.el)) continue;
        /* Davvero visibili entrambi nel punto di contatto? (un modale sopra la
           pagina copre legittimamente ciò che sta sotto) */
        const cx = Math.max(a.v.L, b.v.L) + w / 2, cy = Math.max(a.v.T, b.v.T) + h / 2;
        const top = document.elementFromPoint(cx, cy);
        if (!top || !(a.el.contains(top) || b.el.contains(top) || top.contains(a.el) || top.contains(b.el))) continue;
        const k = name(a.el) + ' × ' + name(b.el);
        if (!seen.has(k)) { seen.add(k); out.push('sovrapposti: ' + k + ' @' + Math.round(cx) + ',' + Math.round(cy)); }
      }
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('scroll orizzontale della pagina: ' + document.documentElement.scrollWidth + 'px');
    return out;
  }, scope || null);

  /* Controllo completo di una vista/pannello: errori JS + layout. */
  const checkUi = async (where, scope) => {
    checks.push(where);
    await settle();
    await page.evaluate(() => window.__smokeDialogs());
    flushErrors(where);
    for (const m of await layoutIssues(scope)) report(where, m);
  };

  /* ---------- dialog ---------- */
  /* Un dialog aperto è un elemento visibile con role dialog/alertdialog o
     aria-modal, un host `[data-bind$="-modal"]` oppure una classe che finisce
     in -overlay / -modal (alcuni picker non dichiarano il ruolo). La funzione
     in pagina li marca con data-smoke-dlg, così i selettori restano semplici. */
  await page.addInitScript(() => {
    window.__smokeDialogs = () => {
      const isDlg = el => el.matches('[role=dialog], [role=alertdialog], [aria-modal=true], [data-bind$="-modal"]') ||
        [...el.classList].some(c => /-(overlay|modal)$/.test(c) && c !== 'cinematic-overlay');
      const open = [...document.querySelectorAll('body *')].filter(el => isDlg(el) && !el.matches('[data-bind=main-menu]') &&
        !el.closest('[hidden]') && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden' &&
        !el.parentElement.closest('[data-smoke-dlg-tmp]') && (el.setAttribute('data-smoke-dlg-tmp', ''), true));
      document.querySelectorAll('[data-smoke-dlg-tmp]').forEach(el => el.removeAttribute('data-smoke-dlg-tmp'));
      document.querySelectorAll('[data-smoke-dlg]').forEach(el => { if (!open.includes(el)) el.removeAttribute('data-smoke-dlg'); });
      open.forEach(el => el.setAttribute('data-smoke-dlg', ''));
      return open.map(el => (typeof el.className === 'string' && el.className.split(' ')[0]) || el.tagName);
    };
  });
  const DIALOG = '[data-smoke-dlg]';
  const openDialogs = () => page.evaluate(() => window.__smokeDialogs());
  const dialogOpen = () => page.waitForFunction(() => window.__smokeDialogs().length > 0, null, { timeout: 3000 });
  const dialogClosed = (timeout = 3000) => page.waitForFunction(() => window.__smokeDialogs().length === 0, null, { timeout });
  /* Chiude qualunque dialog rimasto aperto (eventi, lezioni, o un modale che
     non ha risposto alla via sotto test), senza giudicare: Esc, poi X, poi
     scrim. Così un difetto non si propaga a cascata sui passi successivi. */
  const dismissAll = async () => {
    for (let i = 0; i < 6 && (await openDialogs()).length; i++) {
      const how = ['esc', 'x', 'scrim'][i % 3];
      try { await closeVia(how, 400); } catch (e) { /* prova la via successiva */ }
    }
  };
  /* Chiusura con una delle tre vie; ritorna un messaggio d'errore o null. */
  const closeVia = async (how, wait = 3000) => {
    if (how === 'esc') { await page.keyboard.press('Escape'); }
    else if (how === 'x') {
      await openDialogs();
      const x = page.locator(DIALOG).locator('[data-action$="close"], [data-close], [aria-label^="Chiudi" i], [class*="__close"]').filter({ visible: true }).last();
      if (!(await x.count())) return 'X di chiusura assente';
      await x.click({ timeout: 2000 });
    } else {
      /* Scrim: un punto dentro l'host del dialog ma fuori dal suo pannello. */
      const pt = await page.evaluate(sel => {
        window.__smokeDialogs();
        const dlg = [...document.querySelectorAll(sel)].pop();
        const r = dlg.getBoundingClientRect();
        const cands = [[r.left + 4, r.top + 4], [r.right - 4, r.bottom - 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + 4]];
        for (const [x, y] of cands) {
          const t = document.elementFromPoint(x, y);
          if (t && (t === dlg || /scrim|backdrop/.test(typeof t.className === 'string' ? t.className : '') || (dlg.contains(t) && t.parentElement === dlg && !t.textContent.trim()))) return [x, y];
        }
        return null;
      }, DIALOG);
      if (!pt) return 'nessuna area di scrim cliccabile';
      await page.mouse.click(pt[0], pt[1]);
    }
    try { await dialogClosed(wait); } catch (e) { return 'non si chiude con ' + how; }
    return null;
  };
  /* Modale: `prep` porta alla vista giusta, `sel` è il bottone che lo apre
     (deve comparire un dialog). Controlla il layout dentro il dialog, poi lo
     chiude con ognuna delle vie in `ways`. Se il bottone è assente o
     disabilitato in questo stato di partita il modale è "non applicabile"
     (riportato nel riepilogo, non è un errore). */
  const skipped = [];
  const modal = async (name, prep, sel, ways = ['x', 'esc', 'scrim']) => {
    for (let i = 0; i < ways.length; i++) {
      const how = ways[i];
      let na = false;
      await step('modale ' + name + ' (' + how + ')', async () => {
        await dismissAll();
        if (prep) await prep();
        const btn = page.locator(sel).filter({ visible: true }).first();
        if (!(await btn.count()) || await btn.isDisabled()) { na = true; return; }
        await btn.click();
        try { await dialogOpen(); } catch (e) { throw new Error('nessun dialog dopo l\'apertura'); }
        if (i === 0) { await checkUi('modale ' + name, DIALOG); await shot('m-' + name); }
        const err = await closeVia(how);
        if (err) { await dismissAll(); throw new Error(err); }
      });
      if (na) { skipped.push(name); return; }
    }
  };

  /* ---------- navigazione ---------- */
  const STAGE = '[data-view-stage]';
  const lpTab = async t => { await page.click('[data-lp-tab="' + t + '"]'); await settle(); };
  /* Apre una vista dal pulsante della plancia sx e aspetta che lo stage abbia
     contenuto (testo o canvas). */
  const goView = async (tab, view) => {
    await dismissAll();
    await lpTab(tab);
    await page.click('[data-bind="left-panel"] [data-view="' + view + '"]');
    await page.waitForFunction(([s, v]) => {
      const st = document.querySelector(s); const r = st && st.getBoundingClientRect();
      return window.ORION._currentView === v && r && r.width > 0 && r.height > 0 && (st.innerText.trim().length > 0 || st.querySelector('canvas'));
    }, [STAGE, view], { timeout: 5000 });
    await settle();
  };
  const VIEWS = [
    ['roster', 'galaxy', 'Galassia'], ['roster', 'group', 'Gruppo'], ['roster', 'system', 'Sistema'], ['roster', 'planet', 'Pianeta'],
    ['fleet', 'fleet', 'Flotte'],
    ['launcher', 'destiny', 'Destino'], ['launcher', 'civ', 'Diplomazia'], ['launcher', 'research', 'Ricerca'],
    ['launcher', 'stations', 'Stazioni'], ['launcher', 'dispatch', 'Dispacci'], ['launcher', 'stability', 'Stabilita'],
    ['economy', 'econ-anomalies', 'Anomalie'], ['economy', 'econ-market', 'Mercato'], ['economy', 'econ-treasury', 'Tesoreria'], ['economy', 'econ-ai', 'ScambiAI'],
  ];
  const LP_TABS = ['roster', 'fleet', 'crews', 'launcher', 'economy', 'chronicle'];

  /* Giro completo di viste + sotto-pannelli. `pass` distingue il giro a
     inizio partita da quello dopo qualche Impulso (stato più ricco). */
  const sweepViews = async pass => {
    for (const [tab, view, label] of VIEWS) {
      const where = pass + ' vista ' + label;
      await step(where, async () => { await goView(tab, view); });
      await checkUi(where);
      await shot(pass + '-v-' + label);
    }
    for (const t of LP_TABS) {
      const where = pass + ' plancia ' + t;
      await step(where, async () => { await dismissAll(); await lpTab(t); });
      await checkUi(where, '[data-bind="left-panel"]');
    }
    /* Plancia colonia (vista Pianeta): tutte le sue linguette. */
    await step(pass + ' vista Pianeta', async () => { await goView('roster', 'planet'); });
    const deckTabs = await page.$$eval('[data-tab]', els => els.filter(e => e.offsetParent && !e.matches('[data-deck-action]')).map(e => e.dataset.tab));
    if (!deckTabs.length) report(pass + ' plancia colonia', 'nessuna linguetta [data-tab]');
    for (const t of deckTabs) {
      const where = pass + ' colonia/' + t;
      await step(where, async () => { await page.locator('[data-tab="' + t + '"]:not([data-deck-action])').filter({ visible: true }).first().click(); });
      await checkUi(where);
      if (pass === 'a') await shot('a-colonia-' + t);
    }
    /* Diplomazia: scheda di dettaglio della prima civiltà. */
    await step(pass + ' diplomazia/dettaglio', async () => {
      await goView('launcher', 'civ');
      const d = page.locator(STAGE + ' [data-civ-detail]').first();
      if (!(await d.count())) throw new Error('nessuna civiltà in elenco');
      await d.click();
      await page.waitForFunction(() => !!window.ORION._civDetailId);
    });
    await checkUi(pass + ' diplomazia/dettaglio');
    if (pass === 'a') await shot('a-civ-dettaglio');
    /* Plancia Impero (galassia): apertura e chiusura del pannello. */
    await step(pass + ' plancia impero', async () => {
      await goView('roster', 'galaxy');
      const o = page.locator('[data-edeck-action="open"]').filter({ visible: true });
      if (await o.count()) { await o.first().click(); await settle(); }
    });
    await checkUi(pass + ' plancia impero');
    await step(pass + ' plancia impero chiusa', async () => {
      const c = page.locator('[data-edeck-action="close"]').filter({ visible: true });
      if (await c.count()) { await c.first().click(); await settle(); }
    });
    /* Equipaggi: la linguetta apre il Roster equipaggi nella vista centrale. */
    await step('crews', async () => {
      await dismissAll(); await lpTab('crews');
      await page.click('[data-bind="left-panel"] [data-crew-open]');
      try {
        await page.waitForFunction(s => !!document.querySelector(s + ' [data-crew-tab]'), STAGE, { timeout: 2000 });
      } catch (e) { throw new Error('"Apri Roster" non apre la vista Equipaggi'); }
    });
    /* Copertura della vista Equipaggi anche col difetto sopra: render diretto. */
    await step(pass + ' vista Equipaggi', async () => {
      const ok = await page.evaluate(s => {
        const st = document.querySelector(s);
        if (!st.querySelector('[data-crew-tab]') && window.ORION.crewRoster && window.ORION.crewRoster.renderCentral) window.ORION.crewRoster.renderCentral(st);
        return !!st.querySelector('[data-crew-tab]');
      }, STAGE);
      if (!ok) throw new Error('vista Equipaggi non renderizzata');
    });
    for (const t of ['crews', 'figures']) {
      const where = pass + ' equipaggi/' + t;
      /* Clic via DOM: col ripiego sopra la vista resta quella di partenza e a
         1024 la tabella equipaggi scorre sotto la plancia sx. */
      await step(where, async () => { await page.$eval(STAGE + ' [data-crew-tab="' + t + '"]', b => b.click()); await settle(); });
      await checkUi(where);
      if (pass === 'a') await shot('a-equipaggi-' + t);
    }
  };

  /* =================== percorso =================== */
  await page.goto('http://orion.test/index.html');
  await step('menu', async () => { await page.waitForSelector('[data-action="menu-new"]', { state: 'visible' }); });
  await checkUi('menu', '[data-bind="main-menu"]');
  await shot('00-menu');
  await step('nuova partita', async () => {
    await page.click('[data-action="menu-new"]');
    await page.fill('[data-bind="menu-seed"]', SEED);
    await page.uncheck('[data-bind="menu-tutorial"]');
    await checkUi('menu nuova partita', '[data-bind="main-menu"]');
    await page.click('[data-action="menu-start"]');
    await page.click('[data-action="menu-pick-random"]');
    await checkUi('editor impero iniziale', DIALOG);
    await page.click('[data-action="emp-start"]');
    await page.waitForFunction(() => window.ORION && window.ORION.game && document.querySelector('[data-lp-tab]'));
  });
  /* Cinematica d'apertura (js/cinematics.js): deve comparire e saltarsi con
     Esc. Poi reduced-motion per il resto del giro: niente intro né animazioni
     che renderebbero instabili i controlli di layout. */
  await step('cinematica intro', async () => {
    await page.waitForSelector('[data-cinematic-overlay]', { state: 'visible', timeout: 3000 });
    await shot('01-intro');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-cinematic-overlay]', { state: 'hidden', timeout: 3000 });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await step('avvio', dismissAll);
  await checkUi('avvio');
  await shot('01-start');

  /* Mappa galassia (Fase 4 · passo C): le etichette piazzate (regioni e
     sistemi, su canvas) non devono sovrapporsi, a tre zoom. */
  await step('etichette galassia', async () => {
    await goView('roster', 'galaxy');
    const bad = await page.evaluate(() => {
      const m = window.ORION.map; if (!m || !m._layoutLabels) return ['mappa assente'];
      const out = [];
      const ov = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      for (const mul of [1, 1.6, 3]) {
        m.resetView(); m.scale = m.fitScale * mul; m.render();
        const r = [];
        m._lay.sys.forEach(e => { const p = Math.max(0, e.spr.__pad - 1); r.push([e.x + p, e.y + p, e.x + e.spr.__w - p, e.y + e.spr.__h - p]); });
        m._lay.reg.forEach(e => r.push([e.x, e.y, e.x + e.spr.__w, e.y + e.spr.__h]));
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (ov(r[i], r[j])) out.push(mul + '×');
      }
      m.resetView(); m.requestRender();
      return out;
    });
    if (bad.length) throw new Error('etichette sovrapposte a ' + bad.join(', '));
  });

  await sweepViews('a');

  /* ---------- modali ---------- */
  const toPlanet = () => goView('roster', 'planet');
  await modal('preferenze', null, '[data-action="open-prefs"]');
  await step('preferenze/musica', async () => {
    await page.click('[data-action="open-prefs"]'); await dialogOpen();
    if (!(await page.$('[data-bind="music-prefs"]'))) throw new Error('sezione Musica assente nelle Preferenze');
    await page.locator('[data-bind="music-prefs"]').scrollIntoViewIfNeeded();
    await checkUi('preferenze/musica', DIALOG);
    await dismissAll();
  });
  const MODALS = [
    ['salvataggi', null, '[data-action="open-save"]'],
    ['tutorial', null, '[data-action="open-tutorial"]'],
    ['editor impero', null, '[data-action="empire-edit"]'],
    ['appunto diario', toPlanet, '[data-action="ctx-pin"]'],
    /* "Manda flotta qui" apre il wizard flotta (fleet-detail), lo stesso di
       "Crea flotta" e dell'invio ad anomalia. */
    ['manda flotta', toPlanet, '[data-action="ctx-send-fleet"]'],
    ['nuova flotta', () => goView('fleet', 'fleet'), STAGE + ' [data-action="fleet-create"]'],
    ['gestione flotte', () => goView('fleet', 'fleet'), STAGE + ' [data-action="fleet-manage"]'],
    ['invio a anomalia', () => goView('economy', 'econ-anomalies'), STAGE + ' [data-action="econ-anom-send"]'],
    ['nuova stazione', () => goView('launcher', 'stations'), STAGE + ' [data-action="station-new"]'],
    ['cambio valuta', () => goView('economy', 'econ-treasury'), STAGE + ' [data-action="treasury-exchange"]'],
  ];
  for (const m of MODALS) await modal(...m);

  /* ---------- comandi + tempo ---------- */
  /* Hangar di costruzione dalla plancia colonia (azione del giocatore): dopo
     qualche Impulso sblocca i modali flotta rimasti non applicabili. */
  await step('costruisci hangar', async () => {
    await toPlanet();
    await page.locator('[data-tab="strutture"]:not([data-deck-action])').filter({ visible: true }).first().click();
    const b = page.locator('[data-build="cantiere-navale"]').filter({ visible: true }).first();
    if (!(await b.count())) throw new Error('bottone Costruisci Hangar assente');
    await b.click();
    if ((await openDialogs()).length) { await checkUi('conferma costruzione', DIALOG); await dismissAll(); }
  });
  await step('ricerca: scelta progetto', async () => {
    await goView('launcher', 'research');
    await page.locator(STAGE + ' [data-action="research-pick"]').first().click();
  });
  await checkUi('ricerca: scelta progetto');
  for (let i = 0; i < 4; i++) {
    await step('avanza evento ' + i, async () => {
      await dismissAll();
      const before = await page.evaluate(() => window.ORION.game.timeImpulsi);
      await page.click('[data-action="advance-to-event"]');
      await page.waitForFunction(b => window.ORION.game.timeImpulsi > b, before, { timeout: 10000 });
      await settle();
      /* L'overlay dell'evento (se c'è) è parte della UI da controllare. */
      if ((await openDialogs()).length) { await checkUi('evento ' + i, DIALOG); if (i === 0) await shot('04-evento'); }
    });
  }
  await step('passo singolo', async () => {
    await dismissAll();
    const before = await page.evaluate(() => window.ORION.game.timeImpulsi);
    await page.click('[data-action="play-step"]');
    await page.waitForFunction(b => window.ORION.game.timeImpulsi > b, before, { timeout: 5000 });
  });
  await dismissAll();
  await shot('04-dopo-eventi');
  const t = await page.evaluate(() => window.ORION.game.timeImpulsi);

  await sweepViews('b');
  /* Modali non applicabili a inizio partita: nuovo tentativo a stato avanzato. */
  const retry = MODALS.filter(m => skipped.includes(m[0]));
  skipped.length = 0;
  for (const m of retry) await modal(...m);

  /* ---------- salvataggio + ricarica ---------- */
  let t2 = null;
  await step('ricarica + continua', async () => {
    await page.evaluate(() => { if (window.ORION.save && window.ORION.save.autosave) window.ORION.save.autosave(window.ORION.game); });
    await page.reload();
    await page.click('[data-action="menu-continue"]');
    await page.waitForFunction(() => window.ORION.game && document.querySelector('[data-lp-tab]'));
    await dismissAll();
    t2 = await page.evaluate(() => window.ORION.game && window.ORION.game.timeImpulsi);
    if (!(t2 >= t)) throw new Error('Impulsi dopo il load ' + t2 + ' < prima ' + t);
  });
  await checkUi('dopo il load');
  await shot('05-dopo-load');

  /* Colonna sonora: il lettore si crea senza errori anche senza file
     (build delle PR); con i file in <cartella>/music deve partire. */
  let mus = null;
  await step('lettore musicale', async () => {
    const hasFiles = fs.existsSync(path.join(dir, 'music')) && fs.readdirSync(path.join(dir, 'music')).some(f => /\.(ogg|m4a)$/.test(f));
    await page.click('[data-action="open-prefs"]'); await dialogOpen();
    if (hasFiles && !(await page.evaluate(() => window.ORION.music.isPlaying()))) {
      await page.click('[data-bind="music-prefs"] [data-music="toggle"]');
    }
    if (hasFiles) await page.waitForFunction(() => { const m = window.ORION.music; const d = m._state.decks[m._state.cur]; return d && d.el.currentTime > 0; }, null, { timeout: 8000 }).catch(() => {});
    mus = await page.evaluate(() => {
      const m = window.ORION.music;
      const d = m && m._state.decks[m._state.cur];
      return m ? { tracce: window.ORION.musicCatalog.tracks.length, disponibile: m.available(), suona: m.isPlaying(),
        tempo: d ? Math.round(d.el.currentTime * 10) / 10 : null } : null;
    });
    if (!mus) throw new Error('ORION.music assente');
    if (hasFiles && !(mus.disponibile && mus.tempo > 0)) throw new Error('file presenti ma il lettore non suona: ' + JSON.stringify(mus));
    await shot('06-musica');
    await dismissAll();
  });
  const gpu = await page.evaluate(() => window.ORION.gpu && window.ORION.gpu.planet ? 'webgl2' : (window.ORION.gpu && window.ORION.gpu.planetError) || 'non caricato');

  await browser.close();
  const fatal = problems.filter(p => !p.known || STRICT);
  const known = problems.filter(p => p.known);
  if (VERBOSE) console.log('controlli:\n  ' + checks.join('\n  ') + '\npassi lenti: ' + slow.join(', '));
  if (fatal.length) console.log(fatal.map(p => '[ERRORE] ' + p.id).join('\n'));
  if (known.length && !STRICT) {
    /* Noti: una riga per voce di KNOWN_ISSUES con il numero di occorrenze
       (l'elenco completo con --verbose). */
    const by = new Map();
    known.forEach(p => by.set(p.known, (by.get(p.known) || 0) + 1));
    console.log('noti (KNOWN_ISSUES, tollerati senza --strict):');
    by.forEach((n, ref) => console.log('  ×' + n + ' ' + ref.slice(0, 110) + (ref.length > 110 ? '…' : '')));
  }
  console.log(JSON.stringify({
    ok: fatal.length === 0, size: vw + 'x' + vh, cartella: path.basename(dir), seed: SEED,
    controlli: checks.length, viste: VIEWS.length, non_applicabili: [...new Set(skipped)], errori: fatal.length, noti: known.length,
    impulsi: [t, t2], gpu, musica: mus && { tracce: mus.tracce, disponibile: mus.disponibile, suona: mus.suona },
    secondi: Math.round((Date.now() - t0) / 1000),
  }));
  process.exit(fatal.length ? 1 : 0);
})();
