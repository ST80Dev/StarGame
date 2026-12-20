/* =====================================================================
   Orion Empires — Testo della Cronaca (passo D2c, Revisione 2026)
   ---------------------------------------------------------------------
   La cronaca si salva come DATI, non come HTML. Una voce di
   game.chronicle[] è:

     { kind, impulso, cat, mod, data, snap?, target? }

   - kind/impulso: tipo stabile dell'evento e Impulso in cui è avvenuto;
   - cat ('galaxy'|'colony') e mod (classe semantica, UI_GUIDE §7):
     decisi all'emissione e salvati, così la sezione non cambia;
   - data: proiezione dell'evento con i soli campi che il testo legge,
     tutti testo grezzo / numeri (nessun HTML, nessun riferimento vivo);
   - snap: valori letti da stato MUTABILE al momento dell'evento (rango
     di conoscenza di una civiltà, nome del consigliere in carica, nome
     di una stazione, etichetta di ruolo…). Congelarli garantisce che la
     frase resti quella mostrata la prima volta, anche dopo che lo stato
     è cambiato (es. una civiltà "ignota" poi contattata);
   - target: metadato cliccabile (già dati, vedi computeChronicleTarget).

   Il testo/HTML si genera SOLO a schermo con render(entry, game): pura,
   senza DOM. Quello che è immutabile (nomi di sistemi/pianeti, sigle di
   regione: derivano dal seed) si legge dalla partita; l'escape HTML
   avviene qui, mai nei dati.

   Emissione (main.js): capture(ev) → entry; render(entry, game,
   { live: true, src: ev }) riempie snap e restituisce { html, mod, fx }:
   fx sono gli effetti dichiarati (lezione tutorial, ridisegno mappa,
   ultima battaglia, sconfitta) che main.js esegue. A schermo fx si
   ignora.
   ===================================================================== */
