/* =====================================================================
   ORION EMPIRES — calendar.js
   Calendario del Faro (#30): Impulso/Κ/Φ/Ω, formattazione delle Date Stellari.
   ORION.calendar: format, currentDS, currentDSHtml, splitFaro, I_PER_*.

   Estratto da time.js (Revisione 2026, passo D1): codice spostato senza
   cambi di logica (golden replay invariato).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const CFG = ORION.simConfig.CFG;
  /* --- Helpers ---
     CALENDARIO DEL FARO (decisione #30 — sostituisce "DS <orb>.<imp>" di M05).
     Quattro unità ancorate alla pulsar di Orion:
       Ι (iota)  = Impulso (battito)     — atomica
       Κ (kappa) = Ciclo di nutazione    = 10 Ι
       Φ (phi)   = Fase di precessione   = 12 Κ = 120 Ι
       Ω (omega) = Eone (grande risonanza) = 20 Φ = 2400 Ι
     I rapporti irregolari (10:12:20) sono *intenzionalmente* non potenze
     di 10: l'occhio non collassa più i campi a un decimale e ogni unità
     "conta" davvero (vedi discussione di sessione → CLAUDE.md decisione #30).
     Rapporti ridotti rispetto alla v1 (50:20:100) per far comparire Φ/Ω
     anche in campagne brevi — vedi decisione di sessione.

     Decisione di sessione: il tempo parte da 0 per ogni partita.
     `startEpochOrbita` resta nel payload per retro-compat di shape, ma
     non viene più letto dal formatter — i save vecchi mostrano la loro
     `timeImpulsi` netta (equivalente a sottrarre l'offset iniziale). */
  const I_PER_K = 10;
  const K_PER_PHI = 12;
  const PHI_PER_OMEGA = 20;
  const I_PER_PHI = I_PER_K * K_PER_PHI;          // 120
  const I_PER_OMEGA = I_PER_PHI * PHI_PER_OMEGA;  // 2400

  function splitFaro(absI) {
    absI = Math.max(0, Math.floor(absI || 0));
    const omega = Math.floor(absI / I_PER_OMEGA); absI -= omega * I_PER_OMEGA;
    const phi   = Math.floor(absI / I_PER_PHI);   absI -= phi * I_PER_PHI;
    const kappa = Math.floor(absI / I_PER_K);     absI -= kappa * I_PER_K;
    return { O: omega, F: phi, K: kappa, I: absI };
  }

  /* Formato configurabile: 'full' / 'compact' (default) / 'duration'. */
  function format(absImp, mode) {
    const p = splitFaro(absImp);
    mode = mode || 'compact';
    if (mode === 'full') {
      return 'Ω' + p.O + '·Φ' + p.F + '·Κ' + p.K + '·Ι' + p.I;
    }
    if (mode === 'duration') {
      /* Per le durate: omettiamo gli zeri di testa, mostriamo solo i campi
         significativi. Sempre almeno Ι (anche se 0). Esempi:
            14   → "14Ι"
            60   → "1Κ·10Ι"
            120  → "2Κ·20Ι"
            1200 → "1Φ·4Κ"  (Ι=0 omesso se ci sono unità superiori non-zero)
            100000 → "1Ω"   (tutto il resto a zero) */
      const parts = [];
      if (p.O) parts.push('Ω' + p.O);
      if (p.F) parts.push('Φ' + p.F);
      if (p.K) parts.push('Κ' + p.K);
      if (p.I || parts.length === 0) parts.push('Ι' + p.I);
      return parts.join('·');
    }
    /* compact: "1·87·6·47" — sigla in testa per disambiguare. */
    return p.O + '·' + p.F + '·' + p.K + '·' + p.I;
  }

  function currentDS(game) {
    if (!game) return '—';
    /* Decisione di sessione: il tempo parte da 0 per ogni partita
       (timeImpulsi=0 al new), ignoriamo startEpochOrbita anche per i
       save vecchi — equivalente a "sottrarre l'offset iniziale". Niente
       migrazione: il campo resta sul disco ma non viene letto. */
    return format(game.timeImpulsi || 0, 'compact');
  }
  /* PR-H: versione HTML del formato compact con i 4 valori colorati
     per unità del Faro (Ω·Φ·Κ·Ι). Tinte coerenti con .ds-unit:
     Ω=viola · Φ=ambra · Κ=verde · Ι=ciano. Pensata per l'HUD DATA
     dove ogni segmento ha significato posizionale fisso. */
  function currentDSHtml(game) {
    if (!game) return '—';
    const p = splitFaro(game.timeImpulsi || 0);
    return '<span class="ds-val ds-val--omega">' + p.O + '</span>' +
      '<span class="ds-sep">·</span>' +
      '<span class="ds-val ds-val--phi">' + p.F + '</span>' +
      '<span class="ds-sep">·</span>' +
      '<span class="ds-val ds-val--kappa">' + p.K + '</span>' +
      '<span class="ds-sep">·</span>' +
      '<span class="ds-val ds-val--iota">' + p.I + '</span>';
  }

  ORION.calendar = {
    I_PER_K: I_PER_K,
    K_PER_PHI: K_PER_PHI,
    PHI_PER_OMEGA: PHI_PER_OMEGA,
    I_PER_PHI: I_PER_PHI,
    I_PER_OMEGA: I_PER_OMEGA,
    splitFaro: splitFaro,
    format: format,
    currentDS: currentDS,
    currentDSHtml: currentDSHtml
  };
})(typeof window !== 'undefined' ? window : this);
