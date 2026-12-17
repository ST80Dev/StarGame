/* =====================================================================
   ORION EMPIRES — music.js
   Colonna sonora: lettore di sottofondo (solo presentazione, nessun
   effetto sul gameplay, nessun dato nel save di partita).

   - Catalogo: ORION.musicCatalog (js/music-catalog.js). I file audio NON
     stanno nel repo: sono asset della release GitHub `music-vN`, scaricati
     dalla build di deploy in dist/music/. Senza file (npm run dev, build
     delle PR, test) il lettore si disattiva da solo.
   - Ordine "shuffle bag": permutazione derivata da un seme salvato nelle
     preferenze; un brano non si ripete finché non sono stati ascoltati
     tutti. Seme, brani già ascoltati, volume, scartati → localStorage
     `orion.music` (preferenza di dispositivo, UI_GUIDE §9). Nessun
     Math.random: il seme nuovo deriva dal precedente.
   - Dissolvenza incrociata con due elementi <audio> collegati a Web Audio
     (GainNode: funziona anche su iPad, dove audio.volume è di sola lettura).
     Si carica solo il brano corrente; il successivo a ~fine brano.
   - Parte solo dopo la prima interazione (vincolo autoplay dei browser).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};
  const LS_KEY = 'orion.music';
  const BASE = 'music/';
  const FADE_S = 6;           /* durata della dissolvenza incrociata */
  const FADE_IN_FIRST_S = 3;  /* dissolvenza d'ingresso del primo brano */

  /* ---------- Preferenze (localStorage, mai nel save) ---------- */
  const DEFAULTS = { enabled: true, muted: false, volume: 0.45, seed: 0, played: [], discarded: [], current: null };
  let prefs = null;
  function loadPrefs() {
    let d = {};
    try { d = JSON.parse(root.localStorage.getItem(LS_KEY) || '{}') || {}; } catch (_) { d = {}; }
    prefs = Object.assign({}, DEFAULTS, d);
    if (!Array.isArray(prefs.played)) prefs.played = [];
    if (!Array.isArray(prefs.discarded)) prefs.discarded = [];
    prefs.volume = Math.max(0, Math.min(1, Number(prefs.volume) || 0));
    if (!(prefs.seed >>> 0)) prefs.seed = hashStr(String(Date.now()));
    return prefs;
  }
  function savePrefs() {
    try { root.localStorage.setItem(LS_KEY, JSON.stringify(prefs)); } catch (_) { /* quota/privato */ }
  }

  /* ---------- Shuffle bag deterministico per seme ---------- */
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h || 1;
  }
  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function tracks() {
    const c = ORION.musicCatalog;
    return (c && Array.isArray(c.tracks)) ? c.tracks : [];
  }
  function activeIds() {
    const off = new Set(prefs.discarded);
    return tracks().map(function (t) { return t.id; }).filter(function (id) { return !off.has(id); });
  }
  function bagOrder(seed, ids) {
    const a = ids.slice().sort();
    const r = mulberry32(seed >>> 0);
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  /* Prossimo brano del sacchetto; a sacchetto vuoto ne apre uno nuovo
     (seme derivato) evitando di ripetere subito l'ultimo ascoltato. */
  function pickNext(lastId) {
    const ids = activeIds();
    if (!ids.length) return null;
    const played = new Set(prefs.played);
    let order = bagOrder(prefs.seed, ids);
    let next = order.find(function (id) { return !played.has(id); });
    if (!next) {
      prefs.seed = hashStr('bag:' + prefs.seed);
      prefs.played = [];
      order = bagOrder(prefs.seed, ids);
      next = (order[0] === lastId && order.length > 1) ? order[1] : order[0];
    }
    return next;
  }
  function trackById(id) {
    return tracks().find(function (t) { return t.id === id; }) || null;
  }

  /* ---------- Formato audio: Opus/Ogg, ripiego AAC per Safari vecchi ---------- */
  let ext = null;
  function pickExt() {
    if (ext) return ext;
    try {
      const a = new root.Audio();
      if (a.canPlayType('audio/ogg; codecs="opus"')) ext = 'ogg';
      else if (a.canPlayType('audio/mp4; codecs="mp4a.40.2"')) ext = 'm4a';
    } catch (_) { /* niente */ }
    return ext;
  }
  function urlOf(t) { return BASE + t.file + '.' + pickExt(); }

  /* ---------- Motore audio ---------- */
  const st = {
    ready: false,        /* init fatto (DOM + Audio disponibili) */
    unlocked: false,     /* prima interazione avvenuta */
    unavailable: false,  /* file assenti in questa build */
    playing: false,
    ctx: null, master: null,
    decks: [],           /* [{ el, gain }] × 2 */
    cur: 0,              /* indice del deck attivo */
    currentId: null,
    fading: false,
    errors: 0
  };
  const listeners = [];
  let prefsRedraw = null;
  function emit() { listeners.forEach(function (fn) { try { fn(); } catch (_) { /* niente */ } }); }

  function makeDeck() {
    const el = new root.Audio();
    el.preload = 'none';
    el.crossOrigin = 'anonymous';
    let gain = null;
    if (st.ctx) {
      try {
        const src = st.ctx.createMediaElementSource(el);
        gain = st.ctx.createGain();
        gain.gain.value = 0;
        src.connect(gain); gain.connect(st.master);
      } catch (_) { gain = null; }
    }
    const deck = { el: el, gain: gain };
    el.addEventListener('timeupdate', function () { onTime(deck); });
    el.addEventListener('ended', function () { onEnded(deck); });
    el.addEventListener('error', function () { onError(deck); });
    /* Un brano partito davvero: da qui un errore riguarda il singolo file. */
    el.addEventListener('playing', function () { st.everPlayed = true; st.errors = 0; });
    return deck;
  }
  function ensureEngine() {
    if (st.decks.length) return true;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (AC) {
      try {
        st.ctx = new AC();
        st.master = st.ctx.createGain();
        st.master.connect(st.ctx.destination);
      } catch (_) { st.ctx = null; }
    }
    st.decks = [makeDeck(), makeDeck()];
    applyVolume();
    return true;
  }
  function masterLevel() { return prefs.muted ? 0 : prefs.volume * prefs.volume; /* curva percettiva */ }
  function applyVolume() {
    if (st.master) {
      const t = st.ctx.currentTime;
      st.master.gain.cancelScheduledValues(t);
      st.master.gain.setTargetAtTime(masterLevel(), t, 0.05);
    } else {
      st.decks.forEach(function (d) { d.el.volume = masterLevel() * (d._lvl == null ? 1 : d._lvl); });
    }
  }
  /* Rampa del singolo deck 0→1 o 1→0. Web Audio: automazione nativa.
     Senza Web Audio: intervallo su el.volume (desktop vecchi). */
  function ramp(deck, to, secs) {
    if (deck.gain) {
      const t = st.ctx.currentTime;
      const g = deck.gain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(to, t + secs);
      return;
    }
    clearInterval(deck._iv);
    const from = deck._lvl == null ? 0 : deck._lvl;
    const t0 = Date.now();
    deck._iv = setInterval(function () {
      const k = Math.min(1, (Date.now() - t0) / (secs * 1000));
      deck._lvl = from + (to - from) * k;
      deck.el.volume = masterLevel() * deck._lvl;
      if (k >= 1) clearInterval(deck._iv);
    }, 100);
  }

  function startTrack(id, fadeS) {
    const t = trackById(id);
    if (!t || !pickExt()) return false;
    const prev = st.decks[st.cur];
    const nextIdx = st.decks[st.cur].el.src ? 1 - st.cur : st.cur;
    const deck = st.decks[nextIdx];
    if (deck.gain) deck.gain.gain.value = 0; else { deck._lvl = 0; deck.el.volume = 0; }
    deck.el.preload = 'auto';
    deck.el.src = urlOf(t);
    deck.id = id;
    const p = deck.el.play();
    if (p && p.catch) p.catch(function () { /* rifiuto autoplay o file assente: gestito da 'error' */ });
    ramp(deck, 1, fadeS);
    if (prev !== deck && prev.el.src && !prev.el.paused) {
      ramp(prev, 0, fadeS);
      const old = prev;
      setTimeout(function () {
        if (st.decks[st.cur] !== old) { old.el.pause(); old.el.removeAttribute('src'); old.el.load(); old.id = null; }
      }, fadeS * 1000 + 300);
    }
    st.cur = nextIdx;
    st.currentId = id;
    st.fading = false;
    prefs.current = id;
    if (prefs.played.indexOf(id) < 0) prefs.played.push(id);
    savePrefs();
    emit();
    return true;
  }
  function advance(fadeS) {
    const id = pickNext(st.currentId);
    if (!id) { stop(); return; }
    startTrack(id, fadeS);
  }
  function onTime(deck) {
    if (deck !== st.decks[st.cur] || st.fading || !st.playing) return;
    /* Durata dal file; se il server non la fornisce (niente range) vale quella del catalogo. */
    let d = deck.el.duration;
    if (!isFinite(d)) d = (trackById(deck.id) || {}).duration;
    if (isFinite(d) && d > FADE_S * 3 && deck.el.currentTime >= d - FADE_S) {
      st.fading = true;
      advance(FADE_S);
    }
  }
  function onEnded(deck) {
    if (deck === st.decks[st.cur] && st.playing && !st.fading) advance(1);
  }
  function onError(deck) {
    if (!deck.el.getAttribute('src')) return;
    if (deck !== st.decks[st.cur]) return;
    st.errors++;
    /* Primo brano che fallisce: verifica se mancano TUTTI i file (build
       senza musica) → lettore disattivato in silenzio, nessun errore. */
    if (st.errors >= 3 || !st.everPlayed) {
      st.unavailable = true;
      stop();
      return;
    }
    advance(0.5);
  }

  function play() {
    if (!st.ready || st.unavailable || !tracks().length) return false;
    ensureEngine();
    if (st.ctx && st.ctx.state === 'suspended') st.ctx.resume().catch(function () {});
    st.playing = true;
    const deck = st.decks[st.cur];
    if (deck.el.getAttribute('src') && deck.id && prefs.discarded.indexOf(deck.id) < 0) {
      const p = deck.el.play(); if (p && p.catch) p.catch(function () {});
      ramp(deck, 1, 1);
      emit();
      return true;
    }
    /* Riprende dal brano interrotto nella sessione precedente, se ancora valido. */
    const resume = prefs.current && activeIds().indexOf(prefs.current) >= 0 ? prefs.current : null;
    if (resume) startTrack(resume, FADE_IN_FIRST_S); else advance(FADE_IN_FIRST_S);
    return true;
  }
  function pause() {
    st.playing = false;
    st.decks.forEach(function (d) { if (!d.el.paused) d.el.pause(); });
    emit();
  }
  function stop() {
    st.playing = false;
    st.decks.forEach(function (d) {
      d.el.pause();
      if (d.el.getAttribute('src')) { d.el.removeAttribute('src'); d.el.load(); }
      d.id = null;
    });
    st.currentId = null;
    emit();
  }

  /* ---------- API pubblica ---------- */
  const api = ORION.music = {
    available: function () { return st.ready && !st.unavailable && !st.probing && tracks().length > 0 && !!pickExt(); },
    isPlaying: function () { return st.playing; },
    current: function () { return st.currentId ? trackById(st.currentId) : null; },
    prefs: function () { return prefs; },
    onChange: function (fn) { listeners.push(fn); },
    toggle: function () {
      if (st.playing) { pause(); prefs.enabled = false; }
      else { prefs.enabled = true; play(); }
      savePrefs(); emit();
    },
    next: function () {
      if (!api.available()) return;
      if (!st.playing) { prefs.enabled = true; st.playing = true; ensureEngine(); }
      advance(2);
    },
    discard: function () {
      const id = st.currentId;
      if (!id) return;
      if (prefs.discarded.indexOf(id) < 0) prefs.discarded.push(id);
      savePrefs();
      if (!activeIds().length || !st.playing) stop(); else advance(1.5);
      emit();
    },
    restore: function (id) {
      prefs.discarded = id ? prefs.discarded.filter(function (x) { return x !== id; }) : [];
      savePrefs(); emit();
    },
    setVolume: function (v) {
      prefs.volume = Math.max(0, Math.min(1, Number(v) || 0));
      if (prefs.volume > 0) prefs.muted = false;
      applyVolume(); savePrefs(); emit();
    },
    toggleMute: function () {
      prefs.muted = !prefs.muted;
      applyVolume(); savePrefs(); emit();
    },
    /* Elenco scartati in testo semplice, da copiare e riferire. */
    discardedText: function () {
      return prefs.discarded.map(function (id) {
        const t = trackById(id);
        return t ? id + ' — ' + t.title + ' (' + t.author + ')' : id;
      }).join('\n');
    },
    _state: st,
    _bagOrder: bagOrder,
    _pickNext: pickNext,
    _loadPrefs: loadPrefs
  };

  /* ---------- UI: controllo nell'header + sezione in Preferenze ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(n) { return ORION.icon ? ORION.icon(n) : ''; }
  function fmtDur(s) {
    s = Math.round(s || 0);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function nowLabel() {
    const t = api.current();
    if (!api.available()) return 'Musica non disponibile in questa versione';
    if (!t) return st.playing ? 'Avvio…' : 'In pausa';
    return t.title + ' — ' + t.author;
  }

  function renderHeader() {
    const host = root.document.querySelector('[data-bind="music-ctl"]');
    if (!host) return;
    const ok = api.available();
    host.hidden = !ok;
    if (!ok) return;
    const label = nowLabel();
    host.innerHTML =
      '<button class="btn btn--music" type="button" data-music="toggle" aria-pressed="' + st.playing + '" ' +
        'title="' + esc((st.playing ? 'Pausa musica · ' : 'Avvia musica · ') + label) + '" ' +
        'aria-label="' + (st.playing ? 'Pausa musica' : 'Avvia musica') + '">' +
        '<span class="ui-icon ui-icon--music" aria-hidden="true">' + icon(st.playing ? 'music' : 'volumeOff') + '</span>' +
      '</button>' +
      (st.playing
        ? '<button class="btn btn--music" type="button" data-music="next" title="Brano successivo · ' + esc(label) + '" aria-label="Brano successivo">' +
            '<span class="ui-icon ui-icon--music" aria-hidden="true">' + icon('skipNext') + '</span></button>'
        : '');
  }

  /* HTML della sezione Musica dentro la modale Preferenze (main.js la include). */
  api.prefsHtml = function () {
    const ok = api.available();
    const n = tracks().length;
    const tot = tracks().reduce(function (a, t) { return a + (t.duration || 0); }, 0);
    let h = '<div class="prefs-row prefs-row--levels prefs-music" data-bind="music-prefs">' +
      '<span class="prefs-row__label">Colonna sonora</span>';
    if (!ok) {
      h += '<span class="prefs-row__hint">' + (n
        ? 'I file musicali non sono presenti in questa versione (sono inclusi solo nel sito pubblicato).'
        : 'Nessun brano in catalogo.') + '</span>';
    } else {
      const t = api.current();
      h +=
        '<div class="music-now" aria-live="polite">' +
          '<span class="ui-icon ui-icon--music" aria-hidden="true">' + icon('music') + '</span>' +
          '<span class="music-now__text">' + (t
            ? '<strong>' + esc(t.title) + '</strong><span class="music-now__author">' + esc(t.author) + ' · ' + esc(t.license) + '</span>'
            : '<span class="music-now__author">' + esc(nowLabel()) + '</span>') +
          '</span>' +
        '</div>' +
        '<div class="music-ctl-row">' +
          '<button type="button" class="prefs-level music-btn" data-music="toggle">' +
            '<span class="ui-icon" aria-hidden="true">' + icon(st.playing ? 'pause' : 'play') + '</span> ' + (st.playing ? 'Pausa' : 'Riproduci') + '</button>' +
          '<button type="button" class="prefs-level music-btn" data-music="next">' +
            '<span class="ui-icon" aria-hidden="true">' + icon('skipNext') + '</span> Successivo</button>' +
          '<button type="button" class="prefs-level music-btn" data-music="mute" aria-pressed="' + !!prefs.muted + '">' +
            '<span class="ui-icon" aria-hidden="true">' + icon(prefs.muted ? 'volumeOff' : 'volume') + '</span> ' + (prefs.muted ? 'Audio' : 'Silenzio') + '</button>' +
          '<button type="button" class="prefs-level music-btn music-btn--discard" data-music="discard"' + (t ? '' : ' disabled') + ' title="Non riprodurre più questo brano su questo dispositivo">' +
            '<span class="ui-icon" aria-hidden="true">' + icon('trash') + '</span> Scarta brano</button>' +
        '</div>' +
        '<label class="music-vol"><span>Volume</span>' +
          '<input type="range" min="0" max="100" step="1" value="' + Math.round(prefs.volume * 100) + '" data-music="volume" aria-label="Volume musica">' +
        '</label>';
      if (prefs.discarded.length) {
        h += '<div class="music-discarded">' +
          '<span class="prefs-row__hint">Brani scartati (' + prefs.discarded.length + '): copia l\'elenco per farli togliere dalla raccolta.</span>' +
          '<textarea readonly rows="' + Math.min(5, prefs.discarded.length) + '" data-music="discarded-text">' + esc(api.discardedText()) + '</textarea>' +
          '<div class="music-ctl-row">' +
            '<button type="button" class="prefs-level" data-music="copy">Copia elenco</button>' +
            '<button type="button" class="prefs-level" data-music="restore">Ripristina tutti</button>' +
          '</div>' +
        '</div>';
      }
    }
    h += '<span class="prefs-row__hint">' + n + ' brani · ' + Math.round(tot / 60) + ' minuti, ordine casuale senza ripetizioni. ' +
      'Preferenza di questo dispositivo, non influisce sulla partita.</span>';
    if (n) {
      h += '<details class="music-credits"><summary>Crediti musicali</summary><ol>' +
        tracks().map(function (t) {
          return '<li><a href="' + esc(t.source) + '" target="_blank" rel="noopener">' + esc(t.title) + '</a> — ' +
            esc(t.author) + ' · <a href="' + esc(t.licenseUrl) + '" target="_blank" rel="noopener">' + esc(t.license) + '</a>' +
            (t.duration ? ' · ' + fmtDur(t.duration) : '') +
            (prefs.discarded.indexOf(t.id) >= 0 ? ' · <em>scartato</em>' : '') + '</li>';
        }).join('') + '</ol>' +
        '<p class="prefs-row__hint">Brani con licenza Creative Commons (CC0 / CC-BY), modificati solo nel volume e nella compressione. ' +
        'Fonte: OpenGameArt.org.</p></details>';
    }
    return h + '</div>';
  };
  /* Collega i controlli della sezione; ridisegna solo la sezione a ogni cambio. */
  api.bindPrefs = function (modalHost) {
    const sec = modalHost && modalHost.querySelector('[data-bind="music-prefs"]');
    if (!sec) return;
    sec.addEventListener('click', function (e) {
      const b = e.target.closest('[data-music]');
      if (!b) return;
      const a = b.dataset.music;
      if (a === 'toggle') api.toggle();
      else if (a === 'next') api.next();
      else if (a === 'mute') api.toggleMute();
      else if (a === 'discard') api.discard();
      else if (a === 'restore') api.restore();
      else if (a === 'copy') {
        const ta = sec.querySelector('[data-music="discarded-text"]');
        const txt = api.discardedText();
        if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(txt).catch(function () {});
        if (ta) { ta.focus(); ta.select(); }
        b.textContent = 'Copiato';
      }
    });
    sec.addEventListener('input', function (e) {
      if (e.target.dataset.music === 'volume') api.setVolume(e.target.value / 100);
    });
    const redraw = function () {
      if (!sec.isConnected) return;
      const open = !!(sec.querySelector('.music-credits') || {}).open;
      const focusVol = root.document.activeElement && root.document.activeElement.dataset &&
        root.document.activeElement.dataset.music === 'volume';
      if (focusVol) return; /* non ridisegnare sotto il dito mentre si trascina il volume */
      const tmp = root.document.createElement('div');
      tmp.innerHTML = api.prefsHtml();
      sec.innerHTML = tmp.firstChild.innerHTML;
      const cr = sec.querySelector('.music-credits');
      if (cr && open) cr.open = true;
    };
    /* Un solo ridisegno attivo: la modale si ricrea a ogni apertura. */
    if (prefsRedraw) listeners.splice(listeners.indexOf(prefsRedraw), 1);
    prefsRedraw = redraw;
    listeners.push(redraw);
  };

  /* ---------- Avvio ---------- */
  /* Verifica una sola volta (HEAD, stessa origine) che i file esistano:
     nelle build senza musica il lettore resta nascosto. Il content-type
     scarta il ripiego HTML di un server di sviluppo. */
  function probe() {
    const t = tracks()[0];
    if (!t || !pickExt() || typeof root.fetch !== 'function') { st.unavailable = true; emit(); return; }
    st.probing = true;
    root.fetch(urlOf(t), { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      const ct = (r.headers && r.headers.get('content-type')) || '';
      st.unavailable = !(r.ok && /^(audio|video)\/|octet-stream/.test(ct));
    }).catch(function () { st.unavailable = true; }).then(function () {
      st.probing = false;
      emit();
      if (!st.unavailable && st.unlocked && prefs.enabled && !st.playing) play();
    });
  }
  function init() {
    if (st.ready) return;
    const doc = root.document;
    if (!doc || typeof doc.querySelector !== 'function' || typeof root.Audio !== 'function') return;
    loadPrefs();
    st.ready = true;
    const host = doc.querySelector('[data-bind="music-ctl"]');
    if (host) {
      host.addEventListener('click', function (e) {
        const b = e.target.closest('[data-music]');
        if (!b) return;
        if (b.dataset.music === 'toggle') api.toggle();
        else if (b.dataset.music === 'next') api.next();
      });
    }
    listeners.push(renderHeader);
    renderHeader();
    probe();
    /* Autoplay: parte alla prima interazione, se l'utente non l'ha spenta. */
    const unlock = function (e) {
      if (st.unlocked) return;
      /* Il clic sul pulsante musica gestisce da sé l'avvio. */
      if (e && e.target && e.target.closest && e.target.closest('[data-music]')) { st.unlocked = true; return; }
      st.unlocked = true;
      doc.removeEventListener('pointerdown', unlock, true);
      doc.removeEventListener('keydown', unlock, true);
      if (!prefs.enabled) return;
      /* Contesto audio creato DENTRO il gesto (Safari/iPad lo esigono), anche
         se la verifica dei file non è ancora finita: play() arriva dopo. */
      ensureEngine();
      if (st.ctx && st.ctx.state === 'suspended') st.ctx.resume().catch(function () {});
      if (api.available()) play();
    };
    doc.addEventListener('pointerdown', unlock, true);
    doc.addEventListener('keydown', unlock, true);
  }
  if (root.document && typeof root.document.addEventListener === 'function') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  api.init = init;
})(typeof window !== 'undefined' ? window : this);