(function (root) {
  'use strict';
  const ORION = root.ORION = root.ORION || {};

  /* ---- Stato di una singola chiamata a render (sincrona, non rientrante). */
  let G = null;        /* partita */
  let SNAP = null;     /* entry.snap (scrivibile solo in live) */
  let LIVE = false;    /* true all'emissione: le letture mutabili si congelano */
  let SRC = null;      /* evento originale (live) o dati (a schermo) */
  let OUT = null;      /* { html, mod } */
  let FX = null;       /* effetti dichiarati */

  function escapeHtml(s) { return ORION.util.escapeHtml(s); }
  function push(html, mod) { OUT = { html: html, mod: mod || '' }; }
  function fx(type, arg) { FX.push(arg === undefined ? { type: type } : { type: type, id: arg }); }
  /* Lettura di stato mutabile: congelata in snap all'emissione. */
  function S(key, fn) {
    if (SNAP && Object.prototype.hasOwnProperty.call(SNAP, key)) return SNAP[key];
    const v = fn();
    if (LIVE && SNAP) SNAP[key] = (v === undefined) ? null : v;
    return v;
  }

  /* ---- Helper di formato (condivisi con main.js, che vi delega). ---- */
  function findGroup(game, id) {
    const groups = (game && game.galaxy && game.galaxy.groups) || [];
    for (let i = 0; i < groups.length; i++) if (groups[i].id === id) return groups[i];
    return null;
  }
  function regionAcronymFor(game, sysId) {
    if (!game) return '';
    const sys = game.galaxy.systems[sysId];
    if (!sys) return '';
    const grp = findGroup(game, sys.cluster);
    return (grp && grp.acronym) || '';
  }
  function tagHtml(text) {
    if (!text) return '';
    return ' <span class="name-tag">' + text + '</span>';
  }
  /* Tag per il nome di un sistema: [VLV] */
  function systemTag(game, sysId) { return tagHtml(regionAcronymFor(game, sysId)); }
  /* Tag per il nome di un pianeta/luna: [VLV·Vega II] */
  function bodyTag(game, sysId) {
    if (!game) return '';
    const sys = game.galaxy.systems[sysId];
    if (!sys) return '';
    const acr = regionAcronymFor(game, sysId);
    return tagHtml((acr ? acr + '·' : '') + sys.name);
  }
  function systemNameFromKey(game, key) {
    const parts = (key || '').split(':');
    if (parts.length < 2) return '—';
    const sid = Number(parts[0]);
    const sys = game.galaxy && game.galaxy.systems && game.galaxy.systems[sid];
    return sys ? sys.name : ('Sistema ' + sid);
  }
  function colonyNameFromKey(game, key) {
    if (!game || !key) return '—';
    const parts = String(key).split(':');
    const sid = Number(parts[0]); const bk = parts[1];
    try {
      const sys = ORION.system.generate(game.galaxy, sid);
      const pl = ORION.planet.generate(game.galaxy, sys, bk);
      return pl ? ('<strong>' + escapeHtml(pl.name) + '</strong>') : ('Sistema ' + sid);
    } catch (e) { return 'Sistema ' + sid; }
  }
  function bodyName(game, sysId, bodyKey) {
    if (!bodyKey || sysId == null || sysId < 0) return null;
    if (!ORION.system || !ORION.system.generate || !ORION.system.findBody) return null;
    try { const ds = ORION.system.generate(game.galaxy, sysId); const b = ds && ORION.system.findBody(ds, bodyKey); return b ? b.name : null; }
    catch (e) { return null; }
  }
  /* Glifo delle unità DS (Ι/Κ/Φ/Ω) come icona SVG, lettera come ripiego. */
  const DS_UNIT_MAP = { 'Ι': 'iota', 'Κ': 'kappa', 'Φ': 'phi', 'Ω': 'omega' };
  function dsUnit(letter) {
    const iconName = DS_UNIT_MAP[letter];
    if (!iconName || !(ORION && ORION.icon)) {
      return '<span class="ds-unit" aria-hidden="true">' + letter + '</span>';
    }
    return '<span class="ds-unit ds-unit--' + iconName + '" title="' +
      iconName.charAt(0).toUpperCase() + iconName.slice(1) +
      '" aria-hidden="true">' + ORION.icon(iconName) + '</span>';
  }
  function iU() { return dsUnit('Ι'); }
  function resGlyph(k) { return { met: '⛭', en: '⚡', food: '❖', water: '≈' }[k] || '·'; }
  function resIcon(k) {
    const g = resGlyph(k);
    return '<span class="res-icon res-icon--' + k + '" aria-hidden="true">' + g + '</span>';
  }
  function tradeResLabel(k) {
    return { met: 'metalli', en: 'energia', food: 'cibo', water: 'acqua', waste: 'rifiuti ♻' }[k] || k;
  }
  /* Categoria derivata dalla classe semantica `mod` (UI_GUIDE §7). */
  function catFromMod(mod) {
    if (mod === 'civ' || mod === 'fleet' || mod === 'explore' || mod === 'reputation') return 'galaxy';
    return 'colony';
  }

  /* ---- Consiglio (M14 Fase B2/B3). ---- */
  const COUNCIL_RES_LABEL = { met: 'metalli', en: 'energia', food: 'cibo', water: 'acqua' };
  function councilWhoOf(game, role) {
    const adv = (ORION.council && game) ? ORION.council.advisorByRole(game, role) : null;
    return adv ? (adv.label + ' ' + adv.name)
      : ((ORION.council && ORION.council.ROLES[role]) ? ORION.council.ROLES[role].label : 'Consiglio');
  }
  /* `who` opzionale: chi parla (congelato in cronaca). */
  function councilAdviceParts(game, role, topic, ref, res, who) {
    if (who == null) who = councilWhoOf(game, role);
    const cn = ref ? systemNameFromKey(game, ref) : '';
    const rl = res ? (COUNCIL_RES_LABEL[res] || res) : '';
    let msg;
    switch (topic) {
      case 'incursion-inbound': msg = 'un\'incursione è in rotta' + (cn ? ' verso <strong>' + escapeHtml(cn) + '</strong>' : '') + '. Valuta rinforzi, richiamo flotte o evacuazione.'; break;
      case 'pressure-high': msg = 'la pressione nemica è alta. Consolida sulla capitale o cerca tregue diplomatiche.'; break;
      case 'colony-undefended': msg = '<strong>' + escapeHtml(cn) + '</strong> è priva di difese planetarie con il nemico vicino.'; break;
      case 'scarcity-crit': msg = 'carestia critica di <strong>' + escapeHtml(rl) + '</strong> su <strong>' + escapeHtml(cn) + '</strong>: intervieni subito.'; break;
      case 'scarcity-low': msg = 'scorte di <strong>' + escapeHtml(rl) + '</strong> in calo su <strong>' + escapeHtml(cn) + '</strong>.'; break;
      case 'research-idle': msg = 'i laboratori producono ricerca ma nessun progetto è attivo. Scegli una tecnologia.'; break;
      default: msg = 'segnala una situazione da valutare.';
    }
    return { who: who, msg: msg };
  }
  function councilActionDescOf(game, action) {
    if (!action) return '';
    if (action.type === 'diplo') return 'una <strong>proposta di pace</strong> con <strong>' + escapeHtml(action.civName || '—') + '</strong>';
    if (action.type === 'trade-route') return 'una <strong>rotta</strong> di ' + escapeHtml(COUNCIL_RES_LABEL[action.resource] || action.resource) +
      ' da <strong>' + escapeHtml(systemNameFromKey(game, action.src)) + '</strong> a <strong>' + escapeHtml(systemNameFromKey(game, action.dst)) + '</strong>';
    if (action.type === 'research') return 'l\'avvio della ricerca <strong>«' + escapeHtml(action.techName || '') + '»</strong>';
    return action.type;
  }

  /* ---- Misteriosità voci AI lontane (decisione #34, R2) ----
     rank 0 (sconosciuta): nome e regione velati; rank 1 (avvistata): nome
     reale, regione attenuata; rank ≥ 2 (contatto): testo pieno. */
  function civKnowRank(game, civName) {
    if (!civName || !game || !Array.isArray(game.civs)) return 0;
    const c = game.civs.find(function (x) { return x.name === civName; });
    if (!c) return 0;
    return (ORION.ai && ORION.ai.knowledgeRank) ? ORION.ai.knowledgeRank(c) : 3;
  }
  function mysteryCivOf(civName, regionLabel, rank) {
    if (rank >= 2) return { name: escapeHtml(civName || '—'), region: escapeHtml(regionLabel || '—'), mystery: false };
    if (rank >= 1) return { name: escapeHtml(civName || '—'), region: 'regioni remote', mystery: true };
    return { name: 'una potenza ignota', region: 'regioni non cartografate', mystery: true };
  }

  /* ---- Versioni "di render": leggono G e congelano lo stato mutabile. */
  function systemTagHtml(sysId) { return systemTag(G, sysId); }
  function bodyTagHtml(sysId) { return bodyTag(G, sysId); }
  function _flBodyNm(game, sysId, bodyKey) { return bodyName(game, sysId, bodyKey); }
  function colonyNameFromKeyR(key) { return colonyNameFromKey(G, key); }
  function chronicleMysteryCiv(civName, regionLabel) {
    const rank = S('rank:' + (civName || ''), function () { return civKnowRank(G, civName); });
    return mysteryCivOf(civName, regionLabel, rank);
  }
  function councilWho(role) {
    return S('who:' + role, function () { return councilWhoOf(G, role); });
  }
  function councilActionDesc(action) { return councilActionDescOf(G, action); }
  function councilAdviceHtml(ev) {
    const p = councilAdviceParts(G, ev.role, ev.topic, ev.ref, ev.res, councilWho(ev.role));
    return '<strong>' + escapeHtml(p.who) + '</strong>: ' + p.msg;
  }
  /* Etichetta ruolo §12.4 del Comandante dell'evento (congelata). */
  function cmdRoleLabel() {
    return S('cmdRole', function () { return commanderRoleLabel(SRC.commander); });
  }
  /* Nome del bersaglio di un assedio (colonia o stazione M16 Fase B #81).
     `stationName(id)` → nome della stazione o null se non esiste più. */
  function siegeTargetNameOf(game, ev, stationName) {
    if (ev.stationId) {
      const stName = stationName(ev.stationId);
      if (stName != null) return '<strong>' + escapeHtml(stName) + '</strong>';
      const sn = (game && ev.systemId != null && game.galaxy.systems[ev.systemId]) ? game.galaxy.systems[ev.systemId].name : null;
      return sn ? ('<strong>la stazione in ' + escapeHtml(sn) + '</strong>') : '<strong>una stazione</strong>';
    }
    return colonyNameFromKey(game, ev.colonyKey);
  }
  function liveStationName(game, id) {
    const st = (game && ORION.station) ? ORION.station.stationById(game, id) : null;
    return st ? st.name : null;
  }
  function siegeTargetName(ev) {
    return siegeTargetNameOf(G, ev, function (id) {
      return S('station:' + id, function () { return liveStationName(G, id); });
    });
  }
  /* Etichetta ruolo §12.4 di una figura Comandante (con ripiego legacy). */
  function commanderRoleLabel(c) {
    if (!c) return '—';
    if (ORION.commander && ORION.commander.roleLabel) return ORION.commander.roleLabel(c);
    return c.roleLabel || c.role || c.specializationLabel || c.specialization || '—';
  }

  /* =================================================================
     Eventi della simulazione (ex _chronicleEventBody di main.js).
     Un ramo chiama push(html, mod) una sola volta; nessuna push = voce
     non mostrata (es. fleet-leg-hop).
     ================================================================= */
  function simEventBody(ev) {
    const colonyNameFromKey = colonyNameFromKeyR;
    const ds = ORION.calendar.format(ev.impulso);
    const pname = (ev.planet && ev.planet.name) || '—';
    // Decisione #26: aggiungiamo il tag di appartenenza accanto al nome
    // del pianeta nelle voci di cronaca, così "Zaffiro" diventa subito
    // riconducibile a "Vega II nella regione VLV".
    const sysId = (ev.colony && typeof ev.colony.systemId === 'number') ? ev.colony.systemId
                : (ev.planet && typeof ev.planet.systemId === 'number') ? ev.planet.systemId
                : -1;
    const ptag = sysId >= 0 ? bodyTagHtml(sysId) : '';
    if (ev.kind === 'build-done') {
      push(ds + ' — <strong>' + ev.structName + '</strong> operativa su ' + pname + ptag + '.', 'planet');
    } else if (ev.kind === 'demolish-done') {
      const refundPct = Math.round((ev.refundRate || 0) * 100);
      push(ds + ' — <strong>' + ev.structName + '</strong> smantellata su ' + pname + ptag + ' (rimborso ' + refundPct + '%, morale −0,10 per 30 Ι).', 'planet');
    } else if (ev.kind === 'downgrade-done') {
      const refundPct = Math.round((ev.refundRate || 0) * 100);
      push(ds + ' — <strong>' + ev.structName + '</strong> ridotta a livello ' + ev.toLevel + ' su ' + pname + ptag + ' (rimborso ' + refundPct + '% dello step lvl ' + ev.fromLevel + ', morale −0,10 per 30 Ι).', 'planet');
    } else if (ev.kind === 'colony-done') {
      /* Decisione #66 estensione: se la nave coloniale ha trasportato coloni,
         la colonia nasce con N livelli iniziali invece di 1. */
      const seed = ev.seedLevels || 1;
      const seedTxt = seed > 1 ? ' con <strong>' + seed + ' livelli</strong> di pionieri sbarcati' : '';
      push(ds + ' — Nuova colonia attiva su <strong>' + pname + '</strong>' + ptag + seedTxt + '.', 'planet');
    } else if (ev.kind === 'scan-done') {
      const n = (ev.planet && ev.planet.advanced) ? ev.planet.advanced.length : 0;
      push(ds + ' — Osservatorio di ' + pname + ptag + ': scansione completata, ' + n + ' risorse avanzate rivelate.', 'explore');
    } else if (ev.kind === 'scarcity') {
      const RES = { met: 'metalli', en: 'energia', food: 'cibo', water: 'acqua' };
      const sev = ev.sev === 'crit' ? 'critica' : 'in allerta';
      push(ds + ' — ' + pname + ptag + ': carenza ' + sev + ' di <strong>' + RES[ev.res] + '</strong>.', 'system');
      /* M06.6: tutorial — prima volta che vediamo una carenza (low o crit). */
      fx('tutorial', 'scarcity');
    } else if (ev.kind === 'scarcity-recover') {
      const RES = { met: 'metalli', en: 'energia', food: 'cibo', water: 'acqua' };
      push(ds + ' — ' + pname + ptag + ': situazione <strong>' + RES[ev.res] + '</strong> rientrata.', 'system');
    } else if (ev.kind === 'waste') {
      /* Decisione #48 (Fase 0): saturazione rifiuti. */
      const sev = ev.sev === 'critico' ? 'critica (produzione in deperimento)' : 'satura';
      push(ds + ' — ' + pname + ptag + ': gestione rifiuti <strong>' + sev + '</strong>.', 'system');
      fx('tutorial', 'waste');
    } else if (ev.kind === 'waste-recover') {
      push(ds + ' — ' + pname + ptag + ': saturazione rifiuti <strong>rientrata</strong>.', 'system');
    } else if (ev.kind === 'pop-loss') {
      push(ds + ' — ' + pname + ptag + ': la popolazione cala per la carestia prolungata.', 'system');
    } else if (ev.kind === 'pop-crowd') {
      const crowdPct = Math.round((ev.crowd || 0) * 100);
      const mul = (ev.penalty != null) ? ev.penalty.toFixed(2) : '—';
      push(ds + ' — ' + pname + ptag + ': <strong>sovraffollamento</strong> (' + crowdPct +
        '% del cap abitativo, morale ×' + mul + '). Espandi il Centro Abitativo per riprendere la crescita.', 'system');
    } else if (ev.kind === 'pop-crowd-recover') {
      push(ds + ' — ' + pname + ptag + ': sovraffollamento <strong>rientrato</strong>.', 'system');
    } else if (ev.kind === 'victory') {
      const label = (ORION.victory && ORION.victory.TRACK_LABELS[ev.track]) || ev.track;
      push(ds + ' — <strong>Pista chiusa</strong>: ' + label + '.', 'explore');
    } else if (ev.kind === 'settle-stage') {
      /* M06.5 (decisione #27): voci scriptate della fase Insediamento. */
      const stage = ev.stage;
      let txt;
      if (stage === 'landing')       txt = 'Atterraggio dei moduli avanguardia su <strong>' + pname + '</strong>.';
      else if (stage === 'founding') txt = 'Fondazione di <strong>' + pname + '</strong>.';
      else /* civic */               txt = 'Primi insediamenti civili su <strong>' + pname + '</strong>.';
      push(ds + ' — ' + txt, 'planet');
    } else if (ev.kind === 'settle-done') {
      push(ds + ' — Insediamento completato — la colonia di <strong>' + pname + '</strong> è operativa.', 'planet');
    } else if (ev.kind === 'ship-built') {
      /* M08 Fase A: nome della classe dalla classe vera. */
      const sk = ev.shipKind || 'explorer';
      const scls = (ORION.fleet && ORION.fleet.getClass(sk)) || { name: 'scafo esploratore' };
      push(ds + ' — Nuova <strong>' + scls.name + '</strong> pronta al varo su ' + pname + ptag + '.', 'planet');
    } else if (ev.kind === 'station-ship-built') {
      /* M16: scafo leggero/medio assemblato al cantiere di una stazione. */
      const sk = ev.shipKind || 'caccia';
      const scls = (ORION.fleet && ORION.fleet.getClass(sk)) || { name: 'scafo' };
      const sName = (ev.systemId != null && G.galaxy.systems[ev.systemId])
        ? G.galaxy.systems[ev.systemId].name : '—';
      push(ds + ' — Nuovo <strong>' + escapeHtml(scls.name) + '</strong> assemblato alla stazione <strong>' +
        escapeHtml(ev.name || 'orbitale') + '</strong> in ' + escapeHtml(sName) +
        (ev.systemId != null ? systemTagHtml(ev.systemId) : '') + '.', 'fleet');
    } else if (ev.kind === 'capital-built') {
      /* M15: varo di una nave capitale — evento notevole (auto-pausa ON). */
      const sk = ev.shipKind || 'incrociatore';
      const scls = (ORION.fleet && ORION.fleet.getClass(sk)) || { name: 'nave capitale' };
      const isAdm = sk === 'ammiraglia';
      push(ds + ' — ' + (isAdm ? '★ ' : '') + 'La <strong>' + escapeHtml(scls.name) + '</strong> esce dai bacini di ' + pname + ptag + (isAdm ? ' — la nave ammiraglia della civiltà.' : '.'), 'planet');
      fx('tutorial', 'capital-ships');
    } else if (ev.kind === 'station-built' || ev.kind === 'station-upgraded' ||
               ev.kind === 'station-attacked' || ev.kind === 'station-destroyed' ||
               ev.kind === 'station-isolated' || ev.kind === 'station-resupplied' ||
               ev.kind === 'station-captured' || ev.kind === 'station-retaken') {
      const sName = (ev.systemId != null && G.galaxy.systems[ev.systemId])
        ? G.galaxy.systems[ev.systemId].name : '—';
      const where = '<strong>' + escapeHtml(ev.name || 'Stazione') + '</strong> in ' + escapeHtml(sName) + (ev.systemId != null ? systemTagHtml(ev.systemId) : '');
      if (ev.kind === 'station-captured') {
        push(ds + ' — ' + where + ' è stata <strong>catturata</strong> da <strong>' + escapeHtml(ev.civName || 'una civiltà') + '</strong>: ora è un presidio nemico. Riconquistala con un attacco.', 'system');
        fx('map');
      } else if (ev.kind === 'station-retaken') {
        push(ds + ' — ' + where + ' <strong>riconquistata</strong>: torna sotto il tuo controllo (danneggiata).', 'fleet');
        fx('map');
      } else if (ev.kind === 'station-built') {
        push(ds + ' — ' + where + ' è operativa: rifornisce le flotte e fortifica il sistema.', 'fleet');
        fx('tutorial', 'stations');
      } else if (ev.kind === 'station-upgraded') {
        push(ds + ' — ' + where + ' potenziata a <strong>livello ' + (ev.level || '?') + '</strong>.', 'fleet');
      } else if (ev.kind === 'station-attacked') {
        const enemy = ev.enemyKind === 'ai' ? 'una forza ostile' : 'i predoni';
        push(ds + ' — ' + where + (ev.won ? ' respinge ' + enemy + '.' : ' è sotto attacco da ' + enemy + '!'), 'system');
      } else if (ev.kind === 'station-destroyed') {
        push(ds + ' — ' + where + ' è stata <strong>distrutta</strong>. Si potrà ricostruire.', 'system');
      } else if (ev.kind === 'station-isolated') {
        push(ds + ' — ' + where + ' è <strong>isolata</strong>: serbatoio a secco, funzioni ridotte. Riavvicina una colonia o rifornisci.', 'system');
      } else {
        push(ds + ' — ' + where + ' di nuovo rifornita.', 'fleet');
      }
    } else if (ev.kind === 'crew-formed') {
      push(ds + ' — Nuovo <strong>equipaggio esploratore</strong> brevettato dall\'Accademia di ' + pname + ptag + '.', 'planet');
    } else if (ev.kind === 'mercantile-built') {
      /* M12 Fase A1: mercantile varato dall'Hangar. */
      const t = (ORION.trade && ORION.trade.getTier(ev.tier)) || { name: 'mercantile' };
      push(ds + ' — Nuovo <strong>' + escapeHtml(t.name) + '</strong> pronto al varo su ' + pname + ptag + '.', 'planet');
      fx('tutorial', 'mercantili');
    } else if (ev.kind === 'mercantile-promoted') {
      push(ds + ' — Un mercantile del consorzio sale al rango <strong>' + escapeHtml(ev.rank) + '</strong> dopo le rotte percorse.', 'planet');
    } else if (ev.kind === 'trade-route-interrupted') {
      const why = ev.reason === 'interrupted-route' ? 'rotta ostile' : 'sorgente esaurita';
      push(ds + ' — Rotta ' + colonyNameFromKey(ev.src) + ' → ' + colonyNameFromKey(ev.dst) + ' <strong>interrotta</strong> (' + why + ').', 'system');
    } else if (ev.kind === 'trade-route-resumed') {
      push(ds + ' — Rotta ' + colonyNameFromKey(ev.src) + ' → ' + colonyNameFromKey(ev.dst) + ' di nuovo <strong>operativa</strong>.', 'system');
    } else if (ev.kind === 'trade-route-closed') {
      push(ds + ' — Rotta commerciale chiusa.', 'system');
    } else if (ev.kind === 'waste-deal-closed') {
      push(ds + ' — Contratto di export rifiuti chiuso.', 'system');
    } else if (ev.kind === 'trade-raid') {
      const sys = G.galaxy.systems[ev.sysId];
      const where = sys ? (' presso <strong>' + escapeHtml(sys.name) + '</strong>') : '';
      push(ds + ' — <strong>Razzia pirata</strong> sulla rotta ' + colonyNameFromKey(ev.src) + ' → ' + colonyNameFromKey(ev.dst) +
        where + ': persi ' + resIcon(ev.resource) + Math.round(ev.lost) + ' · usura mercantile +' + (ev.wear | 0) + '%.', 'system');
      fx('tutorial', 'trade-raids');
    } else if (ev.kind === 'trade-mercantile-lost') {
      push(ds + ' — Mercantile <strong>ritirato</strong> (usura 100%) sulla rotta da ' + colonyNameFromKey(ev.src) + ': rotta chiusa.', 'system');
    } else if (ev.kind === 'agreement-suspended' || ev.kind === 'agreement-resumed' || ev.kind === 'agreement-ended') {
      /* Nome della civiltà congelato all'evento (snap). */
      const civNm = S('civ:' + ev.civId, function () {
        const civ = (G.civs || []).filter(function (c) { return c.id === SRC.civId; })[0];
        return civ ? civ.name : null;
      });
      const cname = civNm != null ? civNm : 'una civiltà';
      const verb = ev.kind === 'agreement-suspended' ? 'sospeso' : (ev.kind === 'agreement-resumed' ? 'ripreso' : 'concluso');
      push(ds + ' — Accordo commerciale con <strong>' + escapeHtml(cname) + '</strong> ' + verb + '.', 'explore');
    } else if (ev.kind === 'commander-promoted') {
      /* Decisione #43: la promozione di una figura Comandante è il
         "punto di nascita" dei soggetti militari nominati (gancio M14). */
      const c = ev.commander;
      const raceTxt = c.raceLabel ? (' · <em>' + escapeHtml(c.raceLabel) + '</em>') : '';
      push(ds + ' — <strong>' + escapeHtml(c.rank) + ' ' + escapeHtml(c.name) + '</strong> emerge dall\'equipaggio leggendario su ' + pname + ptag + ' · ruolo <em>' + escapeHtml(cmdRoleLabel()) + '</em> · tratto <em>' + escapeHtml(c.traitLabel) + '</em>' + raceTxt + '.', 'figure');
      fx('tutorial', 'commander-promoted');
    } else if (ev.kind === 'commander-ranked') {
      /* M14 (#75): la figura sale di rango servendo in battaglia. */
      const c = ev.commander;
      push(ds + ' — <strong>' + escapeHtml(c.name) + '</strong> promosso al rango di <strong>' + escapeHtml(ev.rank) + '</strong> (' + escapeHtml(cmdRoleLabel()) + ').', 'figure');
    } else if (ev.kind === 'colony-figure-emerged') {
      /* M14 Fase B1 (#77): una colonia matura genera una figura amministrativa. */
      const f = ev.figure;
      const roleL = S('figRole', function () {
        const sf = SRC.figure;
        return ORION.colonyFigure ? ORION.colonyFigure.roleLabel(sf) : (sf.roleLabel || sf.role);
      });
      const cn = systemNameFromKey(G, ev.colonyKey);
      push(ds + ' — <strong>' + escapeHtml(f.name) + '</strong> emerge come <strong>' + escapeHtml(roleL) + '</strong> dall\'amministrazione matura di <strong>' + escapeHtml(cn) + '</strong> · tratto <em>' + escapeHtml(f.traitLabel || '') + '</em>.', 'figure');
      fx('tutorial', 'colony-figure');
    } else if (ev.kind === 'colony-figure-ranked') {
      const f = ev.figure;
      push(ds + ' — <strong>' + escapeHtml(f.name) + '</strong> sale al rango di <strong>' + escapeHtml(ev.rank) + '</strong>.', 'figure');
    } else if (ev.kind === 'gov-asset-started') {
      push(ds + ' — <strong>Governatore di sector di ' + pname + ptag + '</strong>: avviato uno scafo esploratore di scorta.', 'figure');
    } else if (ev.kind === 'council-advice') {
      /* M14 Fase B2 (#78): suggerimento del Consiglio della Civiltà §9.4. */
      push(ds + ' — ' + councilAdviceHtml(ev), 'council');
      fx('tutorial', 'council');
    } else if (ev.kind === 'council-proposal') {
      /* Propositivo: il consigliere ha preparato un'azione, decide il giocatore. */
      push(ds + ' — <strong>' + escapeHtml(councilWho(ev.role)) + '</strong> ha preparato ' + councilActionDesc(ev.action) + ': decidi nel <strong>Consiglio</strong> (Plancia d\'Impero).', 'council');
      fx('tutorial', 'council');
    } else if (ev.kind === 'council-acted') {
      /* Autonomo: il consigliere ha agito da solo entro i suoi limiti. */
      push(ds + ' — <strong>' + escapeHtml(councilWho(ev.role)) + '</strong> (autonomo) ha messo in atto ' + councilActionDesc(ev.action) + '.', 'council');
    } else if (ev.kind === 'council-constituted') {
      /* M14 Fase B3 (#79): il Consiglio si costituisce quando la civiltà cresce. */
      push(ds + ' — Il <strong>Consiglio della Civiltà</strong> si è costituito: tre consiglieri d\'Impero affiancano la tua guida (Plancia d\'Impero).', 'council');
      fx('tutorial', 'council');
    } else if (ev.kind === 'luminary-emerged') {
      push(ds + ' — Un <strong>Luminare</strong>, <strong>' + escapeHtml(ev.figure.name) + '</strong>, emerge dai progressi della ricerca: elevabile al Consiglio Scientifico.', 'figure');
    } else if (ev.kind === 'council-succession') {
      const rl = (ORION.council && ORION.council.ROLES[ev.role]) ? ORION.council.ROLES[ev.role].label : 'Consigliere';
      push(ds + ' — <strong>' + escapeHtml(ev.toName) + '</strong> subentra a <strong>' + escapeHtml(ev.fromFigure) + '</strong> come <strong>' + escapeHtml(rl) + '</strong>.', 'council');
    } else if (ev.kind === 'figure-retired') {
      const where = ev.scope === 'colony' ? 'amministrativo' : 'di flotta';
      push(ds + ' — <strong>' + escapeHtml(ev.name) + '</strong> (' + escapeHtml(ev.roleLabel || where) + ') si congeda dopo un lungo servizio.', 'figure');
    } else if (ev.kind === 'figure-retired-honored') {
      push(ds + ' — <strong>' + escapeHtml(ev.name) + '</strong> (' + escapeHtml(ev.roleLabel || '') + ') si congeda al culmine della carriera: <strong>+2 reputazione</strong>.', 'figure');
    } else if (ev.kind === 'figure-lost') {
      push(ds + ' — <strong>' + escapeHtml(ev.name) + '</strong> (' + escapeHtml(ev.roleLabel || '') + ') è <strong>perso/a in servizio</strong> con la caduta della colonia: <strong>−3 reputazione</strong>.', 'figure');
    } else if (ev.kind === 'expedition-arrived') {
      const sys = G.galaxy.systems[ev.systemId];
      const tag = ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — Salto iperspaziale completato: sistema <strong>' + (sys ? sys.name : '—') + '</strong>' + tag + ' esplorato.', 'explore');
      /* Forza un re-render della mappa galassia (il sistema target è ora EXPLORED) */
      fx('map');
    } else if (ev.kind === 'expedition-incident') {
      const inc = ev.incident || {};
      let txt;
      if (inc.kind === 'delay')         txt = 'Incidente in rotta: ritardo (+' + inc.amount + ' Ι).';
      else if (inc.kind === 'wear')     txt = 'Incidente in rotta: avaria propulsori (+' + inc.amount + '% usura).';
      else if (inc.kind === 'critical') txt = 'Avaria critica: scafo compromesso, equipaggio in fuga su scialuppa di salvataggio.';
      else if (inc.kind === 'discovery')txt = 'Scoperta fortuita lungo la rotta iperspaziale.';
      else txt = 'Incidente in rotta.';
      push(ds + ' — ' + txt, 'system');
    } else if (ev.kind === 'expedition-ship-lost') {
      push(ds + ' — <strong>Scafo ritirato dal servizio</strong> (usura 100%): rotta di rientro su nave di soccorso.', 'system');
    } else if (ev.kind === 'expedition-return') {
      const exp = ev.expedition;
      const sys = exp && G.galaxy.systems[exp.targetSystemId];
      const tag = exp ? systemTagHtml(exp.targetSystemId) : '';
      push(ds + ' — Spedizione rientrata da <strong>' + (sys ? sys.name : '—') + '</strong>' + tag +
        (ev.shipLost ? ' · scafo perso' : ' · equipaggio promosso (+1 xp)') + '.', 'explore');
    } else if (ev.kind === 'expedition-discovery') {
      push(ds + ' — <strong>Scoperta fortuita</strong>: l\'equipaggio porta in patria osservazioni inattese.', 'explore');
    } else if (ev.kind === 'expedition-dock-overflow') {
      push(ds + ' — Porto saturo su ' + pname + ptag + ' (' + (ev.bound || '?') + '/' + (ev.docks || '?') + '): la nave rientrata resta in <strong>orbita parcheggio</strong> in attesa di un attracco libero.', 'planet');
    } else if (ev.kind === 'fleet-launched') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — Salto iperspaziale: <strong>' + escapeHtml(fname) + '</strong> in rotta verso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + '.', 'explore');
    } else if (ev.kind === 'fleet-leg-hop') {
      /* Cronaca silenziata su ogni leg per evitare spam: il "fine rotta"
         e l'arrivo bastano. (Lasciamo l'evento perché potrebbe servire
         all'auto-pausa o all'UI in futuro.) */
    } else if (ev.kind === 'fleet-arrived') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(fname) + '</strong> in orbita di <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + '.', 'explore');
      fx('map');
    } else if (ev.kind === 'garrison-threat-detected') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — ⚠ <strong>Minaccia rilevata</strong> presso <strong>' +
        escapeHtml(fname) + '</strong> in difesa di ' + (sys ? sys.name : '—') + stag + '.', 'system');
      fx('map');
    } else if (ev.kind === 'fleet-route-complete') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — Rotta completata da <strong>' + escapeHtml(fname) + '</strong> presso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + '.', 'explore');
    } else if (ev.kind === 'fleet-discovery') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(fname) + '</strong>: sistema <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + ' esplorato.', 'explore');
      fx('map');
    } else if (ev.kind === 'fleet-colonize-orbit') {
      /* Decisione #66: la coloniale è arrivata e orbita per il setup
         atterraggio. Voce informativa, niente auto-pausa di default. */
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(fname) + '</strong> in orbita di scout presso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + ' — preparazione atterraggio.', 'planet');
      fx('map');
    } else if (ev.kind === 'fleet-colonize-foundation') {
      /* Decisione #66: foundation phase iniziata, la colonia è formalmente
         "in arrivo" (colony.colonizing). */
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      push(ds + ' — <strong>' + escapeHtml(fname) + '</strong>: primo avamposto fondato su <strong>' +
        (sys ? sys.name : '—') + '</strong>. Fondazione in corso.', 'planet');
    } else if (ev.kind === 'fleet-colonize-failed') {
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      /* Decisione utente 2026-06-26: i coloni a bordo cadono con la nave. */
      const lost = ev.popLost || 0;
      const lostTxt = lost > 0
        ? ' · <strong>' + lost + ' livell' + (lost === 1 ? 'o' : 'i') + '</strong> di pionieri perduti con la nave'
        : '';
      push(ds + ' — <strong>' + escapeHtml(fname) + '</strong>: fondazione annullata presso <strong>' +
        (sys ? sys.name : '—') + '</strong> · motivo: ' + escapeHtml(ev.reason || '—') + lostTxt + '.', 'planet');
    } else if (ev.kind === 'fleet-waypoint-reached') {
      /* Fase B (decisione #46): cronaca breve per ogni tappa. La voce è
         silenziata dal log se si chiude la prima tappa di un singolo move
         (già coperta da `fleet-arrived`); qui interessa solo nella catena
         multi-tappa. */
      const fname = ev.fleetName || '—';
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      if (ev.wpTotal > 1) {
        push(ds + ' — <strong>' + escapeHtml(fname) + '</strong>: tappa ' + (ev.wpIdx + 1) + '/' + ev.wpTotal +
          ' raggiunta presso <strong>' + (sys ? sys.name : '—') + '</strong>' + stag + '.', 'explore');
      }
      fx('map');
    } else if (ev.kind === 'gov-queue-empty') {
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: la coda di costruzione è ferma — i cantieri attendono ordini.', 'planet');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-slots-idle') {
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: ' + (ev.free || 0) + ' slot di costruzione liberi, nessun progetto in coda.', 'planet');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-pop-near-cap') {
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: popolazione al ' + (ev.ratio || '—') + '% del tetto abitativo — è ora di espandere l\'habitat.', 'planet');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-supply-falling') {
      const RES = { food: 'cibo', water: 'acqua' };
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: scorte di <strong>' + RES[ev.res] + '</strong> in calo costante — carenza imminente se non si interviene.', 'system');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-veterans-idle') {
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: ' + (ev.count || 1) + ' equipaggio/i con esperienza disponibile/i, nessuna spedizione in corso.', 'explore');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-build-started') {
      const SDEF = ORION.structures && ORION.structures.get(ev.structId);
      const sname = SDEF ? SDEF.name : (ev.structId || '—');
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: avviata costruzione di <strong>' + sname + '</strong> (vocazione ' + (ev.vocation || '—') + ').', 'planet');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'gov-expand-started') {
      const SDEF = ORION.structures && ORION.structures.get(ev.structId);
      const sname = SDEF ? SDEF.name : (ev.structId || '—');
      push(ds + ' — <strong>Governatore di ' + pname + ptag + '</strong>: espansione di <strong>' + sname + '</strong> al livello ' + (ev.level || '?') + '.', 'planet');
      fx('tutorial', 'governor');
    } else if (ev.kind === 'capital-declared') {
      push(ds + ' — <strong>' + pname + ptag + '</strong> dichiarata capitale di gruppo (transizione in corso).', 'planet');
      fx('tutorial', 'capital');
    } else if (ev.kind === 'capital-transition-end') {
      push(ds + ' — <strong>' + pname + ptag + '</strong> entra ufficialmente in carica come capitale di gruppo · bonus +15% produzione, +10 slot.', 'planet');
      fx('tutorial', 'capital');
    } else if (ev.kind === 'capital-decommissioned') {
      push(ds + ' — <strong>' + pname + ptag + '</strong> ha terminato il decommissioning · ritorno a regime normale.', 'planet');
    } else if (ev.kind === 'research-complete') {
      /* M13 Fase A (decisione #57): ricerca completata. Blurb dell'effetto
         sbloccato (struttura esistente o modificatore passivo). */
      const techBlurb = {
        iperguida: 'viaggi di flotta ×⅓ · sbloccato il Convoglio iperspaziale (Mercantile III)',
        hyper2: 'viaggi di flotta ×⅛ (Iperguida II)',
        hyper3: 'viaggi di flotta ×1/20 (Iperguida III)',
        scudi: 'sbloccato lo <strong>Scudo planetario</strong>',
        esotici: 'sbloccato l\'<strong>Impianto esotico</strong>',
        bonifica: 'sbloccato il <strong>Centro di ingegneria planetaria</strong> (più slot)',
        terraform: 'sbloccati i <strong>Terraformatori</strong> (forte espansione slot)'
      };
      let blurb = techBlurb[ev.effect];
      if (!blurb) {
        /* Tech del pool (modificatore passivo): usa la sua descrizione. */
        const def = ORION.research && ORION.research.get(ev.techId);
        blurb = (def && def.desc) ? escapeHtml(def.desc) : 'nuovo ramo tecnologico disponibile';
      }
      push(ds + ' — <strong>Ricerca completata</strong>: <strong>' + escapeHtml(ev.name || ev.techId) + '</strong> · ' + blurb + '.', 'planet');
      fx('tutorial', 'research-overview');
    } else if (ev.kind === 'civ-contact') {
      /* Primo contatto. Il tratto è noto solo se intel >= partial; altrimenti
         si mostra "tratto ignoto". Il messaggio si adatta al reason. */
      const reasonHint = (ev.reason === 'presence')
        ? 'La tua flotta presente ha colto i primi segnali · dossier nella vista Civiltà ⬡'
        : 'dossier nella vista Civiltà ⬡';
      const traitFrag = ev.traitLabel ? ' · <em>' + escapeHtml(ev.traitLabel) + '</em>' : '';
      push(ds + ' — <strong>Primo contatto</strong> con <strong>' + escapeHtml(ev.civName) + '</strong> nel/nella ' + escapeHtml(ev.regionLabel) + traitFrag + ' · <span class="chronicle__hint">' + reasonHint + '</span>.', 'civ');
      fx('tutorial', 'civilizations');
    } else if (ev.kind === 'civ-spotted') {
      /* "Avvistata": esplori un loro sistema, nessun atto formale ancora.
         Mantieni una flotta nel loro sistema per 3-4 Ι → contatto automatico. */
      push(ds + ' — Civiltà <strong>' + escapeHtml(ev.civName) + '</strong> avvistata nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">mantieni una flotta nel loro sistema per il contatto formale</span>.', 'civ');
    } else if (ev.kind === 'aifleet-detected') {
      /* M18.x: i sensori (colonia/flotta) hanno captato una flotta altrui in
         volo. Identità svelata solo con intel piena; altrimenti "non
         identificata" (misteriosità #34). */
      const whoFrag = ev.civName ? (' di <strong>' + escapeHtml(ev.civName) + '</strong>') : '';
      const compFrag = ev.compKnown ? (' · missione di <em>' + escapeHtml(ev.missionLabel) + '</em>') : '';
      const hint = ev.nearColony
        ? 'rilevata dai sensori di colonia — avvicina una flotta per scrutarne la composizione'
        : 'incrociata dai sensori di flotta — può essere seguita';
      push(ds + ' — Flotta non identificata' + whoFrag + ' rilevata nel/nella ' + escapeHtml(ev.regionLabel) + compFrag + ' · <span class="chronicle__hint">' + hint + '</span>.', 'civ');
    } else if (ev.kind === 'aifleet-approach') {
      const who = ev.civName ? ('<strong>' + escapeHtml(ev.civName) + '</strong>') : 'Una flotta non identificata';
      push(ds + ' — ' + who + ' (' + escapeHtml(ev.missionLabel) + ') è giunta nelle vicinanze di una tua colonia nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">valuta scorta, scrutinio o intercettazione</span>.', 'civ');
    } else if (ev.kind === 'aifleet-crossed') {
      /* M18.x: incrocio passivo — info raccolte senza fermarsi. L'utente può
         decidere di "Segui" per saperne di più. */
      const whoFrag = ev.civName ? (' di <strong>' + escapeHtml(ev.civName) + '</strong>') : '';
      const compFrag = ev.compKnown ? (' (missione di <em>' + escapeHtml(ev.missionLabel) + '</em>)') : ' (composizione ignota)';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName || 'La tua flotta') + '</strong> ha incrociato una flotta' + whoFrag + compFrag + ' nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">clicca il contatto sulla mappa per il dossier, o dai l\'ordine «Segui» per scrutarla meglio</span>.', 'civ');
    } else if (ev.kind === 'aifleet-hostile-encounter') {
      /* M18.x: incrocio con flotta OSTILE non ingaggiata (la tua non è
         aggressiva). Momento di decisione (auto-pausa), nessun danno. */
      const who = ev.civName ? ('<strong>' + escapeHtml(ev.civName) + '</strong>') : 'una flotta ostile';
      push(ds + ' — ⚠ <strong>' + escapeHtml(ev.fleetName || 'La tua flotta') + '</strong> ha incrociato ' + who + ' (ostile) nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">decidi: Intercetta, Segui, oppure ritírati. Nessuno scontro automatico (formazione non aggressiva).</span>', 'civ');
    } else if (ev.kind === 'aifleet-skirmish') {
      const who = ev.civName ? ('<strong>' + escapeHtml(ev.civName) + '</strong>') : 'una flotta ostile';
      const hitFrag = ev.shipsHit > 0 ? (ev.shipsHit + ' scafi colpiti') : 'nessun danno serio';
      push(ds + ' — Scaramuccia: <strong>' + escapeHtml(ev.fleetName || 'la tua flotta') + '</strong> ha incrociato ' + who + ' nel/nella ' + escapeHtml(ev.regionLabel) + ' (' + hitFrag + ') · <span class="chronicle__hint">flotta avversaria sganciata — ripara e valuta il rientro</span>.', 'civ');
    } else if (ev.kind === 'aifleet-destroyed') {
      const who = ev.civName ? ('<strong>' + escapeHtml(ev.civName) + '</strong>') : 'una flotta non identificata';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName || 'La tua flotta') + '</strong> ha intercettato e disperso ' + who + ' nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">contatto eliminato</span>.', 'civ');
    } else if (ev.kind === 'aifleet-aggression') {
      /* Attacco deliberato a una flotta NON ostile: la vittima ti riconosce
         (nome pieno), la galassia prende nota. Il colpo vero e proprio è
         raccontato dall'evento aifleet-destroyed/skirmish che segue. */
      const who = ev.civName ? ('<strong>' + escapeHtml(ev.civName) + '</strong>') : 'una civiltà neutrale';
      push(ds + ' — ⚠ <strong>' + escapeHtml(ev.fleetName || 'La tua flotta') + '</strong> ha aggredito una flotta di ' +
        who + ' (non ostile) nel/nella ' + escapeHtml(ev.regionLabel) +
        ' · disposizione −' + (ev.dispoPen || 0) + ' · reputazione −' + (ev.repPen || 0) +
        ' · <span class="chronicle__hint">la galassia ricorda chi spara per primo</span>.', 'civ');
    } else if (ev.kind === 'follow-lost') {
      const why = ev.reason === 'noroute' ? 'nessuna rotta verso il contatto' : 'il contatto si è dileguato';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName || 'La tua flotta') + '</strong> ha perso il contatto inseguito (' + why + ') · <span class="chronicle__hint">flotta in attesa di nuovi ordini</span>.', 'civ');
    } else if (ev.kind === 'civ-intel-upgraded') {
      const INTEL_LABEL = { fragmentary: 'frammentario', partial: 'parziale', complete: 'completo', deep: 'approfondito' };
      /* Recap "cosa di nuovo" a questo livello (gating della vista Civiltà ⬡). */
      const REVEAL = {
        partial: 'allineamento, disposizione e stato delle relazioni',
        complete: 'vocazione, tratto distintivo e forza militare stimata'
      };
      const newFrag = REVEAL[ev.to] ? ' · <span class="chronicle__hint">ora conosci: ' + escapeHtml(REVEAL[ev.to]) + '</span>' : '';
      push(ds + ' — 🛰 Ricognizione su <strong>' + escapeHtml(ev.civName) + '</strong>: dossier <strong>' +
        escapeHtml(INTEL_LABEL[ev.to] || ev.to) + '</strong> (era ' + escapeHtml(INTEL_LABEL[ev.from] || ev.from || '—') + ')' +
        newFrag + '.', 'civ');
    } else if (ev.kind === 'espionage-result') {
      const opLbl = (ORION.espionage && ORION.espionage.OP_LABEL[ev.op]) || 'Operazione coperta';
      const civNm = '<strong>' + escapeHtml(ev.civName || '—') + '</strong>';
      if (ev.ok && ev.op === 'infiltrate') {
        const betrayHint = (ev.reveal && ev.reveal.betrayalRisk)
          ? ' · <span class="chronicle__hint">⚠ tradimento ' + escapeHtml((ev.reveal.betrayal && ev.reveal.betrayal.level === 'imminent') ? 'imminente' : 'probabile') + '</span>'
          : '';
        push(ds + ' — 🕵 Infiltrazione riuscita su ' + civNm +
          ': dossier <strong>completo</strong> e segreti svelati' + betrayHint + '.', 'civ');
      } else if (ev.ok && ev.op === 'sabotage') {
        push(ds + ' — 🕵 Sabotaggio riuscito su ' + civNm + ': la loro potenza ne esce colpita.', 'civ');
      } else if (ev.ok && ev.op === 'steal') {
        const loot = (ev.loot != null) ? (' · <strong>' + ev.loot + '</strong> crediti sottratti') : '';
        push(ds + ' — 🕵 Furto riuscito ai danni di ' + civNm + loot + '.', 'civ');
      } else {
        push(ds + ' — 🕵 ' + escapeHtml(opLbl) + ' <strong>scoperta</strong> ai danni di ' + civNm +
          ': reputazione intaccata e diffidenza in aumento.', 'civ');
      }
    } else if (ev.kind === 'pirate-nest-recon') {
      const INTEL_LABEL = { fragmentary: 'parziale', partial: 'parziale', complete: 'completa' };
      push(ds + ' — Ricognizione <strong>' + escapeHtml(INTEL_LABEL[ev.to] || ev.to) + '</strong> di un covo pirata nel/nella ' + escapeHtml(ev.regionLabel) + ' · <span class="chronicle__hint">forza e livello stimati nella vista Civiltà ⬡</span>.', 'civ');
    } else if (ev.kind === 'civ-expand') {
      /* Voce di cronaca "da lontano": effetto senza svelare la mappa.
         Misteriosità (#34): se la civ non è stata contattata, nome e regione
         restano vaghi — "voci" è il registro corretto. */
      const m = chronicleMysteryCiv(ev.civName, ev.regionLabel);
      push(ds + ' — Voci da' + (m.mystery ? ' ' : 'l/dalla ') + m.region + ': <strong>' + m.name + '</strong> ha annesso un nuovo sistema.', 'civ');
    } else if (ev.kind === 'civ-war') {
      const mw = chronicleMysteryCiv(ev.winner, ev.regionLabel);
      const ml = chronicleMysteryCiv(ev.loser, ev.regionLabel);
      const regionLbl = (mw.mystery && ml.mystery) ? 'in regioni non cartografate' : ('nel/nella ' + escapeHtml(ev.regionLabel));
      push(ds + ' — <strong>' + mw.name + '</strong> strappa un sistema a <strong>' + ml.name + '</strong> ' + regionLbl + '.', 'civ');
      fx('tutorial', 'civilizations');
    } else if (ev.kind === 'civ-battle') {
      /* M10 Fase D (decisione #47): guerra AI-vs-AI VISTA dal giocatore,
         risolta col motore M09 → report reale. */
      const stag = (ev.systemId != null && ev.systemId >= 0) ? systemTagHtml(ev.systemId) : '';
      const verdict = ev.outcome === 'taken'
        ? '<strong>' + escapeHtml(ev.attacker) + '</strong> conquista il sistema'
        : '<strong>' + escapeHtml(ev.defender) + '</strong> resiste all\'assalto di <strong>' + escapeHtml(ev.attacker) + '</strong>';
      push(ds + ' — Battaglia di <strong>' + escapeHtml(ev.systemName || '—') + '</strong>' + stag + ': ' + verdict +
        ' · navi perse ' + (ev.lostA || 0) + '/' + (ev.lostB || 0) + ' in ' + (ev.rounds || 0) + ' round.', 'civ');
      fx('map');
      fx('tutorial', 'civilizations');
    } else if (ev.kind === 'civ-fallen') {
      const mf = chronicleMysteryCiv(ev.civName, '');
      const mc = chronicleMysteryCiv(ev.conqueror, '');
      push(ds + ' — <strong>' + mf.name + '</strong> è caduta: ridotta a zero sistemi, assorbita da <strong>' + mc.name + '</strong>.', 'civ');
    } else if (ev.kind === 'civ-emerged') {
      const me = chronicleMysteryCiv(ev.civName, ev.regionLabel);
      push(ds + ' — ' + (me.mystery
        ? 'Voci di una nuova potenza emergente da ' + me.region + ' · <em>identità non confermata</em>'
        : 'Una nuova potenza emerge nel/nella ' + me.region + ': <strong>' + me.name + '</strong>') + '.', 'civ');
    } else if (ev.kind === 'pirate-raid') {
      push(ds + ' — Predoni hanno colpito una rotta nel/nella ' + escapeHtml(ev.regionLabel) + '.', 'system');
    } else if (ev.kind === 'diplo-war') {
      /* M11 Fase A (decisione #51): transizioni diplomatiche. */
      push(ds + ' — <strong>Guerra dichiarata</strong> a <strong>' + escapeHtml(ev.civName) + '</strong>.', 'civ');
      fx('tutorial', 'diplomacy');
    } else if (ev.kind === 'diplo-peace') {
      push(ds + ' — <strong>Pace</strong> stipulata con <strong>' + escapeHtml(ev.civName) + '</strong> · ostilità sospese.', 'civ');
      fx('tutorial', 'diplomacy');
    } else if (ev.kind === 'diplo-alliance') {
      push(ds + ' — <strong>Alleanza</strong> stretta con <strong>' + escapeHtml(ev.civName) + '</strong> · patto di non-aggressione.', 'civ');
      fx('tutorial', 'diplomacy');
    } else if (ev.kind === 'diplo-alliance-broken') {
      push(ds + ' — <strong>Alleanza rotta</strong> con <strong>' + escapeHtml(ev.civName) + '</strong> · reputazione intaccata.', 'civ');
    } else if (ev.kind === 'diplo-rejected') {
      push(ds + ' — <strong>' + escapeHtml(ev.civName) + '</strong> ha respinto la tua proposta diplomatica.', 'civ');
    } else if (ev.kind === 'diplo-truce-expired') {
      push(ds + ' — La tregua con <strong>' + escapeHtml(ev.civName) + '</strong> è scaduta · stato di guerra ripristinato.', 'civ');
    } else if (ev.kind === 'diplo-offer') {
      /* M11 Fase B parziale: la AI ti invia un dispaccio (pace/alleanza). */
      const DIP = ORION.diplomacy;
      const lab = (DIP && DIP.offerLabel) ? DIP.offerLabel(ev.action) : ev.action;
      push(ds + ' — <strong>Dispaccio</strong> da <strong>' + escapeHtml(ev.civName) +
        '</strong>: offrono <strong>' + escapeHtml(lab) + '</strong>. Apri la vista <strong>Civiltà</strong> per accettare o rifiutare.', 'civ');
      fx('tutorial', 'diplomacy');
    } else if (ev.kind === 'diplo-offer-expired') {
      push(ds + ' — L\'offerta di <strong>' + escapeHtml(ev.civName) + '</strong> è scaduta senza risposta.', 'civ');
    } else if (ev.kind === 'diplo-offer-rejected') {
      push(ds + ' — Hai respinto l\'offerta di <strong>' + escapeHtml(ev.civName) + '</strong>.', 'civ');
    } else if (ev.kind === 'diplo-counter') {
      /* M11 Fase B (decisione #94): la AI rilancia invece di rifiutare. */
      const DIP = ORION.diplomacy;
      const lab = (DIP && DIP.offerLabel) ? DIP.offerLabel(ev.action) : ev.action;
      const pay = ev.payload || {};
      push(ds + ' — <strong>Controfferta</strong> da <strong>' + escapeHtml(ev.civName) +
        '</strong>: <strong>' + escapeHtml(lab) + '</strong> in cambio di <strong>' +
        (pay.met || 0) + ' met</strong> + <strong>' + (pay.en || 0) + ' en</strong>. Rispondi dalla vista <strong>Civiltà</strong>.', 'civ');
      fx('tutorial', 'diplo-counter');
    } else if (ev.kind === 'diplo-ultimatum') {
      const pay = ev.payload || {};
      push(ds + ' — <strong>ULTIMATUM</strong> da <strong>' + escapeHtml(ev.civName) +
        '</strong>: cedi <strong>' + (pay.met || 0) + ' met</strong> + <strong>' + (pay.en || 0) +
        ' en</strong> o sarà guerra. Rispondi dalla vista <strong>Civiltà</strong>.', 'civ');
      fx('tutorial', 'diplo-ultimatum');
    } else if (ev.kind === 'diplo-ultimatum-paid') {
      push(ds + ' — Hai pagato il tributo a <strong>' + escapeHtml(ev.civName) + '</strong> · guerra scongiurata.', 'civ');
    } else if (ev.kind === 'diplo-ultimatum-refused') {
      push(ds + ' — Hai respinto l\'ultimatum di <strong>' + escapeHtml(ev.civName) + '</strong>.', 'civ');
    } else if (ev.kind === 'diplo-ultimatum-expired') {
      push(ds + ' — L\'ultimatum di <strong>' + escapeHtml(ev.civName) + '</strong> è scaduto senza risposta.', 'civ');
    } else if (ev.kind === 'diplo-betrayal-warning') {
      /* M11 Fase B (decisione #94): segnali di tradimento da civ Male. */
      push(ds + ' — <strong>Preavviso di tradimento</strong>: <strong>' + escapeHtml(ev.civName) +
        '</strong> trama nell\'ombra. Hai <strong>' + (ev.graceI || 40) + ' Ι</strong> per appianare ' +
        'la disputa (dono di buona fede dalla vista <strong>Civiltà</strong>) prima che dichiarino guerra.', 'civ');
      fx('tutorial', 'diplo-betrayal');
    } else if (ev.kind === 'diplo-betrayed') {
      push(ds + ' — <strong>Tradimento</strong>: <strong>' + escapeHtml(ev.civName) +
        '</strong> ha rotto l\'alleanza e ti dichiara guerra.', 'civ');
    } else if (ev.kind === 'diplo-betrayal-defused') {
      push(ds + ' — Tradimento sventato: il dono di buona fede a <strong>' +
        escapeHtml(ev.civName) + '</strong> ha riportato calma.', 'civ');
    } else if (ev.kind === 'diplo-passage') {
      push(ds + ' — <strong>Trattato di passaggio</strong> con <strong>' + escapeHtml(ev.civName) +
        '</strong>: libero transito reciproco nei sistemi.', 'civ');
      fx('tutorial', 'diplo-passage');
    } else if (ev.kind === 'diplo-passage-broken') {
      push(ds + ' — Trattato di passaggio con <strong>' + escapeHtml(ev.civName) +
        '</strong> revocato (' + escapeHtml(ev.reason || '') + ').', 'civ');
    } else if (ev.kind === 'diplo-vassal') {
      /* M11 (decisione #95): vassallaggio accettato. */
      push(ds + ' — <strong>Vassallaggio</strong>: <strong>' + escapeHtml(ev.civName) +
        '</strong> si sottomette · pagherà tributo periodico in metalli ed energia.', 'civ');
      fx('tutorial', 'diplo-vassal');
    } else if (ev.kind === 'diplo-vassal-released') {
      push(ds + ' — <strong>' + escapeHtml(ev.civName) + '</strong> affrancato · torna libero.', 'civ');
    } else if (ev.kind === 'diplo-vassal-rebel') {
      const verb = ev.alignment === 'male' ? 'si ribella e dichiara guerra'
                                            : 'rompe il vincolo e si dichiara libero';
      push(ds + ' — <strong>Ribellione</strong>: <strong>' + escapeHtml(ev.civName) + '</strong> ' + verb + '.', 'civ');
    } else if (ev.kind === 'diplo-vassal-broken') {
      push(ds + ' — Vassallaggio con <strong>' + escapeHtml(ev.civName) +
        '</strong> annullato (' + escapeHtml(ev.reason || '') + ').', 'civ');
    } else if (ev.kind === 'diplo-vassal-tribute') {
      const pay = ev.payload || {};
      push(ds + ' — Tributo da <strong>' + escapeHtml(ev.civName) + '</strong>: <strong>' +
        (pay.met || 0) + ' met</strong> + <strong>' + (pay.en || 0) + ' en</strong> incamerati.', 'civ');
    } else if (ev.kind === 'diplo-distress') {
      /* M11 (decisione #95): aiuto-ad-alleato. */
      const pay = ev.payload || {};
      push(ds + ' — <strong>Soccorso</strong> richiesto da <strong>' + escapeHtml(ev.civName) +
        '</strong>: <strong>' + (pay.met || 0) + ' met</strong> + <strong>' + (pay.en || 0) +
        ' en</strong>. Rispondi dalla vista <strong>Civiltà</strong>.', 'civ');
      fx('tutorial', 'diplo-distress');
    } else if (ev.kind === 'diplo-distress-aided') {
      push(ds + ' — Aiuto inviato a <strong>' + escapeHtml(ev.civName) + '</strong> · gratitudine + reputazione.', 'civ');
    } else if (ev.kind === 'diplo-distress-ignored') {
      push(ds + ' — Hai ignorato il soccorso di <strong>' + escapeHtml(ev.civName) + '</strong>.', 'civ');
    } else if (ev.kind === 'diplo-distress-rejected') {
      push(ds + ' — Hai respinto il soccorso di <strong>' + escapeHtml(ev.civName) + '</strong>.', 'civ');
    } else if (ev.kind === 'garrison-declared') {
      /* M13 B-2 (decisione #93): presidio militare dichiarato — il sistema è
         sotto il tuo controllo militare finché la flotta lo mantiene. */
      const sys = G.galaxy.systems[ev.sysId];
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — <strong>Presidio dichiarato</strong> a <strong>' +
        escapeHtml(sys ? sys.name : '—') + '</strong>' + stag + ' · ' + escapeHtml(ev.fleetName || 'flotta') +
        ' controlla il sistema. Si scioglie se la flotta lascia o cala sotto la soglia.', 'civ');
      fx('map');
    } else if (ev.kind === 'garrison-compromised') {
      const sys = G.galaxy.systems[ev.sysId];
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — <strong>Presidio compromesso</strong> a <strong>' +
        escapeHtml(sys ? sys.name : '—') + '</strong>' + stag + ' · la flotta è fuori soglia. Rinforzi entro 20 Ι o decade.', 'civ');
    } else if (ev.kind === 'garrison-restored') {
      const sys = G.galaxy.systems[ev.sysId];
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — Presidio a <strong>' + escapeHtml(sys ? sys.name : '—') + '</strong>' + stag +
        ' ripristinato.', 'civ');
    } else if (ev.kind === 'garrison-lapsed') {
      const sys = G.galaxy.systems[ev.sysId];
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — Presidio a <strong>' + escapeHtml(sys ? sys.name : '—') + '</strong>' + stag +
        ' <strong>decaduto</strong>: il sistema non è più sotto il tuo controllo militare.', 'civ');
      fx('map');
    } else if (ev.kind === 'garrison-released') {
      const sys = G.galaxy.systems[ev.sysId];
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — Presidio a <strong>' + escapeHtml(sys ? sys.name : '—') + '</strong>' + stag +
        ' sciolto volontariamente.', 'civ');
      fx('map');
    } else if (ev.kind === 'tech-captured') {
      /* M13 B-2 (decisione #93): bottino dati da civ avanzata sconfitta. */
      const how = ev.captureKind === 'raid' ? 'raid sulla colonia' : 'scaramuccia';
      push(ds + ' — <strong>Tecnologia catturata</strong>: <em>' + escapeHtml(ev.name || ev.techId) +
        '</em> dai dati strappati a <strong>' + escapeHtml(ev.fromCivName || 'una civiltà') +
        '</strong> (' + how + '). Sbloccata.', 'civ');
      fx('tutorial', 'tech-capture');
    } else if (ev.kind === 'tech-reaction') {
      push(ds + ' — <strong>Reazione diplomatica</strong>: le civiltà contattate reagiscono al tuo sblocco di <em>' +
        escapeHtml(ev.name || ev.techId) + '</em>.', 'civ');
    } else if (ev.kind === 'cohesion-attack-backlash') {
      /* Coesione #54 (cablata in pulizia #68 Fase 3): solidarietà locale. */
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — <strong>Solidarietà locale</strong>' + stag + ': il tuo attacco a <strong>' +
        escapeHtml(ev.attackedName || '—') + '</strong> indigna ' + ev.count +
        (ev.count === 1 ? ' civiltà vicina' : ' civiltà vicine') + ' del sistema coeso (−15 disposizione).', 'civ');
    } else if (ev.kind === 'system-cohesion-formed') {
      /* M10 Fase B (decisione #52 §13.6): consorzio locale che emerge. */
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      const names = (ev.owners || []).map(function (o) { return '<strong>' + escapeHtml(o.name) + '</strong>'; }).join(' + ');
      push(ds + ' — <strong>Sistema coeso</strong> a <strong>' + escapeHtml(ev.systemName || '—') + '</strong>' + stag +
        ' · ' + names + ' coabitano in pace. Passare, attaccare o colonizzare costa disposizione di tutti i membri.', 'civ');
      fx('tutorial', 'cohesion');
      fx('map');
    } else if (ev.kind === 'system-cohesion-broken') {
      const stag = ev.sysId != null && ev.sysId >= 0 ? systemTagHtml(ev.sysId) : '';
      push(ds + ' — Il consorzio locale a <strong>' + escapeHtml(ev.systemName || '—') + '</strong>' + stag + ' si è <strong>dissolto</strong>.', 'civ');
      fx('map');
    } else if (ev.kind === 'federation-formed') {
      /* M10 Fase B (decisione #52 §13.8): federazione emergente, entità composita. */
      const members = (ev.memberNames || []).map(function (n) { return '<strong>' + escapeHtml(n) + '</strong>'; }).join(' + ');
      push(ds + ' — Nasce la <strong>' + escapeHtml(ev.fedName) + '</strong>: ' + members +
        ' suggellano un patto federativo. Decisioni concertate, somma di pianeti e potenza.', 'civ');
      fx('tutorial', 'federations');
    } else if (ev.kind === 'federation-broken') {
      const REASON = {
        'members-fallen': 'troppi membri caduti', 'territory-loss': 'perdita di territorio',
        'vocation-drift': 'divergenza di vocazioni', 'unknown': 'cause interne'
      };
      push(ds + ' — La <strong>' + escapeHtml(ev.fedName) + '</strong> si è dissolta · ' +
        (REASON[ev.reason] || ev.reason || 'cause interne') + '.', 'civ');
    } else if (ev.kind === 'pirate-cleared') {
      /* M10 Fase E: covo sgominato → taglia. */
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      const sys = (ev.systemId != null && G.galaxy.systems[ev.systemId]) ? G.galaxy.systems[ev.systemId].name : '—';
      const rw = ev.reward || {};
      push(ds + ' — <strong>Covo pirata sgominato</strong> a <strong>' + escapeHtml(sys) + '</strong>' + stag +
        ' · taglia: ' + resIcon('met') + (rw.met || 0) + ' ' + resIcon('en') + (rw.en || 0) + '.', 'explore');
      fx('tutorial', 'pirates');
    } else if (ev.kind === 'pirate-raid-won') {
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      const rw = ev.reward || {};
      push(ds + ' — Covo pirata colpito e indebolito' + stag + ' · bottino ' + resIcon('met') + (rw.met || 0) + ' ' + resIcon('en') + (rw.en || 0) + '.', 'explore');
      fx('tutorial', 'pirates');
    } else if (ev.kind === 'raider-inbound') {
      const stag = ev.targetSysId != null && ev.targetSysId >= 0 ? systemTagHtml(ev.targetSysId) : '';
      push(ds + ' — <strong>Predoni in rotta</strong> verso la flotta <strong>' + escapeHtml(ev.targetFleetName || '—') + '</strong>' + stag + ' (arrivo fra ' + (ev.eta || 0) + ' ' + iU() + ').', 'system');
      fx('tutorial', 'pirates');
    } else if (ev.kind === 'raider-hit') {
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      const verb = ev.playerWon ? 'respinge i predoni' : 'subisce l\'attacco predone';
      const losses = ev.lost > 0 ? ' · ' + ev.lost + ' nave/i perdute' : ' · nessuna perdita';
      /* Scorta da battaglia accorsa in difesa (modello presenza nel sistema). */
      const allies = Array.isArray(ev.allies) && ev.allies.length
        ? ' (con ' + ev.allies.map(function (n) { return '<strong>' + escapeHtml(n) + '</strong>'; }).join(', ') + ')'
        : '';
      const crewLoss = ev.crewLost > 0 ? ' · <strong>' + ev.crewLost + ' equipaggi persi</strong>' : '';
      push(ds + ' — Flotta <strong>' + escapeHtml(ev.fleetName || '—') + '</strong>' + allies + ' ' + verb + stag + losses + crewLoss + '.', 'system');
      fx('tutorial', 'pirates');
    } else if (ev.kind === 'raider-fizzle') {
      /* preda fuggita: voce leggera, niente spam */
      push(ds + ' — I predoni non hanno trovato la preda e si sono dileguati.', 'system');
    } else if (ev.kind === 'battle-skirmish') {
      /* M09 Fase A (decisione #49): scaramuccia lampo. */
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId != null && ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      const verb = ev.playerWon ? 'respinge il nemico' : 'è costretta alla ritirata';
      const losses = ev.lost > 0 ? ' · ' + ev.lost + ' nave/i perdute' : ' · nessuna perdita';
      const crewLoss = ev.crewLost > 0 ? ' · <strong>' + ev.crewLost + ' equipaggi persi</strong>' : '';
      /* Fase B: se lo scontro ha arretrato il confine di una civiltà AI. */
      let rollback = '';
      if (ev.report && ev.report.rolledBackSystem != null) {
        rollback = (ev.report.alignmentImpact === 'light')
          ? ' · <strong>sistema liberato</strong> (reputazione luminosa)'
          : ' · <strong>sistema strappato</strong> (reputazione oscura)';
      }
      /* Decisione 2026-06-26: se l'attacco MIRATO a un loro pianeta lo ha
         razziato, chiariamo che il corpo NON è occupato — torna libero e va
         colonizzato ex-novo se lo vuoi tenere (niente passaggio automatico di
         popolazione/strutture). */
      let razed = '';
      if (ev.report && ev.report.bodyRazed) {
        const bodyNm = (ev.systemId != null && ev.report.bodyLost)
          ? _flBodyNm(G, ev.systemId, ev.report.bodyLost) : null;
        const where = bodyNm ? ('<strong>' + escapeHtml(bodyNm) + '</strong>') : 'la colonia nemica colpita';
        razed = ' · ' + where + ' <strong>razziata</strong>: il corpo torna <strong>libero</strong> (non occupato) — ' +
          '<span class="chronicle__hint">coloniza ex-novo per insediartici</span>';
      }
      push(ds + ' — Scontro presso <strong>' + (sys ? sys.name : '—') + '</strong>' + stag + ': <strong>' +
        escapeHtml(ev.fleetName) + '</strong> ' + verb + losses + crewLoss + rollback + razed + '.', ev.playerWon ? 'explore' : 'system');
      fx('lastBattle');
      fx('tutorial', 'combat');
      fx('map');
    } else if (ev.kind === 'incursion-inbound') {
      /* Preavviso (recovery-friendly #22): l'incursione arriva fra ETA Ι.
         Fase B: può essere un'incursione AI di conquista (più grave).
         Bug fix 2026-06-15 (feedback utente "in arrivo a ___"): quando il
         bersaglio è una stazione (M16 Fase B #82), `targetColonyKey` è null
         e colonyNameFromKey ritorna '—'. Riusiamo siegeTargetName che già
         gestisce entrambi i casi (mappiamo i campi su quelli che si aspetta). */
      const tn = siegeTargetName({
        stationId: ev.targetStationId,
        colonyKey: ev.targetColonyKey,
        systemId: ev.targetSysId
      });
      const tag = ev.targetSysId >= 0 ? bodyTagHtml(ev.targetSysId) : '';
      const who = (ev.attackerKind === 'ai')
        ? ('Forza d\'invasione di <strong>' + escapeHtml(ev.civName || 'una civiltà') + '</strong>')
        : '<strong>Incursione pirata</strong>';
      push(ds + ' — ' + who + ' in rotta verso ' + tn + tag +
        ' · arrivo stimato fra <strong>' + ev.eta + ' ' + iU() + '</strong>. Prepara le difese.', 'system');
      fx('tutorial', ev.attackerKind === 'ai' ? 'siege' : 'combat');
      /* Richiedi un re-render della mappa: il marker pulsante sul bersaglio
         deve apparire subito, non al prossimo tick. */
      fx('map');
    } else if (ev.kind === 'siege-begin') {
      const cn = siegeTargetName(ev);
      const tag = ev.systemId >= 0 ? bodyTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>Assedio</strong> su ' + cn + tag + ': l\'attaccante ingaggia le difese. ' +
        '<span class="chronicle__hint">reazioni nella vista Flotta ⬡</span>', 'system');
      fx('tutorial', 'siege');
      fx('map');
    } else if (ev.kind === 'siege-round') {
      const cn = siegeTargetName(ev);
      const crewLoss = ev.crewLost > 0 ? ' · <strong>' + ev.crewLost + ' equipaggi persi</strong>' : '';
      const popLoss = ev.colonistsLost > 0 ? ' · <strong>' + ev.colonistsLost + ' coloni persi</strong>' : '';
      push(ds + ' — Assedio di ' + cn + ' · round ' + ev.round + ' — difese ' + Math.round(ev.def) +
        ' / attaccante ' + Math.round(ev.atk) + crewLoss + popLoss + '.', 'system');
    } else if (ev.kind === 'siege-end') {
      const cn = siegeTargetName(ev);
      const tag = ev.systemId >= 0 ? bodyTagHtml(ev.systemId) : '';
      let txt;
      if (ev.outcome === 'repelled') txt = '<strong>Assedio respinto</strong> su ' + cn + tag + ' — l\'attaccante si ritira.';
      else if (ev.outcome === 'looted') txt = '<strong>' + cn + tag + ' saccheggiata</strong>: risorse trafugate, danni.';
      else if (ev.outcome === 'captured') txt = '<strong>' + cn + tag + ' catturata</strong>: ora è un presidio nemico — riconquistala con un attacco.';
      else txt = 'Assedio revocato su ' + cn + tag + '.';
      push(ds + ' — ' + txt, ev.outcome === 'repelled' ? 'explore' : 'system');
      fx('map');
    } else if (ev.kind === 'colony-looted') {
      const cn = colonyNameFromKey(ev.colonyKey);
      const L = ev.looted || {};
      const parts = ['met', 'en', 'food', 'water'].filter(function (k) { return L[k] > 0; })
        .map(function (k) { return resGlyph(k) + ' ' + L[k]; });
      push(ds + ' — Saccheggio di ' + cn + ': ' + (parts.join(' · ') || 'nulla di rilevante') + ' · morale d\'impero in calo.', 'system');
    } else if (ev.kind === 'colony-conquered') {
      /* M09 Fase B: colonia conquistata da una civiltà AI. */
      const cn = colonyNameFromKey(ev.colonyKey);
      push(ds + ' — <strong>' + cn + ' è caduta</strong>: conquistata da <strong>' + escapeHtml(ev.civName || 'una civiltà') + '</strong>' +
        (ev.wasCapital ? ' — era la tua <strong>capitale</strong>' : '') + '. Il morale d\'impero crolla.', 'system');
      fx('tutorial', 'decline');
      fx('map');
    } else if (ev.kind === 'colony-razed') {
      const cn = colonyNameFromKey(ev.colonyKey);
      push(ds + ' — <strong>' + cn + ' è stata rasa al suolo</strong> da <strong>' + escapeHtml(ev.civName || 'una civiltà') + '</strong>' +
        (ev.wasCapital ? ' — era la tua <strong>capitale</strong>' : '') + '. Non resta che cenere.', 'system');
      fx('tutorial', 'decline');
      fx('map');
    } else if (ev.kind === 'fleet-intercepted') {
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName) + '</strong> intercettata in rotta presso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + ': avvistamento ostile, scontro imminente.', 'system');
    } else if (ev.kind === 'fleet-supply-low') {
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName) + '</strong>: viveri in esaurimento (' +
        Math.max(0, Math.round(ev.viveri || 0)) + ' ' + iU() + ' di autonomia) presso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + '. Rifornisci a un porto amico o fai rotta verso casa.', 'system');
      fx('tutorial', 'fleet-supply');
    } else if (ev.kind === 'fleet-supply-critical') {
      const sys = G.galaxy.systems[ev.systemId];
      const stag = ev.systemId >= 0 ? systemTagHtml(ev.systemId) : '';
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName) + '</strong>: <strong>viveri esauriti</strong> presso <strong>' +
        (sys ? sys.name : '—') + '</strong>' + stag + '. Razionamento: ho impostato <strong>Rientro al porto più vicino</strong> (lenta + usura). ' +
        'Dai un altro ordine per cambiare, oppure lasciala rientrare.', 'system');
    } else if (ev.kind === 'fleet-resupplied') {
      const sys = G.galaxy.systems[ev.systemId];
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName) + '</strong> rifornita presso <strong>' +
        (sys ? sys.name : '—') + '</strong>: viveri al massimo, deriva rientrata.', 'system');
    } else if (ev.kind === 'dispatch-offered') {
      /* Courtship 2026-06-15: se è la prima offerta in "modalità premurosa",
         lo evidenziamo per far capire al giocatore che il sistema esiste
         (altrimenti potrebbe ignorarla pensando sia rumore). */
      const courtshipHint = ev.courtship
        ? ' <span class="chronicle__hint">(primo segnale dalla galassia — il sistema Dispacci è attivo)</span>'
        : ' <span class="chronicle__hint">(pannello Dispacci ✉)</span>';
      push(ds + ' — Nuovo incarico da <strong>' + escapeHtml(ev.sourceName || '—') + '</strong>: ' +
        escapeHtml(ev.title || '') + courtshipHint + '.', 'civ');
    } else if (ev.kind === 'dispatch-done') {
      push(ds + ' — Incarico completato: <strong>' + escapeHtml(ev.title || '') + '</strong> · ricompensa riscossa.', 'civ');
    } else if (ev.kind === 'dispatch-failed') {
      push(ds + ' — Incarico fallito: <strong>' + escapeHtml(ev.title || '') + '</strong> · qualche relazione incrinata.', 'crit');
    } else if (ev.kind === 'dispatch-expired') {
      push(ds + ' — Incarico scaduto senza risposta: ' + escapeHtml(ev.title || '') + '.', 'system');
    } else if (ev.kind === 'dispatch-void') {
      push(ds + ' — Incarico annullato: ' + escapeHtml(ev.title || '') + (ev.reason ? ' (' + escapeHtml(ev.reason) + ')' : '') + '.', 'system');
    } else if (ev.kind === 'mekhari-contract-done') {
      const sys = G.galaxy.systems[ev.sysId];
      const who = ev.boss && ev.name ? ('il covo-boss <strong>' + escapeHtml(ev.name) + '</strong>') : 'il covo pirata';
      push(ds + ' — Cacciatori Mekhari hanno sgominato ' + who + ' su <strong>' + (sys ? sys.name : '—') + '</strong>.', 'civ');
    } else if (ev.kind === 'crisis-raised') {
      push(ds + ' — <strong>Crisi galattica:</strong> ' + escapeHtml(ev.title || '—') + ' <span class="chronicle__hint">(pannello Dispacci · rispondi)</span>.', 'crit');
    } else if (ev.kind === 'crisis-lapsed') {
      push(ds + ' — Crisi <strong>' + escapeHtml(ev.title || '—') + '</strong> ignorata: prevale l\'inazione (' + escapeHtml(ev.choiceLabel || '') + ').', 'crit');
    } else if (ev.kind === 'anomaly-relic-found') {
      const sys = G.galaxy.systems[ev.sysId];
      const loot = ev.reward || {};
      const lootStr = Object.keys(loot).map(function (r) { return resIcon(r) + Math.round(loot[r]); }).join(' · ');
      push(ds + ' — Reliquie antiche esplorate su <strong>' + (sys ? sys.name : '—') + '</strong>: cache recuperata' + (lootStr ? ' (' + lootStr + ')' : '') + '.', 'system');
    } else if (ev.kind === 'anomaly-depleted') {
      const sys = G.galaxy.systems[ev.sysId];
      push(ds + ' — Il giacimento su <strong>' + (sys ? sys.name : '—') + '</strong> è quasi esausto: si rigenererà col tempo.', 'system');
    } else if (ev.kind === 'fsp-contact') {
      push(ds + ' — Segnale anomalo nello spazio profondo presso <strong>' + escapeHtml(ev.sysName || '—') + '</strong>: un Fenomeno di Spazio Profondo attende analisi.', 'system');
    } else if (ev.kind === 'fsp-scanned') {
      push(ds + ' — Fenomeno di Spazio Profondo classificato presso <strong>' + escapeHtml(ev.sysName || '—') + '</strong>: ' + escapeHtml(ev.className || '—') + '.', 'system');
    } else if (ev.kind === 'fsp-revealed') {
      push(ds + ' — <strong>' + escapeHtml(ev.name || 'Fenomeno') + '</strong> investigato presso ' + escapeHtml(ev.sysName || '—') + ': ' + escapeHtml(ev.text || '') , 'system');
    } else if (ev.kind === 'fsp-claimed') {
      push(ds + ' — <strong>' + escapeHtml(ev.name || 'Fenomeno') + '</strong> ora sotto il tuo controllo (presidio).', 'system');
    } else if (ev.kind === 'fsp-lost') {
      push(ds + ' — <strong>' + escapeHtml(ev.name || 'Fenomeno') + '</strong> presso ' + escapeHtml(ev.sysName || '—') + ' è stato sottratto da ' + escapeHtml(ev.faction || 'una fazione rivale') + ': lasciato indifeso. Puoi tornare a rivendicarlo.', 'crit');
    } else if (ev.kind === 'fsp-ambient') {
      /* Nudge "si impara giocando" (§17.7.1): la flotta sente un campo anomalo
         attraversando lo spazio profondo presso un sistema. Testo OPACO (niente
         numeri/segno): spinge solo a scansionare/investigare il Fenomeno. */
      push(ds + ' — <strong>' + escapeHtml(ev.fleetName || 'Una flotta') + '</strong> avverte una corrente anomala nei pressi di <strong>' + escapeHtml(ev.sysName || '—') + '</strong>: un Fenomeno di Spazio Profondo influenza i viaggi nei dintorni. Scansionalo per capirne la natura.', 'system');
      fx('tutorial', 'fenomeni');
    } else if (ev.kind === 'empire-fallen') {
      if (ev.hard) {
        push(ds + ' — <strong>La tua civiltà è caduta.</strong> Senza più colonie, l\'impero si dissolve negli annali galattici.', 'system');
        fx('defeat');
      } else {
        push(ds + ' — <strong>Esilio.</strong> Hai perso l\'ultima colonia: la tua civiltà sopravvive solo nelle flotte superstiti. Ricolonizza per risorgere.', 'system');
      }
    }
  }

  /* "Reputazione sale: fascia <A> → <B>." — il verso solo se il dato c'è. */
  function thresholdText(what, d) {
    const verso = d.direction === 'up' ? ' sale' : (d.direction === 'down' ? ' scende' : '');
    return what + verso + ': fascia <strong>' + escapeHtml(d.fromBand || '—') + '</strong> → <strong>' +
      escapeHtml(d.toBand || '—') + '</strong>.';
  }

  /* =================================================================
     Azioni del giocatore e voci della shell (ex pushChronicle composte a
     mano negli handler di main.js). `d` = entry.data (testo grezzo).
     Ognuna restituisce [html senza data, mod]; `nodate` = senza "DS — ".
     ================================================================= */
  const ACTIONS = {
    'game-start': function (d) {
      const homeTag = d.homeAcronym ? ' <span class="name-tag">[' + d.homeAcronym + ']</span>' : '';
      /* La data è quella d'inizio partita (game.startDS), non l'Impulso 0. */
      return [d.startDS + ' — Galassia generata: ' + d.count + ' sistemi. ' +
        'Origine nel sistema <strong>' + d.homeName + '</strong>' + homeTag + '.', 'system', true];
    },
    'cmd-capital-declare': function (d) {
      return ['<strong>' + escapeHtml(d.planetName) + bodyTagHtml(d.sysId) + '</strong> dichiarata capitale del <em>' +
        escapeHtml(d.groupName) + '</em> (transizione ' + d.duration + ' ' + iU() + ').', 'planet'];
    },
    'cmd-figure-release': function (d) {
      return ['Figura di colonia sollevata dall\'incarico su <strong>' + escapeHtml(systemNameFromKey(G, d.colKey)) + '</strong>.', 'figure'];
    },
    'cmd-council-elevate': function (d) {
      return ['<strong>' + escapeHtml(d.name) + '</strong> (' + escapeHtml(d.originLabel) + ') si ritira nel <strong>' +
        escapeHtml(d.roleLabel) + '</strong>.', 'figure'];
    },
    'cmd-figure-assign': function (d) {
      return ['<strong>' + escapeHtml(d.name) + '</strong> assume l\'incarico di <strong>' + escapeHtml(d.roleLabel) +
        '</strong> su <strong>' + escapeHtml(systemNameFromKey(G, d.colKey)) + '</strong>.', 'figure'];
    },
    'cmd-colonize': function (d) {
      return ['Spedizione coloniale <strong>' + escapeHtml(d.fleetName) + '</strong> in viaggio verso <strong>' +
        escapeHtml(d.planetName) + '</strong>' + bodyTagHtml(d.sysId) +
        (d.intra ? ' (rotta intra-sistema)' : ' (' + d.jumps + ' salti)') + '.', 'planet'];
    },
    'cmd-colonize-cohesion': function (d) {
      return ['Il consorzio locale di <strong>' + (G.galaxy.systems[d.sysId] || {}).name + '</strong> reagisce: disposizione di ' +
        d.hits + ' proprietari in calo.', 'civ'];
    },
    'cmd-fleet-dissolve': function (d) {
      return ['<strong>' + escapeHtml(d.fleetName) + '</strong> smobilitata: scafo ed equipaggio di nuovo disponibili sulla colonia.', 'explore'];
    },
    'cmd-fleet-return': function (d) {
      return ['<strong>' + escapeHtml(d.fleetName) + '</strong> in rientro alla base.', 'explore'];
    },
    'cmd-expedition-launch': function (d) {
      const sys = G.galaxy.systems[d.sysId];
      const acr = regionAcronymFor(G, d.sysId);
      const tag = acr ? ' <span class="name-tag">[' + acr + ']</span>' : '';
      return ['Spedizione partita verso <strong>' + (sys ? sys.name : 'sistema ignoto') + '</strong>' + tag +
        ' · equipaggio ' + d.crewLabel +
        ' · salto iperspaziale, durata stimata ' + d.eta + ' ' + iU() + '.', 'explore'];
    },
    'cmd-trade-route': function (d) {
      return ['Nuova rotta commerciale: ' + colonyNameFromKeyR(d.src) + ' → ' + colonyNameFromKeyR(d.dst) +
        ' · <strong>' + tradeResLabel(d.resource) + '</strong> ' + d.rate + '/' + iU() + '.', 'planet'];
    },
    'cmd-victory-focus': function (d) {
      const lbl = (ORION.victory && ORION.victory.TRACK_LABELS && ORION.victory.TRACK_LABELS[d.track]) || d.track;
      return ['Il tuo popolo vede in te <strong>' + escapeHtml(lbl) + '</strong>.', 'system', true];
    },
    'cmd-victory-unfocus': function () {
      return ['Il tuo popolo ricalibra le proprie ambizioni.', 'system', true];
    },
    'cmd-mekhari-hunter': function (d) {
      const sys = G.galaxy.systems[d.sysId];
      return ['Cacciatori Mekhari ingaggiati su <strong>' + (sys ? sys.name : '—') + '</strong> (✦ ' + d.credits + ').', 'civ'];
    },
    'cmd-mekhari-smuggle': function (d) {
      return ['Mercato grigio Mekhari: ' + d.lot + ' ' + tradeResLabel(d.resource) +
        ' a ' + colonyNameFromKeyR(d.colKey) + ' (≈ ' + d.priceLabel + ' · −' + d.repCost.toFixed(1) + ' reputazione).', 'system'];
    },
    'cmd-mekhari-locate': function (d) {
      return ['Intel Mekhari: localizzate le colonie di ' + (d.civName != null ? d.civName : 'una civiltà') +
        ' (' + d.revealed + ' sistemi · −' + d.repCost.toFixed(1) + ' reputazione).', 'system'];
    },
    'cmd-mekhari-profile': function (d) {
      return ['Intel Mekhari: profilo grigio su ' + (d.civName != null ? d.civName : 'una civiltà') +
        ' (fonte non verificata · −' + d.repCost.toFixed(1) + ' reputazione).', 'system'];
    },
    'cmd-mekhari-rumor': function (d) {
      return ['Voci di galassia dai Mekhari: ' + d.added + ' nuovi spunti (−' + d.repCost.toFixed(1) + ' reputazione).', 'system'];
    },
    'cmd-siege-tribute': function (d) {
      const extra = d.truceI ? ' Tregua di ' + d.truceI + ' ' + iU() + '.' : '';
      return ['Tributo pagato: assedio revocato su ' + colonyNameFromKeyR(d.colonyKey) + '.' + extra, 'system'];
    },
    'cmd-colony-evacuate': function (d) {
      const rec = d.recovered || {};
      const parts = ['met', 'en', 'food', 'water'].filter(function (k) { return rec[k] > 0; })
        .map(function (k) { return resGlyph(k) + ' ' + rec[k]; });
      return ['Colonia evacuata: ' +
        (parts.length ? 'recuperati ' + parts.join(' · ') + ' alla capitale' : 'nessuna risorsa recuperata') + '.', 'system'];
    },
    'cmd-fleet-recall': function (d) {
      return ['Richiamo flotte: <strong>' + d.count + '</strong> in rotta verso <strong>' +
        escapeHtml(systemNameFromKey(G, d.destKey)) + '</strong>.', 'planet'];
    },
    'cmd-crisis-choice': function (d) {
      return ['Crisi <strong>' + escapeHtml(d.title) + '</strong>: scelto "' + escapeHtml(d.label) + '".', 'civ'];
    },
    'cmd-waste-deal': function (d) {
      const modLbl = d.mode === 'sell' ? 'acquisto' : 'smaltimento a pagamento';
      return ['Contratto rifiuti con <strong>' + escapeHtml(d.civName) + '</strong> (' + modLbl + ') da <strong>' +
        escapeHtml(systemNameFromKey(G, d.colKey)) + '</strong>.', 'civ'];
    },
    'cmd-trade-agreement': function (d) {
      return ['Accordo commerciale con <strong>' + escapeHtml(d.civName) + '</strong>: ' +
        d.flow + ' ' + tradeResLabel(d.giveRes) + '/' + iU() + ' ↔ ' + (Math.round(d.flow * d.ratio * 10) / 10) + ' ' +
        tradeResLabel(d.getRes) + '/' + iU() + '.', 'explore'];
    },
    'cmd-fleet-convoy': function (d) {
      return [d.count + ' flotta/e convogliata/e verso <strong>' + escapeHtml(d.sysName) + '</strong>.', 'explore'];
    },
    'cmd-fleet-reverse': function (d) {
      const backName = (G.galaxy.systems[d.to] || {}).name || ('Sistema ' + d.to);
      return ['<strong>' + escapeHtml(d.fleetName) + '</strong> inverte rotta verso <strong>' + escapeHtml(backName) +
        '</strong> (' + d.eta + ' ' + iU() + ').', 'explore'];
    },
    'cmd-officer-assign': function (d) {
      return ['<strong>★ ' + escapeHtml(d.rank + ' ' + d.name) + '</strong> assume un ruolo su <strong>' +
        escapeHtml(d.fleetName) + '</strong>.', 'figure'];
    },
    'cmd-officer-release': function (d) {
      return ['Ufficiale sollevato dal comando di <strong>' + escapeHtml(d.fleetName) + '</strong>.', 'figure'];
    },
    'cmd-fleet-garrison': function (d) {
      return ['Schieramento difensivo: <strong>' + escapeHtml(d.fleetName) + '</strong> in osservazione di <strong>' +
        escapeHtml(d.target) + '</strong>' + (d.sysId >= 0 ? systemTagHtml(d.sysId) : '') + '.', 'system'];
    },
    'cmd-fleet-recon': function (d) {
      const sysNm = (G.galaxy.systems[d.sysId] || {}).name || ('Sistema ' + d.sysId);
      const who = d.civName != null ? ('<strong>' + escapeHtml(d.civName) + '</strong>') : 'la presenza locale';
      return ['🛰 <strong>' + escapeHtml(d.fleetName) + '</strong> avvia la ricognizione su ' + who +
        ' nel sistema <strong>' + escapeHtml(sysNm) + '</strong>' +
        ' · <span class="chronicle__hint">tieni la flotta in orbita per accumulare il dossier</span>.', 'civ'];
    },
    'cmd-fleet-attack': function (d) {
      return ['Ordine d\'attacco: <strong>' + escapeHtml(d.fleetName) + '</strong> in rotta verso <strong>' +
        escapeHtml(d.target) + '</strong>' + (d.sysId >= 0 ? systemTagHtml(d.sysId) : '') +
        ' (' + escapeHtml(d.civName != null ? d.civName : '—') + ').', 'system'];
    },
    /* M18: soglie di Reputazione/ICG (emesse da js/reputation.js con le
       etichette di fascia REP_BAND_LABEL/ICG_BAND_LABEL). Prima di D2c queste
       voci non avevano testo e la cronaca mostrava "undefined". */
    'rep-threshold': function (d) { return [thresholdText('Reputazione', d), 'reputation']; },
    'icg-threshold': function (d) { return [thresholdText('Indice di crisi (ICG)', d), 'reputation']; }
  };

  /* =================================================================
     Cattura: evento della simulazione → voce a dati.
     Solo i campi che il testo legge; i riferimenti vivi (pianeta,
     colonia, figura…) diventano piccole copie con i campi usati.
     ================================================================= */
  const FIELDS = ('systemId sysId civName civId fleetName regionLabel name reason title to from targetSysId crewLost ' +
    'sysName outcome lost techId structId structName src dst role op colonyKey stationId systemName shipKind roleLabel ' +
    'res rank playerWon ok missionLabel count wpTotal wpIdx wasCapital traitLabel track shipsHit sev refundRate loot ' +
    'level fedName eta compKnown colonistsLost attackerKind attacker won winner loser wear vocation viveri toName ' +
    'toLevel fromLevel tier text targetStationId targetFleetName targetColonyKey stage sourceName shipLost seedLevels ' +
    'scope rounds round resource repPen dispoPen ratio popLost penalty nearColony lostA lostB hard graceI fromFigure ' +
    'fromCivName free faction enemyKind effect docks bound defender def atk crowd courtship conqueror className ' +
    'choiceLabel captureKind boss attackedName alignment topic ref direction fromBand toBand value ' +
    'allies memberNames payload reward looted action').split(' ');
  function pick(o, keys) {
    if (!o || typeof o !== 'object') return o;
    const r = {};
    for (let i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined) r[keys[i]] = o[keys[i]];
    return r;
  }
  function plain(v) { return (v == null || typeof v !== 'object') ? v : JSON.parse(JSON.stringify(v)); }
  function capture(ev) {
    const d = {};
    for (let i = 0; i < FIELDS.length; i++) {
      const k = FIELDS[i];
      if (ev[k] !== undefined) d[k] = plain(ev[k]);
    }
    if (ev.planet) d.planet = pick(ev.planet, ['name', 'systemId', 'advanced']);
    if (ev.planet && ev.planet.advanced) d.planet.advanced = plain(ev.planet.advanced);
    if (ev.colony) d.colony = pick(ev.colony, ['systemId']);
    if (ev.commander) d.commander = pick(ev.commander, ['name', 'rank', 'raceLabel', 'traitLabel']);
    if (ev.figure) d.figure = pick(ev.figure, ['name', 'traitLabel', 'roleLabel', 'role']);
    if (ev.expedition) d.expedition = pick(ev.expedition, ['targetSystemId']);
    if (ev.incident) d.incident = pick(ev.incident, ['kind', 'amount']);
    if (ev.report) d.report = pick(ev.report, ['rolledBackSystem', 'alignmentImpact', 'bodyRazed', 'bodyLost']);
    else if (ev.report !== undefined) d.report = ev.report;
    if (ev.reveal) {
      d.reveal = pick(ev.reveal, ['betrayalRisk']);
      if (ev.reveal.betrayal) d.reveal.betrayal = pick(ev.reveal.betrayal, ['level']);
    }
    if (Array.isArray(ev.owners)) d.owners = ev.owners.map(function (o) { return { name: o && o.name }; });
    return { kind: ev.kind, impulso: ev.impulso || 0, data: d };
  }

  /* Voce per un'azione del giocatore / della shell (dati già grezzi). */
  function entry(kind, impulso, data) {
    const e = { kind: kind, impulso: impulso || 0, data: data || {} };
    const r = render(e, null);
    if (r) { e.mod = r.mod; e.cat = catFromMod(r.mod); }
    return e;
  }

  /* =================================================================
     Render: voce → { html, mod, fx } (null se la voce non ha testo).
     opts.live: emissione (congela le letture mutabili in entry.snap);
     opts.src: evento originale, letto solo in live.
     ================================================================= */
  function render(e, game, opts) {
    if (!e || typeof e.kind !== 'string') return null;
    const live = !!(opts && opts.live);
    const prev = [G, SNAP, LIVE, SRC, OUT, FX];
    G = game || ORION.game || null;
    LIVE = live;
    if (live && !e.snap) e.snap = {};
    SNAP = e.snap || null;
    OUT = null; FX = [];
    const ev = Object.assign({}, e.data || {}, { kind: e.kind, impulso: e.impulso || 0 });
    SRC = (live && opts.src) ? opts.src : ev;
    try {
      const act = ACTIONS[e.kind];
      if (act) {
        const r = act(ev);
        OUT = { html: r[2] ? r[0] : ORION.calendar.format(ev.impulso) + ' — ' + r[0], mod: r[1] || '' };
      } else {
        simEventBody(ev);
      }
      if (!OUT) return null;
      return { html: OUT.html, mod: OUT.mod, fx: FX };
    } finally {
      if (live && e.snap && !Object.keys(e.snap).length) delete e.snap;
      G = prev[0]; SNAP = prev[1]; LIVE = prev[2]; SRC = prev[3]; OUT = prev[4]; FX = prev[5];
    }
  }

  /* HTML a schermo (cache per voce: le voci sono immutabili). */
  const cache = (typeof WeakMap === 'function') ? new WeakMap() : null;
  function html(e, game) {
    if (!e) return '';
    if (cache && cache.has(e)) return cache.get(e);
    let h = '';
    try { const r = render(e, game); h = r ? r.html : ''; } catch (err) { h = ''; }
    if (cache && e && typeof e === 'object') cache.set(e, h);
    return h;
  }

  /* Voce a dati valida. Le voci HTML pre-D2c ({ html, mod, cat }) e le
     vecchie voci di reputation.js senza `data` si scartano al caricamento. */
  function isDataEntry(e) {
    return !!(e && typeof e === 'object' && typeof e.kind === 'string' && e.html === undefined &&
      e.data && typeof e.data === 'object');
  }

  ORION.chronicleText = {
    capture: capture,
    entry: entry,
    render: render,
    html: html,
    isDataEntry: isDataEntry,
    catFromMod: catFromMod,
    ACTION_KINDS: Object.keys(ACTIONS),
    /* helper di formato condivisi (main.js delega qui) */
    regionAcronymFor: regionAcronymFor,
    tagHtml: tagHtml,
    systemTagHtml: systemTag,
    bodyTagHtml: bodyTag,
    systemNameFromKey: systemNameFromKey,
    colonyNameFromKey: colonyNameFromKey,
    bodyName: bodyName,
    dsUnit: dsUnit,
    resGlyph: resGlyph,
    resIcon: resIcon,
    tradeResLabel: tradeResLabel,
    councilWho: councilWhoOf,
    councilAdviceParts: councilAdviceParts,
    councilActionDesc: councilActionDescOf,
    siegeTargetName: function (game, ev) { return siegeTargetNameOf(game, ev, function (id) { return liveStationName(game, id); }); },
    commanderRoleLabel: commanderRoleLabel,
    civKnowRank: civKnowRank,
    mysteryCiv: function (game, civName, regionLabel) { return mysteryCivOf(civName, regionLabel, civKnowRank(game, civName)); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
