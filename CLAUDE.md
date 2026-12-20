# CLAUDE.md — Orion Empires

> **Fonte di verità design:** `ORION_EMPIRES_GDD.md`
> **Standard grafici UI:** `UI_GUIDE.md` (consultazione obbligatoria prima di toccare CSS/HTML/widget)
> **Storico decisioni + stato moduli M01→M17 in dettaglio:** `docs/CLAUDE_FULL_ARCHIVE.md` (consulta solo se serve dettaglio storico — non caricarlo di default)
> **Coordinamento Revisione 2026 (sessione MAIN):** `docs/MAIN_SESSIONE.md` — istruzioni della sessione coordinatrice e passi rimasti

---

## Identità

- **Titolo:** Orion Empires — 4X spaziale strategico testuale, a pannelli (non action, non libro-game).
- **Stack (attuale):** Vanilla JS + HTML + CSS su namespace globale `ORION`, bundlato con **Vite** (Fase 1 Revisione 2026 ✅). Test con **Vitest**. In transizione verso PixiJS/Preact (vedi sotto).
- **Piattaforma:** browser / GitHub Pages, **desktop + tablet** (decisione Revisione 2026: il telefono non è più un target).
- **Salvataggio:** `localStorage` (`orion.saves.v4`: 5 slot + autosave) + Export/Import `.json` + sync cloud. Schema **100** (azzerato nella Revisione 2026: i save ≤ 32 sono rifiutati con messaggio).
- **Utenza:** un solo giocatore (il proprietario). Niente obblighi di "sempre giocabile" verso terzi.

---

## Principi non negoziabili

