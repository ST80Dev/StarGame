# Colonna sonora — Orion Empires

**54 brani · 3 h 23 min di musica**. Fonte: [OpenGameArt.org](https://opengameart.org). Licenze: solo
CC0 e CC-BY 3.0/4.0 (verificate sulla pagina di ogni brano). I brani CC-BY richiedono l'attribuzione: è nei
crediti in gioco (Preferenze → Colonna sonora → Crediti musicali) e in questa tabella. Unica modifica ai brani:
normalizzazione del volume (EBU R128, −19 LUFS) e ricompressione in AAC.

## Dove stanno i file

- **Non nel repository.** Ogni brano è un file `<id>.m4a` (AAC-LC 128 kbps, un solo formato: Chrome, Firefox,
  Safari/iPad) negli asset di una release GitHub `music-<hash>`, dove `<hash>` è l'impronta di
  `js/music-catalog.js` + `scripts/music-release.cjs`.
- **Tutto automatico nel deploy** (`.github/workflows/deploy.yml`, solo su push a `main`): se la release con
  l'hash corrente esiste, scarica gli asset in `dist/music/`; se non esiste, scarica i brani da OpenGameArt,
  verifica lo sha256 di ogni sorgente, normalizza (EBU R128, −19 LUFS), codifica, pubblica la release e usa quei
  file. Tiene le ultime 2 release `music-*`, cancella le più vecchie.
- Se OpenGameArt non risponde o un passo musicale fallisce (anche un solo sha256 diverso), il deploy **non**
  fallisce: usa l'ultima release `music-*` disponibile, o esce senza musica, con un warning nel log.
- Build delle PR, `npm run dev`, `npm test`: nessuna musica, il lettore si nasconde.
- Catalogo e manifest: `js/music-catalog.js`.

## Togliere o aggiungere un brano

Zero passi manuali: si modifica `js/music-catalog.js` e si mergia; il deploy successivo ricostruisce la release.

- **Togliere:** elimina la riga in `js/music-catalog.js` e in questa tabella. L'elenco "scartati" si copia da
  Preferenze → Colonna sonora.
- **Aggiungere:** solo CC0 / CC-BY (niente ND, SA, NC), verificati sulla pagina del brano. Riga nel catalogo con
  `src.url` del file su OpenGameArt e il suo `src.sha256` (`sha256sum` del file scaricato; per uno zip, quello
  dello zip + `src.entry`), riga in questa tabella. Prova locale: `node scripts/music-release.cjs out --only <id>`.

## Brani

Misure oggettive (il brano non è stato ascoltato da chi l'ha scelto): **BPM** stimato (poco affidabile su brani
senza ritmo marcato, spesso raddoppiato), **attacchi/s** = densità di attacchi rilevati, **perc.** = quota di
energia percussiva (separazione armonica/percussiva). Selezione da ~180 brani OGA trovati con parole chiave calme/spaziali: scartati perc. > 0,08, attacchi/s > 2,2,
durata < 70 s, volume d'origine < −36 LUFS (rumore di fondo amplificato), doppioni, e per etichette/titolo i generi
fuori tono (lo-fi a battuta, chitarra folk, "town/village", epico/trailer). Al massimo 12 brani per autore.

| # | Titolo | Autore | Licenza | Durata | BPM | attacchi/s | perc. | Fonte |
|---|---|---|---|---|---|---|---|---|
| 1 | Air | Alexandr Zhelanov | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 1:49 | 129.2 | 1.46 | 0.038 | [pagina](https://opengameart.org/content/air) |
| 2 | ambient_menu | Alexandr Zhelanov | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 1:50 | 99.4 | 0.93 | 0.051 | [pagina](https://opengameart.org/content/ambientmenu) |
| 3 | Ambient Pad II | Gregor Quendel | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2:16 | 0.0 | 0.12 | 0.013 | [pagina](https://opengameart.org/content/ambient-vol-1) |
| 4 | Ambient Pad IV | Gregor Quendel | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2:28 | 136.0 | 0.43 | 0.041 | [pagina](https://opengameart.org/content/ambient-vol-1) |
| 5 | Another August | cynicmusic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:27 | 129.2 | 0.72 | 0.007 | [pagina](https://opengameart.org/content/another-august) |
| 6 | BCO - Star Song (deep space tranquility) | brylie | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 3:40 | 117.5 | 1.85 | 0.019 | [pagina](https://opengameart.org/content/bco-star-song-deep-space-tranquility) |
| 7 | Beyond the Stars | Hitctrl | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 3:44 | 60.1 | 1.27 | 0.018 | [pagina](https://opengameart.org/content/beyond-the-stars-ambient) |
| 8 | Calm Ambient 1 (Synthwave 4k) | cynicmusic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:38 | 234.9 | 0.7 | 0.01 | [pagina](https://opengameart.org/content/calm-ambient-1-synthwave-4k) |
| 9 | Calm Ambient 2 (Synthwave 15k) | cynicmusic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:28 | 161.5 | 0.26 | 0.019 | [pagina](https://opengameart.org/content/calm-ambient-2-synthwave-15k) |
| 10 | Calm Ambient 3 (Lifewave 2k) | cynicmusic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:07 | 14.5 | 0.38 | 0.007 | [pagina](https://opengameart.org/content/calm-ambient-3-lifewave-2k) |
| 11 | Calm Relax 1 (Synthwave 421k) | cynicmusic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 7:54 | 161.5 | 0.41 | 0.012 | [pagina](https://opengameart.org/content/calm-relax-1-synthwave-421k) |
| 12 | Contemplation | Joth | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:00 | 92.3 | 1.61 | 0.001 | [pagina](https://opengameart.org/content/contemplation-0) |
| 13 | Day for Night | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:08 | 41.0 | 0.65 | 0.011 | [pagina](https://opengameart.org/content/midnight-bloom-%E2%80%94-10-relaxing-solo-piano-tracks) |
| 14 | Daydream | Adiutorium | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 4:29 | 69.8 | 1.52 | 0.009 | [pagina](https://opengameart.org/content/daydream) |
| 15 | Dreaming in Space | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:06 | 34.9 | 0.42 | 0.008 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 16 | Drifting Beyond the Stars | Hitctrl | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 3:31 | 99.4 | 1.54 | 0.055 | [pagina](https://opengameart.org/content/drifting-beyond-the-stars-background-ambient) |
| 17 | Fading Light | Hitctrl | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 3:19 | 86.1 | 1.59 | 0.028 | [pagina](https://opengameart.org/content/fading-light) |
| 18 | Filtered Space | tcarisland | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2:24 | 117.5 | 0.83 | 0.023 | [pagina](https://opengameart.org/content/filtered-space) |
| 19 | First Light Particles | Yoiyami | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:12 | 123.0 | 1.88 | 0.012 | [pagina](https://opengameart.org/content/first-light-particles-%E2%80%93-cc0-atmospheric-pianoambient-track) |
| 20 | Floating in Space | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:40 | 73.8 | 0.92 | 0.022 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 21 | Goodnight Newcastle | dmrgn | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1:36 | 80.7 | 0.94 | 0.006 | [pagina](https://opengameart.org/content/goodnight-newcastle) |
| 22 | Heaven | GloryToTheMachine | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 1:23 | 129.2 | 1.07 | 0.003 | [pagina](https://opengameart.org/content/heaven-glorytothemachine-angelicdeepdivine-loop) |
| 23 | Luminous Mountains (Marcelo Fernández & migfus20) | glitchart | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 3:13 | 112.3 | 1.24 | 0.029 | [pagina](https://opengameart.org/content/luminous-mountains-marcelo-fern%C3%A1ndez-migfus20) |
| 24 | Lunar Echo | Trevor Lentz | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 4:42 | 117.5 | 0.42 | 0.006 | [pagina](https://opengameart.org/content/lunar-echo) |
| 25 | Melodic & gentle ambient music | PetterTheSturgeon | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 3:27 | 129.2 | 2.11 | 0.031 | [pagina](https://opengameart.org/content/melodic-gentle-ambient-music) |
| 26 | Melody's Theme (Erie & migfus20) | glitchart | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 4:50 | 83.4 | 1.3 | 0.034 | [pagina](https://opengameart.org/content/melodys-theme-erie-migfus20) |
| 27 | Miyu and the Moon | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 4:58 | 89.1 | 0.81 | 0.012 | [pagina](https://opengameart.org/content/mount-moon-%E2%80%94-10-calming-solo-piano-tracks) |
| 28 | Moongate | Tsorthan Grove | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:54 | 136.0 | 0.5 | 0.008 | [pagina](https://opengameart.org/content/moongate) |
| 29 | Moonlit Tides | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 6:00 | 83.4 | 0.65 | 0.011 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 30 | Nebula | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 4:00 | 107.7 | 0.93 | 0.015 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 31 | Night's Light | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:26 | 99.4 | 0.9 | 0.017 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 32 | Night Stars - Ambient Synth Piano | migfus20 | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 4:38 | 103.4 | 1.36 | 0.03 | [pagina](https://opengameart.org/content/night-stars-ambient-synth-piano) |
| 33 | Observatory | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 6:31 | 46.1 | 0.61 | 0.013 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 34 | Piano Emotional 101 | Tozan | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:32 | 107.7 | 1.33 | 0.015 | [pagina](https://opengameart.org/content/piano-emotional-101) |
| 35 | Piano IIX | onky | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:36 | 63.0 | 1.81 | 0.027 | [pagina](https://opengameart.org/content/piano-iix) |
| 36 | Quiet Skylines | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 6:44 | 27.5 | 0.6 | 0.011 | [pagina](https://opengameart.org/content/mount-moon-%E2%80%94-10-calming-solo-piano-tracks) |
| 37 | Rain In Space | Tsorthan Grove | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1:21 | 73.8 | 0.87 | 0.022 | [pagina](https://opengameart.org/content/rain-in-space) |
| 38 | Shooting Stargazing | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:29 | 58.7 | 0.77 | 0.019 | [pagina](https://opengameart.org/content/mount-moon-%E2%80%94-10-calming-solo-piano-tracks) |
| 39 | Soft Piano Emotional 1 | Tozan | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:38 | 83.4 | 1.48 | 0.017 | [pagina](https://opengameart.org/content/soft-piano-emotional-1) |
| 40 | Solar Sail | vitalezzz | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 6:10 | 103.4 | 0.49 | 0.023 | [pagina](https://opengameart.org/content/solar-sail) |
| 41 | Solo Piano 4 | Tozan | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:19 | 136.0 | 1.36 | 0.021 | [pagina](https://opengameart.org/content/solo-piano-4) |
| 42 | Somnium | Adiutorium | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:39 | 136.0 | 1.4 | 0.013 | [pagina](https://opengameart.org/content/somnium) |
| 43 | Space Atmospere | Alexandr Zhelanov | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 6:57 | 161.5 | 1.03 | 0.045 | [pagina](https://opengameart.org/content/space-atmospere) |
| 44 | Space Gras | Tsorthan Grove | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:13 | 60.1 | 0.62 | 0.017 | [pagina](https://opengameart.org/content/space-gras) |
| 45 | Spacedust | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:56 | 123.0 | 0.8 | 0.013 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
| 46 | Sparkling Cosmic Dust | Zane Little Music | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1:24 | 117.5 | 1.23 | 0.02 | [pagina](https://opengameart.org/content/sparkling-cosmic-dust) |
| 47 | Starfield Romance | Yoiyami | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 3:39 | 184.6 | 1.27 | 0.012 | [pagina](https://opengameart.org/content/starfield-romance-%E2%80%93-cc0-ambient-emotional-space-theme-yoiyami-blue-series-%E2%80%93-no3) |
| 48 | Steller Dreams | Synth-thetic | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2:34 | 136.0 | 1.0 | 0.01 | [pagina](https://opengameart.org/content/steller-dreams) |
| 49 | Sunset Plains | Yoiyami | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 5:30 | 107.7 | 1.52 | 0.021 | [pagina](https://opengameart.org/content/sunset-plains) |
| 50 | The Last Leaf of the Fall | Hitctrl | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 1:52 | 89.1 | 1.07 | 0.013 | [pagina](https://opengameart.org/content/the-last-leaf-of-the-fall) |
| 51 | The Pilgrimage | Viktor Kraus | [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 3:28 | 143.6 | 1.49 | 0.053 | [pagina](https://opengameart.org/content/the-pilgrimage-0) |
| 52 | Thought loop | GloryToTheMachine | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 1:42 | 76.0 | 1.28 | 0.005 | [pagina](https://opengameart.org/content/thought-loop-glorytothemachine-ambientdeepnostalgic-loop) |
| 53 | Tiny Movement | Scott Clarke | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2:09 | 123.0 | 1.09 | 0.012 | [pagina](https://opengameart.org/content/tiny-movement) |
| 54 | When the Sky Rests | matthew_c_wright | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 5:28 | 46.1 | 0.59 | 0.016 | [pagina](https://opengameart.org/content/under-the-stars-%E2%80%94-9-relaxing-solo-piano-tracks) |
