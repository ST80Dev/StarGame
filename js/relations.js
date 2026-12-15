/* =====================================================================
   ORION EMPIRES — relations.js
   Punto d'accesso unico a disposizione e relazione di una civiltà AI verso
   il giocatore (Revisione 2026, passo D1, AUDIT §2/§7b). Prima: ~45
   scritture dirette `civ.disposition = …` / `civ.relation = …` sparse in
   9 moduli, con limiti diversi caso per caso. Le semantiche restano quelle
   di ogni chiamante, ma ora sono ESPLICITE nella chiamata.

   ORION.relations
     disposition(civ)                    lettura (civ.disposition || 0)
     setDisposition(civ, v)              scrittura secca (il chiamante ha già limitato v)
     shiftDisposition(civ, delta, opts)  cur = disposition(civ); cur + delta, poi limiti:
                                           default −100..100; opts.min / opts.max = null
                                           → nessun limite da quel lato (come prima in
                                           alcuni punti di diplomacy/cohesion).
     raiseDisposition(civ, floor)        max(cur, floor)   (pace/alleanza/vassallo)
     lowerDisposition(civ, cap)          min(cur, cap)     (guerra/ribellione)
     relation(civ)                       lettura grezza (civ.relation); la relazione
                                           EFFETTIVA (alleanza da vassallaggio, …) resta
                                           diplomacy.effectiveRelation(game, civ)
     setRelation(civ, rel)               'peace' | 'war' | 'alliance'
     ensure(civ)                         inizializzazione lazy della relazione ('peace')

   Le letture dirette restano ammesse (molte, soprattutto UI): la regola è che
   la SCRITTURA passa di qui.
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const DISP_MIN = -100, DISP_MAX = 100;

  function disposition(civ) { return (civ && civ.disposition) || 0; }

  function setDisposition(civ, v) { civ.disposition = v; return v; }

  function shiftDisposition(civ, delta, opts) {
    const lo = (opts && opts.min !== undefined) ? opts.min : DISP_MIN;
    const hi = (opts && opts.max !== undefined) ? opts.max : DISP_MAX;
    let v = (civ.disposition || 0) + delta;
    if (hi != null) v = Math.min(hi, v);
    if (lo != null) v = Math.max(lo, v);
    civ.disposition = v;
    return v;
  }

  function raiseDisposition(civ, floor) {
    civ.disposition = Math.max(civ.disposition || 0, floor);
    return civ.disposition;
  }
  function lowerDisposition(civ, cap) {
    civ.disposition = Math.min(civ.disposition || 0, cap);
    return civ.disposition;
  }

  function relation(civ) { return civ ? civ.relation : undefined; }
  function setRelation(civ, rel) { civ.relation = rel; return rel; }

  function ensure(civ) {
    if (civ && !civ.relation) civ.relation = 'peace';
    return civ ? civ.relation : 'peace';
  }

  ORION.relations = {
    DISP_MIN: DISP_MIN, DISP_MAX: DISP_MAX,
    disposition: disposition,
    setDisposition: setDisposition,
    shiftDisposition: shiftDisposition,
    raiseDisposition: raiseDisposition,
    lowerDisposition: lowerDisposition,
    relation: relation,
    setRelation: setRelation,
    ensure: ensure
  };
})(typeof window !== 'undefined' ? window : this);
