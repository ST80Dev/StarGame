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
