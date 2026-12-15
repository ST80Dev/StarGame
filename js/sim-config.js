/* =====================================================================
   ORION EMPIRES — sim-config.js
   Costanti di bilanciamento della simulazione (ex time.CFG) + bias di classe
   (CLASS_BIAS). Un solo oggetto condiviso: ORION.time.CFG è lo stesso riferimento.

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  /* --- Costanti di bilanciamento (centralizzate per future tarature) --- */
  const CFG = {
    /* Scarsità §7.4 — frizione graduale, mai game-over */
    /* Decisione #45 v3: SCARCITY_LOW_STOCK rimosso — soglie assolute non
       scalano. Lo state 'low'/'crit' ora deriva da POP_RUNWAY_LOW/CRIT
       (Ι rimanenti al ritmo attuale di drenaggio), gestito in processScarcity. */
    PROD_MALUS_LOW:   0.10,     // −10% produzione globale in allerta
    PROD_MALUS_CRIT:  0.30,     // −30% in critico (stock=0, netto<0)
    RECOVERY_IMPULSI: 3,        // I di netto positivo per uscire dallo stato

    /* Popolazione §9.3 */
    POP_GROWTH_BASE: 0.007,     // unità pop / Impulso a morale 1, no malus (decisione #37: crescita lenta, di lungo periodo)
    POP_MORALE_HOMEBASE: 0.15,  // +morale pianeta base §8.1
    POP_MORALE_HABITATION: 0.05,// +morale per centro abitativo
    POP_MORALE_MAX: 1.35,
    POP_GROWTH_HOSPITAL: 0.6,   // moltiplicatore se ospedale presente
    POP_FAMINE_AFTER: 30,       // I di carestia/sete prima del decremento
    POP_FAMINE_RATE: 30,        // 1 unità ogni N I sotto carestia
    POP_CLASS_SHIFT: 0.015,     // velocità riallineamento mix classi/Impulso

    /* Capacità di carico §9.3 (decisione #37) — consumo pro-capite + plateau.
       La popolazione consuma cibo/acqua per unità: la crescita si ferma in
       PLATEAU quando la produzione LOCALE eguaglia il consumo, SENZA carestia
       (il netto resta ≈0, lo stock stabile). Per superare il plateau servono
       più fattorie/impianti idrici o — per i mondi più capienti — import via
       rotte commerciali (M12). Contabilità per-colonia (emenda decisione #35).
       Il consumo si applica solo in fase `operational` (non durante settling). */
    POP_FOOD_PER_UNIT:  2.5,    // cibo consumato per unità di pop / Impulso (decisione #38: ritarato sul modello a moduli)
    POP_WATER_PER_UNIT: 2.0,    // acqua consumata per unità di pop / Impulso
    /* Bilanciamento 2026-06-16 (sessione capitale endgame): la popolazione
       drena anche met/en (servizi residenziali, climatizzazione, ricambi
       infrastrutturali). Specchio di POP_FOOD/WATER. Tarato perché una
       capitale terrestre maxata (pop 12) abbia break-even energia/metalli
       sotto questo livello e debba importare via rotte. */
    POP_EN_PER_UNIT:    0.5,    // energia consumata per unità di pop / Impulso
    POP_MET_PER_UNIT:   0.6,    // metalli consumati per unità di pop / Impulso (manutenzione civile)
    /* Razioni equipaggio AL PORTO (decisione 2026-06-15, speculare a #74
       manutenzione metalli): ogni equipaggio NON in viaggio drena cibo+acqua
       sulla colonia di sosta. "Non in viaggio" = idle in colony.crews.explorer
       + crews di flotte docked/orbiting nel sistema della colonia (in-transit
       esclusi: hanno la riserva di viaggio #74). Solo in fase operational.
       Per-equipaggio: razione superiore alla pop per-capita (squadre specializzate
       ben nutrite) ma totale piccolo (pochi crews vs milioni di abitanti).
       Dimezzato su feedback utente per non azzerare il netto in early game
       quando 6-10 crews rientrano simultaneamente. */
    CREW_PORT_FOOD:   0.20,     // cibo per equipaggio al porto / Impulso
    CREW_PORT_WATER:  0.15,     // acqua per equipaggio al porto / Impulso
    /* Decisione #45 emenda v3: gating della crescita pop per RUNWAY (Ι che
       le scorte coprono al ritmo attuale di consumo), non per stato assoluto
       del magazzino. Soglie scelte per coerenza con POP_FAMINE_AFTER (30 Ι):
       l'allerta scatta quando ti resta meno del tempo di reazione famine. */
    POP_RUNWAY_LOW:  30,        // < 30 Ι di scorte → crescita rallentata
    POP_RUNWAY_CRIT: 10,        // < 10 Ι di scorte → crescita ferma
    POP_SUPPLY_REF:     3,      // surplus locale che dà crescita a velocità piena
    POP_LEVEL_COST:     0.6,    // freno temporale: ogni livello costa 1+0.6·(pop−1) accumulo

    /* Cancelli strutturali impliciti (decisione #37bis): oltre la "capacità
       abitativa" della colonia il sovraffollamento abbatte la morale → la
       crescita si ferma in plateau. Non c'è alcun avviso esplicito: il
       giocatore vede la morale calare mentre la città cresce e deduce che
       serve sviluppare l'habitat (centro abitativo, ospedale, e in futuro
       strutture tech M13). Le risorse decidono un tetto, l'habitat un altro:
       cresce solo chi soddisfa entrambi. Numeri qui, mai mostrati in UI. */
    POP_HOUSING_BASE:      3.0,   // unità sostenibili dall'insediamento nudo
    POP_HOUSING_PER_LEVEL: 4.5,   // capacità abitativa per resa-cumulata moduli centro abitativo
    POP_HOSPITAL_HOUSING:  3.0,   // capacità extra per resa-cumulata moduli ospedale (densità/sanità)
    POP_CROWD_START:       0.8,   // rapporto pop/capacità oltre cui inizia il malus
    POP_CROWD_SLOPE:       2.5,   // ripidità del crollo morale da sovraffollamento

    /* Gestione rifiuti — Fase 0 (decisione #48). Modello IBRIDO: i rifiuti
       sono una QUANTITÀ accumulata (`colony.waste.stock`) e una SATURAZIONE
       (stock/capacità) che genera pressione. Popolazione e industria li
       producono; gli impianti di riciclo li trattano (→ energia) e ne alzano
       la capacità. Oltre la soglia di guardia la saturazione abbatte la
       produzione in modo PROGRESSIVO — il "deperimento" del pianeta — ma
       sempre recuperabile (decisione #22: mai fail-state; basta 1 impianto
       di riciclo per invertire la rotta). Numeri tarati perché in Fase 0 la
       pressione si avverta solo nel lungo periodo su colonie sviluppate. */
    /* Gestione rifiuti — RETUNE (decisione #48): problema di LUNGO TERMINE,
       legato alla POPOLAZIONE e tarato sul MAX STRESS della colonia.
       - generazione pop SUPER-LINEARE (K·pop²): trascurabile a pop bassa,
         sale solo avvicinandosi al cap → ci si pensa solo a colonia matura.
       - industria = sorgente SECONDARIA (contributo piccolo).
       - capacità ALTA: a generazione massima il contenitore si riempie in
         ~170 Ι (non in pochi Ι), con ~120 Ι di margine prima del malus.
       - UN impianto di riciclo lvl1 (wasteProcess 10) regge lo stress max di
         un mondo-giardino pieno → niente più "rincorsa" agli upgrade.
       Filosofia invariata (decisione #22): mai fail-state, malus progressivo. */
    WASTE_POP_K:         0.04,   // rifiuti pop / Ι = K · pop² (super-lineare)
    WASTE_BY_CAT: {              // rifiuti / modulo / Ι per categoria (sorgente secondaria)
      estrattiva: 0.10, produttiva: 0.15, militare: 0.08,
      ricerca:    0.04, civile:    0.04, avanzata:  0.08
    },
    WASTE_BASE_CAPACITY: 2000,   // contenimento di base (buffer ampio → lungo termine)
    WASTE_ENERGY_YIELD:  0.30,   // energia recuperata per unità di rifiuto trattato (a livello 1)
    WASTE_EFF_PER_LEVEL: 0.05,   // +5% resa energia per livello del riciclo (L1 0.30 → L5 0.36)
    WASTE_SAT_WARN:      0.75,   // saturazione oltre cui inizia il malus (stato 'saturo')
    WASTE_MALUS_SAT:     0.10,   // malus produzione a saturazione = 1.0
    WASTE_MALUS_CRIT:    0.25,   // malus massimo (saturazione ≥ 2.0, overflow ignorato)
    /* #48 Fase 1: i mondi OSTILI (bassa pop, "liability") fanno da hub di
       riciclo — bonus su capacità + trattamento dell'impianto di riciclo.
       Dà scopo ai mondi-discarica quando ricevono rifiuti via rotte (Fase 2). */
    WASTE_RECYCLE_BODY_BONUS: {
      gassoso: 1.6, cintura: 1.5, vulcanico: 1.5, ghiacciato: 1.4, luna: 1.3, desertico: 1.2
    },

    /* Combattimento M09 — Fase A (decisione #49). Filosofia "declino a
       spirale con leve di recovery": le perdite alimentano un MORALE
       d'impero in calo (→ moltiplicatore negativo sulla produzione, come
       scarsità/rifiuti) e una PRESSIONE che alza la frequenza delle razzie.
       Tutto BOUNDED e recovery-friendly (#22): un singolo scontro perso non
       è catastrofico, ma una CATENA di sconfitte compone la spirale. La
       morale risale e la pressione decade da sole nel tempo → recovery
       passivo; le leve attive (consolidare/abbandonare) sono Fase B. */
    WAR_MORALE_FLOOR:     0.6,   // pavimento del moltiplicatore produzione da morale
    WAR_MORALE_RECOVER:   0.004, // /Ι risalita morale verso 1.0
    WAR_PRESSURE_DECAY:   0.01,  // /Ι decadimento pressione verso 0
    WAR_MORALE_PER_SHIP:  0.012, // calo morale per nave persa
    WAR_MORALE_PER_LOOT:  0.04,  // calo morale per colonia saccheggiata
    WAR_MORALE_PER_DEFEAT:0.02,  // calo morale per battaglia persa dal giocatore
    WAR_PRESSURE_PER_LOSS:0.06,  // +pressione per evento negativo
    WAR_MORALE_PER_WIN:   0.015, // risalita morale per battaglia vinta (recupero attivo)

    /* Razzie pirata (incursioni inbound, §17.5). Cadenza all'AI-tick; la
       probabilità di lancio scala con la pressione. Preavviso = ETA di
       viaggio (recovery-friendly: il giocatore vede l'incursione arrivare). */
    PIRATE_INCURSION_BASE: 0.05, // prob. base/covo/AI-tick (a pressione 0)
    PIRATE_INCURSION_PRESSURE: 0.25, // +prob a pressione 1.0
    AI_INCURSION_BASE: 0.05,     // M09 Fase B: prob. base incursione AI ostile/AI-tick
    PIRATE_RAID_LOOT_FRAC: 0.18, // frazione di stock saccheggiata se i predoni vincono (bounded)
    PIRATE_RAID_STRUCT_DMG: 35,  // hp tolti a una struttura colpita
    PIRATE_RAID_POP_LOSS:   1,   // unità pop perse in un saccheggio

    /* Riparazione passiva (recovery-friendly, §10.2): le strutture
       danneggiate in battaglia risalgono di hp da sole quando il sistema
       non è sotto attacco. */
    STRUCT_REPAIR_PER_I:  1.5,   // hp/Ι recuperati dalle strutture danneggiate
    STATION_DEFENSE_COOLDOWN: 8, // Ι fra due difese autonome di una stazione (#81)

    /* Osservatorio §7.3 */
    SCAN_OBSERVATION_I: 10,     // I di osservazione dopo completamento

    /* "Prossimo evento" */
    NEXT_EVENT_FALLBACK: 10,    // I se non c'è nessun evento pianificato
    NEXT_EVENT_HARD_CAP: 500,   // safety

    /* Multi-pista vittoria (decisione #23): il victoryCheck è costoso →
       lo chiamiamo ogni N Impulsi, non a ogni tick. L'hook esiste anche
       senza M20 così il loop non va rifattorizzato dopo. */
    VICTORY_CHECK_EVERY_I: 5
  };

  /* Vettori di bias di classe per struttura (M05): le costruzioni
     orientano gradualmente il mix della popolazione (§9.3). */
  const CLASS_BIAS = {
    'miniera':           { operai: 2 },
    'centrale-solare':   { tecnici: 1, operai: 1 },
    'impianto-idrico':   { tecnici: 1, operai: 1 },
    'fattoria':          { operai: 2 },
    'fonderia':          { tecnici: 2, operai: 1 },
    'raffineria':        { tecnici: 2 },
    'laboratorio':       { scienziati: 3 },
    'osservatorio':      { scienziati: 2 },
    'cantiere-navale':   { militari: 2, operai: 1 },
    'accademia-militare':{ militari: 3 },
    'batteria-difesa':   { militari: 2, tecnici: 1 },
    'scudo-planetario':  { militari: 1, tecnici: 2 },
    'centro-abitativo':  { operai: 1, tecnici: 1, mercanti: 1 },
    'ospedale':          { scienziati: 1, tecnici: 1 },
    'mercato':           { mercanti: 3 },
    'impianto-riciclo':  { operai: 1, tecnici: 1 },
    'impianto-esotico':  { scienziati: 2, tecnici: 1 }
  };

  ORION.simConfig = {
    CFG: CFG,
    CLASS_BIAS: CLASS_BIAS
  };
})(typeof window !== 'undefined' ? window : this);
