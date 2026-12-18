# Prototipo ritratti dei personaggi (fuori dal gioco)

Questa cartella **non** fa parte del gioco: non è importata da `src/entry.js` e non finisce nel build. È il punto di partenza del lavoro grafico sui ritratti (passo P1 del piano, `docs/MAIN_SESSIONE.md`).

- `galleria.html`: apre la galleria nel browser (file locale, nessun server).
- `helpers.js`: utilità minime (rng dal seed, colori HSL, nomi di esempio).
- `e6_core.js`, `e6_shapes.js`, `e6_render.js`: il generatore attuale, `portrait2(tipo, seed, {view:'F'|'Q', role, outfit})`.
- `scatta.cjs`: screenshot con Playwright. `node prototipi/ritratti/scatta.cjs out.png umano,umana x` mostra 6 ritratti per tipo ingranditi.

## Indicazioni di stile dell'utente (in ordine, le ultime prevalgono)

1. Figure umane nei riquadri delle notizie e accanto alla flotta (il capitano), per rendere il gioco meno asettico.
2. Ispirazione: i ritratti di X-Wing (1993), mix di umani, umanoidi e alieni animaleschi. Tema da civiltà galattiche, senza copiare personaggi o specie esistenti.
3. Pixel art vera, non SVG rasterizzato: un tentativo con SVG trasformato in pixel è stato rifiutato.
4. Riferimenti di stile mostrati: fan art pixel a figura intera (contorno scuro, ombre a pochi toni, colori naturali). Stile da prendere, non personaggi da copiare.
5. **Niente colori fluo.** Toni naturali, coerenti con la palette Plancia del gioco.
6. Basi approvate: sagome fisse disegnate a mano per tipo di corpo, vista di fronte e di tre quarti, fino al busto. Il caso sceglie solo colori e parti compatibili. Mai forme casuali che producono teste sformate o elementi incoerenti con un volto.
7. Approvato: più varietà (umani, quasi umani, animali, robot), più definizione, più sfumature, abiti riconoscibili (uniformi, tute, vesti, armature…).
8. **Ultimo giudizio dell'utente (vincolante):** occhi di pochi pixel e bocche di una riga rendono il volto infantile. Dopo il ridisegno dei tratti, i nasi e i volti **non sono ancora verosimili**.

## Diagnosi dell'ultimo stato (onesta)

- Nasi quasi invisibili di fronte: toni troppo vicini alla pelle, manca il piano d'ombra laterale.
- Teste dai lati dritti, quasi ottagonali: vengono da sagome 40×48 ingrandite 1,5×.
- Volume piatto al centro del viso: l'ombra calcolata dalla forma scurisce solo i bordi (niente zigomi, orbite, tempie, ombra del mento).
- Di tre quarti il naso è un gradino nella sagoma; i capelli lunghi di fronte sono due colonne.
- Causa di fondo: incollare piccoli tratti su una testa geometrica ha raggiunto il limite.

## Direzione decisa

Teste **disegnate intere** pixel per pixel a 60×72, con luci, ombre e lineamenti già nel disegno: per esempio 6 maschili e 6 femminili, per vista (di fronte e di tre quarti). Lo stesso principio vale per le basi delle altre specie. Il generatore ricolora queste basi (pelle e capelli tramite tavolozze indicizzate) e aggiunge capelli, barbe, abiti e accessori pensati per quelle teste. Se dopo i primi tentativi la qualità non convince, va detto all'utente. Le alternative sono basi in pixel art con licenza CC0 o CC-BY, oppure un disegnatore.

## Nuovo metodo (cartella `teste/`, prima prova)

- `teste/scolpisci.cjs`: strumento di authoring. Scolpisce ogni testa come volume 3D (cranio, orbite, naso, zigomi, labbra, mandibola, palpebre), la illumina da sinistra e la cuoce in matrici fisse 60×72 di indici di tavolozza: base (pelle 0-5, contorno `k`, occhi, sopracciglia, labbra), capelli e abito come strati separati, cotti sulla stessa testa. Scrive `teste/basi.js`. I ritocchi a mano dei singoli pixel vanno in `teste/ritocchi.cjs` (`{ uomoF: [[x, y, 'carattere'], …] }`) e sopravvivono alle ricotture.
- `teste/teste.js`: ricolora le matrici (rampe di pelle, capelli, stoffa, oro) e compone gli strati. Il gioco userebbe solo questo più `basi.js`: nessun calcolo 3D a runtime.
- `teste/prova.html`, `teste/zoom.html`: anteprime. `node prototipi/ritratti/teste/scatta.cjs 'prototipi/ritratti/teste/zoom.html?k=uomoF,uomoQ&p=2' out.png`.
- Stato: 12 teste (`m1`..`m6`, `f1`..`f6`: equilibrato, lungo e magro, largo, anziano con rughe, giovane, naso aquilino; equilibrata, viso a cuore, tonda, matura, lunga, decisa) × 2 viste. Capelli cotti su ogni testa: uomo `corti`, `rasati`, `ricci`, `coda` (o calvo); donna `lunghi`, `caschetto`, `raccolti`, `cortif`. Barbe: `piena`, `corta` (ombra sulla pelle), `baffi`, `pizzetto`. Abito: solo `uniforme` per ora.
- `ritratto(seed, { sesso, vista })` in `teste.js`: generatore deterministico (nessun `Math.random`). `teste/galleria12.html` mostra le 12 teste; `?m=gen&n=24&s=<seed>` i ritratti generati.
- Cottura: `node prototipi/ritratti/teste/scolpisci.cjs` (tutte, 4 processi, ~3 min) oppure `… scolpisci.cjs m4,f4` per ricuocere solo alcune teste.
- Ogni testa ha occhi propri (`eyeX`, `eyeY`, `eyeR`, `tilt`: valori positivi abbassano l'angolo esterno), sopracciglia (`browTh`, `browArch`, `browTilt`), bocca (`lipW`, `mouthY`). Attaccature dei capelli alzate: fronte scoperta.
- Proposta in corso: togliere la vista di tre quarti (a 60×72 rende male). Le basi Q sono ancora cotte ma non più mostrate; `teste/fronti.html` esporta solo le viste di fronte.
- Scartata: la variante "tre quarti asciutto" (peggiore secondo l'utente); il tre quarti si corregge testa per testa se serve.
