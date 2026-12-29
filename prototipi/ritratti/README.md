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

## Metodo attuale (cartella `teste/`): solo vista frontale, pixel art fine 120×144

- `teste/scolpisci.cjs`: strumento di authoring. Scolpisce ogni testa come volume 3D (cranio, orbite, naso, zigomi, labbra, mandibola, palpebre) su un busto di pelle (collo, clavicole), la illumina da sinistra e la cuoce in matrici fisse 120×144 (fattore `SC = 2`; `risoluzione(1)` torna a 60×72) di indici di tavolozza. Strati separati: base (pelle 0-5, contorno `k`, occhi, sopracciglia, labbra, rughe), capelli, barbe, abiti. Scrive `teste/basi.js` con righe compresse (`c~n;` = n volte c; `teste.js` le espande al caricamento). Ritocchi a mano in `teste/ritocchi.cjs` (`{ m1F: [[x, y, 'carattere'], …] }`).
- Cottura: `node prototipi/ritratti/teste/scolpisci.cjs` (tutte, 4 processi, ~15 min) oppure `… scolpisci.cjs m4,f4`. `SOLO_TESTE=1 … scolpisci.cjs m1,…,f6` ricuoce solo basi ed espressioni (~1 min) e unisce il resto da `basi.js`.
- Bocca disegnata a pixel sopra il volume (`disegnaBocca`): rima di un pixel lungo la curva, labbro superiore `c d` con arco al centro, inferiore `a b` con luce, ombra sotto, fossette. Le labbra del volume servono solo alla luce. Narici: niente pixel neri, solo un tono in più. Nasi accorciati (terzi del viso).
- Espressioni scolpite: basi `m1F:sorriso`, `m1F:serio` (parametro `smile`); `t_espressione` resta solo come ripiego.
- Barba piena: bordo superiore sfumato in ombra di barba (`sfuma`).
- Teste: `m1`..`m6`, `f1`..`f6` (equilibrato, lungo e magro, largo, anziano con rughe, giovane, naso aquilino; equilibrata, viso a cuore, tonda, matura, lunga, decisa). Ognuna ha occhi (`eyeX`, `eyeY`, `eyeR`, `tilt`: positivo abbassa l'angolo esterno), sopracciglia (`browTh`, `browArch`, `browTilt`), bocca (`lipW`, `mouthY`).
- Capelli: uomo `corti`, `rasati`, `ricci`, `coda` (o calvo); donna `lunghi`, `caschetto`, `raccolti`, `cortif`. Barbe: `piena`, `corta` (ombra sulla pelle), `baffi`, `pizzetto`.
- Abiti (cotti su ogni testa, 21): `uniforme`, `revers`, `parata`, `alto`, `comando`, `diagonale`, `navale`, `campo`, `tuta`, `bomber`, `lavoro`, `maglia`, `camicia`, `tunica`, `veste`, `abito`, `sera`, `armatura`, `corte`, `cappotto`, `giacca`. Tunica e veste con colletto a fascia incrociata (lo scollo a V è stato scartato).
- Accessori (strato `accessori`): `auricolare`, `visore`, `impianto`, `cicatrice`.
- Volti: nasi (`alaX`, `alaR`, `upturn`, `bridgeY`, `tipR`, `hump`), bocche (`lipW`, `lipU`, `lipL`, `crook` = bocca storta), orecchie (`earS`, `earOut`, `earY`). Labbra a due toni (`c d` superiore, `a b` inferiore).
- Espressioni: `t_espressione(base, 'sorriso'|'serio')` in `teste.js` sposta gli angoli della bocca sui pixel della base (nessuna base in più da cuocere).
- Nella votazione dei sottocampioni i dettagli sottili (`x`, `g`, `q`, `r`, `T`) hanno la precedenza, altrimenti cuciture e tasche sparirebbero. Caratteri dello strato abito: `0`-`5` stoffa principale, `a`-`f` seconda stoffa, `u v w` terza (cravatta, cinghie, sciarpa), `g G H` metallo, `q r` mostrine o gemme, `k` contorno. Colori in `T_ABITI` di `teste.js`.
- `teste/teste.js`: ricolorazione e composizione; `ritratto(seed, { sesso, abito })` è il generatore deterministico (nessun `Math.random`).
- `teste/espressioni.html`, `teste/volti.html`, `teste/abitiz.html`: controlli ingranditi.
- `teste/galleria.html`: `?m=gen&n=24&s=<seed>` ritratti generati; `?m=abiti&k=m1&v=0` tutti gli abiti su una testa. `teste/fronti.html` ed `esporta2.cjs` per le anteprime PNG (`teste/anteprime/`).
- Decisioni dell'utente: niente vista di tre quarti (a 60×72 rende male); mascelle ammorbidite; attaccature dei capelli alte (fronte scoperta). Scartato il "tre quarti asciutto".
- Inquadratura confermata dall'utente (testa grande, busto nelle ultime righe).
- Resa: scelta la pixel fine 120×144; scartate la 60×72 (poca definizione) e l'illustrata senza pixel (forme plastificate).
- Prova di definizione (`teste/illustra.cjs <c1..c4> <pixel1|pixel2|illustra3> out.png`): stesso volume reso a 60×72, 120×144 (6 toni) e 180×216 (ombre continue). Anteprime in `teste/anteprime/stili/`. `scolpisci.cjs` ora esporta le sue funzioni e accetta `risoluzione(sc)`; la cottura normale resta a 60×72.
- Nasi (ultima revisione): ali del naso strette e vicine alla punta nei nasi normali (`ALI`), larghe solo per m3, m4, f6, q3; punta ellittica (`tipR`, `tipW`), leggera deviazione `noseDev` (m4, m6, f4).
- Abiti rifiniti: veste chiusa con lembo diagonale bordato e cintura; colletto da comando con alamari d'oro e spalline, senza mantellina. Ricottura mirata: `SOLO_ABITI=veste,comando … scolpisci.cjs <teste>`.
- Quasi umani `q1`..`q6` (funzione `specie`): orecchie a punta (`earTip`), creste sugli zigomi (`cheekRidge`), zanne (`tusks`, materiale `z Z`), cranio alto (`dome`), occhi grandi (`irisC`, `pupC`), placche sulla fronte (`plates`), segni (`marks`, materiale `M N` col colore `segni`). Nel generatore: `ritratto(seed, { specie: 'quasi' })`, pelli in `T_PELLE_QUASI`.
- Da fare: animali (felini, canini, rettili, aviani, anfibi) e robot.
- Capelli adattati alla testa (`capo(P)`: testa senza orecchie né tratti): lo spessore si misura dalla superficie del cranio (sottile ai lati, pieno sopra, `top`), con asimmetrie per ogni taglio e bordo irregolare (`bordo`). Ricottura dei soli capelli: `SOLO_CAPELLI=1 … scolpisci.cjs <teste>`.
- Segni e placche dei quasi umani nei toni della pelle (`M N` da `sk`); placche e creste solo come rilievo. Il compositore scurisce il colore già presente quando l'ombra dei capelli cade su un abito (prima ridipingeva la pelle).
- Animali e robot (`CREATURE` in `scolpisci.cjs`, teste `a1`..`a7`, `r1`, `r2`): felino ×2, canino ×2, rettile, aviano, anfibio; droide, robot. Volume proprio per specie (`sdf`), materiali propri (`mat`: naso scuro `N`, strisce, macchie e squame `M`/`R`, becco `z`, rima `m`), pupilla a fessura (`slit`), riflessi metallici (`shiny`). Scala e posizione con `sc`/`dy` (coordinate locali `locale(P)`); gli abiti vedono il collo vero (`neck × sc`). Guance, muso e orecchie regolabili (`guance`, `muso`, `orecchie`). Nessun capello, barba o espressione. Nel generatore: `specie: 'animale' | 'robot'`, colori in `T_ANIMALI`, `T_ROBOT`, occhi `T_IRIDE_ANIMALI`, lenti `T_LENTI`; un robot su tre senza abito.
- Rifinitura creature: robot con casco, maschera piatta, orbite e dischi laterali; anfibio con mascella larga e gola che si raccorda al busto; felini e canini con cranio più basso, muso, mascella e mento più pieni (`guance` mai sotto 0,65), gola piena nei canini.
- Capelli: `capo(P)` esclude anche il collo (`noNeck`), e i lunghi hanno un taglio davanti al collo: prima la massa dietro la testa compariva sotto il mento.

### Ritocchi creature (collo e muso)

- Collo delle creature: capsula rastremata e **tagliata** all'altezza del colletto, così non buca più il petto sotto gli abiti (controllo automatico: 0 pixel di pelle sotto il colletto per anfibio, aviano e canino dal muso corto).
- Canino dal muso corto (`a7`): guance .68, muso .95 per togliere la testa "a palla".
- Controllo dei buchi su tutte le teste × abiti chiusi: i pixel di pelle rimasti stanno solo nell'apertura del colletto (collo visibile), non dentro il tessuto.
