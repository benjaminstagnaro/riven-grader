// Piezas de interfaz compartidas entre las pestañas: elementos, avisos, sonido,
// formato de números, idioma de los stats y cambio de pestaña.
(function () {
  'use strict';

  const LANG_KEY = 'riven-grader:lang';
  const TAB_KEY = 'riven-grader:tab';

  const store = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v == null ? fallback : v; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (_) { /* sin almacenamiento */ } },
  };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function button(cls, text, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------- Idioma de los nombres de stats ----------

  let lang = store.get(LANG_KEY, 'en') === 'es' ? 'es' : 'en';

  // "% de probabilidad crítica" -> "Probabilidad crítica"
  function spanishName(stat) {
    const t = String(stat.es || '').replace(/^[%sx]\s+/i, '').replace(/^de\s+/i, '').trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : stat.name;
  }

  const statName = stat => (lang === 'es' ? spanishName(stat) : stat.name);
  const otherName = stat => (lang === 'es' ? stat.name : spanishName(stat));

  function setLang(next) {
    lang = next === 'es' ? 'es' : 'en';
    store.set(LANG_KEY, lang);
    document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    document.dispatchEvent(new CustomEvent('rg:lang', { detail: lang }));
  }

  // ---------- Números ----------

  const signed = n => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';

  function displayValue(stat, v, neg) {
    if (stat.unit === 'x') {
      const m = neg ? 1 - v / 100 : 1 + v / 100;
      return 'x' + m.toFixed(2);
    }
    const shownNeg = stat.inverted ? !neg : neg;
    return (shownNeg ? '-' : '+') + v.toFixed(1) + stat.unit;
  }

  const rangeText = (stat, n) => (stat.unit === 'x' ? n.toFixed(1) : n.toFixed(1) + stat.unit);

  const CLASS_NAMES = { rifle: 'Rifle', shotgun: 'Shotgun', pistol: 'Pistola', kitgun: 'Kitgun', melee: 'Melee', zaw: 'Zaw', archgun: 'Archgun' };

  // ---------- Aviso flotante ----------

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    t.classList.remove('is-in');
    void t.offsetWidth; // reinicia la animación si llegan dos avisos seguidos
    t.classList.add('is-in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }

  // ---------- Sonido ----------

  let audioCtx;
  function chime(notes, volume) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      notes.forEach((f, i) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.value = f;
        const t = now + i * 0.07;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(volume || 0.08, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(g).connect(audioCtx.destination);
        o.start(t);
        o.stop(t + 1);
      });
    } catch (_) { /* sin audio, sin problema */ }
  }

  const SOUNDS = {
    s: [659.25, 987.77],
    splus: [523.25, 659.25, 783.99, 1046.5, 1318.5],
    alert: [783.99, 1174.66, 1567.98, 1174.66, 1567.98],
  };

  // ---------- Pestañas ----------

  function showTab(id, remember) {
    document.querySelectorAll('[role="tab"]').forEach(t => {
      const on = t.id === 'tab-' + id;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('[role="tabpanel"]').forEach(p => { p.hidden = p.id !== 'view-' + id; });
    if (remember !== false) store.set(TAB_KEY, id);
    document.dispatchEvent(new CustomEvent('rg:tab', { detail: id }));
  }

  function initTabs() {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => showTab(t.id.replace('tab-', '')));
      t.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        showTab(next.id.replace('tab-', ''));
      });
    });
    document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => setLang(b.dataset.lang)));
    setLang(lang);
    // un enlace compartido abre siempre en Calificar
    const start = location.hash.length > 1 ? 'grade' : store.get(TAB_KEY, 'grade');
    showTab(document.getElementById('tab-' + start) ? start : 'grade', false);
  }

  // Último riven calificado en cualquier pestaña (lo usa Empalmes).
  const shared = { lastRiven: null };
  function setLastRiven(riven) {
    shared.lastRiven = riven;
    document.dispatchEvent(new CustomEvent('rg:riven', { detail: riven }));
  }

  window.RivenUI = {
    el, button, toast, chime, SOUNDS, signed, displayValue, rangeText, CLASS_NAMES,
    statName, otherName, spanishName, getLang: () => lang, setLang, showTab, initTabs,
    store, shared, setLastRiven,
  };
})();