1. **Determinismo (#5):** zero `Math.random`. Tutti gli RNG derivano dal seed (`seed:<scope>:<id>:<I>`). Stesso seed + stessa sequenza di comandi → stesso esito. Replay-safe.
2. **Recovery-friendly (#22):** mai fail-state a freddo. Le scelte temporanee non devono essere perennemente punitive. Sempre una via d'uscita (evacua, richiama, tribute, refund 50%).
3. **Seed + delta (#5):** la struttura immutabile (galassia, sistemi, pianeti) si rigenera dal seed; nel save vivono solo i delta + `schemaVersion`.
3b. **Simulazione pura:** la logica di gioco non dipende da librerie di presentazione (render/UI). Le librerie leggono lo stato e lo mostrano, mai lo modificano.
4. **Lessico SW-flavor (#34):** classi navi/iperguida/regioni/archetipi fazione/ranghi — sì. Marchi specifici (Jedi/Sith/Tatooine/Force) — no. Nomi propri sempre procedurali.
5. **Sviluppo modulo per modulo:** confermare prima di passare al successivo. M01-M17 ✅ mergiati in main. M18-M20 ⬜.

---

## Revisione 2026 (decisioni utente, 2026-11-20)

Rifacimento incrementale (non riscrittura da zero) dell'intero gioco, focus anche su grafica/prestazioni.

- **Pacchetti esterni ammessi** se portano un salto di qualità (grafica, prestazioni, manutenibilità), **bundlati** nel build: nessuna chiamata esterna a runtime, nessun CDN. Candidati: Vite (build), TypeScript graduale, Vitest, PixiJS v8 (mappe WebGL), Preact (UI pannelli).
- **Build step ammesso:** sviluppo con `npm run dev`, deploy su Pages via GitHub Action (`dist/`). Il gioco si usa solo da Pages.
- **Save:** si riparte da zero con uno schema pulito. La catena di migrazioni legacy (≤32) e la regola "mai distruttivo" verso save vecchi decadono al momento del reset.
- **Telefono escluso:** il layout ≤760px (bottom nav, sheet mobile, decisione #63) è rimovibile. Target: desktop + tablet.
- **Gameplay congelato durante il refactor:** nessun cambio di regole; ogni fetta verificata con test golden replay (stesso seed + comandi → stesso esito).
- Fasi (ordine aggiornato dall'audit, `docs/AUDIT_2026.md` §7): 0 audit ✅ → 1 fondamenta ✅ (Vite + Vitest + golden replay + `js/newgame.js` + fix B1-B6) → 2 ✅ parziale (telefono rimosso, schema 100 con `STATE_FIELDS`, legacy potato, motore d'assedio unico, `js/commands.js` + `js/fleet-naming.js`, `galaxy.bfsPath`/`util.civById`; passo D1 🔶 PR aperta: `time.js` scomposto in moduli della pipeline, pagamenti unici `js/stock.js`, façade `js/relations.js` per disposizione/relazione; restano: scomposizione `main.js`, altri comandi; passo D2a 🔶 PR aperta: ciclo di gioco in `js/app-loop.js`, alias `ORION.time.*` tolti, autosave in un punto; passo D2b 🔶 PR aperta: assemblaggio flotta coloniale e rinomina flotta in `js/commands.js`, `canPay` locali di main.js via `ORION.stock.canPay`, anteprime Colonizza su `commands.colonizeCost`; passo D2c 🔶 PR aperta: cronaca salvata come dati, testo in `js/chronicle-text.js`) → 3 sistema visivo ✅ (palette **E · Plancia** — grafite neutra quasi monocroma, colore solo per stati e concetti, nessun glow; valori in `docs/AUDIT_2026.md` §8; token colore `--c-*`, CSS diviso in `css/parts/*`; **token di scala** `--fs-*`/`--sp-*`/`--radius-*`/`--z-*`/`--shadow-*`/`--scrim` (passo S1, UI_GUIDE §12: mai valori di scala scritti a mano, niente `em` per il testo); layout tablet rimandato per scelta dell'utente) → 4 GPU 🔶 (passo A ✅ mergiato, PR #364: sfera del pianeta in shader GLSL, `src/gpu/planet-sphere.js`, chunk caricato a richiesta, ripiego sul bake CPU senza WebGL2, misure in `docs/AUDIT_2026.md` §7d · passo A2 ✅ mergiato, PR #366: rumore 3D sul guscio sferico, bake CPU identico allo shader, zoom senza ridisegni durante il gesto, init senza long task, WebGL2 diretto al posto di PixiJS per la sfera, misure in §7e · fix UI mergiati, PR #367-#369: sovrapposizioni mappa, popup flotta, vista sistema (`docs/AUDIT_2026.md` §7b); poi galassia) → 5 Preact pannelli.

Dove questa sezione contraddice regole più sotto o in `UI_GUIDE.md`, vince questa sezione.

---

## Regole di lavoro

### R1 — Branch & PR

Prima di scrivere codice, **verifica sempre** lo stato del branch corrente e della sua PR:

- **PR aperta non mergiata** → continua a committare sullo stesso branch (i push aggiornano la PR esistente). Anche fix/polish restano lì. Niente moltiplicazione di branch durante la review.
- **PR mergiata** → apri un branch nuovo da `main` aggiornato (`claude/<slug>` come da istruzioni di sessione).

Eccezione: scope completamente diverso richiesto dall'utente → branch separato, dichiarando che sarà PR distinta.

Verifica pratica:
```
git branch --show-current
git fetch origin main && git log origin/main..HEAD --oneline   # vuoto = già in main
# + stato PR via mcp__github__list_pull_requests / pull_request_read
```

### R2 — UI

Prima di qualunque modifica a CSS, HTML strutturale o nuovi widget: leggi `UI_GUIDE.md`. Stessa autorevolezza di R1. In caso di conflitto tra UI_GUIDE e CLAUDE su temi UI, **vince UI_GUIDE**.

---

## Convenzioni codice

- **Namespace globale `ORION`**: i moduli `js/*.js` sono IIFE importati come side-effect, **in ordine**, da `src/entry.js` (unico `<script type="module">` di `index.html`). Un modulo nuovo = una riga `import '../js/<modulo>.js';` nella posizione giusta (l'harness dei test legge lo stesso elenco).
- **Moduli della simulazione per Impulso (passo D1):** `js/time.js` è solo l'orchestratore (pipeline del tick in ordine fisso, `advance`, prossimo evento, vittoria). Costanti in `js/sim-config.js` (`ORION.simConfig.CFG`), calendario in `js/calendar.js`, economia di colonia in `js/colony-econ.js`, popolazione in `js/colony-pop.js`, guerra lampo/incursioni/sconfitta in `js/warfare.js`, assedi in `js/siege.js`. Un passo nuovo del tick va nel modulo del suo tema e si chiama dalla pipeline di `time.js`.
- **Ciclo di gioco lato app (passo D2a):** timer/velocità, `runAdvance`, auto-pausa (`DEFAULT_AUTOPAUSE`) e ridisegni dopo il tick stanno in `js/app-loop.js` (`ORION.appLoop.*`); main.js aggancia solo i controlli. `ORION.time` espone solo l'orchestratore (`tick`, `advance`, `advanceToNextEvent`, `nextEventImpulsi`): calendario da `ORION.calendar`, costanti da `ORION.simConfig.CFG`, id da `ORION.idSeq` (un test vieta gli alias).
- **Autosave:** dopo un avanzamento del tempo si salva **solo** in `autosaveAfterAdvance` (app-loop.js), una scrittura per avanzamento; non aggiungere `persistGame` dopo `runAdvance`. Le azioni del giocatore che cambiano lo stato senza tick chiamano `persistGame` (main.js).
- **Pagamenti in risorse:** solo via `ORION.stock` (`canPay`, `pay(c, cost, {clamp})`, `refund(c, cost, rate)`, `payerKey(game, {fallback})`, `js/stock.js`). Crediti di tesoreria: `ORION.treasury`.
- **Disposizione/relazione di una civiltà:** si scrivono solo via `ORION.relations` (`js/relations.js`); un test lo verifica. La relazione effettiva resta `diplomacy.effectiveRelation`.
- **Simulazione headless:** creare partite con `ORION.newgame.create(seed, opts)` (niente DOM); avanzare con `ORION.time.advance(game, n)`. Lo stato di gioco non si muta dalla UI dopo il tick.
- **Render Canvas on-demand** (no rAF loop continuo): `ResizeObserver` + `devicePixelRatio` (cap 2.5).
- **Input unificato Pointer Events** (mouse + touch). Niente funzioni `hover`-only.
- **Persistenza preferenze UI** in `localStorage['orion.uiprefs']`/`orion.prefs` — **mai nel save di partita** (UI_GUIDE §9).
- **Schema save:** un campo di stato persistito si aggiunge **solo** a `STATE_FIELDS` in `js/save.js` (usato sia da `serialize` sia dal ripristino `applyPayload`). Nessuna migrazione: lo schema è 100 e non si bumpa finché non c'è un'esigenza reale. Il test round-trip in `tests/sim.test.mjs` verifica che salvare e ricaricare non cambi lo stato.
- **Azioni del giocatore che cambiano lo stato** vanno in `js/commands.js` (`ORION.commands.*`, ritornano `{ ok, reason, … }`), non negli handler di `main.js`. La UI chiama il comando e poi aggiorna cronaca/viste. Già comandi: `colonize`/`colonizeCost`, `assembleColonialFleet`, `renameFleet`, `payTribute`/`siegeTributeCost`. Ogni comando ha in `tests/sim.test.mjs` un caso ok, uno rifiutato e il controllo "stato invariato se rifiutato".
- **Eventi cronaca (passo D2c):** la cronaca si salva come **dati**: `game.chronicle[]` = `{ kind, impulso, cat, mod, data, snap?, target? }`, mai HTML (le voci HTML vecchie si scartano al load). Il testo si genera solo a schermo in `js/chronicle-text.js` (`ORION.chronicleText.render(entry, game)`, pura, senza DOM; escape lì). Evento del tick → `chronicleEvent(ev)` (main.js): `capture` + render "live" che congela in `snap` le letture di stato mutabile (rango di conoscenza, consigliere, nome stazione, ruoli) e restituisce gli effetti (`fx`: tutorial, mappa, sconfitta) che main.js esegue. Azione del giocatore → `chronicleAction('cmd-<nome>', { …testo grezzo })`, testo in `ACTIONS` del modulo; **mai** `pushChronicle(stringa)` (un test lo vieta). Ogni kind: ramo/voce in `chronicle-text.js` + etichetta in `KIND_LABELS` (main.js) + scelta auto-pausa in `DEFAULT_AUTOPAUSE` (`js/app-loop.js`, decisione #31). Testo identico al passato verificato contro `tests/golden/chronicle-text.json` (`tests/chronicle.test.mjs`).
- **Tutorial (#29):** aggiungere voci a `ORION.tutorial.LESSONS` + `fire(id)`/`openLesson(id)` ai punti rilevanti. Niente walkthrough — concetti, non istruzioni cliccabili.
- **Colonna sonora (`js/music.js`, catalogo + manifest `js/music-catalog.js`, CSS `css/parts/music.css`):** solo presentazione, preferenze in `localStorage['orion.music']` (mai nel save). I file audio (`.m4a` AAC) **non stanno nel repo**: il deploy su `main` usa la release `music-<hash del catalogo>`, e se non esiste la costruisce da sé (scarica da OpenGameArt con sha256, −19 LUFS, `scripts/music-release.cjs`) e la pubblica; se fallisce ripiega sull'ultima `music-*` o esce senza musica, senza far fallire il deploy. **Zero passi manuali:** cambiare i brani = modificare il catalogo e mergiare. Senza file il lettore si nasconde. Regole e crediti: `music/README.md` (solo CC0 / CC-BY).
- **CSS:** taglie, spaziature, raggi, livelli, ombre e scrim solo dai token di scala (`UI_GUIDE.md` §12). Confronto visivo prima/dopo: `node scripts/ui-shots.cjs <build> <dir>` + `node scripts/ui-diff.cjs <prima> <dopo>`.
- **Funzioni della shell condivise (`ORION.ui`):** `main.js` è un modulo ES del bundle, quindi le sue funzioni **non sono globali di `window`**. Se un altro modulo deve chiamarne una (`navigateView`, `openPlanet`, `renderLeftPanel`, …), si aggiunge all'elenco `ORION.ui = Object.assign(…)` in cima a `main.js` e si chiama `ORION.ui.<nome>`; mai `window.<nome>`/`root.<nome>`. Un test in `tests/sim.test.mjs` lo verifica.
- **Utility condivise:** `ORION.util` (clamp/lerp/smoothstep/escapeHtml) + `ORION.format` in `js/utils.js`. Non duplicare.

---

## Comandi utili

- `npm install` una volta. `npm run dev` (server locale con reload), `npm run build` (→ `dist/`), `npm test` (Vitest).
- **Golden replay** (`tests/golden.test.mjs`): 3 seed × 3000 Impulsi, hash per sezione del save vs `tests/golden/baseline.json`. Un refactor NON deve cambiarlo. Se una modifica cambia il gameplay di proposito: `npm run golden:write` + spiegare nel commit quali sezioni cambiano e perché.
- Assedi: `tests/siege.test.mjs` (36 scenari deterministici colonia/stazione vs `tests/golden/siege-baseline.json`).
- Test mirati: `tests/sim.test.mjs` (harness `tests/harness.cjs`: contesto vm isolato, `load()` → `ctx.ORION`). Test storici in `tests/legacy/` (girano sotto Vitest).
- **Smoke end-to-end:** `npm run build && node scripts/smoke.cjs dist` (lavorare su `dist`: i sorgenti `.` falliscono per i MIME dei moduli) — Playwright, seed fisso: tutte le viste, linguette della plancia, plancia colonia, modali (chiusura con X/Esc/scrim), Impulsi, reload; controlla errori JS, misure zero, sovrapposizioni, scroll orizzontale; `--size 1024x768`, `--shots <dir>`, `--verbose`; bug noti tollerati nella lista `KNOWN_ISSUES` dello script (`--strict` li fa fallire). Da far girare a entrambe le risoluzioni prima e dopo ogni fetta di D2.
- Deploy: GitHub Action `.github/workflows/deploy.yml` (test + build + Pages). Richiede Settings → Pages → Source = "GitHub Actions".

---

## Stato moduli (sintesi)

✅ M01-M17 mergiati in main (schema 32). 🔶 M18 Reputazione/ICG (in conclusione, consegna a fette: reputazione + ICG + bridge figure già in main) · 🔶 M19 Spionaggio (Fase A+B: modulo `js/espionage.js` — "Operazione coperta" legata alla presenza flotta, Infiltrazione + Sabotaggio + Furto, esito deterministico, effetti via façade M18 `reputation.applyAndRecord`, bottino furto nel cluster via treasury · Intel grigia Mekhari §6e in `js/mekhari.js`: canale remoto a pagamento, dossier cap "parziale" · Infiltrazione svela il preavviso reale di tradimento via `diplomacy.betrayalOutlook` §11 + lezione tutorial `espionage`. Manca: controspionaggio/bidirezionalità) · ⬜ M20 Polish/bilanciamento/UI vittoria/calibrazione soglie (in coda: ritaratura incidenti di viaggio, `docs/AUDIT_2026.md` §7c; modello di forza militare IA, `docs/AI_FORZA_MILITARE.md`). Per dettagli, fasi, decisioni numerate (#1..#91) e parametri: `docs/CLAUDE_FULL_ARCHIVE.md`.

---

## Riferimenti

- Decisioni numerate + stati moduli dettagliati: `docs/CLAUDE_FULL_ARCHIVE.md`
- Design del gioco: `ORION_EMPIRES_GDD.md`
- UI: `UI_GUIDE.md`
- Modalità di gioco e vittoria: `MODALITA_GIOCO.md`
