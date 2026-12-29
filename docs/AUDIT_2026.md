# Audit Revisione 2026 — Fase 0

> 2026-11-20 · branch `ccr-ebe5f6a7-lkggtd` · HEAD = main dopo PR #357 (schema 32).
> Sola lettura: nessun file di gioco modificato. Quattro passate parallele (architettura,
> duplicazioni, rendering/prestazioni, CSS/UI) + screenshot Playwright (1920×1080, 1440×900, 1024×768).
> Certezza: **[C]** certo (misurato/verificato nel codice) · **[P]** probabile · **[I]** ipotesi.
> Decisioni di riferimento: sezione "Revisione 2026" di `CLAUDE.md`.

---

## 0. Sintesi in 8 punti

1. **La simulazione è già quasi pura.** Tutti i moduli tranne `main.js` si caricano in Node senza DOM e `time.advance` gira [C]. Il debito vero è in `main.js` (19.7k righe) e nel CSS.
2. **La UI costa ~99% di ogni Impulso.** Sim 0.13–0.17 ms/tick; `runAdvance` 45–77 ms in jsdom (proporzione, non assoluto). Plancia dx e sx vengono ridisegnate **2 volte per Impulso** [C].
3. **Bug reali emersi** (sez. 5): presidi persi al reload (B1, verificato), flotte IA che usano l'Iperguida del giocatore (B3, verificato), probabilità d'incidente mostrata ≠ usata (B4).
4. **Niente livello comandi:** 95 `persistGame()` = 95 punti in cui la UI muta `ORION.game` direttamente, con regole di gioco inline (costo coloni, tributo d'assedio, rinomina flotte) [C]. Blocca il golden replay.
5. **Stato duplicato a mano in 4 posti** (default in newGame · serialize · migrate · restore campo-per-campo) — causa diretta di B1 [C].
6. **Rimovibile subito o col reset save:** ~1.500 righe di migrazioni/legacy + ~470 righe layout telefono + ~550 righe CSS morto [C/P].
7. **Sistema visivo frammentato:** 2 palette che convivono (token ≠ UI_GUIDE), 72 font-size distinti, ~1.400 colori hardcoded, 20 famiglie di chip, 14 overlay con scrim diversi, variabili CSS usate ma mai definite (`--c-text-dim` ×25 → colore silenziosamente ereditato) [C].
8. **Grafica:** il Canvas 2D è al suo limite espressivo (glow = `shadowBlur`, nebulose piatte, sfera pianeta statica bakeata in **271 ms** sul main thread). Il guadagno di PixiJS è **qualità a parità di costo**, non FPS (galassia di soli 80–120 sistemi) [C/P].

---

## 1. Architettura

### 1.1 `main.js` — cosa contiene (estratto)

| Righe | Contenuto | Natura |
|---|---|---|
| 671-1150 | `newGame` + **idratazione save campo-per-campo** (846-1010) | logica fuori posto |
| 2224-4370 | Vista Pianeta (7 tab) + **colonizzazione** (3441-3960, costi inline) | UI + logica |
| 8061-8968 | Guerra/assedi: `siegeTributeCost`, `handleSiegeTribute` muta `truceUntil` | UI + logica |
| 10355-10750 | Helper flotta + `maybeAutoRenameFleet` (muta `fleet.name`) | UI + logica |
| 10751-12432 | Dettaglio flotta (~1.680 righe in un pannello) | UI |
| 13028-13857 | Loop di gioco, autopausa, `runAdvance` | app loop (✅ D2a: `js/app-loop.js`) |
| 13858-14731 | `chronicleEvent`: evento → HTML (~870 righe) | presentazione |
| 18557-19083 | Save/cloud modal, `migrateLegacyCrewIds`, `enterGame` | I/O + migrazione |
| 19549-19732 | Navigazione mobile (eliminabile) + boot | UI |

~55 proprietà volatili di stato UI appese a `ORION` (`openPlanetKey`, `dxTab`, `_currentView`…) e preferenze su 4 chiavi `localStorage` diverse [C].

**Scomposizione proposta** (dettaglio nel report architetturale, sintesi):
`sim/newgame` · `sim/hydrate` · `sim/commands/{colonize,siege,fleetNaming,…}` · `app/loop` · `app/invalidate` · `ui/store` · `ui/prefs` · `ui/chronicle/{classify,format,store}` · `ui/views/*` · `ui/panels/*` · `ui/popups/*` · `ui/{journal,save-modal,main-menu}`.

### 1.2 Dipendenze
- Nessun modulo usa un altro al load: l'ordine degli `<script>` è già violato (fleet usa time/ai/combat caricati dopo) e funziona solo per binding pigro [C]. → In ES modules usare `import * as X`, non destructuring.
- Cicli: nucleo fortemente connesso `ai ↔ fleet ↔ diplomacy ↔ combat ↔ time`; anche `save ↔ cloud`, `diplomacy ↔ reputation` [C].
- Strati invertiti: `time.currentDSHtml` restituisce markup; `fleet.CLASS_ICON` colori hex; `tutorial.js` mescola stato e DOM; `crew-roster.js` è UI caricata tra la logica [C].
- Global invece di parametro: `time.advance()` non prende `game` (2562), `fleet.js:482`, `trade.js:201` [C].

### 1.3 Moduli di simulazione sovradimensionati
- `time.js`: orchestratore di ~30 sottosistemi **e** proprietario di economia colonie (~800 righe) e guerra/assedi (~1.000 righe) [C]. → `colony-econ`, `warfare`, `tick-pipeline` con fasi esplicite.
- `fleet.js` (3.6k): pathing + logistica + manutenzione + ordini + colonizzazione + dati visuali [C].
- `ai.js`: generazione civ + intel + guerra + stima forze [C].

### 1.4 Bloccanti per il golden replay
1. Creare una partita richiede `main.js` [C].
2. I comandi del giocatore non hanno API [C].
3. `runAdvance` muta lo stato dopo il tick (`dispatch.recordMemoria`, main.js:13802) → headless ≠ UI [C].
4. `game.chronicle` salva **stringhe HTML** [C].
5. La selezione UI (`state.selectedId`) finisce nel save [C].

---

## 2. Logiche duplicate e stato parallelo

| Concetto | Varianti | Note |
|---|---|---|
| Durata viaggio | **5** (fleet reale, stima wizard, aifleet, stima UI con 1.1 hardcoded, expedition legacy) | la stima del wizard ignora Navigatore/FSP → diverge dal reale [C] |
| BFS sul grafo | 7+ (fleet ×3, station, anomaly ×2, main) | → `graph.bfs` unico [C] |
| Assedio colonia vs stazione | copia-incolla ~80 righe con **2 divergenze** (chi conta, esito al cap 12 round) | divergenze probabilmente non volute [P] |
| Potenza `hp + fp×8` | 3 (+1 senza veteranità) | [C] |
| canPay/pay stock | 6 (una clampa a 0, le altre no); 33 scritture dirette `stock[k]=` | [C] |
| Reputazione | 3 canali di scrittura; colony-figure salta storico e soglie | default 50 hardcoded 10+ volte [C] |
| ICG / disposizione / relazione | 7 / 4+22 / ~17 punti di scrittura senza setter | [C] |
| Helper "presenza giocatore nel sistema" | 6 con semantiche leggermente diverse | [C] |

**Stato parallelo** [C]: S1 lista campi in 4 posti · S2 `civ.planets`/`civ.systems` · S3 `ships[kind]` vs `shipReserve` · S4 colonizzazione in 4 strutture · S5 identità home in 5 campi · S6 sistema in `systemId` + prefisso chiave (parsing ripetuto 36 volte) · S7 `commander` legacy + `officers[]`.

**Utility non consolidate** [C]: `civById` ×5 (+~65 find inline), `sysName` ×10, clamp inline ×81 (vs 7 usi di `util.clamp`), `pickWeighted` ×4, **4 hash di stringa diversi** (unificarli cambia gli esiti → decisione di gameplay, non refactor).

---

## 3. Rendering e prestazioni

### 3.1 Canvas (contatori su contesto finto, 1280×760) [C]
| Vista | JS/frame | Note |
|---|---|---|
| Galassia | 1.5–2.0 ms | 14 gradienti radiali + 32 lineari, 346 fillRect, `shadowBlur` per nodo, testo stroke+fill per etichetta |
| Sistema | 1.1 ms | pianeti vettoriali ridipinti ogni frame, RNG ricreato ogni frame |
| Pianeta | 0.5 ms dopo bake | **bake sfera 271 ms**, `openPlanet` 370–550 ms sul main thread (misura audit). Rimisurato 2026-12-14 su Xeon 2,3 GHz: bake 56–113 ms, `openPlanet` 74–102 ms. **Dopo Fase 4 (GPU): `openPlanet` 5–8 ms**, vedi §7d |

- Costi GPU/raster nascosti: `shadowBlur`, gradienti grandi in `lighter` a DPR 2 [P]; **33 `backdrop-filter`** sopra un canvas che si ridisegna → probabile collo su tablet [I].
- La mappa si ridisegna a **ogni Impulso** via `persistGame` anche se nulla di visibile è cambiato [C].

### 3.2 PixiJS — dove rende
| Vista | Riusabile | Da riscrivere | Guadagno |
|---|---|---|---|
| **planet-view** | interazione minima | noise → shader GLSL (~400 righe) | **massimo**: sfera rotante, nuvole animate, atmosfera, zero blocco 271 ms, risoluzione libera |
| galaxy-map | proiezione/camera/input/picking ~1.100 righe | `_draw*` ~1.650 righe | bloom, nebulose a rumore, rotte animate, BitmapText |
| system-view | ~500 righe | ~1.000 righe | pianeti/corone in shader |

→ Stato: pilota **planet-view fatto** (2026-12-14, §7d). **Pilota consigliato: planet-view** (isolato, rischio minimo, salto visivo più evidente), poi galaxy-map. (Correzione rispetto alla proposta iniziale "pilota = galassia".)

### 3.3 UI DOM [C]
- Pattern: stringa HTML → `innerHTML` → riaggancio listener (356 `addEventListener`, 168 `querySelectorAll().forEach` in main.js).
- Per Impulso con pianeta aperto: 2× `renderDxPanel`, 2× `renderLeftPanel` (40/41 in 20 tick).
- La plancia dx si ricostruisce a ogni Impulso **senza preservare scroll/focus/select aperti** → interazione disturbata col tempo che scorre [P].
- `renderDxPanel` modifica temporaneamente i global `openPlanetKey/currentPlanet/planetTab` per riusare un altro renderer [C].

### 3.4 Simulazione [C]
- 5000 tick: media 0.13–0.17 ms, p99 < 0.81 ms. Top: `ai.tick`, `aifleet.tick`, `system.generate` (rigenerato dal seed ogni tick per ogni colonia, senza memo), `cohesion.tick`.
- Autosave a **ogni Impulso** (+ push cloud schedulato).
- Manca un benchmark di fine partita con giocatore attivo [C].

---

## 4. CSS e sistema visivo

- `style.css` 10.041 righe / 2.378 regole, ordinato per **cronologia dei moduli**, non per livello [C].
- **Token:** 39 definiti, 6 morti. Valori letterali: 756 rgba + 669 hex (vs 108 `rgb(var())`); `--c-accent` riscritto a mano 144 volte [C].
- **Scale assenti:** 72 font-size distinti (UI_GUIDE ne prevede 7), 51 sotto il floor 0.70rem; 183 valori di spaziatura; 27 radius; 62 ombre; 23 z-index [C].
- **Variabili mai definite:** `--c-text-dim` (25 usi senza fallback), `--c-amber`, `--c-muted`, `--font-mono`… → dichiarazioni invalide [C].
- **Due palette:** UI_GUIDE dice ambra `#f0a868`, verde `#6fe0b8`…; i token dicono `#ff9d3c`, `#4fe08a`… ed entrambe sono usate [C].
- **Classi morte:** 82 (~550 righe), incluso tutto `fleet-wizard__*` e il "canonico" `.lp-section__head` di UI_GUIDE §6 [P].
- **Varianti dello stesso componente** [C]: chip 20 famiglie · badge 14 · header di sezione 42 · card/item 28 · overlay 14 (scrim e blur tutti diversi) · bottoni 13 modificatori + 39 classi parallele · stati `is-ok`/`--ok`/`--good`/`--bad`/`--danger` mescolati.
- **Icone:** catalogo SVG sano (79 icone), ma 460 glyph Unicode ancora nel markup, di cui 33 emoji vietati da §3; `uiIcon()` implementato 3 volte [C]. Il subset font non copre il greco (Ω Φ Κ Ι) [P].
- `!important` solo 6, specificità sana: il problema è la **dispersione**, non la cascata [C].

### 4.1 Osservazioni dagli screenshot
- **1920×1080** (`audit-2026/desktop-galassia.png`): layout regge, mappa ~60% larghezza. Galassia piatta (wireframe + etichette), usa metà dell'area utile.
- **1440×900** (`1440-pianeta.png`, `1440-dashboard-overlap.png`): testi sovrapposti (titolo pianeta/briciole, "POPOLAZ."/"MORALE" in dashboard, etichette regioni), popup contestuale sopra il pannello popolazione.
- **1024×768 tablet** (`tablet-sistema.png`): sidebar ≈ 2/3 dello schermo, mappa ~260px, risorse sparite dall'header → **layout tablet da ripensare** (sidebar collassabili / a overlay).
- Rumore visivo: riquadri dentro riquadri, Orbitron usato anche su testo corrente, emoji mescolati a SVG.

---

## 5. Bug emersi (da correggere prima o durante la Fase 1)

| # | Bug | Stato | Effetto |
|---|---|---|---|
| B1 | `game.garrisons` non serializzato né ripristinato | **[C] verificato** | presidi persi a ogni reload |
| B2 | `game.occupations` cancellato da `garrison.ensure` ma ancora serializzato/letto dalla UI | [C] | stato zombie |
| B3 | `fleet.tempoLeg` legge `hyperMul(ORION.game)` → usato anche da `aifleet.legEta` | **[C] verificato** | flotte IA accelerate dall'Iperguida del giocatore |
| B4 | Esplorazione mostra `expedition.accidentChance` (modello M07), il tiro usa `fleet._accidentChanceForTravel` | [C] | probabilità mostrata ≠ reale |
| B5 | `research.payerColonyKey` usa `homePlanetKey`, il commento e `dispatch` usano la capitale | [C] | pagatori diversi se la capitale si sposta |
| B6 | `--c-text-dim`, `--c-amber` mai definite | [C] | ~30 dichiarazioni colore invalide (focus outline invisibile a `style.css:9980`) |

B3 e la risoluzione delle divergenze d'assedio **cambiano il gameplay** → decisione esplicita dell'utente, fuori dal "gameplay congelato".

**Stato (Fase 1, 2026-11-20):** B1–B6 corretti con test (`tests/sim.test.mjs`). Emerso durante il lavoro:
B7 — le 4 fazioni "Costanti" nascevano dopo la normalizzazione delle civiltà e ricevevano i default
(`knowledge`, `interactions`, `phaseSince`) solo al primo load → stato diverso prima/dopo un reload. Corretto;
il test di round-trip save (3 seed × 2000 Impulsi) ora lo impedisce. Nota B4: lo scarto era grande
(pericolo 24: mostrato 5%, reale 45%) → la calibrazione del rischio reale è materia di bilanciamento (M20).

---

## 6. Sicurezza / esterni

- `js/cloud.js` contiene URL + chiave anon Supabase in chiaro, senza auth; **il repository è pubblico** [C]. Chiunque può leggere (e, a seconda delle policy RLS non verificate, scrivere) la tabella `saves` [P]. Rischio basso (solo save di gioco) ma da decidere: tenerlo, proteggerlo, o toglierlo col reset.
- Il cloud è anche l'unica chiamata esterna a runtime, in contrasto con il vecchio principio "no chiamate esterne" [C].

---

## 7. Piano proposto (ordine aggiornato dall'audit)

**Fase 1 — Fondamenta (nessun cambio visibile)**
1. Vite + struttura `src/`, deploy GitHub Action (Settings → Pages → "GitHub Actions": click manuale dell'utente).
2. `time.advance(game, n)` con parametro esplicito; `recordMemoria` dentro la pipeline del tick.
3. `sim/newgame` estratto da `main.js`; harness Vitest headless; **golden replay** (seed + comandi → hash stato).
4. Fix B1, B2, B4, B5, B6 (non cambiano il gameplay inteso). B3 in attesa di decisione.

**Fase 2 — Schema pulito e potatura**
5. Nuovo schema save: un unico descrittore campi→default usato da newGame/serialize/load (elimina S1). Cronaca salvata come `{kind,data}`, niente HTML né selezione UI nel save.
6. Rimozione catena `migrate` + rami legacy (~1.500 righe), layout telefono (~470), CSS morto (~550).
7. Livello comandi `sim/commands/*`; consolidamento utility (`graph.bfs`, `legDuration`, `canPay/pay`, façade rep/ICG/disposizione/relazione).

**Fase 3 — Sistema visivo**
8. Decisione palette unica + token di scala (`--fs-*`, `--sp-*`, `--radius-*`, `--z-*`, `--scrim`, `--shadow-*`) esportati anche verso JS/Pixi. Aggiornamento `UI_GUIDE.md`.
9. Split CSS per livello (tokens/base/layout/components/views).
10. Layout tablet ripensato (sidebar collassabili).

**Fase 4 — Grafica WebGL**
11. Pilota PixiJS su **planet-view** (shader), poi galaxy-map, poi system-view.

**Fase 5 — UI a componenti**
12. Preact: prima i componenti più duplicati (Chip/Badge, Overlay, SectionHead, ItemCard, Button), poi plancia dx (render incrementale, stato preservato), sx, viste.

---

## 7b. Stato Fase 2 (2026-11-20)

Fatto: layout telefono rimosso · schema save 100 con `STATE_FIELDS` unico (save.js 1045→432 righe), migrazioni
e rami legacy rimossi (sistemi V1, spedizioni M07, migrazioni comandanti/diario/vittoria/anomalie/governatore,
colonizzazione senza flotta) · motore d'assedio unico (cap 12 round uniformato, scenari in `tests/siege.test.mjs`)
· `js/commands.js` (colonizzazione, tributo) + `js/fleet-naming.js` · `galaxy.bfsPath`, `util.civById`.
Netto: circa −2.600 righe JS/CSS/HTML.

Rimandato (motivo): ~~cronaca come `{kind,data}`~~ (D2c) ·
`legDuration` unico (cambia le probabilità d'incidente reali: decisione di gameplay) · ~~`canPay/pay` unico~~ (D1) ·
~~façade disposizione/relazione~~ (D1; reputazione/ICG hanno già `reputation.change`) · scomposizione `main.js`
(~~`time.js`~~: D1).

Passo D1 — semplificazione della simulazione (2026-12-15, PR su `claude/d1-sim-semplificazione`):
- `time.js` 2.742 → 507 righe, resta l'orchestratore (pipeline del tick, `advance`, prossimo evento, vittoria).
  Blocchi spostati senza cambi di logica in `sim-config.js` (CFG, CLASS_BIAS), `calendar.js`, `colony-econ.js`,
  `colony-pop.js`, `warfare.js`, `siege.js`. `ORION.time.*` conserva alias con gli stessi riferimenti per main.js
  (da togliere al passo D2); gli altri moduli usano già i nuovi namespace.
- Pagamenti: `js/stock.js` (`canPay`, `pay` con opzione `clamp`, `refund` esatto o `floor(costo × rate)`,
  `payerKey` con ripiego `operational`/`home`) al posto di planet/governor/research/trade/station/commands/dispatch.
  Separati di proposito: crediti di tesoreria (cluster, 2 decimali), rifornimento viveri (carico parziale),
  saccheggio e flussi passivi (frazioni dello stock), tributi diplomatici. I `canPay` locali di main.js delegano a `stock.canPay` (D2b).
- Disposizione/relazione: `js/relations.js`, unico punto di scrittura (50 punti convertiti, ognuno col suo limite
  esplicito); un test vieta nuove scritture dirette fuori da relations.js/main.js. Le letture dirette restano.
- Rami morti rimossi: `time.autoPauseIfRunning` (reputation), `diplomacy.adjustDisposition` (aifleet, espionage):
  nessuno dei due è mai esistito.
- Bug preesistente trovato e **non** corretto (cambierebbe il gameplay): `diplomacy.payTribute/receiveTribute` e i
  controlli di capienza dei tributi usano `colony.met/en` invece di `colony.stock.*` (e `game.capitalKey`, inesistente):
  il tributo pagato non scala nulla, quello ricevuto finisce in un campo che nessuno legge. Decisione dell'utente.
  ✅ Corretto (2026-12-17, approvato dall'utente): i controlli sommavano 0, quindi in realtà ogni accettazione a pagamento
  (ultimatum, controfferta, soccorso, dono di buona fede) era **rifiutata**; ora pagamento proporzionale su `colony.stock` con
  clamp a 0, tributo dei vassalli alla colonia di `stock.payerKey`. Golden e assedi invariati (il replay non paga né riceve tributi).
- Misure: golden e 36 assedi invariati; verifica estesa 6 seed × 5000 Impulsi (eventi + save con cronaca) identica.
  Benchmark (stessa macchina, 3 coppie alternate, 30.000 tick): media 0,23–0,39 → 0,23–0,37 ms, p99 1,08–1,70 →
  0,97–1,65 ms: nessun peggioramento (differenza nel rumore). Righe JS: +258 nette (9 file nuovi con intestazione;
  il guadagno è di struttura, non di volume).

Passo D2a — ciclo di gioco fuori da main.js (2026-12-19, PR su `claude/d2a-ciclo-di-gioco`):
- `js/app-loop.js` (`ORION.appLoop`): timer e 7 velocità, preferenze del timer, `runAdvance`, `manualAdvance`,
  `playTick`, auto-pausa (`DEFAULT_AUTOPAUSE`, `shouldAutoPause`), interpolazione della data, invalidazioni dopo il
  tick. Codice spostato senza cambi di logica; le funzioni della shell che servono passano da `ORION.ui.*`.
  In main.js restano l'aggancio dei controlli (`initTimeControls`), il loro disegno e l'overlay d'auto-pausa.
  main.js 18.754 → 18.286 righe.
- Alias `ORION.time.*` di D1 tolti: i chiamanti usano `ORION.calendar`, `ORION.simConfig.CFG`, `ORION.colonyPop`,
  `ORION.colonyEcon`, `ORION.warfare`. Su `ORION.time` restano solo `tick`, `advance`, `advanceToNextEvent`,
  `nextEventImpulsi`. `nextSeqId/nextCrewId` (contatore id in `game.idSeq`) spostati in `js/id-seq.js`
  (`ORION.idSeq.next/nextCrewId`): non sono dell'orchestratore. Un test vieta il ritorno degli alias.
- Autosave: c'era già un solo punto dopo il tick (`persistGame` in fondo a `runAdvance`); gli altri `persistGame`
  seguono azioni del giocatore senza tick e restano. Ora il punto unico è `autosaveAfterAdvance` in app-loop.js,
  con un contatore di scritture (`ORION.appLoop.stats`) verificato da un test.
- Misure (Chromium headless, partita a 230 Ι, 5 slot pieni, store 148 KB): `save.autosave` mediana 1,2 ms (max
  2,7 ms); `runAdvance(1)` mediana 10,3 ms, quindi l'autosave pesa ~12% di un avanzamento. A 32× il timer fa ~1 Ι/s
  (intervallo `max(100 ms, 30 s/32)`): 6 s di gioco = 6 Impulsi = 6 scritture. Nessun raggruppamento: costo
  trascurabile e un reload, anche a timer acceso, riprende dall'ultimo Impulso (verificato).
- Preesistente, non toccato: il push cloud (`cloud.schedulePush`, debounce 5 s) a 8× o più viene rimandato a ogni
  Impulso e parte solo dopo la pausa.

Passo D2b — azioni del giocatore in `js/commands.js` (2026-12-20, PR su `claude/d2b-comandi`):
- Verifica iniziale: colonizzazione (`doColonize` → `commands.colonize`) e tributo d'assedio
  (`handleSiegeTribute` → `commands.payTribute`) erano **già** comandi dalla Fase 2; in main.js restavano solo UI.
- Spostati: assemblaggio della flotta coloniale del quick path (`commands.assembleColonialFleet`: crea flotta,
  1 Pioniere, 4 equipaggi, scioglie la flotta se un'assegnazione fallisce; stessi controlli e messaggi, stesso
  ordine) e rinomina flotta (`commands.renameFleet`: trim, max 40, nome vuoto rifiutato). `runQuickColonize` e
  l'handler `rename-save` ora chiamano il comando e mostrano toast/ridisegni.
- `canPay` locali di main.js (cantieri, stazioni) delegano a `ORION.stock.canPay` con lo stesso costo di prima.
- Anteprime "Colonizza" (pannello pianeta, scheda sistema, barra contestuale corpo e pianeta) **allineate a
  `commands.colonizeCost`** su richiesta dell'utente: prima avevano una regola propria (moltiplicatore
  `homeColonized && !isHomeBase && !homeInTrouble`, stock a zero se la home non è colonizzata, in 3 casi su 4
  nessun arrotondamento). Ora chiamano `colonizeCost(g, planet, null)`: stesso moltiplicatore, costi e arrotondamento
  del comando. Cambia solo quando il bottone è attivo (UI), non la simulazione: golden invariato. Resta
  un'approssimazione voluta: senza flotta scelta l'anteprima fa pagare la home e non conta i coloni; il picker
  ricalcola sulla colonia d'origine della flotta e sul carico reale.
- `station.nextId`: tolte 3 righe irraggiungibili dopo il `return`.
- Fix (richiesto dalla sessione MAIN dopo la segnalazione in questa PR): due handler di main.js chiamavano
  `render()`, che a quel livello non esiste (vive solo dentro altre viste), quindi dopo aver salvato lanciavano un
  ReferenceError e la vista non si aggiornava. Erano il dono diplomatico (ora `updateGlobalResourceHud()` +
  `renderCivView(stage)`, come `runDiplomacyAction`) e le azioni sul fenomeno (ora HUD risorse + `renderLeftPanel()`,
  il popup era già ridisegnato). Un test statico in `tests/sim.test.mjs` (parser di rollup) vieta in tutti i
  `js/*.js` le chiamate a funzioni annidate non visibili dallo scope della chiamata. Verificato con Playwright:
  prima `render is not defined`, dopo nessun errore.
- **Trovato, non corretto (cambia il gameplay):** in `js/diplomacy.js` (~863, `tick`) l'esecuzione di un tradimento
  usa `civ` invece di `c` → ReferenceError dentro il tick. Riprodotto headless: l'Impulso si interrompe dopo aver già
  messo la relazione in guerra e tolto il preavviso, ma prima di reputazione, trattato di passaggio ed eventi in
  cronaca. Il golden non passa da questo ramo.
  **Corretto (2026-12-20, cambio di comportamento approvato):** `civ` → `c`; test di regressione in
  `tests/diplomacy-betrayal.test.mjs` (guerra, −`REP_ON_BREAK_ALLIANCE`, trattato rotto, eventi
  `diplo-passage-broken`/`diplo-betrayed`/`diplo-war`, tick e batch completi) + controllo statico
  (`tests/free-identifiers.cjs`): nessun `js/*.js` usa un nome locale fuori dal suo scope. Nessun altro caso trovato.
- Test: 7 casi nuovi in `tests/sim.test.mjs` (ok, rifiutato con `reason`, stato serializzato identico dopo il
  rifiuto, per colonize/payTribute/assembleColonialFleet/renameFleet; un test vieta `fleet.name =` e il
  ricalcolo `stockHome.x >=` in main.js). Golden invariato; smoke `--strict` verde a 1920×1080 e 1024×768; prova a
  mano con Playwright di quick-colonize e rinomina dalla UI.
- Preesistente, non toccato: a Impulso 0 la capitale è in Insediamento, il quick path la esclude e il toast dice
  «manca equipaggio» anche con 4 esploratori in accademia (messaggio fuorviante).

Passo D2c — cronaca salvata come dati (2026-12-20, PR su `claude/d2c-cronaca-dati`):
- Formato: `game.chronicle[]` = `{ kind, impulso, cat, mod, data, snap?, target? }`. `data` è la proiezione
  dell'evento sui soli campi che il testo legge (testo grezzo e numeri; pianeta/colonia/figura/rapporto ridotti ai
  campi usati); `snap` congela all'emissione le letture di **stato mutabile** che il testo faceva al volo (rango di
  conoscenza di una civiltà per la misteriosità #34, consigliere in carica, nome di una stazione, etichette di ruolo
  di Comandante/figura, nome di una civiltà per id). Senza `snap` il testo di una voce vecchia cambierebbe nel tempo
  (es. "una potenza ignota" che diventa il nome vero dopo il contatto): con i dati "puri" non sarebbe più identico.
  Nomi di sistemi/pianeti e sigle di regione si rileggono dalla partita (derivano dal seed).
- `js/chronicle-text.js` (IIFE, prima di save.js): `capture(ev)`, `render(entry, game, {live, src})` → `{ html, mod,
  fx }` (pura, nessun DOM), `html(entry, game)` con cache per voce, `entry(kind, impulso, data)` per le azioni.
  Contiene il corpo ex `_chronicleEventBody` (~850 righe, port meccanico: `pushChronicle` → risultato, tutorial/mappa/
  ultima battaglia/sconfitta → effetti dichiarati `fx` eseguiti da main.js solo all'emissione) e gli helper di formato
  (tag regione, nomi da chiave, glifi risorsa, unità DS, testi del Consiglio): main.js delega, nessuna copia.
- Le 30 `pushChronicle('<html>…')` composte a mano negli handler di main.js (+ la voce di benvenuto) sono diventate
  kind a dati: `game-start` e 30 `cmd-*` (`chronicleAction(kind, data)`), con etichetta in `KIND_LABELS` e `false`
  in `DEFAULT_AUTOPAUSE` (non nascono dal tick, non pausano mai). **Testo ad hoc residuo: zero**, nessun kind
  generico `note`. Un test vieta `pushChronicle(stringa)` in main.js.
- `reputation.js` già scriveva voci a dati (`rep-threshold`/`icg-threshold`) ma senza testo: la cronaca mostrava
  "undefined". Ora hanno una frase con le etichette di fascia di reputation.js e il verso ("Reputazione sale: fascia Neutrale → Stima", "Indice di crisi (ICG) scende: …"), approvata dalla MAIN: **unica differenza visibile**. Un test verifica che nessuna voce reale (3 partite × 3000 Ι, kind sintetici a campi pieni, azioni, soglie) mostri "undefined"/"NaN".
- Partite in corso: al caricamento si scartano le voci HTML e le vecchie voci di reputazione senza `data` (niente
  conversione, decisione utente); se la cronaca resta vuota riparte dalla voce di benvenuto. Schema 100 invariato.
- Verifica testo identico: baseline `tests/golden/chronicle-text.json` catturata dal codice di main@6bb1f7d prima del
  cambio — 174 kind × 4 varianti di campi (pieni, civiltà avvistata, civiltà ignota, evento vuoto: 696 casi, anche i
  kind "rumore") + eventi reali di 3 partite × 3000 Ι (hash dell'HTML, mod, sezione, target). Identico tutto, salvo
  le due soglie sopra. Nel browser: stessa partita (seed fisso, 40 "prossimo evento") prima/dopo → HTML della lista
  cronaca identico byte per byte, live e dopo reload; `ui-shots` + `ui-diff` 0,00% su 23 viste a 1920×1080 e 1024×768.
- Misura: cronaca nel save, 40 voci a Ι 6904, **10.262 → 7.205 byte (−30%)**.
- Golden invariato senza `golden:write`: `tests/golden/replay.cjs` esclude già la sezione `chronicle` (che nella
  simulazione headless contiene solo le soglie di reputazione). Ora che è a dati si potrebbe includerla: rigenera la
  baseline, va deciso a parte.
- Limiti: i 30 `cmd-*` sono porting riga per riga verificati con un test (testo non vuoto, niente
  `undefined`/`NaN`, etichetta e auto-pausa presenti), **non** confrontati col vecchio codice (servirebbe la UI
  per ogni handler). Una voce si rigenera a schermo: se in futuro cambia una frase nel modulo, cambia anche nelle
  voci già salvate (voluto: il save contiene fatti, non testo). Inserimento DOM "live" (cronaca aperta sulla stessa
  sezione): ora passa da `chronicleEntryHtml`, l'ordine delle classi del `<li>` cambia (nessun effetto CSS).

Fix vista sistema (2026-12-15): hit-test con priorità all'oggetto puntiforme più vicino (pianeti, lune, marker
anomalia) sulle cinture; anomalie selezionabili (scheda info). Anomalie riposizionate a valle in `system.js` lontano da
cinture/corpi/altre anomalie, senza nuove chiamate rng (97/366 spostate su 4 seed, mediana 0,07; golden invariato;
`generate` +0,05 ms). Etichette piazzate a fine frame senza sovrapposizioni (pianeta > anomalia > flotta > luna >
cintura; lune nascoste se non c'è posto, riappaiono con lo zoom); frame ~1 ms, differenza nel rumore. `docs/fix-ui/`.

Fix sovrapposizioni mappa (2026-12-15): la riga d'aiuto `.galaxy-hint` è una fascia propria in fondo alla mappa
(`--map-hint-h`, canvas e plance finiscono sopra); la action bar sta sopra la fascia e, con la plancia colonia aperta,
si aggancia in riga nella fascia libera in alto; larghezza max in % del viewport (non `vw`). Lo smoke verifica le
collisioni. Screenshot prima/dopo in `docs/fix-overlap/`. A 1024×768 il centro è largo 264 px: la plancia colonia
lì resta illeggibile (layout tablet, rimandato).

Fix popup flotta (2026-12-15): `.fleet-info-popup--fleet` (tue flotte + contatti IA) in rem dalla scala §2/§3: etichette
9,3→12,2 px, valori 11,3→14,1, bottoni 10,0→13,1, icone navi 13→18; riquadro 260→320 px; posizione dalla misura reale
(non più stima fissa), sempre in vista a 1920×1080 e 1024×768. Il popup Fenomeni resta invariato. Screenshot in `docs/fix-ui/`.

Fix Cantieri & Squadre (2026-12-15): tab Forze divisa in tre gruppi con intestazione propria — *A terra* / *Presenti*
(inventario, card piena e conteggio ×N in pill), *In cantiere* / *In addestramento* (nascosti se vuoti: il chip
Cantieri/Addestramenti dice già che sono liberi), *Costruisci nuova* / *Nuovo equipaggio* (sotto un divisore; selettore
come campo tratteggiato senza chip caratteristiche, che restano nel menu; costo + bottone primario). Corretto anche un
`title` senza virgoletta di chiusura che nascondeva il chip *Attracchi*. Screenshot `docs/fix-ui/hangar-*`.
~~Arretrato Fase 3: UI_GUIDE §2 dà la scala tipografica in rem ma non esistono token `--fs-*`~~ → passo S1.

Passo S1 — token di scala (2026-12-17, PR su `claude/s1-token-scala`): `--fs-*` (12 gradini, i 7 di UI_GUIDE §2 + 5 grandi),
`--sp-*` (N × 2px), `--ls-*`, `--radius-*` (3/5/8/pill/tondo), `--z-*` (ordine storico invariato), `--shadow-*`, `--scrim`
in `tokens-base.css`; tutti i `css/parts/*` convertiti (UI_GUIDE §12). Inventario prima → dopo, valori distinti (letterali):
font-size 61 (61) → 26 (13: icone in em, `inherit`, `max()`, testo SVG) su 721 → 674 dichiarazioni, di cui `em` 145 → 17 (solo
icone) · spaziature 34 (33) → 27 (11: `0`, `auto`, 3 offset di layout ≥ 50px, `clamp`) · raggi 27 (18) → 12 (1: `0`) ·
z-index 20 (20) → 20 (0) · box-shadow 45 (7 neri a mano) → 43 (0 neri a mano; restano anelli di stato colorati) ·
letter-spacing 15 (15) → 7 (1: `0`). Testi sotto 0.70rem nelle viste catturate: 7 classi (fino a 8,3 px: `name-tag`,
`ds-unit`, `imp-pill`, `lp-crew-row__status`) → 0. Rimosse 116 regole morte (~530 righe: `fleet-wizard__*`,
`lp-section__*`, `wear-bar__*`, `civ-occ*`, `chron-filter*`, …). Confronto pixel (`scripts/ui-shots.cjs` + `ui-diff.cjs`,
seed fisso): 0,9–6,8% di pixel diversi a 1920×1080, 2,3–12,7% a 1024×768, quasi tutti spostamenti di 1-2 px del testo;
immagini in `docs/fix-ui/s1-*`. Golden invariato.

Fix UX piccoli (2026-12-22, PR su `claude/ux-fix-piccoli`): i difetti di `docs/UX_PERCORSI.md` §6 (Colonizza dalla vista sistema, origine del compositore via `ORION.fleet.rankOriginColonies` pura e testata, tag `<strong>` visibili, "Hangar di —", motivi visibili nella scheda civiltà, riepilogo neutro con 0 navi, dialog Colonizza con `role="dialog"` ed Esc). Clic misurati: a1 18 → 16, a2 12 → 10, b 8 → 6; solo UI, golden invariato.

Colonna sonora (2026-12-17): lettore `js/music.js` (shuffle bag da seme in `localStorage['orion.music']`, dissolvenza
incrociata Web Audio, avvio alla prima interazione, scarta brano + elenco copiabile, crediti in Preferenze) e catalogo
`js/music-catalog.js`: 54 brani CC0/CC-BY da OpenGameArt, 3 h 23 min, AAC `.m4a`. Audio fuori dal repo: il deploy su `main`
costruisce/riusa da sé la release `music-<hash del catalogo>` e la copia in `dist/music/`; senza file il lettore si nasconde.

## 7c. Viaggi e incidenti (2026-11-21)

Simulazione su 1130 destinazioni (20 partite) + 160 viaggi reali: un incidente è quasi sempre lieve
(ritardo 50%, usura 30%, critico 15% → perdita scafo solo se pericolo > 50, scoperta bonus 5%). Perdita scafo per
viaggio: 0% a 1-2 salti, 0,4% a 3, 1,6% a 4, 5,6% a 6.
- **A ✅** scheda Esplorazione: "Rischio incidente" + "Perdita scafo" separati, dettaglio esiti nel tooltip.
- **B ✅** `fleet.legDuration` = unica durata (classe + Iperguida + Navigatore + deriva + FSP) per viaggio reale e
  tutte le stime (`routeImpulsi` → wizard, viveri, rischio). Il Navigatore ora riduce anche il rischio.
- **C → M20** ritaratura: tetto 55% raggiunto a 3-4 salti (oltre la distanza non conta), esperienza equipaggio
  quasi ininfluente (max −20%).

## 7d. Fase 4 — pilota PixiJS sulla vista pianeta (2026-12-14)

**Ambiente di misura:** Chromium headless (Playwright), Intel Xeon 2,3 GHz 4 core, WebGL2 su **SwiftShader**
(GPU emulata sulla CPU, *non* una GPU vera). Script: `scripts/bench-planet.cjs` (`--dpr`, `--size`).

| Misura (1920×1080) | Prima (`main`, bake CPU) | Dopo (shader GPU) |
|---|---|---|
| bake CPU sfera 360 px, per tipo | 45–113 ms (luna 96 px: 6–13 ms) | non eseguito (resta solo come ripiego) |
| `openPlanet` sincrono, DPR 1 / DPR 2 | 102 / 74 ms (mediana; ~95% è il bake) | **5 / 8 ms** |
| `render()` del primo frame | 3 ms (blit) | 19 ms in SwiftShader (16 ms shader a 768 px) · [Ipotesi] ~1 ms su GPU vera |
| frame a regime (pan/zoom, cache) | 0,3 ms | 0,4–0,6 ms |
| shader per lato (SwiftShader) | — | 360 px 5–10 ms · 1024 px 30–95 ms · 2048 px 170–310 ms |

- Il "primo frame" misurato con 2 rAF dopo l'apertura sembrava peggiorato (186–219 vs 121–147 ms): **artefatto**.
  In headless due rAF a pagina ferma costano già 356–484 ms (composizione software). Il lavoro reale sul main
  thread per apertura passa da ~80–105 ms a ~25 ms in SwiftShader [Certo per headless].
- **Bundle:** iniziale 1.302,6 → 1.306,3 kB (gzip 401,3 → 403,2). PixiJS è in chunk separati caricati con
  `import()` e precaricati a riposo dopo il boot: ~402 kB min / **~118 kB gzip** scaricati sul percorso WebGL
  (WebGPU/Canvas renderer generati ma mai caricati).
- **Resa:** stesso shader per tipo/palette/soglie (porting 1:1). Hash del noise intero a 32 bit esatto: le macchie
  non sono identiche pixel per pixel al bake (in JS la moltiplicazione perde precisione) ma sono deterministiche
  dal seed e quasi indistinguibili (`docs/fase4/confronto-cpu-gpu.png`). Guadagno: risoluzione nativa fino a
  2048 px invece di 360 px upscalati (a DPR 2 i bordi delle macchie non sono più a gradini:
  `docs/fase4/prima-dopo-dettaglio-dpr2.png`). Il value noise è morbido: niente "dettaglio nuovo", solo nitidezza.

**Perché 271 ms nell'audit e 56–113 ms qui.** Stesso codice, metodo diverso [Probabile, riprodotto]: l'audit misurava
su contesto finto (Node `vm`, harness senza DOM, §3.1). Rifatto oggi con quel metodo (`bakeSphere` 360 px, terrestre,
harness `tests/harness.cjs` + canvas finto): **364–397 ms**. In Chromium reale lo stesso bake costa 56–113 ms (JIT pieno,
nessun overhead del contesto vm). La risoluzione del bake (360 px) e il DPR non c'entrano: il bake non dipende dal DPR.
Prima apertura a freddo in Chromium (click su "Pianeta"), stesso metodo prima/dopo: **81 ms → 6 ms**.
I 370–550 ms di `openPlanet` dell'audit non sono riproducibili con il metodo attuale: probabilmente stesso contesto
finto + costruzione DOM a freddo [Ipotesi].

**Costo GPU spostato, non sparito.** Init di PixiJS 86 ms + compilazione shader 153 ms (SwiftShader), misurati a parte.
Avvengono una volta, nel precarico a riposo al menu, non all'apertura del pianeta; restano però un long task sul main
thread a menu fermo. Su GPU vera la compilazione è tipicamente 10–50 ms [Ipotesi, non misurato].

**Cancello di decisione.** Alternative valutate:
- *Web Worker + OffscreenCanvas:* misurati avvio worker + andata/ritorno di un ImageBitmap 360 px: 10 ms
  (1 ms a caldo). Blocco del main thread ~1–3 ms, ma la sfera compare dopo 10 ms + bake = **~70–125 ms** dal click
  ([Probabile] 2–4× su tablet), contro il primo frame con la GPU; resta a 360 px, e a pari nitidezza (≈1.100 px a DPR 2) il bake costerebbe
  ~9× (~600 ms). Bundle +0, complessità media (noise/RNG/palette da estrarre in un modulo puro per il worker).
- *Cache del bake:* 0 ms alla riapertura, la prima apertura invariata. Banale, combinabile.
- *WebGL2 grezzo senza PixiJS:* stesso guadagno della GPU con ~10 kB invece di ~118 kB gzip.
Decisione: **GPU sì**. PixiJS è usato qui solo come "esecutore di shader": per il solo pilota il WebGL grezzo
sarebbe più leggero [Certo]; il costo si giustifica perché il passo C (galassia) userà PixiJS per sprite, testo
e batching, e perché il chunk è caricato a richiesta (bundle iniziale invariato).

**Architettura.** `src/gpu/planet-sphere.{js,frag.glsl}`: un solo renderer WebGL2 per la sessione su un canvas fuori
dal DOM (niente contesto ricreato a ogni apertura); ogni sfera è disegnata lì e copiata subito nella cache 2D della
vista, che compone il resto come prima (polvere, alone, anelli, lune, overlay SVG invariati). `js/planet-view.js`:
`sphereParams` unico per CPU e GPU, backend `webgl` / `pending` (disco segnaposto finché il chunk carica) / `cpu`.
`destroy()` libera le cache 2D; il renderer condiviso non ha risorse per vista. Contesto perso → ripiego CPU.
Renderer software (SwiftShader/llvmpipe) → lato massimo 768 px. Niente animazione: render sempre on-demand.
Ripiego verificato con `node scripts/smoke.cjs dist --no-webgl` (bake CPU, nessun errore) e `?gpu=off`.

**Rischi / non fatto.** Nessuna misura su GPU vera né su tablet (solo headless). Cuciture e "girandole" vicino ai
poli **già presenti nel bake CPU** (singolarità della mappatura lat/lon), ora più nitide: correggerle (noise 3D
sulla normale) cambia l'aspetto di tutti i pianeti → decisione dell'utente. → **risolto nel passo A2** (§7e), su indicazione dell'utente. PixiJS importato dall'indice
`pixi.js` (side effect): ridurre i ~118 kB con import profondi è possibile ma fragile tra versioni.

## 7e. Fase 4 — passo A2: vista pianeta fluida e leggera (2026-12-14)

**Indicazione dell'utente:** prestazioni (fluidità, nitidezza, costo CPU/GPU) prima del realismo; il tipo di pianeta deve
restare riconoscibile, tutto deterministico dal seed.

**Ambiente di misura:** come §7d — Chromium headless, Xeon 2,3 GHz 4 core, WebGL2 su **SwiftShader** (GPU emulata sulla
CPU). Conseguenza: i tempi dello shader sono tempi CPU e sovrastimano di 1–2 ordini di grandezza quelli di una GPU vera;
la compilazione in SwiftShader (JIT Subzero) non dice quanto costa su un driver vero. Contano i **rapporti prima/dopo** e
le misure che non dipendono dalla GPU (long task, ridisegni durante lo zoom, dimensione dei chunk). Nessuna misura su GPU
vera né su tablet. Script: `scripts/bench-planet.cjs --compact` (ora misura anche long task all'avvio e un gesto di zoom),
`scripts/compare-planet.cjs [--tilt 1.5708]` (scarto numerico CPU↔GPU). "Prima" = `main` dopo PR #364.

| Misura (1920×1080, DPR 1 e 2) | Prima | Dopo A2 |
|---|---|---|
| long task più lungo al menu (precarico GPU) | **111–153 ms** | **nessuno > 50 ms** |
| init GPU sul main thread | PixiJS 53–83 ms + compilazione 88–122 ms bloccanti | contesto 5 ms + link 8 ms; compilazione 178 ms **in attesa non bloccante** (residuo 1–2 ms) |
| compilazione shader (primo disegno, prova isolata) | 180–261 ms | 119–164 ms (−35%) |
| chunk GPU scaricato | ~118 kB gzip (PixiJS + sfera, 6 chunk) | **5,5 kB gzip** (1 chunk, 13,1 kB) |
| `dist/assets` totale | 8,5 MB | 5,7 MB |
| bundle iniziale | 1.306,30 kB (gzip 403,17) | 1.306,56 kB (gzip 403,37) |
| shader a 2048 px, terrestre / gassoso / luna ¹ | 194–219 / 155–173 / 293–319 ms | 177–194 / 127–135 / 241–260 ms |
| costo fisso a 2048 px (cintura: disegno + copia, niente rumore) | 101 ms | 98 ms |
| shader a 360 px | 6–7 ms | 5–7 ms |
| zoom con rotella, 16 passi (lato pieno 2048 emulato) ² | **8 ridisegni durante il gesto**, passo peggiore 309 ms, mediana 39 ms | **0 durante, 1 a fine gesto**, passo peggiore 0,4–1 ms, mediana 0,2–0,3 ms |
| bake CPU (ripiego) 360 px, per tipo | 43–67 ms | 20–40 ms |
| scarto medio CPU↔GPU (0–255), px con scarto > 16 | 0,7–1,4 · 0,4–1,7% | **0 · 0%** |
| `openPlanet` sincrono | 4–6 ms | 4–8 ms |

¹ Tempo da `renderSphere` a pixel letti, misurato con il lato forzato a 2048 (in uso reale su SwiftShader il tetto è 768 px).
Togliendo il costo fisso: terrestre ~95 → ~80 ms, gassoso ~65 → ~33 ms, luna ~205 → ~150 ms.
² In uso reale su SwiftShader il tetto di 768 px nasconde il problema (dopo il primo ridisegno non ne servono altri);
su una GPU vera il tetto è 2048 e prima di A2 ogni ~15% di zoom costava un ridisegno + copia sul main thread.

**Cosa è cambiato.**
- *Rumore sul guscio sferico.* Shader e bake CPU campionano il value noise sulla posizione 3D del punto (ruotata
  dell'inclinazione), non più su lat/lon: **spariscono la girandola ai poli e la giuntura sul meridiano**
  (`docs/fase4/a2-prima-polo.png` vs `a2-dopo-polo.png`, asse verso l'osservatore). Restano in latitudine solo le bande
  dei gassosi e le striature dei desertici (con il polo verso l'osservatore diventano anelli concentrici: corretto).
  Le calotte del ghiacciato restano in alto/basso sullo schermo, come prima, per leggibilità.
- *Shader più corto.* Tutto il rumore passa da 4 chiamate fbm (A altezza/turbolenza, B dettaglio del tipo, nuvole,
  luci) con parametri per tipo in una tabella (`NOISE` in `js/planet-view.js`, passati come uniform). Ottave per pixel
  (terrestre con luci) 13 → 8; hash con 2 moltiplicazioni in meno per vertice; crateri con prodotto scalare e soglie
  precalcolate invece di asin/atan per pixel; nuvole e luci ancorate al pianeta, non al disco sullo schermo.
- *CPU = GPU.* L'hash è intero a 32 bit esatto anche in JS (`Math.imul`) e il bake replica lo shader passo per passo
  (`shadePixel`): stesso pianeta su entrambi i percorsi.
- *Zoom.* Durante rotella/pinch si scala la cache esistente; 180 ms dopo l'ultimo evento un timer singolo chiede un
  render che ridisegna una volta alla risoluzione giusta (isteresi 0,6–1,15 come prima). Nessun loop rAF. Le lune usano
  lo stesso percorso. Il pan non ha mai ridisegnato la sfera.
- *WebGL2 diretto al posto di PixiJS* (`src/gpu/planet-sphere.js`, ~190 righe). Misurato: in ANGLE/SwiftShader il link
  costa pochi ms, la compilazione vera avviene al **primo disegno** nel processo GPU e la prima lettura sincrona blocca il
  main thread finché non finisce. L'init quindi fa un disegno minimo e attende un `fenceSync` interrogato ogni 16 ms
  (non bloccante). `KHR_parallel_shader_compile` è usata se c'è (in SwiftShader non c'è). Il precarico resta a riposo
  al menu: senza long task non serve spostarlo.

**Aspetto.** Cambia per tutti i pianeti (altro campionamento del rumore): macchie con la stessa palette, soglie e luce, ma
in posizioni diverse; il tipo resta riconoscibile (`docs/fase4/a2-prima.png` vs `a2-dopo.png`, riga 3 = dettaglio a 2×;
vista in gioco: `a2-dopo-pianeta-1920.png`, `a2-dopo-pianeta-1024.png`). Le forme sono morbide e grandi (value noise):
nessun "dettaglio nuovo", scelta coerente con la priorità alle prestazioni.

**Rischi / non fatto.**
- [Certo] Nessuna misura su GPU vera né su tablet: costo shader e compilazione reali restano da misurare sul dispositivo.
- [Probabile] Su GPU vera l'attesa col `fenceSync` vale meno (la compilazione è 10–50 ms), ma resta corretta.
- [Certo] **Il passo A aveva scelto PixiJS** come "esecutore di shader" in vista della galassia (§7d). A2 lo toglie dal
  percorso del pianeta: per la sfera costava ~118 kB gzip e 55–85 ms di init. `pixi.js` resta in `package.json` ma non
  è più importato: decidere al passo C se la galassia ne ha davvero bisogno.
- Il ripiego CPU resta a 360 px fissi (sfocato se si zooma molto): ridisegnarlo a risoluzione piena costerebbe centinaia
  di ms. Il ripiego è raro (senza WebGL2).
- Contesto WebGL perso: ripiego CPU; al ripristino il programma si ricompila (non verificato in un caso reale).
- Le lune di tipo `luna` a lato pieno restano lo shader più caro (ciclo dei 16 crateri); a dimensione reale (≤ 200 px) è
  trascurabile.

## 7f. Fase 4 — passo C: mappa galassia fluida e leggera (2026-12-15)

**Indicazione dell'utente:** prestazioni grafiche (fluida, nitida, reattiva, leggera) prima del realismo. Difetti noti:
etichette delle regioni sovrapposte, colori delle regioni troppo saturi.

**Ambiente di misura:** come §7d/§7e — Chromium headless, Xeon 2,3 GHz 4 core; il canvas 2D è rasterizzato da Skia su
**SwiftShader** (GPU emulata sulla CPU). I tempi di rasterizzazione sovrastimano molto quelli di una GPU vera (ogni passata a
tutto schermo costa ~10 ms a DPR 2): contano i rapporti prima/dopo e le misure che non dipendono dalla GPU (ridisegni,
operazioni per frame, tempo JS). Nessuna misura su GPU vera né su tablet. Script: `scripts/bench-galaxy.cjs [--dpr 1|2]
--compact` (canvas della mappa 1156×926 CSS a 1920×1080), `scripts/shots-galaxy.cjs --tag prima|dopo` (seme fisso
`orion-fase4`). Due esecuzioni per configurazione, intervalli = min–max delle mediane; inquadrature lontana (galassia
intera) / media (3×) / vicina (8×).

| Misura (1920×1080) | Prima (`main`) | Dopo C |
|---|---|---|
| JS per frame, lontana / media / vicina | 0,5–0,9 / 0,2–0,4 / 0,1 ms | 0,2–0,3 / 0,2 / 0,1 ms |
| JS + rasterizzazione, DPR 1 ¹ | 5,6–8,7 / 2,3–3,7 / 1,4–2,8 ms | 2,2–2,4 / 0,8–0,9 / 0,9–1,0 ms |
| JS + rasterizzazione, DPR 2 ¹ | 13,6–25,9 / 17,2–35,0 / 28,2–37,5 ms | **4,2–5,3 / 2,1–2,5 / 2,2–2,8 ms** |
| gradienti per frame (lontana) | 36–46 | 0 |
| `shadowBlur` per frame (media/vicina) | 3–6 | 0 |
| `fillText`/`strokeText` per frame | 6–24 | 0 (testo pre-renderizzato) |
| ridisegni in 20 Impulsi a mappa ferma, lontana / media | 20 / 20 | **1 / 2** |
| ridisegni in 2 s **a riposo** (nessun input, tempo fermo, partita a ~400 Ι) ² | **19–26** | **0** |
| pan (40 passi) / zoom rotella (16 passi) | 1 ridisegno per evento, 0,3–0,4 ms JS | uguale |
| long task durante i gesti | nessuno | nessuno |
| bundle iniziale | 1.314,23 kB (gzip 406,13) | 1.318,31 kB (gzip 408,00) |

¹ `render()` seguito dalla lettura di 1 px, che obbliga a eseguire i comandi 2D accodati. Molto rumoroso in SwiftShader.
² In headless il rAF è rallentato; in un browser vero il loop girava a ~60 ridisegni/s.

**Cosa costava davvero** (scomposizione per livello, DPR 2, togliendo un `_draw*` alla volta):
- [Certo] **Nebulose ~75–85% della rasterizzazione** (fino a 6 gradienti radiali grandi quanto lo schermo). Contributo
  all'immagine misurato: in media **1–1,5 livelli di alpha su 255** (massimo 3–10), cioè invisibile. Provato anche un livello
  a 1/8 di risoluzione riportato a schermo con un `drawImage`: in SwiftShader costava uguale (la passata a tutto schermo resta).
- [Certo] **Loop rAF continui nascosti**, contrari alla regola "render on-demand": `render()` richiedeva un altro frame
  finché c'era una flotta IA rilevata in transito, una rotta commerciale visibile, un'incursione o il picker flotta attivo.
  Le flotte IA si muovono per Impulsi, non nel tempo reale: ridisegnava frame identici. Le rotte avevano un tratteggio
  scorrevole e una pulsazione, le incursioni e il picker una pulsazione.
- [Certo] Un ridisegno completo a ogni Impulso da `persistGame` (`js/main.js`), anche senza cambi visibili.
- Il JS (0,1–1 ms) non è mai stato il collo di bottiglia.

**Cancello di decisione.**
- *(a) Canvas 2D ottimizzato* — scelto. Il JS è già sotto 1 ms; il costo è rasterizzazione di pochi elementi decorativi e
  ridisegni inutili, entrambi eliminabili senza cambiare tecnologia. Bundle +4 kB, nessuna dipendenza, rischio basso
  (stesso codice di picking, input, camera, popup flotta).
- *(b) WebGL2 diretto* — scartato. Avrebbe senso per migliaia di sprite o effetti a shader; qui ci sono ~200 nodi e qualche
  centinaio di tratti. Servirebbe riscrivere i ~1.650 righe di `_draw*` più un sistema di testo (atlante/SDF), con rischio alto
  su etichette e overlay, per un guadagno che dopo (a) è sotto il millisecondo per frame.
- *(c) PixiJS v8* — scartato per la stessa ragione, in più ~118 kB gzip e 55–85 ms di init (§7d/§7e).
- [Certo] **`pixi.js` non era importato da nessun file**: tolto da `package.json` e `package-lock.json` su richiesta
  dell'utente (2026-12-17). Bundle identico (stesso hash), test e smoke verdi. Se un passo futuro (system-view) volesse
  PixiJS, va reinstallato.

**Cosa è cambiato** (`js/galaxy-map.js`; in `js/main.js` una riga: `persistGame` chiama `requestRefresh` invece di
`requestRender`).
- *Ridisegno solo se cambia qualcosa.* `requestRender()` resta il ridisegno sicuro (camera, input, selezione, resize);
  `requestRefresh()` (dopo un Impulso) esegue gli stessi `_draw*` su un "contesto a hash" che non rasterizza (stato e
  `measureText` passano al contesto vero, le operazioni di disegno finiscono solo in un hash FNV a 1/64 px) e ridisegna solo
  se l'hash è diverso da quello dell'ultimo refresh. Verificato: in 120 Impulsi (inizio partita, partita avanzata con flotte
  IA in transito, vista vicina) 77 ridisegni saltati e **0 differenze di pixel** fra l'immagine lasciata dal refresh e un
  ridisegno forzato.
- *Nessun loop rAF.* Tolti i quattro loop; rotte commerciali, incursioni e picker sono statici (alpha fissa a metà della
  vecchia pulsazione, tratteggio fermo). La cache delle rotte si ricalcola una volta per Impulso invece che ogni 400 ms.
- *Niente nebulose, niente glow.* Nebulose non più disegnate (generate ancora per non spostare polvere e stelle, stesso RNG);
  stelle decorative senza bloom né spicchi sfumati (un punto e una croce sottile); polvere raggruppata per tinta e alpha (~10
  riempimenti invece di ~350); tolti i `shadowBlur` (arco di pericolo dei nodi, fenomeni, capitali nella vista Imperi).
- *Etichette senza sovrapposizioni.* Testo pre-renderizzato in piccoli canvas alla risoluzione del DPR (cache svuotata
  all'arrivo dei webfont; nomi dei sistemi a passi di 1 px). Piazzamento con priorità a ogni frame: selezionato > puntatore >
  origine > colonie > regioni > altri sistemi (le regioni scendono sotto i sistemi quando lo zoom le ha quasi fatte
  sparire). Ogni etichetta prova più posizioni (sistema: sotto, sopra, a sinistra — a destra ci sono i quadratini delle
  civiltà; regione: baricentro, sopra, sotto) ed evita anche i nodi; se non c'è posto non viene disegnata. Su 72
  inquadrature (12 rotazioni × 6 zoom, tutti i sistemi rilevati) **0 sovrapposizioni**; con la geometria di prima, 5 coppie
  di etichette di regione sovrapposte già a vista intera. Le etichette di regione ora stanno sopra tutte le sacche.
  Controllo aggiunto allo smoke (`etichette galassia`, tre zoom).
- *Colori.* Tinte delle regioni smorzate (saturazione ~30–40%, luminosità simile) e tratti un po' più tenui; etichette di
  regione su riquadro grigio del pannello con testo neutro (`#e8edf2` / `#aab4bf`), la tinta solo come barra e bordo.
- *Bug di resa corretto:* l'insieme dei sistemi con colonia conteneva id stringa interrogati con id numerici, quindi
  l'anello delle colonie secondarie e il loro nome sempre visibile non comparivano mai. Ora compaiono.

Screenshot (stesso seme, 1920×1080, solo il riquadro della mappa, PNG a 256 colori): `docs/fase4/galassia-prima-*.png` e
`galassia-dopo-*.png`, inquadrature `lontana`, `intermedia` (1,5×: regioni e sistemi insieme), `media` (3×), `vicina` (8×).

**Rischi / non fatto.**
- [Certo] Nessuna misura su GPU vera né su tablet. [Probabile] Su GPU vera il guadagno di rasterizzazione è minore in
  assoluto (le nebulose costavano meno di 10 ms), ma restano i ridisegni evitati e i loop tolti, che non dipendono dalla GPU.
- [Probabile] Prima i loop continui "coprivano" eventuali cambi di stato senza `requestRender`: ora un cambio fuori dagli
  Impulsi e senza richiesta esplicita resterebbe invisibile fino al prossimo input. Le azioni del giocatore in `main.js`
  chiamano già `requestRender` o `persistGame`; non ho trovato casi scoperti, ma non li ho verificati uno per uno.
- Il refresh costa il JS di un render (0,2–1 ms) a ogni Impulso anche quando salta il disegno.
- Cambio d'aspetto voluto: niente nebulose, niente bagliori, rotte e incursioni ferme (prima pulsavano). Le sacche delle
  regioni, più tenui, si distinguono meno fra loro; l'etichetta porta la tinta.
- Durante il gesto di zoom le etichette dei sistemi cambiano corpo a scatti di 1 px e possono comparire/sparire quando il
  piazzamento cambia (nessuna dissolvenza fra un frame e l'altro).
- Non toccati: popup flotta, picking, doppio clic, vista Imperi (heatmap), system-view.

## 7g. Fix: etichette della mappa con lettere coperte da blocchi neri (2026-12-20)

**Segnalazione:** nella vista gruppo stellare alcuni nomi di sistema hanno lettere sostituite da blocchi neri pieni
("Mimo■a II", "■oma■haus"), non tutti; le etichette delle flotte sono pulite; intermittente. Device/browser non noti.

**Causa — non riprodotta.** [Certo] In Chromium headless non l'ho riprodotta: 1.200 passi casuali di zoom/pan/cambio
gruppo/resize, ogni sprite creato (40–60 per giro) confrontato al pixel con lo stesso testo ridisegnato su un canvas CPU,
con GPU predefinita, `--disable-gpu` e rasterizzazione GPU forzata su SwiftShader: 0 sprite diversi. In headless però non
c'è una GPU vera, quindi questo non esclude la causa più probabile.
- [Probabile] **Riempimento del testo perso nella rasterizzazione GPU dello sprite.** Lo sprite è contorno nero spesso
  (`lineWidth ≥ 3`) + riempimento chiaro: se il riempimento di un glifo manca resta una macchia nera grande quanto la
  lettera, cioè esattamente il "■". Le etichette delle flotte usano gli stessi `strokeText`+`fillText` ma direttamente sul
  canvas della mappa, ridisegnate a ogni frame: un glifo sbagliato dura un frame. Gli sprite (passo C, §7f) sono disegnati
  una volta e riusati, quindi un errore di un attimo (cache dei glifi della GPU, risorse liberate dal browser, contesto
  perso e ripristinato a metà) resta a schermo finché la cache non si svuota. Questo spiega anche "intermittente" e "solo
  alcune etichette".
- [Ipotesi scartata] Ordine di disegno: dopo le etichette si disegnano solo nodi colorati, quadratini delle civiltà
  (colorati), flotte e stazioni; nessun elemento scuro e pieno, e il piazzamento evita i nodi.
- [Ipotesi debole] Webfont caricato in parte: darebbe lettere in un font di ripiego, leggibili, non blocchi. Coperto lo
  stesso (sotto). Misura e disegno con contesti diversi: ora usano lo stesso tipo di canvas (CPU).

**Rimedio** (`js/galaxy-map.js`, nessun cambio d'aspetto voluto):
- canvas degli sprite e di misura con `getContext('2d', { willReadFrequently: true })`: restano in memoria CPU, il testo è
  rasterizzato dal motore software del browser, niente cache dei glifi della GPU né contenuto GPU da perdere;
- cache degli sprite rifatta da capo su `contextlost`/`contextrestored` (canvas della mappa e sprite), quando la scheda torna
  visibile (`visibilitychange`) e quando arrivano webfont (`document.fonts` `loadingdone`, oltre a `fonts.ready`);
- test statico in `tests/sim.test.mjs` che vieta di tornare indietro.

**Misure** (Chromium headless, SwiftShader, seme `orion-fase4`, tutti i sistemi rilevati, 50 etichette a zoom gruppo 2,5×,
12 a 5×; render + lettura di 1 px; 3 esecuzioni, intervallo delle mediane; prima = `main`):

| Misura | Prima | Dopo |
|---|---|---|
| gruppo, cache fredda, DPR 1 / 2 | 7,0–7,8 / 12,2–14,3 ms | 6,8–8,0 / 12,9–13,5 ms |
| gruppo, cache calda, DPR 1 / 2 | 2,4–2,5 / 5,7–6,6 ms | 2,1–2,6 / 5,2–6,3 ms |
| vicina, cache calda, DPR 1 / 2 | 1,5–1,8 / 3,7–4,7 ms | 1,5–1,9 / 3,6–4,2 ms |
| `bench-galaxy.cjs` (4–7 etichette) | uguale nel rumore | uguale nel rumore |
| immagine del canvas (hash), DPR 1 e 2 | — | identica al pixel |

`ui-shots` + `ui-diff`: 23 schermate, 0,00% ovunque. Smoke `--strict` verde a 1920×1080 e 1024×768.

**Limiti.**
- [Certo] La causa non è dimostrata: il rimedio toglie il meccanismo più probabile e rende ogni errore temporaneo, ma
  senza riproduzione non posso dire che il bug sia sparito. Se ricompare serve sapere browser, sistema e GPU.
- [Probabile] Su GPU vera ogni sprite CPU va caricato come texture al primo disegno (una volta, poi resta in cache finché
  lo sprite non cambia); in headless non si misura. Con 50–65 sprite piccoli il costo atteso è trascurabile.
- [Ipotesi] Safari/iPadOS: `willReadFrequently` è supportato da Safari 16+, ma non ho modo di verificare che tenga gli
  sprite fuori dalla GPU; lì resta lo svuotamento della cache su visibilità/contesto.
- La cache si rifà a ogni ritorno sulla scheda: ~5 ms una tantum (cache fredda meno calda, misura sopra).

## 8. Decisioni utente (2026-11-20)

1. **B3 (Iperguida IA):** ✅ correggere — `tempoLeg` riceve il moltiplicatore come parametro; le IA non beneficiano più della tech del giocatore. Cambio di gameplay accettato.
2. **Assedio colonia vs stazione:** ✅ unificare in un unico motore parametrico (al cap dei 12 round confronto hp anche per le stazioni; da riconfermare in fase di implementazione).
3. **Cloud Supabase:** ✅ tenere così com'è.
4. **Palette:** ✅ **E · Plancia** (scelta utente). Grafite neutra quasi monocroma, colore solo per stati/concetti, nessun glow.
   Valori di partenza (Fase 3): fondo `#0b0e13` · fondo 2 `#10141a` · pannello `#151a21` · pannello 2 `#1d242d` ·
   bordo `rgba(170,190,210,.26)` / morbido `.12` · testo `#e8edf2` / 2° `#aab4bf` / tenue `#808b97` ·
   accento/galassia `#5cc8d6` · sistema/colonia `#e3a35f` · gruppo/ricerca `#a493f0` · pianeta/info `#74aee0` ·
   buono `#63c98f` · allerta `#dcbc5b` · critico `#e2697a` · raggio 5px.
   Ritocco utente (2026-11-27): pannelli grigio scuro `#24282f`, centro vista blu-ardesia `44 58 84 → 26 34 50`, testo tenue `#8f99a5`.
