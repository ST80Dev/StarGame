---
name: orion-chronicle-event
description: Aggiungere un nuovo tipo di evento Cronaca (log) in Orion Empires, mantenendo sincronizzati i 4 punti coinvolti (emissione events.push, KIND_LABELS, DEFAULT_AUTOPAUSE, ramo in js/chronicle-text.js) e la categoria Galassia/Colonie. Usa quando un modulo deve segnalare al giocatore un evento, scegliere se auto-pausare il tempo, o quando vedi un 'kind' senza etichetta/branch.
---

# Aggiungere un evento Cronaca

La cronaca è il log a 2 sezioni (**Galassia** / **Colonie**) nella sidebar. Un evento è un
oggetto con un `kind` stabile. Ogni nuovo `kind` tocca **4 punti** che devono restare allineati:
emissione → etichetta → auto-pausa → testo (js/chronicle-text.js). Dimenticarne uno è il bug tipico.

## 1. Emetti l'evento
Nel modulo (tipicamente nel tick di `js/time.js`, o in un handler) accoda all'array `events`:
```js
events.push({
  kind: 'war-declared',          // id stabile, kebab-case, prefisso per categoria (vedi §5)
  attacker: civName,
  defender: civName2,
  colony: colony,                // opzionale: per tag/posizione
  planet: planet,                // opzionale
  impulso: game.timeImpulsi      // timestamp
});
```

## 2. Etichetta UI → `KIND_LABELS`
`js/main.js` `KIND_LABELS` (dentro `showEventOverlay`). Aggiungi la voce leggibile (usata
nell'overlay di auto-pausa):
```js
'war-declared': 'Guerra dichiarata',
```

## 3. Scelta auto-pausa → `DEFAULT_AUTOPAUSE`
`js/app-loop.js` `DEFAULT_AUTOPAUSE`. `true` = evento notevole che ferma il tempo,
`false` = atmosferico/informativo (decisione #31). Decidi col criterio: *richiede un'azione o
una decisione del giocatore?* → `true`; *è cronaca di colore?* → `false`.
```js
'war-declared': true,
```

## 4. Testo → ramo in `js/chronicle-text.js` (passo D2c)
La cronaca si salva come **dati** (`{ kind, impulso, cat, mod, data, snap?, target? }`), mai HTML.
Il testo si genera a schermo da `ORION.chronicleText.render(entry, game)`. Aggiungi il ramo in
`simEventBody(ev)` (catena `if/else if` su `ev.kind`) e chiama `push(html, mod)` **una volta**:
```js
} else if (ev.kind === 'war-declared') {
  push(ds + ' — Guerra: <strong>' + escapeHtml(ev.attacker) + '</strong> dichiara guerra a <strong>' +
    escapeHtml(ev.defender) + '</strong>.', 'civ');
```
dove `ds = ORION.calendar.format(ev.impulso)`. Regole:
- **Campi:** il testo legge solo i campi elencati in `FIELDS` (o proiettati in `capture`): se ne usi
  uno nuovo, aggiungilo lì, altrimenti dopo un save è `undefined`. Oggetti vivi (pianeta, colonia,
  figura…) vanno ridotti in `capture` ai campi usati.
- **Stato mutabile** (rango di conoscenza, consigliere, nomi che possono sparire…): leggilo con
  `S('chiave', fn)` → viene congelato in `entry.snap` all'emissione e la frase non cambia nel tempo.
  Nomi di sistemi/pianeti e sigle di regione derivano dal seed: si leggono da `G` liberamente.
- **Escape:** i dati sono testo grezzo; l'escape (`escapeHtml`) si fa qui, mai nei dati.
- **Effetti:** niente DOM né tutorial diretti: `fx('tutorial', 'id')`, `fx('map')` (ridisegno mappa);
  li esegue `runChronicleFx` in main.js solo all'emissione.
- **Azione del giocatore** (non dal tick): voce `cmd-<nome>` in `ACTIONS` + `chronicleAction('cmd-<nome>',
  { …testo grezzo })` nell'handler. Mai `pushChronicle(stringa)` (un test lo vieta).

## 5. Categoria Galassia vs Colonie
La sezione si decide all'emissione dal **`mod`** passato a `push` (`chronicleCategoryFromMod` /
`chronicleText.catFromMod`): `civ`, `fleet`, `explore`, `reputation` → **Galassia**; tutto il resto
(`planet`, `system`, `figure`, `council`, `crit`…) → **Colonie**. Viene salvata in `entry.cat`.
Per forzarla (es. voce `game-start`, mod `system` ma Galassia) imposta `entry.cat` dopo `entry()`.

## 6. Filtro rumore (opzionale)
Gli eventi di routine vengono scartati dalla cronaca via `isChronicleNoise(ev)` /
`CHRONICLE_NOISE_KINDS` (`js/main.js`). Se il tuo evento è ad alta frequenza e NON deve
comparire in sidebar (vive solo nei pannelli dedicati), aggiungi il suo `kind` a quel set.

## 7. Trigger tutorial (opzionale)
Dentro il ramo, alla prima occorrenza di un concetto nuovo: `fx('tutorial', 'war-concept');`
(vedi skill `orion-tutorial-lesson`).

## Checklist
- [ ] `events.push({ kind, …, impulso })` nel punto di codice corretto
- [ ] voce in `KIND_LABELS`
- [ ] voce in `DEFAULT_AUTOPAUSE` (true/false motivata)
- [ ] ramo in `js/chronicle-text.js` con `push(...)`; campi nuovi in `FIELDS`; stato mutabile via `S()`
- [ ] `mod` coerente con la sezione (Galassia/Colonie)
- [ ] eventuale rumore in `CHRONICLE_NOISE_KINDS`
- [ ] eventuale `fx('tutorial', …)`
- [ ] caso in `tests/chronicle.test.mjs` se il testo ha rami non banali
- [ ] persistenza: la cronaca è già nel save (`game.chronicle[]`), non serve bump schema per i `kind`
