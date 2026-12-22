# UX — percorsi operativi (Revisione 2026)

> Analisi dei percorsi più usati: quanti clic, quante schermate, quante informazioni bisogna andare a cercare altrove,
> dove ci si blocca. Solo interfaccia: **nessuna proposta cambia le regole del gioco**.
> Misure: `scripts/ux-percorsi.cjs` (Playwright su `dist/`, seed `smoke-2026`, 1920×1080 e 1024×768).
> Etichette: **[Certo]** misurato o letto nel codice · **[Probabile]** deduzione fondata · **[Ipotesi]** da verificare.

---

## 1. Le cose da sapere subito

1. **Il percorso delle flotte è di gran lunga il più faticoso.** Il percorso descritto dall'utente (colonia → mappa →
   Flotte → compositore) costa **18 clic, 5 viste, 3 informazioni da cercare altrove**. Anche usando l'ingresso "dalla
   meta" che esiste già ("Manda flotta qui") servono **12 clic**. Tutti gli altri percorsi misurati stanno fra 3 e 8. [Certo]
2. **Il caso citato dall'utente, la corona di detriti, dalla mappa non porta da nessuna parte.** Nella vista sistema
   il campo di detriti si seleziona, ma compare solo una scheda informativa: la barra in basso offre solo "📌 Appunta".
   Il tooltip rimanda alla "tab Esplorazione della colonia". Per estrarre lì bisogna sapere che esiste
   Economia → Anomalie → "Invia". [Certo] (`system-view.js:316`, `system-view.js:1736`; screenshot 01)
3. **L'ipotesi della MAIN regge, con una correzione importante.** "Nuova flotta" non propone la prima colonia con
   hangar per scelta di design. Il codice prova a ordinare le colonie per vicinanza alla meta, ma quell'ordinamento
   non viene mai eseguito: `buildDraftFleet()` (chiamata per prima da `render()`) fissa già `D.newColonyKey = elig[0]`,
   e il blocco "colonia più vicina" di `renderNew()` trova il campo già pieno e lo salta. Risultato misurato: meta
   nella cintura di Fomalhaut II, dove la seconda colonia ha hangar, estrattore ed equipaggi, ma il compositore propone
   la capitale, a un salto di distanza. L'intestazione dice comunque "colonia più vicina". È un **bug** (si corregge in
   poche righe), non una scelta. In ogni caso, anche corretto, l'ordinamento guarda solo la distanza e mai le navi o gli
   equipaggi. [Certo] (`main.js:9970`, `main.js:9982`, `main.js:10088`; screenshot 02)
4. **La missione si sceglie per ultima, e a 1024×768 resta fuori vista.** Nel compositore l'ordine è Destinazione →
   Origine → Navi → Equipaggio → Viveri → Missione. A 1024×768 il corpo del compositore è alto 847 px, se ne vedono
   611 e la sezione Missione richiede di scorrere. La missione arrivata dalla mappa non viene passata: si parte sempre
   da "Solo spostamento", e "Estrai" resta disabilitato finché non aggiungi un estrattore. [Certo] (screenshot 03)
