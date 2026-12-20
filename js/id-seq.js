/* =====================================================================
   ORION EMPIRES — id-seq.js
   Contatore monotono persistente per gli id "umani" delle entità
   (equipaggi, missioni, contratti, crisi, stazioni…). Vive in
   `game.idSeq` come delta (lazy init, nessun cambio di schema): a ogni
   reload riprende da dove era, quindi niente id duplicati.

   Estratto da time.js (Revisione 2026, passo D2a): non appartiene
   all'orchestratore del tick. Codice spostato senza cambi di logica.

   ORION.idSeq esposto:
     - next(game, prefix)   → "<prefix>-<n>" (n parte da 1 per prefisso)
     - nextCrewId(game)     → next(game, 'crew')
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};

  function next(game, prefix) {
    if (!game.idSeq) game.idSeq = {};
    const cur = (game.idSeq[prefix] | 0) + 1;
    game.idSeq[prefix] = cur;
    return prefix + '-' + cur;
  }
  function nextCrewId(game) { return next(game, 'crew'); }

  ORION.idSeq = { next: next, nextCrewId: nextCrewId };
})(typeof window !== 'undefined' ? window : this);
