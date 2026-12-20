/* =====================================================================
   ORION EMPIRES — app-loop.js
   Ciclo di gioco lato app (Revisione 2026, passo D2a): estratto da main.js.

   Qui vive tutto ciò che fa scorrere il tempo DALLA UI:
     - timer di gioco (play/pausa, 7 livelli di velocità, decisione #31) e
       relative preferenze in localStorage (mai nel save di partita);
     - runAdvance: un avanzamento (N Impulsi o fino al prossimo evento) +
       traduzione degli eventi in cronaca + invalidazioni/ridisegni;
     - auto-pausa sugli eventi notevoli (tabella DEFAULT_AUTOPAUSE);
     - autosave: UN SOLO punto, dopo ogni avanzamento del tempo
       (autosaveAfterAdvance). Le azioni del giocatore senza tick salvano
       ancora da sé (persistGame in main.js).

   La simulazione resta in ORION.time (orchestratore del tick): questo
   modulo la chiama e basta. Le funzioni della shell che servono (HUD,
   cronaca, pannelli, overlay) si chiamano via ORION.ui.* (main.js è un
   modulo ES: le sue funzioni non sono globali). main.js è caricato DOPO:
   ORION.ui si legge solo a runtime, mai al caricamento del modulo.

   ORION.appLoop esposto: runAdvance, manualAdvance, playTick, startPlay,
   stopPlay, togglePlay, changeSpeed, shouldAutoPause, secPerImpulse,
   timerLabel, loadTimerPrefs, saveTimerPrefs, stopTimerIfRunning,
   PLAY_LEVELS, DEFAULT_AUTOPAUSE, stats (contatori per test/diagnostica).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  function UI() { return ORION.ui || {}; }

  /* ---------------------------------------------------------------------
     M05 — Controllo del tempo (GDD §4.3)
     Decisione #31: l'utente non clicca più "+N Impulsi" — accende il timer
     (▶) e il tempo scorre automaticamente, con auto-pausa su ogni evento
     notevole (decisione #31 trigger list). Il loop discreto Impulso-per-
     Impulso (M05) NON è toccato: l'auto-advance chiama runAdvance(1) per
     tick — il determinismo (decisione #5/#22) resta intatto.
     --------------------------------------------------------------------- */
  const PLAY_LEVELS = [0.5, 1, 2, 4, 8, 16, 32];   // 7 livelli #31
  const PLAY_BASE_SEC = 30;                         // 1× = 30 secondi reali / Ι
  const PLAY_ANIM_THRESHOLD = 3.0;                  // animazione DS sotto 3s/Ι disattivata
  const PLAY_DEFAULT_LEVEL = 1;                     // default: 1× (30s/Ι)
  const PLAY_LS_LEVEL  = 'orion.playSpeed';
  const PLAY_LS_PAUSES = 'orion.autopause';
  const DEFAULT_AUTOPAUSE = {
    'build-done': true, 'demolish-done': true, 'downgrade-done': true, 'colony-done': true, 'scan-done': true,
    'scarcity': true, 'scarcity-recover': true, 'pop-loss': true,
    /* Sovraffollamento (decisione #37bis, reso esplicito 2026-06-20):
       l'entrata in sovraffollamento è un nudge — non blocca, ma vale far
       vedere all'utente che la crescita pop sta venendo schiacciata. Default
       OFF (non interrompe il tempo); compare in cronaca e badge tab. Solo
       per colonie "che vogliono crescere" (mondi-giardino o con Centro
       Abitativo costruito), per non spammare sui mondi-fabbrica. Il rientro
       è buona notizia → OFF anche lui. */
    'pop-crowd': false, 'pop-crowd-recover': false,
    /* Decisione #48 (Fase 0): la saturazione rifiuti (saturo/critico) merita
       una pausa — è il nudge per agire prima del deperimento. Il rientro è
       buona notizia, non interrompe. */
    'waste': true, 'waste-recover': false,
    'victory': true, 'settle-stage': true, 'settle-done': true,
    /* M07 (decisione #37): pausa solo su esiti notevoli. Non su launch
       (azione utente), né su ship-built/crew-formed (frequenti). */
    'expedition-arrived': true, 'expedition-ship-lost': true, 'expedition-discovery': true,
    /* Decisione #41: cronaca info quando una nave rientra a porto saturo
       (in orbita parcheggio). Default OFF: è un'informazione, non un evento
       critico. L'utente può accenderla dall'overlay. */
    'expedition-dock-overflow': false,
    /* M07.1 (decisione #40): le 2 segnalazioni urgenti del Governatore
       si auto-pausano (carenze in arrivo e coda ferma da troppo); le 3
       strategiche (slot liberi, pop vicina al tetto, veterani inattivi)
       restano in cronaca senza interrompere il gioco. L'utente può
       spegnere ognuna dall'overlay di pausa. */
    'gov-supply-falling': true, 'gov-queue-empty': true,
    'gov-slots-idle': false, 'gov-pop-near-cap': false, 'gov-veterans-idle': false,
    /* M07.1 Tier 2 (decisione #59): azioni del Governatore (build/espande).
       Default OFF: frequenti/atmosferiche, visibili in cronaca + log dedicato. */
    'gov-build-started': false, 'gov-expand-started': false, 'gov-asset-started': false,
    /* M14 Fase B1 (#77): figure di colonia. Emergenza notevole (ON), rank OFF. */
    'colony-figure-emerged': true, 'colony-figure-ranked': false,
    /* M14 Fase B2 (#78): Consiglio della Civiltà. Consigli OFF (non allarmi);
       la proposta da approvare ferma il tempo (ON); l'azione autonoma OFF. */
    'council-advice': false, 'council-proposal': true, 'council-acted': false,
    /* M14 Fase B3 (#79): costituzione notevole (ON); luminare/successione/
       congedo sono atmosferici (OFF). */
    'council-constituted': true, 'luminary-emerged': false,
    'council-succession': false, 'figure-retired': false,
    /* M18 bridge: figura persa con colonia (notevole), congedo onorato
       (atmosferico). Entrambi influenzano reputazione (−3/+2). */
    'figure-lost': true, 'figure-retired-honored': false,
    /* M08 Fase A (decisione #42): arrivo flotta + rotta completata + scoperta
       fortuita auto-pausano (esiti notevoli). Il launch è azione utente,
       non sorpresa. Hop intermedi mai. */
    'fleet-arrived': true, 'fleet-route-complete': true, 'fleet-discovery': true,
    'fleet-launched': false, 'fleet-leg-hop': false,
    /* M15 — varo di una nave capitale: evento notevole (auto-pausa ON). Le
       navi piccole restano silenziose (ship-built non listata = OFF). */
    'capital-built': true,
    /* M16 (decisione #81): stazioni spaziali. Costruzione/potenziamento e
       attacco/distruzione sono notevoli (ON); l'isolamento è un nudge a
       rifornire (ON); il rifornimento ripristinato è buona notizia (OFF). */
    'station-built': true, 'station-upgraded': true, 'station-attacked': true,
    'station-destroyed': true, 'station-isolated': true, 'station-resupplied': false,
    /* M16 Fase B (#81): cattura/riconquista di una stazione — eventi notevoli. */
    'station-captured': true, 'station-retaken': true,
    /* Decisione #69: viveri. L'avviso e l'esaurimento auto-pausano (finestra
       per reagire); il rifornimento no (è una buona notizia di routine). */
    'fleet-supply-low': true, 'fleet-supply-critical': true, 'fleet-resupplied': false,
    /* Decisione intra-sistema: minaccia sopra una flotta in garrison.
       Default ON — l'utente decide il da farsi (Ingaggia/Ritira/Resta). */
    'garrison-threat-detected': true,
    /* M17 Fase A (decisione #83): Dispacci & Missioni. L'offerta è
       un'opportunità non bloccante (OFF, vive nel pannello Dispacci);
       gli esiti done/failed sono notevoli (ON); scadenza/void OFF. */
    'dispatch-offered': false, 'dispatch-done': true, 'dispatch-failed': true,
    'dispatch-expired': false, 'dispatch-void': false,
    /* M17 Fase B (#83): contractor Mekhari risolto — notevole (covo sgominato). */
    'mekhari-contract-done': true,
    /* M17 Fase C (#83): crisi a scelte → ferma il tempo (serve decidere).
       Reliquia trovata: la pausa + il resoconto li gestisce il popup dedicato
       (showAnomalyRecapModal in runAdvance), quindi OFF qui per non duplicare
       l'overlay generico. Giacimento esausto = atmosferico (OFF). */
    'crisis-raised': true, 'crisis-lapsed': true, 'anomaly-relic-found': false, 'anomaly-depleted': false,
    /* M18: soglie di stabilità — attraversare un livello peggiore di ICG
       (Crisi/Collasso) auto-pausa (decisione utente: l'utente deve sapere);
       soglie di Reputazione no (è un'informazione, non un'emergenza). */
    'icg-threshold': true, 'rep-threshold': false,
    /* FSP §17.7: contatto/scansione/controllo atmosferici (OFF); rivelazione
       dell'effetto è la commit significativa (ON). */
    'fsp-contact': false, 'fsp-scanned': false, 'fsp-revealed': true, 'fsp-claimed': false, 'fsp-lost': true,
    /* Campo di prossimità (richiesta utente 2026-06-29): nudge ambientale, minore → OFF. */
    'fsp-ambient': false,
    /* D2c: voci di cronaca delle azioni del giocatore (kind `cmd-*`) e
       della shell: non nascono dal tick, quindi non mettono mai in pausa —
       registrate qui per completezza (convenzione CLAUDE.md). */
    'game-start': false, 'cmd-capital-declare': false, 'cmd-figure-release': false, 'cmd-council-elevate': false,
    'cmd-figure-assign': false, 'cmd-colonize': false, 'cmd-colonize-cohesion': false, 'cmd-fleet-dissolve': false,
    'cmd-fleet-return': false, 'cmd-expedition-launch': false, 'cmd-trade-route': false, 'cmd-victory-focus': false,
    'cmd-victory-unfocus': false, 'cmd-mekhari-hunter': false, 'cmd-mekhari-smuggle': false,
    'cmd-mekhari-locate': false, 'cmd-mekhari-profile': false, 'cmd-mekhari-rumor': false,
    'cmd-siege-tribute': false, 'cmd-colony-evacuate': false, 'cmd-fleet-recall': false, 'cmd-crisis-choice': false,
    'cmd-waste-deal': false, 'cmd-trade-agreement': false, 'cmd-fleet-convoy': false, 'cmd-fleet-reverse': false,
    'cmd-officer-assign': false, 'cmd-officer-release': false, 'cmd-fleet-garrison': false, 'cmd-fleet-recon': false,
    'cmd-fleet-attack': false,
    /* Fase B (decisione #46): tappa intermedia raggiunta. Default OFF —
       non interrompiamo a ogni waypoint, può essere una rotta lunga. L'arrivo
       finale e la `route-complete` continuano a fermare il tempo. */
    'fleet-waypoint-reached': false,
    /* Decisione #43 (M07.2): nascita di un Comandante nominato — evento
       narrativo forte (nuova figura giocabile), auto-pausa di default. */
    'commander-promoted': true,
    /* M14 (#75): salita di rango della figura — atmosferico, non interrompe. */
    'commander-ranked': false,
    /* Decisione #45: eventi rari capitale di gruppo, sempre notevoli. */
    'capital-declared': true,
    'capital-transition-end': true,
    'capital-decommissioned': true,
    /* M10 Fase A (decisione #47): primo contatto, caduta e nascita di una
       civiltà sono notevoli → auto-pausa ON. Espansioni/guerre/razzie sono
       "voci di cronaca" atmosferiche e frequenti → OFF (niente interruzioni). */
    /* M10 Fase B punto 2 (decisione #52 §13.10): "Avvistata" è il grado
       atmosferico che precede il primo contatto. OFF di default — basta che
       compaia in cronaca senza interrompere; il vero contatto (`civ-contact`)
       resta auto-pausa ON. */
    'civ-spotted': true,
    'civ-contact': true,
    'civ-intel-upgraded': true,
    'espionage-result': true,
    'pirate-nest-recon': false,
    'civ-fallen': true,
    'civ-emerged': true,
    /* M18.x (richiesta utente 2026-06-18): flotte ambientali AI. Il
       rilevamento generico è atmosferico (OFF, niente interruzioni);
       l'avvicinamento a una colonia e la scaramuccia sono notevoli (ON). */
    'aifleet-detected': false,
    'aifleet-approach': true,
    /* Incrocio della TUA flotta con una flotta altrui: momento + info → pausa
       (richiesta utente 2026-06-20). È raro (serve la co-locazione/stesso tratto
       con una tua flotta), quindi non è invasivo. */
    'aifleet-crossed': true,
    'aifleet-hostile-encounter': true,
    'aifleet-skirmish': true,
    'aifleet-destroyed': true,
    /* Aggressione a flotta neutrale: è un atto DELIBERATO del giocatore
       (come le proposte diplomatiche, decisione #51) → niente auto-pausa;
       il fallout è raccontato in cronaca. */
    'aifleet-aggression': false,
    'follow-lost': false,
    'civ-expand': false,
    'civ-war': false,
    'civ-battle': false,
    'pirate-raid': false,
    /* M10 Fase E: covo sgominato = notevole (ON); raid parziale OFF (frequente).
       Raider in arrivo + esito = notevoli (la tua flotta è sotto attacco). */
    'pirate-cleared': true,
    'pirate-raid-won': false,
    'raider-inbound': true,
    'raider-hit': true,
    'raider-fizzle': false,
    /* M09 Fase A (decisione #49): il combattimento è notevole → auto-pausa ON.
       L'incursione inbound è il PREAVVISO; l'assedio si auto-pausa a ogni round
       per dare la finestra di reazione (rinforza/ritira/tributo). */
    'incursion-inbound': true,
    'siege-begin': true,
    'siege-round': true,
    'siege-end': true,
    'battle-skirmish': true,
    'colony-looted': true,
    /* M09 Fase B: la spirale C — perdita/conquista di colonie, esilio,
       imboscata in rotta: tutti notevoli → auto-pausa ON. */
    'colony-conquered': true,
    'colony-razed': true,
    'empire-fallen': true,
    'fleet-intercepted': true,
    /* M11 Fase A (decisione #51): le transizioni diplomatiche sono atti
       dell'utente (proposte) → niente auto-pausa sulle proprie azioni. La
       scadenza di una tregua → guerra è invece una sorpresa rilevante. */
    'diplo-war': false, 'diplo-peace': false, 'diplo-alliance': false,
    'diplo-alliance-broken': false, 'diplo-rejected': false,
    'diplo-truce-expired': true,
    /* M11 Fase B parziale: dispacci AI proattivi e occupazioni di sistemi.
       Le offerte AI sono SORPRESE rilevanti (finestra di tempo per rispondere)
       → auto-pausa ON. Scadenza/rifiuto sono atmosferici → OFF. L'occupazione
       di un sistema AI è un atto geopolitico forte → ON. */
    'diplo-offer': true,
    'diplo-offer-expired': false,
    'diplo-offer-rejected': false,
    /* M11 Fase B piena (decisione #94): controfferte, ultimatum, tradimenti,
       trattati di passaggio. Tutti gli eventi che richiedono una decisione del
       giocatore o segnano una transizione forte = auto-pausa ON. Le rotture
       automatiche (passage-broken per guerra) = OFF (sono conseguenze, già
       coperte dall'evento principale). */
    'diplo-counter': true,
    'diplo-ultimatum': true,
    'diplo-ultimatum-paid': false,
    'diplo-ultimatum-refused': true,
    'diplo-ultimatum-expired': true,
    'diplo-betrayal-warning': true,
    'diplo-betrayed': true,
    'diplo-betrayal-defused': false,
    'diplo-passage': false,
    'diplo-passage-broken': false,
    /* M11 (decisione #95): vassallaggio + aiuto-ad-alleato. Sottomissione/
       affrancamento/ribellione = transizioni forti (auto-pausa ON). Tributo
       periodico e rotture automatiche = atmosferici (OFF). Distress (la AI
       ti chiede aiuto) = richiede decisione → auto-pausa ON. Aided/ignored/
       rejected = conseguenze già coperte dall'azione = OFF. */
    'diplo-vassal': true,
    'diplo-vassal-released': true,
    'diplo-vassal-rebel': true,
    'diplo-vassal-broken': false,
    'diplo-vassal-tribute': false,
    'diplo-distress': true,
    'diplo-distress-aided': false,
    'diplo-distress-ignored': false,
    'diplo-distress-rejected': false,
    /* M13 B-2 (decisione #93): rimossa la "occupazione di sistema" — sostituita
       dal PRESIDIO MILITARE (presenza flotta dichiarata). */
    'garrison-declared': true,
    'garrison-compromised': true,
    'garrison-restored': false,
    'garrison-lapsed': true,
    'garrison-released': false,
    /* Cattura tech (#93): bottino dati dopo vittoria contro civ avanzata. */
    'tech-captured': true,
    'tech-reaction': false,
    /* M10 Fase B (decisione #52 §13.6/§13.8): la coesione di sistema è
       atmosferica (consorzio locale che si forma o si scioglie ai confini) →
       OFF di default. Le federazioni emergenti, invece, sono eventi geopolitici
       forti (nuova entità composita o sua rottura) → ON. */
    'system-cohesion-formed': false,
    'cohesion-attack-backlash': false,
    'system-cohesion-broken': false,
    'federation-formed': true,
    'federation-broken': true,
    /* M13 Fase A (decisione #57): completamento di una ricerca — momento
       notevole (sblocca strutture/effetti), auto-pausa ON. */
    'research-complete': true,
    /* M12 Fase A1 (decisione #53): eventi commercio. Tutti OFF di default —
       frequenti/atmosferici e recovery-friendly (le interruzioni rotta
       ripartono da sole). L'utente può accenderli dall'overlay. */
    'mercantile-built': false, 'mercantile-promoted': false,
    'trade-route-interrupted': false, 'trade-route-resumed': false,
    'trade-route-closed': false,
    /* §15.7 (Fase B): razzia sulla rotta = frequente/atmosferica → OFF; la
       perdita del mercantile è notevole → ON. */
    'trade-raid': false, 'trade-mercantile-lost': true,
    /* M12 Fase A2 (§15.3): accordi commerciali AI. Tutti OFF (atmosferici,
       recovery-friendly: le sospensioni riprendono da sole). */
    'agreement-suspended': false, 'agreement-resumed': false, 'agreement-ended': false,
    /* #48 Fase 2b: export rifiuti — auto-chiusura atmosferica. */
    'waste-deal-closed': false,
    /* Decisione #66: fasi della nave coloniale. L'orbit phase è breve e
       scenografica → OFF. Foundation start è atmosferico (la colonia
       "in arrivo" appare già in UI) → OFF. Failure (colonia perduta) è
       notevole → ON. La fine della foundation emette `colony-done` che è
       già auto-pausa ON. */
    'fleet-colonize-orbit': false,
    'fleet-colonize-foundation': false,
    'fleet-colonize-failed': true
  };

  ORION.timer = {
    playing: false,
    level: PLAY_DEFAULT_LEVEL,
    intervalId: null,
    rafId: null,
    lastTickReal: 0,        // performance.now() dell'ultimo tick (per interpolazione)
    pauses: null            // caricato da localStorage
  };

  function loadTimerPrefs() {
    try {
      const lv = parseFloat(localStorage.getItem(PLAY_LS_LEVEL));
      if (lv && PLAY_LEVELS.indexOf(lv) >= 0) ORION.timer.level = lv;
      const ap = localStorage.getItem(PLAY_LS_PAUSES);
      ORION.timer.pauses = ap ? Object.assign({}, DEFAULT_AUTOPAUSE, JSON.parse(ap))
                              : Object.assign({}, DEFAULT_AUTOPAUSE);
    } catch (_) {
      ORION.timer.pauses = Object.assign({}, DEFAULT_AUTOPAUSE);
    }
  }
  function saveTimerPrefs() {
    try {
      localStorage.setItem(PLAY_LS_LEVEL, String(ORION.timer.level));
      localStorage.setItem(PLAY_LS_PAUSES, JSON.stringify(ORION.timer.pauses));
    } catch (_) { /* private mode */ }
  }

  function secPerImpulse(level) {
    /* 1× = 30s/Ι, gli altri livelli scalano linearmente: secPerI = 30/level */
    return PLAY_BASE_SEC / (level || 1);
  }
  function timerLabel() {
    const l = ORION.timer.level;
    const s = secPerImpulse(l);
    /* Arrotondamento a intero: la precisione esatta non conta, l'utente
       vede il ritmo (60/30/15/8/4/2/1 sui 7 livelli). Min 1s per non
       mostrare "0s" a velocità estreme. */
    const sStr = Math.max(1, Math.round(s)) + 's';
    return l + '× · ' + sStr + '/Ι';
  }


  function changeSpeed(delta) {
    const idx = PLAY_LEVELS.indexOf(ORION.timer.level);
    const next = Math.max(0, Math.min(PLAY_LEVELS.length - 1, (idx < 0 ? 1 : idx) + delta));
    ORION.timer.level = PLAY_LEVELS[next];
    saveTimerPrefs();
    if (ORION.timer.playing) { stopPlay(); startPlay(); }   // riallinea l'intervallo
    UI().renderTimeControls();
  }

  function togglePlay() {
    if (!ORION.game) return;
    if (ORION.timer.playing) stopPlay(); else startPlay();
  }
  function startPlay() {
    if (!ORION.game || ORION.timer.playing) return;
    ORION.timer.playing = true;
    ORION.timer.lastTickReal = performance.now();
    const ms = Math.max(100, secPerImpulse(ORION.timer.level) * 1000);
    ORION.timer.intervalId = setInterval(playTick, ms);
    startDateInterpolation();
    UI().renderTimeControls();
  }
  function stopPlay() {
    if (!ORION.timer.playing) return;
    ORION.timer.playing = false;
    if (ORION.timer.intervalId) { clearInterval(ORION.timer.intervalId); ORION.timer.intervalId = null; }
    stopDateInterpolation();
    UI().renderTimeControls();
    /* Snap finale alla DS reale (interpolazione spenta) */
    if (ORION.game) UI().setHudDate(ORION.calendar.currentDS(ORION.game));
  }
  function playTick() {
    if (!ORION.game) { stopPlay(); return; }
    ORION.timer.lastTickReal = performance.now();
    /* Avanza 1 Ι: stesso loop di `runAdvance(1)`, ma controlliamo gli eventi
       per decidere se l'utente vuole essere fermato. */
    const res = runAdvance(1);
    if (ORION.cinematics && res) ORION.cinematics.onEvents(res.events);
    if (res && res.events) {
      /* Assedio: auto-pausa + navigazione alla sottopagina dettaglio
         (decisione utente 2026-06-20). Quando scatta, sostituisce l'overlay
         generico — la pagina dettaglio è il feedback ricco del round. */
      const siegeHandled = UI().maybeAutoOpenSiege(res.events);
      if (siegeHandled) {
        stopPlay();
      } else if (shouldAutoPause(res.events)) {
        stopPlay();
        UI().showEventOverlay(res.events);
      }
    }
  }
  /* Avanzamento manuale (pulsante +1 Ι · → · "Prossimo evento" · E):
     stesso loop di playTick ma SENZA il timer. Mostra l'overlay degli
     eventi notevoli (decisione #31) anche quando si scorre a mano un
     singolo Impulso → l'utente si accorge di cosa è successo in quell'Ι. */
  function manualAdvance(impulsi) {
    const res = runAdvance(impulsi);
    if (ORION.cinematics && res) ORION.cinematics.onEvents(res.events);
    if (res && res.events) {
      const siegeHandled = UI().maybeAutoOpenSiege(res.events);
      if (!siegeHandled && shouldAutoPause(res.events)) {
        UI().showEventOverlay(res.events);
      }
    }
    return res;
  }
  function shouldAutoPause(events) {
    if (!events || !events.length) return false;
    const prefs = ORION.timer.pauses || DEFAULT_AUTOPAUSE;
    for (let i = 0; i < events.length; i++) {
      if (prefs[events[i].kind]) return true;
    }
    return false;
  }

  /* Animazione B (decisione #31): tra un tick e l'altro, la DS in HUD
     scorre liscia con requestAnimationFrame. Disattivata sotto 3s/Ι. */
  function startDateInterpolation() {
    stopDateInterpolation();
    if (secPerImpulse(ORION.timer.level) < PLAY_ANIM_THRESHOLD) return;
    function frame() {
      if (!ORION.timer.playing) return;
      const g = ORION.game;
      if (!g) return;
      const ms = secPerImpulse(ORION.timer.level) * 1000;
      const elapsed = performance.now() - ORION.timer.lastTickReal;
      const frac = Math.max(0, Math.min(0.999, elapsed / ms));
      const base = g.timeImpulsi || 0;
      /* mostra l'Ι "in transito": la cifra Ι scorre verso la successiva */
      UI().setHudDate(ORION.calendar.format(base + Math.floor(frac), 'compact'));
      ORION.timer.rafId = requestAnimationFrame(frame);
    }
    ORION.timer.rafId = requestAnimationFrame(frame);
  }
  function stopDateInterpolation() {
    if (ORION.timer.rafId) { cancelAnimationFrame(ORION.timer.rafId); ORION.timer.rafId = null; }
  }

  /* Esegue un avanzamento, traduce gli eventi in cronaca, aggiorna HUD/UI.
     Ritorna { events, impulsi } per consentire all'auto-advance di valutare
     gli eventi e decidere se fermarsi (decisione #31). */
  function runAdvance(impulsi) {
    const g = ORION.game;
    if (!g) return null;
    /* M06.6: tutorial — primo avanzamento del tempo. */
    if (ORION.tutorial) ORION.tutorial.fire('advance');
    const before = g.timeImpulsi || 0;
    const res = (impulsi == null) ? ORION.time.advanceToNextEvent(g) : ORION.time.advance(g, impulsi);
    const after = g.timeImpulsi || 0;
    if (after === before) return res;

    let crisisToOpen = null;
    const relicRecap = [];
    if (res.events && res.events.length) {
      res.events.forEach(function (ev) {
        UI().chronicleEvent(ev);
        /* Memoria Storica: ora registrata dentro time.advance (simulazione). */
        if (ev.kind === 'crisis-raised') crisisToOpen = ev.crisisId;
        if (ev.kind === 'anomaly-relic-found') relicRecap.push(ev);
      });
    }
    /* M17 Fase C: una crisi appena sollevata apre il modale a scelte. */
    if (crisisToOpen) UI().showCrisisModal(crisisToOpen);
    /* M17 Fase C: fine esplorazione anomalia → pausa + popup di resoconto. */
    if (relicRecap.length) UI().showAnomalyRecapModal(relicRecap);
    UI().setHudDate(ORION.calendar.currentDS(g));
    /* La pulse marca lo "snap a fine batch" (decisione M05). In auto-advance
       a 1 Ι/tick farebbe lampeggiare a ogni step — invadente. La saltiamo
       se il timer sta girando e l'animazione DS è attiva (sopra 3s/Ι). */
    const skipPulse = ORION.timer && ORION.timer.playing &&
                      secPerImpulse(ORION.timer.level) >= PLAY_ANIM_THRESHOLD;
    if (!skipPulse) UI().pulseHud();
    /* M07.3 (decisione #62): un rilevamento di telemetria per batch, prima
       del refresh dell'HUD (così la Dashboard mostra l'ultimo punto). */
    UI().sampleEmpireTelemetry();
    UI().updateGlobalResourceHud();
    if (ORION.openPlanetKey) UI().updatePlanetUI();
    /* Decisione utente: ridisegna la vista Sistema così i marker flotta
       (incl. spostamenti intra-sistema) si muovono col tempo. */
    if (ORION.systemView && ORION.systemView.requestRender) ORION.systemView.requestRender();
    /* Reattività della Plancia sx (richiesta utente 2026-06-19): il roster
       (flotte nuove/spostate, viveri/usura, ordine in corso) deve aggiornarsi
       Impulso per Impulso, non solo cambiando vista. Ridisegniamo preservando
       lo scroll per non far "saltare" la lista in auto-advance. */
    {
      const lp = document.querySelector('[data-bind="left-panel"]');
      const st = lp ? lp.scrollTop : 0;
      try { UI().renderLeftPanel(); } catch (_) { /* niente */ }
      if (lp) lp.scrollTop = st;
    }
    /* La vista Diplomazia/Civiltà si auto-aggiorna Impulso per Impulso (nuove
       civ rilevate, intel che sale, disposizione) senza dover ri-navigare
       (richiesta utente 2026-06-20). */
    if (ORION._currentView === 'civ') {
      const cst = document.querySelector('[data-view-stage]');
      if (cst) { const sc = cst.scrollTop; try { UI().renderCivView(cst); } catch (_) { /* niente */ } cst.scrollTop = sc; }
    }
    /* Stessa reattività per le sotto-viste Economia: anomalie in raccolta,
       flussi e saldi cambiano Impulso per Impulso (richiesta utente 2026-06-19). */
    if (typeof ORION._currentView === 'string' && ORION._currentView.indexOf('econ-') === 0) {
      const est = document.querySelector('[data-view-stage]');
      if (est) { const sc = est.scrollTop; try { UI().refreshActiveTradeView(est); } catch (_) { /* niente */ } est.scrollTop = sc; }
    }
    UI().updateTimeControlsHint();
    /* Autosave a ogni avanzamento del tempo: punto unico (passo D2a). */
    autosaveAfterAdvance(g);
    /* Rilancia l'animazione DS dal tick corrente (ricomincia da Ι appena maturato) */
    if (ORION.timer && ORION.timer.playing) {
      ORION.timer.lastTickReal = performance.now();
    }
    return res;
  }

  /* Autosave a ogni avanzamento del tempo (passo D2a). Misure (PR D2a):
     serialize + scrittura costano ~1 ms e il timer, alla velocità massima
     (32×), produce ~1 Impulso al secondo → nessun raggruppamento: si scrive
     subito, così un reload riprende sempre dall'ultimo Impulso. */
  const stats = { autosaveWrites: 0 };
  function autosaveAfterAdvance(game) {
    if (ORION.save && ORION.save.autosave) {
      ORION.save.autosave(game);
      stats.autosaveWrites++;
    }
    /* Le colonie possono essere cambiate: la mappa galassia ridisegna solo
       se la sua immagine cambierebbe davvero (Fase 4 · passo C). */
    if (ORION.map && ORION.map.requestRefresh) ORION.map.requestRefresh();
  }

  /* Ferma il timer alla chiusura della partita per non avere avanzamenti in
     background dopo "Nuova partita" / ritorno al menu (decisione #31). */
  function stopTimerIfRunning() {
    if (ORION.timer && ORION.timer.playing) {
      try { stopPlay(); } catch (_) { /* niente */ }
    }
  }

  ORION.appLoop = {
    runAdvance: runAdvance,
    manualAdvance: manualAdvance,
    playTick: playTick,
    startPlay: startPlay,
    stopPlay: stopPlay,
    togglePlay: togglePlay,
    changeSpeed: changeSpeed,
    shouldAutoPause: shouldAutoPause,
    secPerImpulse: secPerImpulse,
    timerLabel: timerLabel,
    loadTimerPrefs: loadTimerPrefs,
    saveTimerPrefs: saveTimerPrefs,
    stopTimerIfRunning: stopTimerIfRunning,
    PLAY_LEVELS: PLAY_LEVELS,
    DEFAULT_AUTOPAUSE: DEFAULT_AUTOPAUSE,
    stats: stats
  };
})(typeof window !== 'undefined' ? window : this);
