// Pestaña "Modo en vivo": comparte la pantalla del juego, lee las cartas cuando cambian,
// muestra el riven actual y el roll nuevo lado a lado y avisa por los stats marcados.
(function () {
  'use strict';

  const DATA = window.RIVEN_DATA;
  const WEAPONS = window.RIVEN_WEAPONS;
  const Names = window.RivenNames;
  const OCR = window.RivenOCR;
  const L = window.RivenLive;
  const Store = window.RivenStorage;
  const UI = window.RivenUI;
  const { el, button, toast, signed, displayValue } = UI;
  const $ = sel => document.querySelector(sel);

  const ALERT_KEY = 'riven-grader:alerts';

  const startBtn = $('#live-start');
  const statusEl = $('#live-status');
  const statusText = $('#live-status-text');
  const weaponInput = $('#live-weapon');
  const chipsEl = $('#live-chips');
  const soundBox = $('#live-sound');
  const mainEl = $('#live-main');
  const emptyEl = $('#live-empty');
  const histList = $('#live-history-list');
  const histEmpty = $('#live-history-empty');
  const countEl = $('#live-count');

  const state = {
    running: false,
    stream: null,
    video: null,
    busy: false,
    prevThumb: null,
    lastThumb: null,
    session: null,
    weapon: '',
    cls: null,
    alertIds: [],
    shown: null,       // entrada del historial que se está mostrando
    retries: 0,        // relecturas hechas por una lectura dudosa
    retryPending: false,
    startedAt: 0,
    lastCardAt: 0,
  };

  function setStatus(kind, text) {
    statusEl.dataset.state = kind;
    statusText.textContent = text;
  }

  const time = t => new Date(t).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

  // ---------- Arma y stats de aviso ----------

  function readAlerts() {
    try { return JSON.parse(UI.store.get(ALERT_KEY, '{}')) || {}; } catch (_) { return {}; }
  }

  function setWeapon(name, cls) {
    state.weapon = name;
    state.cls = cls;
    weaponInput.value = name;
    const saved = readAlerts()[name.toLowerCase()];
    state.alertIds = Array.isArray(saved) ? saved.filter(id => DATA[cls].some(s => s.id === id)) : [];
    if (state.session) state.session.opts.alertIds = state.alertIds;
    renderChips();
  }

  function toggleAlert(id) {
    const i = state.alertIds.indexOf(id);
    if (i >= 0) state.alertIds.splice(i, 1); else state.alertIds.push(id);
    const all = readAlerts();
    all[state.weapon.toLowerCase()] = state.alertIds.slice();
    UI.store.set(ALERT_KEY, JSON.stringify(all));
    if (state.session) state.session.opts.alertIds = state.alertIds;
    renderChips();
  }

  function renderChips() {
    chipsEl.innerHTML = '';
    if (!state.cls) {
      chipsEl.appendChild(el('p', 'hint', 'Elige el arma para ver sus stats.'));
      return;
    }
    const stats = DATA[state.cls].filter(s => s.pos);
    const groups = [['', stats.filter(s => !s.splice)], ['Solo por empalme', stats.filter(s => s.splice)]];
    for (const [label, list] of groups) {
      if (label) chipsEl.appendChild(el('p', 'chips-label', label));
      for (const s of list) {
        const on = state.alertIds.includes(s.id);
        const b = button('chip' + (on ? ' is-on' : ''), UI.statName(s), () => toggleAlert(s.id));
        b.setAttribute('aria-pressed', String(on));
        chipsEl.appendChild(b);
      }
    }
  }

  // Se aplica apenas el nombre calza con un arma (también al elegirla de la lista). Si es la misma
  // arma no se vuelve a dibujar nada: así no se pierde el clic en un stat justo después de escribir.
  function onWeaponTyped() {
    const hit = WEAPONS.find(([n]) => n.toLowerCase() === weaponInput.value.trim().toLowerCase());
    if (hit && hit[0] !== state.weapon) setWeapon(hit[0], hit[1]);
  }
  weaponInput.addEventListener('input', onWeaponTyped);
  weaponInput.addEventListener('change', onWeaponTyped);

  // ---------- Captura de pantalla ----------

  // Los temporizadores de una pestaña en segundo plano se frenan; los de un worker no tanto.
  let ticker = null;
  try {
    const src = 'let t;onmessage=e=>{clearTimeout(t);if(e.data>0)t=setTimeout(()=>postMessage(0),e.data)}';
    ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    ticker.onmessage = () => tick();
  } catch (_) { ticker = null; }
  let fallbackTimer = null;

  function schedule(ms) {
    if (!state.running) return;
    const wait = ms == null ? 600 : ms;
    if (ticker) ticker.postMessage(wait);
    else { clearTimeout(fallbackTimer); fallbackTimer = setTimeout(tick, wait); }
  }

  async function start() {
    if (state.running) { stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setStatus('error', 'Este navegador no permite compartir pantalla. Usa Chrome o Edge en el PC.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        // resolución completa: con texto más grande la lectura es más confiable
        video: { frameRate: { ideal: 4, max: 10 }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      });
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        setStatus('off', 'No se compartió la pantalla. Si la vista no te deja, abre la página de GitHub en Chrome o Edge.');
      } else {
        setStatus('error', 'Aquí no se puede compartir pantalla. Abre la página de GitHub en Chrome o Edge.');
      }
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try { await video.play(); } catch (_) { /* algunos navegadores no necesitan play() */ }
    state.stream = stream;
    state.video = video;
    state.running = true;
    state.prevThumb = state.lastThumb = null;
    state.startedAt = Date.now();
    stream.getVideoTracks()[0].addEventListener('ended', stop);
    if (!state.session) newSession();
    startBtn.textContent = 'Detener';
    startBtn.classList.add('is-stop');
    setStatus('on', 'Mirando la pantalla');
    warmUp();
    schedule(300);
  }

  function stop() {
    state.running = false;
    if (ticker) ticker.postMessage(0);
    clearTimeout(fallbackTimer);
    if (state.stream) state.stream.getTracks().forEach(t => t.stop());
    state.stream = null;
    state.video = null;
    startBtn.textContent = 'Iniciar modo en vivo';
    startBtn.classList.remove('is-stop');
    setStatus('off', 'Detenido');
  }

  // Carga el lector antes del primer roll, para que la primera lectura no tarde de más.
  function warmUp() {
    if (OCR.isReady() || !window.Tesseract) return;
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    OCR.readRegion(c, { x: 0, y: 0, w: 16, h: 16 }).catch(() => {});
  }

  // Máscara del texto de la carta grande (dónde hay letras), para notar cambios de verdad:
  // los destellos y rayos animados del juego cambian colores, pero no dónde está el texto.
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 120; thumbCanvas.height = 80;
  const thumbCtx = thumbCanvas.getContext('2d', { willReadFrequently: true });
  function thumbnail(src, r) {
    thumbCtx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, 120, 80);
    return L.textMask(thumbCtx.getImageData(0, 0, 120, 80).data);
  }
  const STILL = 0.02;   // menos de 2% de píxeles distintos entre dos cuadros: la imagen está quieta
  const CHANGED = 0.04; // más de 4% distinto respecto de la última lectura: cambió la carta

  function regionPixels(src, r) {
    const c = document.createElement('canvas');
    c.width = r.w; c.height = r.h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    return g.getImageData(0, 0, r.w, r.h).data;
  }

  // Copia fija del cuadro actual, para que las tres zonas se lean del mismo momento.
  function grabFrame(video, W, H) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(video, 0, 0, W, H);
    return c;
  }

  async function tick() {
    if (!state.running) return;
    if (state.busy) { schedule(300); return; }
    const v = state.video;
    const W = v.videoWidth, H = v.videoHeight;
    if (!W || !H) { schedule(500); return; }
    const R = L.cardRegions(W, H);
    const thumb = thumbnail(v, R.watch);
    const moving = state.prevThumb && L.maskDiff(thumb, state.prevThumb) > STILL;
    state.prevThumb = thumb;
    if (moving) { schedule(300); return; }                                   // espera a que se quede quieta
    const changed = !state.lastThumb || L.maskDiff(thumb, state.lastThumb) >= CHANGED;
    if (!changed && !state.retryPending) { idleHint(); schedule(); return; } // nada cambió
    if (changed) state.retries = 0;
    state.retryPending = false;
    state.lastThumb = thumb;
    // un reintento por una lectura dudosa se hace en silencio, sin tocar el estado
    await processFrame(grabFrame(v, W, H), W, H, { quiet: !changed });
    schedule();
  }

  function idleHint() {
    if (state.lastCardAt || Date.now() - state.startedAt < 20000) return;
    setStatus('on', 'Mirando la pantalla. Abre el menú de rivens del juego para que lea las cartas.');
  }

  async function processFrame(src, W, H, opts) {
    opts = opts || {};
    state.busy = true;
    try {
      const R = L.cardRegions(W, H);
      // con un aviso o menú encima, la carta grande queda oscura: no se lee
      if (L.brightness(regionPixels(src, R.center)) < L.MIN_BRIGHTNESS) return handle({ kind: 'none' });
      const ctx = { data: DATA, weapons: WEAPONS, names: Names, cls: state.cls || 'rifle' };
      // se borra el marco de la carta (si toca un "-" el lector pierde el signo y el primer dígito)
      const read = async r => {
        let card = L.parseCard(await OCR.readRegion(src, r, { adaptive: true, trimFrame: true }), ctx);
        if (card && !L.plausible(card, DATA)) {
          // lectura dudosa: segunda pasada con otro tamaño de letra, y se queda con la mejor
          const alt = L.parseCard(await OCR.readRegion(src, r, { adaptive: true, trimFrame: true, scale: 2 }), ctx);
          if (alt && L.readingQuality(alt, DATA) > L.readingQuality(card, DATA)) card = alt;
        }
        return card;
      };
      // el aviso "Leyendo" aparece solo si la lectura tarda, para que la página no parpadee
      if (!opts.quiet) readingTimer = setTimeout(() => { if (state.running) setStatus('reading', 'Leyendo la carta…'); }, 700);
      const center = await read(R.center);
      let left = null, right = null;
      if (center) {
        left = await read(R.left);
        if (!left) right = await read(R.right);
      }
      const screen = L.classify({ center, left, right });
      // si quedó algo dudoso, se vuelve a leer en los próximos cuadros (hasta dos veces)
      const doubtful = [screen.current, screen.next].some(c => c && !L.plausible(c, DATA));
      if (doubtful && state.retries < 2) { state.retries++; state.retryPending = true; }
      return handle(screen);
    } catch (err) {
      console.error(err);
      return null;
    } finally {
      clearTimeout(readingTimer);
      state.busy = false;
      if (state.running) {
        const text = state.lastCardAt ? 'Mirando la pantalla. Último cambio a las ' + time(state.lastCardAt) + '.' : 'Mirando la pantalla';
        if (statusText.textContent !== text || statusEl.dataset.state !== 'on') setStatus('on', text);
      }
    }
  }
  let readingTimer = null;

  // ---------- Qué hacer con cada pantalla ----------

  function newSession() {
    state.session = L.createSession({ data: DATA, alertIds: state.alertIds });
    state.shown = null;
    renderHistory();
  }

  function handle(screen) {
    if (!state.session) newSession();
    if (screen.kind !== 'none') {
      const c = screen.current;
      if (!state.cls || c.weapon.toLowerCase() !== state.weapon.toLowerCase()) setWeapon(c.weapon, c.cls);
    }
    const ev = state.session.feed(screen);
    if (ev.type === 'current' || ev.type === 'roll' || ev.type === 'update') state.lastCardAt = Date.now();
    if (ev.type === 'current') showCurrent(ev.card);
    if (ev.type === 'roll') {
      state.shown = ev.entry;
      renderCompare(ev.cmp, ev.alerts);
      renderHistory();
      publish(ev.cmp.next.card, ev.cmp.next.res, 'Modo en vivo (roll nuevo)');
      if (ev.alerts.length) alertUser(ev.alerts);
    }
    if (ev.type === 'update') {
      // una lectura mejor del mismo roll: se corrige lo que se ve, sin contarlo como roll nuevo
      if (!state.shown || state.shown === ev.entry) { state.shown = ev.entry; renderCompare(ev.cmp, ev.alerts); }
      renderHistory();
      publish(ev.cmp.next.card, ev.cmp.next.res, 'Modo en vivo (roll nuevo)');
      if (ev.alerts.length) alertUser(ev.alerts);
    }
    return ev;
  }

  function publish(card, res, source) {
    if (!res) return;
    UI.setLastRiven({ source, title: card.weapon + ' ' + card.name, cls: card.cls, rank: res.rank, disposition: 1.2, res });
  }

  let titleTimer = null;
  const originalTitle = document.title;
  function alertUser(alerts) {
    const text = alerts.map(r => UI.statName(r.stat) + ' en ' + r.grade).join(' y ');
    if (soundBox.checked) UI.chime(UI.SOUNDS.alert, 0.12);
    toast('¡Salió ' + text + '!');
    // por si la pestaña no está a la vista: el título también avisa
    document.title = '★ ' + text + ' — Riven Grader';
    clearTimeout(titleTimer);
    titleTimer = setTimeout(() => { document.title = originalTitle; }, 10000);
  }

  // ---------- Dibujo ----------

  function gradeLetter(r) { return r.outOfRange ? '?' : r.grade; }
  function tierOf(r) { return r.outOfRange ? 'x' : r.tier; }

  function statRow(r, marks) {
    const li = el('li', 'mini-stat tier-' + tierOf(r));
    if (r.isNegative) li.classList.add('is-neg', 'neg-' + (r.negativeImpact || 'normal'));
    if (marks.alert) li.classList.add('is-alert');
    if (marks.same) li.classList.add('is-same');
    if (marks.added) li.classList.add('is-added');
    if (marks.removed) li.classList.add('is-removed');
    li.appendChild(el('span', 'grade', gradeLetter(r)));
    const body = el('div', 'mini-body');
    const head = el('div', 'mini-head');
    const name = el('span', 'mini-name', UI.statName(r.stat));
    if (r.isNegative) name.appendChild(el('span', 'tag tag-neg', r.negativeImpact === 'pesado' ? 'negativo pesado' : r.negativeImpact === 'suave' ? 'negativo suave' : 'negativo'));
    if (marks.same) name.appendChild(el('span', 'tag tag-same', 'igual'));
    if (marks.added) name.appendChild(el('span', 'tag tag-new', 'nuevo'));
    if (marks.removed) name.appendChild(el('span', 'tag tag-gone', 'se va'));
    if (marks.alert) name.appendChild(el('span', 'tag tag-alert', 'marcado'));
    if (marks.fixed != null) {
      const tag = el('span', 'tag tag-fixed', 'corregido');
      tag.title = 'Se leyó ' + marks.fixed + ' y se corrigió: ese valor no es posible en este riven.';
      name.appendChild(tag);
    }
    head.appendChild(name);
    const val = el('span', 'mini-value', displayValue(r.stat, r.value, r.isNegative));
    val.appendChild(el('span', 'mini-dev', signed(r.outOfRange ? r.rawDev : r.deviation)));
    head.appendChild(val);
    body.appendChild(head);
    const bar = el('div', 'mini-bar');
    const dot = el('span');
    dot.style.left = ((r.deviation + 10) / 20 * 100) + '%';
    bar.appendChild(dot);
    body.appendChild(bar);
    li.appendChild(body);
    return li;
  }

  function miniCard(label, side, cmp, roleOf) {
    const { card, res } = side;
    const bad = res.results.some(r => r.outOfRange);
    const art = el('article', 'mini-card');
    const head = el('header', 'mini-top');
    head.appendChild(el('span', 'mini-label', label));
    head.appendChild(el('span', 'mini-format', res.format + ', rango ' + res.rank));
    art.appendChild(head);
    const title = el('div', 'mini-title tier-' + (bad ? 'x' : res.overall.tier));
    title.appendChild(el('span', 'grade', bad ? '?' : res.overall.grade));
    const t = el('div');
    t.appendChild(el('h3', null, card.weapon + ' ' + (card.name || '')));
    t.appendChild(el('p', null, bad ? 'Hay un valor fuera de rango; puede ser un error de lectura.' : 'Puntaje ' + res.score + '/100'));
    title.appendChild(t);
    art.appendChild(title);
    const list = el('ul', 'mini-stats');
    res.results.forEach((r, i) => {
      const line = card.lines[i];
      list.appendChild(statRow(r, Object.assign({ fixed: line && line.fixedFrom }, roleOf(r))));
    });
    art.appendChild(list);
    const foot = el('footer', 'mini-actions');
    foot.appendChild(button('btn-ghost btn-save', 'Guardar', () => saveCard(card, res)));
    foot.appendChild(button('btn-ghost', 'Abrir en Calificar', () => openInGrade(card, res)));
    art.appendChild(foot);
    return art;
  }

  const VERDICTS = {
    next: ['Conviene el roll nuevo', { rolls: 'Es igual o mejor en todos los stats que comparten.', marked: 'Trae más de tus stats marcados y no pierde ninguno.' }],
    current: ['Conviene quedarte con el actual', { rolls: 'Es igual o mejor en todos los stats que comparten.', marked: 'Tiene más de tus stats marcados y no pierde ninguno.' }],
    same: ['Salieron iguales', { rolls: 'Mismos stats y mismos valores.' }],
    mixed: ['Depende de lo que busques', { '': 'Cada uno gana en algo; abajo está el detalle.' }],
  };

  function verdictBox(cmp) {
    const [title, subs] = VERDICTS[cmp.verdict];
    const box = el('div', 'verdict verdict-' + cmp.verdict);
    box.appendChild(el('strong', null, title));
    box.appendChild(el('span', null, subs[cmp.basis] || subs[''] || subs.rolls || ''));
    return box;
  }

  function changesList(cmp) {
    const items = [];
    const v = r => displayValue(r.stat, r.value, r.isNegative);
    const n = r => UI.statName(r.stat);
    cmp.added.forEach(r => items.push(['up', 'Entra ' + n(r) + ': ' + v(r) + ' (' + gradeLetter(r) + ')']));
    cmp.removed.forEach(r => items.push(['down', 'Sale ' + n(r) + ': ' + v(r) + ' (' + gradeLetter(r) + ')']));
    cmp.kept.filter(k => !k.same).forEach(k => {
      const up = k.next.deviation > k.current.deviation;
      items.push([up ? 'up' : 'down', n(k.next) + ': ' + v(k.current) + ' → ' + v(k.next) + ' (' + gradeLetter(k.current) + ' → ' + gradeLetter(k.next) + ')']);
    });
    const same = cmp.kept.filter(k => k.same);
    if (same.length) items.push(['same', 'Sin cambios: ' + same.map(k => n(k.next)).join(', ')]);
    const neg = cmp.neg;
    if (neg.kind === 'better') items.push(['up', 'Negativo más suave: ' + n(neg.next) + ' ' + v(neg.current) + ' → ' + v(neg.next)]);
    if (neg.kind === 'worse') items.push(['down', 'Negativo más fuerte: ' + n(neg.next) + ' ' + v(neg.current) + ' → ' + v(neg.next)]);
    if (neg.kind === 'changed') {
      const a = neg.current ? n(neg.current) + ' ' + v(neg.current) : 'ninguno';
      const b = neg.next ? n(neg.next) + ' ' + v(neg.next) : 'ninguno';
      items.push(['mixed', 'Negativo: ' + a + ' → ' + b]);
    }
    if (cmp.current.res.format !== cmp.next.res.format) items.push(['mixed', 'Formato: ' + cmp.current.res.format + ' → ' + cmp.next.res.format]);
    const box = el('section', 'changes');
    box.appendChild(el('h3', null, 'Qué cambió'));
    const ul = el('ul');
    items.forEach(([kind, text]) => ul.appendChild(el('li', 'change change-' + kind, text)));
    box.appendChild(ul);
    return box;
  }

  function renderCompare(cmp, freshAlerts) {
    mainEl.innerHTML = '';
    const alertIds = new Set(cmp.alerts.map(r => r.stat.id));
    if (freshAlerts && freshAlerts.length) {
      const a = el('div', 'live-alert');
      a.appendChild(el('strong', null, '¡Salió ' + freshAlerts.map(r => UI.statName(r.stat) + ' en ' + r.grade).join(' y ') + '!'));
      mainEl.appendChild(a);
    }
    mainEl.appendChild(verdictBox(cmp));
    const grid = el('div', 'compare');
    const addedIds = new Set(cmp.added.map(r => r.stat.id));
    const removedIds = new Set(cmp.removed.map(r => r.stat.id));
    const sameIds = new Set(cmp.kept.filter(k => k.same).map(k => k.stat.id));
    grid.appendChild(miniCard('Riven actual', cmp.current, cmp, r => ({
      same: !r.isNegative && sameIds.has(r.stat.id),
      removed: !r.isNegative && removedIds.has(r.stat.id),
    })));
    grid.appendChild(miniCard('Roll nuevo', cmp.next, cmp, r => ({
      same: !r.isNegative && sameIds.has(r.stat.id),
      added: !r.isNegative && addedIds.has(r.stat.id),
      alert: !r.isNegative && alertIds.has(r.stat.id),
    })));
    mainEl.appendChild(grid);
    mainEl.appendChild(changesList(cmp));
  }

  function showCurrent(card) {
    const res = L.gradeCard(card, { data: DATA });
    if (!res) return;
    publish(card, res, 'Modo en vivo (riven actual)');
    mainEl.innerHTML = '';
    const box = el('div', 'verdict verdict-wait');
    box.appendChild(el('strong', null, 'Esperando el próximo roll'));
    box.appendChild(el('span', null, 'Cuando varíes el riven, el nuevo aparecerá al lado para compararlo.'));
    mainEl.appendChild(box);
    const grid = el('div', 'compare compare-single');
    grid.appendChild(miniCard('Riven actual', { card, res }, null, () => ({})));
    mainEl.appendChild(grid);
  }

  function renderHistory() {
    const h = state.session ? state.session.history : [];
    histList.innerHTML = '';
    histEmpty.hidden = h.length > 0;
    countEl.textContent = h.length ? String(h.length) : '';
    if (!h.length) return;
    const valid = h.filter(e => !e.cmp.next.res.results.some(r => r.outOfRange));
    const best = valid.reduce((a, e) => (!a || e.cmp.next.res.score > a.cmp.next.res.score ? e : a), null);
    h.forEach((entry, i) => {
      const res = entry.cmp.next.res;
      const li = el('li', 'history-item' + (entry === state.shown ? ' is-shown' : '') + (entry.cmp.alerts.length ? ' is-alert' : ''));
      const b = button('history-btn', '', () => { state.shown = entry; renderCompare(entry.cmp); renderHistory(); });
      b.appendChild(el('span', 'h-num', '#' + (h.length - i)));
      const info = el('span', 'h-info');
      info.appendChild(el('span', 'h-name', entry.card.weapon + ' ' + (entry.card.name || '')));
      const grades = el('span', 'h-grades');
      res.results.filter(r => !r.isNegative).forEach(r => grades.appendChild(el('span', 'h-grade tier-' + tierOf(r), gradeLetter(r))));
      if (entry === best && valid.length > 1) grades.appendChild(el('span', 'tag tag-best', 'mejor de la sesión'));
      info.appendChild(grades);
      b.appendChild(info);
      b.appendChild(el('span', 'h-time', time(entry.time)));
      li.appendChild(b);
      histList.appendChild(li);
    });
  }

  // ---------- Guardar y abrir ----------

  function toRiven(card, res) {
    return {
      name: card.name || '',
      weapon: card.weapon,
      cls: card.cls,
      rank: res.rank,
      disposition: 1.2,
      format: res.format,
      grade: res.overall.grade,
      tier: res.overall.tier,
      score: res.score,
      lines: card.lines.map((l, i) => ({ id: l.id, raw: l.raw, neg: l.neg, grade: res.results[i].grade })),
    };
  }

  function saveCard(card, res) {
    const out = Store.save(toRiven(card, res));
    if (!out) { toast('No se pudo guardar: este navegador no permite guardar datos aquí.'); return; }
    toast(out.updated ? 'Riven actualizado en Mis rivens.' : 'Riven guardado en Mis rivens.');
    document.dispatchEvent(new CustomEvent('rg:saved'));
  }

  function openInGrade(card, res) {
    UI.showTab('grade');
    document.dispatchEvent(new CustomEvent('rg:open-riven', { detail: toRiven(card, res) }));
  }

  // ---------- Probar con capturas ----------

  const testInput = $('#live-test-input');
  $('#live-test-btn').addEventListener('click', () => testInput.click());
  testInput.addEventListener('change', async () => {
    const files = [...testInput.files].filter(f => f.type.startsWith('image/'));
    testInput.value = '';
    if (!files.length || state.busy) return;
    if (!window.Tesseract) { toast('El lector todavía se está cargando. Intenta de nuevo en unos segundos.'); return; }
    let rolls = 0;
    for (let i = 0; i < files.length; i++) {
      setStatus('reading', 'Probando captura ' + (i + 1) + ' de ' + files.length + '…');
      const { img, url } = await OCR.loadImage(files[i]);
      const ev = await processFrame(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
      if (ev && ev.type === 'roll') rolls++;
    }
    setStatus(state.running ? 'on' : 'off', state.running ? 'Mirando la pantalla' : 'Detenido');
    toast('Listo: ' + files.length + ' capturas revisadas, ' + rolls + ' rolls nuevos.');
  });

  // ---------- Inicio ----------

  startBtn.addEventListener('click', start);
  document.addEventListener('rg:lang', () => {
    renderChips();
    if (state.shown) renderCompare(state.shown.cmp);
    else if (state.session && state.session.current) showCurrent(state.session.current);
    renderHistory();
  });

  // para pruebas automáticas
  window.__rivenLive = { processFrame, state };
})();