5. **I motivi dei bottoni disabilitati stanno quasi tutti solo nel `title`.** Nel compositore 6–7 bottoni disabilitati
   per percorso hanno il motivo **solo nel tooltip** (chip equipaggio "Aggiungi prima una nave", "Estrai · Serve:
   estrattore", "Crea e parti · Equipaggio insufficiente"). Su tablet il tooltip non esiste: è proprio il caso
   "niente funzioni hover-only" che CLAUDE.md vieta. [Certo]
6. **Lo stesso compositore ha cinque ingressi che precompilano cose diverse.** Flotte → "Crea flotta", colonia →
   Esplorazione → "Organizza spedizione" (che è un altro picker, solo esploratori), mappa → "Manda flotta qui",
   Economia → Anomalie → "Invia", Colonizza → picker coloniale. Solo l'ultimo ragiona "dalla meta con le sorgenti
   possibili". Gli altri ti fanno scegliere a mano da dove partire. [Certo]

Collaterali trovati durante la misura (bug veri, piccoli, indipendenti dalla proposta): vedi §6.

---

## 2. Metodo e limiti

- `node scripts/ux-percorsi.cjs dist [--size 1024x768] [--shots <dir>] [--only a2,b]`: una partita nuova per percorso,
  portata a metà partita da una *fixture* nella pagina. Capitale Carminio (91:b3) con Hangar, Accademia, Laboratorio
  e Mercato, 1 esploratore, 1 estrattore, 2 caccia, 1 pioniere e 7 equipaggi. Seconda colonia Triton (92:b1,
  Fomalhaut II, a 1 salto) con Hangar, 1 estrattore, 1 esploratore e 2 equipaggi. Confederazione di Yldor contattata,
  con intel "parziale".
- **Clic:** bottone o linguetta = 1; `<select>` = 2 (apri + scegli). I clic su canvas (mappa, vista sistema) sono
  emulati via API (`openSystem`, `selectBody`, `selectAnomaly`) e contano 1. Il doppio clic per entrare nel sistema
  conta 1.
- **Schermate:** firma "vista centrale / linguetta del pannello destro / dialog aperto", contata a ogni cambio.
- **Informazioni altrove:** dati che servono per decidere ma stanno in un'altra schermata. Le segnalo solo dove le
  ho verificate nel percorso.
- **Limiti** [Certo]: un solo seed e un solo stato; i tempi d'attesa (Impulsi per costruire o addestrare) non sono
  contati; la fixture salta la parte "costruisci prima l'Hangar"; i numeri a 1024×768 sono identici a quelli a
  1920×1080 (cambia solo cosa serve scorrere). Il percorso dell'utente (a1) è ricostruito dalla sua descrizione:
  i clic "di controllo" (guardare la linguetta Forze, leggere il nome sulla mappa) sono quelli minimi.

---

## 3. Tabella dei percorsi (ordinata per fatica)

| # | Percorso (partenza naturale) | Clic | Schermate | Info altrove | Vicoli ciechi / attriti principali |
|---|---|---|---|---|---|
| a1 | **Estrazione, percorso dell'utente**: colonia → Forze → Galassia → sistema → Flotte → Crea flotta | **18** | 7 (5 viste) | 3: navi, equipaggi, nome della meta | origine proposta sbagliata; meta da reinserire a mano con due menu; missione in fondo |
| a2 | **Estrazione dalla meta** (ingresso esistente): Galassia → sistema → corpo → Manda flotta qui → Nuova flotta | **12** | 6 | 1: quale colonia ha l'estrattore | origine sbagliata (§1.3); missione non precompilata; Estrai disabilitato finché non aggiungi la nave |
| e | **Ricognizione su una civiltà** (6 salti): Galassia → sistema → pianeta della civ → Manda flotta qui | **12** | 6 | 0 (se sai dov'è la civ) | "Manda flotta qui" solo con un corpo selezionato; equipaggi da cliccare uno per nave |
| a3 | **Estrazione su corona di detriti**: Galassia → sistema → detriti → (nulla) → Economia → Anomalie → Invia | **10** | 6 (4 viste) | 1: che esiste Economia → Anomalie | **vicolo cieco** sulla mappa; dall'Economia non vedi le flotte esistenti |
| b | **Colonizzare**: Galassia → sistema → pianeta → Colonizza | **8** | 6 | 0 | **"Colonizza" in vista sistema non fa nulla** se il pianeta non è mai stato aperto (§6) |
| d | **Addestrare un equipaggio e imbarcarlo** | **8** | 6 | 1: a quale flotta serve | nessun "assegna a flotta" dalla colonia: si imbarca solo dal compositore o dal dettaglio flotta, e solo se la flotta è in porto lì |
| h | **Rotta commerciale**: Economia → Mercato & rotte → (rimando testuale) → colonia → Rotte → mercantile | **6** + attesa | 6 | 1: dove si creano le rotte | la vista Mercato dice "si creano dalla tab Rotte di una colonia" senza un bottone per andarci |
| c | **Costruire una nave**: colonia → Forze → classe → Costruisci → conferma | **5** | 4 | 0 | con l'hangar pieno il motivo ("Porto saturo 6/6") sta nel `title` del bottone [Probabile: non l'ho trovato in testo visibile] |
| g | **Azione diplomatica**: Sale e moduli → Diplomazia → scheda civ → azione → conferma | **5** | 4 | 0 | con intel < parziale il blocco azioni **sparisce** senza spiegazione; in attesa di risposta i bottoni sono disabilitati **senza motivo** (nemmeno nel title) |
| f | **Avviare una ricerca**: Sale e moduli → Ricerca → Ricerca | **3** | 2 | 0 | nessuno: è il percorso modello |

Lettura onesta: **c, f e g vanno bene così.** Lì il guadagno possibile è di uno o due clic, non vale il rischio.
Il problema vero è concentrato in **a1/a2/a3/e** (flotte) e in due rimandi testuali senza link (**a3, h**).

---

## 4. Proposta principale — "Manda qui": il flusso dalla meta

### 4.1 Cosa esiste già e si riusa (nessuna regola nuova)

- `ORION.fleetTarget.describe(g, sysId, bodyKey)` descrive il bersaglio (colonizzabile, giacimento, anomalia, civ
  presente…). `ORION.fleet.actionsFor(target, fleet)` (`fleet.js:3390`) è una **funzione pura** che restituisce le
  missioni con disponibilità e requisito (`gate: 'estrattore' | 'coloniale' | 'fuoco'`). È già la "tabella master"
  di `docs/FLEET_FLOW.md`. [Certo]
- Il picker di Colonizza (`openColonizePicker`, `colonizeCreatableColonies`) è **già il modello giusto**: elenca flotte
  pronte + colonie che possono "assemblare al volo", con costo e salti, e parte con un clic. Va generalizzato alle
  altre missioni, non inventato da zero. [Certo]
- `ORION.commands.assembleColonialFleet` è il precedente per un comando "componi e parti" atomico. [Certo]

### 4.2 Il flusso

```
Mappa (galassia, gruppo o sistema) → selezioni un sistema, un corpo O un'anomalia
  └─ barra contestuale: [Estrai qui] [Colonizza] [Ricognizione] [Attacca] [Sposta qui] [Appunta]
        (solo le missioni che actionsFor ammette per quel bersaglio; "Sposta qui" sempre)
        │
        ▼  un clic sulla missione
  ┌─ Finestra "Estrai — Campo di detriti, Altair II" ────────────────────────────┐
  │ DA DOVE                                                         ETA        │
  │ ● Triton (Fomalhaut II)   1 Estrattore · 2 eq. a terra          ~14 Ι   ✓  │ ← proposta
  │ ○ Carminio (Karakann)     1 Estrattore · 7 eq. a terra          ~22 Ι   ✓  │
  │ ○ Flotta "Esploratore I"  in orbita a Spica · 1 Scafo           ~9 Ι    ✕  │ grigio:
  │      serve un Estrattore                                                   │ motivo
  │ ○ Colonia X               nessun Hangar                          —      ✕  │ visibile
  │ COMPOSIZIONE PROPOSTA  1 Estrattore + 1 equipaggio (Operativi xp 2) [cambia]│
  │ Viveri: 250 Ι (default)                                       [personalizza]│
  │                                      [Annulla]  [ Parti ]                   │
  └─────────────────────────────────────────────────────────────────────────────┘
```

(I numeri di ETA nello schema sono indicativi.)

- **Sorgenti:** colonie con Hangar e flotte esistenti, tutte nello stesso elenco, ordinate per **ETA in Impulsi**
  (oggi il selettore delle flotte mostra solo i salti). Per ciascuna la UI costruisce una flotta *ipotetica* con le
  navi disponibili e chiede `actionsFor`: se il requisito manca, la riga è grigia con il motivo **scritto**, non nel
  tooltip. Le flotte in viaggio vanno in fondo, con il motivo ("in viaggio verso…").
- **Composizione proposta (solo un default della UI):** il minimo che soddisfa il requisito. Estrai → 1 Estrattore;
  Colonizza → 1 Pioniere + 4 equipaggi (come oggi); Ricognizione → la nave più piccola disponibile; Attacca → tutte le
  navi armate della sorgente; equipaggi **imbarcati in automatico** fino al fabbisogno (oggi un clic per nave),
  scegliendo per primi i più esperti, come fa già `openExpeditionPicker`. Il giocatore può cambiare tutto, ma non è obbligato.
- **"Personalizza"** apre l'attuale compositore (`openFleetDetail(null, {dest, mission, colonyKey, draft})`)
  precompilato con sorgente, missione e carrello: chi vuole il controllo fine non perde nulla.
- **Un solo "Parti".** Dietro c'è un comando `ORION.commands.dispatchNewFleet(g, {colonyKey, ships, crewIds,
  viveriCap, order})` (o `dispatchFleet` per una flotta esistente: un `setOrder`) con `{ok, reason}`. È lo stesso
  codice che oggi esegue il footer "Crea e parti", **~70 righe di mutazioni di stato dentro `main.js:11103`**, che per
  le convenzioni di CLAUDE.md dovrebbero già stare in `js/commands.js`.

### 4.3 Clic attesi (stima [Probabile])

| Caso | Oggi | Con "Manda qui" |
|---|---|---|
| Estrai su cintura (a2) | 12 | **5** (Galassia, sistema, corpo, Estrai qui, Parti) |
| Estrai su detriti (a3) | 10 + vicolo cieco | **5** |
| Percorso dell'utente (a1) | 18 | 5 (non serve più passare per colonia e Flotte) |
| Ricognizione (e) | 12 | **5–6** |
| Colonizza (b) | 8 | 5 (oggi 6 senza il bug di §6.1) |

### 4.4 Cosa NON propongo, e perché

- **Non rifare il compositore.** Funziona ed è completo; il problema è doverci passare sempre. Resta come "Personalizza".
- **Non unificare subito i cinque ingressi.** Prima si mette "Manda qui" sulla mappa (dove l'utente lo cerca) e
  sull'Economia → Anomalie (che lo chiama già con la missione). Poi si valuta se "Crea flotta" (vista Flotte) e
  "Organizza spedizione" (Esplorazione) restano utili. Toglierli prima significa cambiare abitudini senza prova.
- **Rischio della mia proposta:** la composizione automatica sceglie un equipaggio al posto del giocatore. Non cambia
  le regole, ma influisce su chi guadagna esperienza. Mitigazione: mostrare sempre chi è stato scelto, con [cambia]
  a portata di clic.

### 4.5 Impatto e file toccati

| Pezzo | Stima | File |
|---|---|---|
| Comando `dispatchNewFleet` + test (ok / rifiutato / stato invariato) estratto dal footer "Crea e parti" | M (½–1 giorno) | `js/commands.js`, `js/main.js` (footer), `tests/sim.test.mjs` |
| Fix origine (§6.2): rispetta l'ordinamento e poi **ordina per capacità + ETA** | S | `js/main.js` (`buildDraftFleet`/`renderNew`) |
| Finestra "Manda qui" (sorgenti, composizione proposta, Parti) | L (1–2 giorni) | file nuovo della UI (vedi §5), riusa `fleetTarget.describe`, `fleet.actionsFor`, `fleet.computePath`/`tempoLeg` |
| Bottoni missione nella barra contestuale anche per **sistema senza corpo, anomalia, galassia/gruppo** | M | `js/main.js` (barra contestuale ~14730–15210), `js/system-view.js` (selezione anomalia → callback come `onSelectBody`) |
| Motivi visibili accanto ai bottoni disabilitati nel compositore (riga di testo sotto i chip / sopra "Crea e parti") | S | `js/main.js` (`renderNew`), CSS `css/parts/*` |
| Missione prima delle navi nel compositore (ordine sezioni) + passare `mission` da "Manda flotta qui" | S | `js/main.js` (`renderNew`, `openSendFleetChooser`) |

---

## 5. Incroci con la scomposizione di `main.js` (passo D2e)

D2e prevede di spostare in file propri vista pianeta, **dettaglio flotta (~1.680 righe)** e finestra salvataggi.
La proposta tocca proprio quel blocco, quindi l'ordine conta: [Probabile]

1. **Prima** il comando `dispatchNewFleet` (è una fetta di tipo D2b, logica fuori dagli handler): rende il footer
   del compositore una chiamata sola e il trasloco di D2e più piccolo e più sicuro.
2. **Poi** D2e sposta `openFleetDetail` / `openFleetReorder` / `openSendFleetChooser` / `fleetTargetPicker*` in un
   file della UI flotte. La finestra "Manda qui" nasce **direttamente lì** (o in un file accanto), non in `main.js`.
3. Il fix dell'origine (§6.2) è di 5–10 righe: si può fare **prima** di D2e senza intralciarla. Conviene, perché
   è il fastidio più concreto.
4. La barra contestuale (`renderActionBar`, ~14700–15210) non è in elenco D2e ma è legata alla vista sistema e alla
   vista pianeta: se D2e sposta la vista pianeta, i bottoni "livello pianeta" della barra vanno decisi nello stesso
   passaggio, altrimenti restano a cavallo di due file.
5. Con E1–E3 (Preact) la finestra "Manda qui" è un buon candidato per il primo componente reale: è nuova, isolata e
   legge solo stato.

---

## 6. Difetti trovati durante la misura (indipendenti dalla proposta, fix piccoli)

> **Stato (2026-12-22, PR `claude/ux-fix-piccoli`):** 1–6 e 8 corretti, 7 lasciato com'è (non è un bug). Solo UI, golden
> invariato. Clic misurati con `scripts/ux-percorsi.cjs` (stessi numeri a 1920×1080 e 1024×768): **a1 18 → 16, a2 12 → 10,
> b 8 → 6** (schermate 6 → 5), gli altri invariati (d torna a 8 clic con la capitale come origine, vedi punto 2).

1. ✅ **"Colonizza" dalla vista sistema non fa nulla** su un pianeta mai aperto. `tryColonize` esce in silenzio se
   `g.colonies[key]` non esiste, e la colonia-bozza si crea solo in `openPlanet`. Nessun toast. Misurato su Pleione
   (92:b2): dopo "Apri Pleione" → "Colonizza" il picker si apre. [Certo] (`main.js:2900`, `main.js:15203`)
   **Corretto:** `tryColonize` crea la colonia-bozza come `openPlanet` (stesso record non colonizzato) e ogni uscita
   anticipata ora ha un toast. Correggendolo è emerso un bug latente: `doColonize` → `updatePlanetUI` →
   `renderPlanetBreadcrumb` leggeva `ORION.currentPlanet.bodyKey` anche a vista pianeta chiusa (errore JS dopo il
   clic "Spedizione coloniale"); ora esce se la vista pianeta non è aperta. Percorso b: 8 → 6 clic.
2. ✅ **Origine del compositore = prima colonia con Hangar**, nonostante l'etichetta "colonia più vicina" (§1.3).
   [Certo] (`main.js:9982` vs `main.js:10088`)
   **Corretto:** nuova funzione pura `ORION.fleet.rankOriginColonies(game, keys, destSysId, {mission, gate})`
   (`js/fleet.js`, 3 test in `tests/sim.test.mjs`): prima le colonie con a terra una nave che soddisfa il requisito della
   missione (gate di `actionsFor`) e l'equipaggio per guidarla, poi quelle con navi guidabili, poi il resto; a parità,
   salti BFS dalla meta, poi distanza. La proposta si ricalcola quando cambiano meta o missione, **finché il giocatore
   non sceglie l'origine e il carrello è vuoto**: una scelta fatta non si sovrascrive. Se la meta è il ripiego
   automatico (nessuna meta passata), la vicinanza si misura dalla capitale. L'etichetta dice il motivo vero
   ("la più vicina con un estrattore ed equipaggio · 1 salto", "nessuna colonia ha navi armate con equipaggio · …",
   "scelta da te"). Misurato: meta a Fomalhaut II → origine Triton (prima Carminio); a1 18 → 16, a2 12 → 10.
3. ✅ **Tag HTML visibili nel picker di Colonizza:** "Spedizione coloniale da `<strong>Carminio</strong>`". Il nome
   arriva da `colonyNameFromKey`, che restituisce già HTML, e viene poi passato a `escapeHtml`. [Certo]
   (`main.js:3114`, `main.js:13506`; screenshot 04)
   **Corretto** con `colonyTextFromKey` (nome in testo semplice) nei 4 punti che facevano il doppio escape: picker
   Colonizza (due righe) e i due elenchi della stazione (rifornitrice e candidate), che avevano lo stesso difetto.
4. ✅ **"Costruire Cargo leggero presso l'Hangar di —?":** la conferma del mercantile legge `colony.body.name`, che non
   esiste. [Certo] (`main.js:4951`) **Corretto:** ora "presso l'Hangar di Carminio" (nome del corpo dalla chiave).
5. ✅ **Scheda civiltà: bottoni diplomatici disabilitati senza motivo** (in attesa di risposta non hanno nemmeno il
   `title`, mentre la variante "card" sì). Con intel sotto "parziale" il blocco azioni non compare affatto e nessun testo
   dice perché. [Certo] (`main.js:9131–9137`, confronto con `main.js:8395–8405`)
   **Corretto:** riga visibile sotto i bottoni ("Dispaccio inviato di recente: nuova proposta possibile tra ~N Ι. Le
   azioni a effetto immediato restano disponibili.") + `title` su ogni bottone; con dossier sotto "parziale" la sezione
   Diplomazia mostra "servono più informazioni (dossier parziale) — avvicina una flotta o usa l'Intel".
   **Correzione al testo di §7:** il blocco *non* è un'attesa di risposta (la risposta arriva subito, il toast "ha
   respinto la proposta" compare insieme): è l'intervallo fra due proposte (`PROPOSAL_COOLDOWN`). "Attendi la risposta"
   sarebbe stato falso. La card della vista Diplomazia ha già il `title` e non è stata toccata.
6. ✅ **Riepilogo del compositore verde "✓ eq. 0/0" con 0 navi:** dice "tutto ok" quando non c'è ancora nulla.
   [Certo] (screenshot 02) **Corretto:** con 0 navi i tre indicatori (riepilogo in alto, conteggio Equipaggio, chip del
   footer) sono neutri, senza ✓/⚠.
7. **Dashboard Impero aperta di default sopra la mappa galassia:** al primo ingresso copre la mappa e va chiusa
   (preferenza persistita, quindi una volta sola). Non è un bug; lo segnalo perché nel percorso "dalla meta" è il primo
   ostacolo. [Certo] (`main.js:468`) — non toccato.
8. ✅ **Il dialog di Colonizza (`.attack-overlay`) non ha `role="dialog"`/`aria-modal`**, a differenza degli overlay
   flotta. [Certo] **Corretto:** `role="dialog"`, `aria-modal`, `aria-label`, e chiusura con Esc (prima solo X e scrim).
   Restano senza `role` gli altri quattro `.attack-overlay` (Eleva figura, Figura di colonia, Presidio, Attacco): stesso
   fix, fuori dal perimetro di questa fetta.

---

## 7. Proposte per gli altri percorsi (in ordine di resa)

| Percorso | Proposta (solo UI) | Impatto | File |
|---|---|---|---|
| a3 detriti | selezionare un'anomalia nella vista sistema mostra nella barra le stesse missioni di un corpo ("Estrai qui", "Sposta qui"); il tooltip smette di rimandare alla tab Esplorazione | M (incluso in §4.5) | `js/system-view.js`, `js/main.js` |
| Economia → Anomalie | "Invia" apre "Manda qui" (con le flotte esistenti), non il compositore vuoto | S dopo §4 | `js/main.js:5844` |
| h rotte | nella vista Mercato & rotte, bottone "Nuova rotta da…" con l'elenco delle colonie con Mercato (stato: mercantile a riposo sì/no, motivo visibile) | S | `js/main.js` (vista econ-market) |
| d equipaggi | nella linguetta Forze, accanto a "+ Equipaggio", la riga "in porto: Flotta X (eq. 1/2) [imbarca]" per le flotte ferme lì sotto fabbisogno | S–M | `js/main.js` (linguetta Forze), riusa `fleet.assignCrewById` tramite un comando |
| g diplomazia | se l'intel è sotto "parziale", al posto del blocco vuoto una riga: "Azioni diplomatiche: servono più informazioni (dossier parziale) — avvicina una flotta o usa l'Intel"; in attesa, testo "Dispaccio inviato — attendi la risposta" visibile | S | `js/main.js` (scheda civ) |
| c navi | quando "Costruisci" è disabilitato, il motivo ("Porto saturo 6/6 — espandi l'Hangar o fai partire una flotta") scritto sotto il bottone | S | `js/main.js` (linguetta Forze) |
| Tutti | regola generale: **ogni bottone disabilitato ha il motivo in testo visibile vicino**, il `title` resta come complemento. Da aggiungere a `UI_GUIDE.md` e verificare con lo smoke (stessa euristica di `ux-percorsi.cjs`) | S per la regola, M per applicarla ovunque | `UI_GUIDE.md`, `scripts/smoke.cjs` |

---

## 8. Ordine consigliato

1. Fix piccoli di §6 (1, 2, 3, 4, 5, 6): mezza giornata, nessun rischio di gameplay, golden invariato.
2. Comando `dispatchNewFleet` (fetta tipo D2b) + test.
3. D2e (trasloco della UI flotte), con la finestra "Manda qui" che nasce nel file nuovo.
4. Barra contestuale con le missioni su anomalie, sistemi e mappa di gruppo.
5. Regola "motivo visibile" in `UI_GUIDE.md` + controllo nello smoke.

Decisioni che spettano all'utente: [Ipotesi] se la composizione automatica degli equipaggi debba preferire i più
esperti (più sicuri) o i meno esperti (fanno esperienza). Oggi `openExpeditionPicker` sceglie i più esperti.

## Immagini

- `ux-percorsi/01-detriti-senza-azione-1920.jpg`: campo di detriti selezionato nella vista sistema, la barra offre
  solo "Appunta", il tooltip rimanda alla colonia.
- `ux-percorsi/02-compositore-origine-sbagliata-1920.png`: meta a Fomalhaut II, origine proposta Karakann
  ("colonia più vicina"), missione in fondo, "✓ eq. 0/0".
- `ux-percorsi/03-compositore-missione-fuori-vista-1024.png`: a 1024×768 la sezione Missione è sotto la piega.
- `ux-percorsi/04-picker-colonizza-1920.png`: tag `<strong>` visibili.
