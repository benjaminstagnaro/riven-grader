// Interfaz del calificador: formulario, lectura de capturas, notas y rivens guardados.
(function () {
  'use strict';

  const DATA = window.RIVEN_DATA;
  const WEAPONS = window.RIVEN_WEAPONS;
  const G = window.RivenGrader;
  const Names = window.RivenNames;
  const OCR = window.RivenOCR;
  const Store = window.RivenStorage;
  const UI = window.RivenUI;
  const { el, button, toast, signed, displayValue, rangeText, CLASS_NAMES } = UI;
  const MAX_LINES = 4;
  const MIN_LINES = 2;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = sel => document.querySelector(sel);
  const form = $('#riven-form');
  const classSel = $('#weapon-class');
  const weaponInput = $('#weapon');
  const rankSel = $('#rank');
  const linesEl = $('#stat-lines');
  const tpl = $('#line-template');
  const resultsEl = $('#results');
  const chip = $('#format-chip');
  const addBtn = $('#add-line');
  const dispInput = $('#disposition');
  const soundBox = $('#sound');
  const nameEl = $('#riven-name');

  // Nombre clave leído de una captura; se usa mientras coincida con los stats del formulario.
  let detectedName = '';
  let lastGrade = null;

  // ---------- Formulario ----------

  for (let r = 8; r >= 0; r--) {
    const o = document.createElement('option');
    o.value = r;
    o.textContent = r === 8 ? '8 (máximo)' : String(r);
    rankSel.appendChild(o);
  }

  $('#weapon-list').innerHTML = WEAPONS
    .map(([n]) => '<option value="' + n.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"></option>').join('');
  const weaponEntry = name => WEAPONS.find(([n]) => n.toLowerCase() === String(name).trim().toLowerCase()) || null;

  const statsFor = cls => DATA[cls] || [];
  const findStat = (cls, id) => statsFor(cls).find(s => s.id === id);

  function fillStatOptions(select, cls, selectedId) {
    select.innerHTML = '';
    const groups = [
      ['Stats', statsFor(cls).filter(s => !s.splice)],
      ['Solo por empalme', statsFor(cls).filter(s => s.splice)],
    ];
    for (const [label, stats] of groups) {
      const og = document.createElement('optgroup');
      og.label = label;
      for (const s of stats) {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = UI.statName(s);
        og.appendChild(o);
      }
      select.appendChild(og);
    }
    if (selectedId && findStat(cls, selectedId)) select.value = selectedId;
  }

  function setNegative(line, neg) {
    const btn = line.querySelector('.sign-toggle');
    btn.setAttribute('aria-pressed', String(neg));
    btn.textContent = neg ? 'Negativo' : 'Positivo';
    updateChip();
  }

  const isNegative = line => line.querySelector('.sign-toggle').getAttribute('aria-pressed') === 'true';

  // Algunos rasgos solo pueden ser positivos (elementos) o solo negativos.
  function syncLine(line) {
    const stat = findStat(classSel.value, line.querySelector('.stat-select').value);
    const btn = line.querySelector('.sign-toggle');
    if (!stat.neg) setNegative(line, false);
    if (!stat.pos) setNegative(line, true);
    btn.disabled = !(stat.pos && stat.neg);
    btn.title = btn.disabled
      ? (stat.pos ? 'Este stat no puede salir como negativo' : 'Este stat solo sale como negativo')
      : 'Cambia entre positivo y negativo';
    line.querySelector('.unit').textContent = stat.unit === 'x' ? '' : stat.unit;
    line.querySelector('.stat-value').placeholder = stat.unit === 'x' ? 'x1.54' : '0.0';
  }

  function addLine(statId, value, neg) {
    if (linesEl.children.length >= MAX_LINES) return null;
    const line = tpl.content.firstElementChild.cloneNode(true);
    fillStatOptions(line.querySelector('.stat-select'), classSel.value, statId);
    if (value != null) line.querySelector('.stat-value').value = value;
    linesEl.appendChild(line);
    setNegative(line, !!neg);
    syncLine(line);
    refreshLineButtons();
    return line;
  }

  function setLines(lines) {
    linesEl.innerHTML = '';
    for (const l of lines.slice(0, MAX_LINES)) addLine(l.id, l.raw, l.neg);
    while (linesEl.children.length < MIN_LINES) addLine();
  }

  function refreshLineButtons() {
    const n = linesEl.children.length;
    addBtn.disabled = n >= MAX_LINES;
    linesEl.querySelectorAll('.remove-line').forEach(b => {
      b.disabled = n <= MIN_LINES;
      b.style.visibility = n <= MIN_LINES ? 'hidden' : 'visible';
    });
    updateChip();
  }

  function updateChip() {
    const lines = [...linesEl.children];
    const neg = lines.filter(isNegative).length;
    const pos = lines.length - neg;
    const f = G.formatOf(pos, neg);
    chip.textContent = f ? 'Formato ' + f : pos + 'P' + neg + 'N no existe';
    chip.classList.toggle('invalid', !f);
  }

  linesEl.addEventListener('click', e => {
    const line = e.target.closest('.stat-line');
    if (!line) return;
    if (e.target.closest('.sign-toggle')) setNegative(line, !isNegative(line));
    if (e.target.closest('.remove-line') && linesEl.children.length > MIN_LINES) {
      line.remove();
      refreshLineButtons();
    }
  });

  linesEl.addEventListener('change', e => {
    if (e.target.matches('.stat-select')) syncLine(e.target.closest('.stat-line'));
  });

  // Si escriben "-" se asume negativo, salvo en Recoil donde un positivo se ve como "-93.3%".
  linesEl.addEventListener('input', e => {
    if (!e.target.matches('.stat-value')) return;
    const line = e.target.closest('.stat-line');
    const stat = findStat(classSel.value, line.querySelector('.stat-select').value);
    const btn = line.querySelector('.sign-toggle');
    const v = e.target.value.trim();
    if (btn.disabled || !v) return;
    if (v.startsWith('-')) setNegative(line, !stat.inverted);
    else if (v.startsWith('+')) setNegative(line, !!stat.inverted);
  });

  function changeClass(cls) {
    if (!DATA[cls]) return;
    classSel.value = cls;
    for (const line of linesEl.children) {
      const select = line.querySelector('.stat-select');
      fillStatOptions(select, cls, select.value);
      syncLine(line);
    }
  }

  classSel.addEventListener('change', () => changeClass(classSel.value));

  weaponInput.addEventListener('change', () => {
    const hit = weaponEntry(weaponInput.value);
    if (hit) {
      weaponInput.value = hit[0];
      changeClass(hit[1]);
    }
  });

  addBtn.addEventListener('click', () => {
    const line = addLine();
    if (line) line.querySelector('.stat-select').focus();
  });

  // ---------- Calificar ----------

  function parseValue(raw) {
    return parseFloat(String(raw).replace(',', '.').replace(/[x×%ms+\s]/gi, ''));
  }

  function readForm() {
    return [...linesEl.children].map(line => {
      const stat = findStat(classSel.value, line.querySelector('.stat-select').value);
      return { stat, raw: parseValue(line.querySelector('.stat-value').value), isNegative: isNegative(line), el: line };
    });
  }

  function showFormError(msg) {
    let p = form.querySelector('.form-error');
    if (!p) {
      p = document.createElement('p');
      p.className = 'form-error';
      form.querySelector('.card-actions').after(p);
    }
    p.textContent = msg;
  }

  function clearFormError() {
    const p = form.querySelector('.form-error');
    if (p) p.remove();
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    grade(true);
  });

  function problemWith(lines) {
    const missing = lines.find(l => !Number.isFinite(l.raw) || l.raw === 0);
    if (missing) return 'Falta el valor de ' + UI.statName(missing.stat) + '. Escríbelo tal cual sale en el juego.';
    const ids = lines.map(l => l.stat.id);
    if (new Set(ids).size !== ids.length) return 'Hay un stat repetido. Un riven no puede tener el mismo stat dos veces.';
    return '';
  }

  // quiet: vuelve a dibujar sin animaciones ni sonido (por ejemplo al cambiar el idioma de los stats)
  function grade(fromUser, quiet) {
    clearFormError();
    const lines = readForm();
    const problem = problemWith(lines);
    if (problem) {
      showFormError(problem);
      return false;
    }
    const disposition = parseFloat(dispInput.value) || G.DEFAULT_DISPOSITION;
    const res = G.gradeRiven(lines, { rank: Number(rankSel.value), disposition });
    if (res.error) {
      showFormError(res.error + ' Ahora tienes ' + res.positives + ' positivos y ' + res.negatives + ' negativos.');
      return false;
    }
    res.naming = nameFor(res, lines);
    res.results.forEach((r, i) => { r.isNegative = lines[i].isNegative; });
    lastGrade = { res, lines };
    render(res, lines, quiet);
    saveToHash(lines, res.naming.name);
    UI.setLastRiven({
      source: 'Calificar',
      title: res.naming.full || 'Riven sin nombre',
      cls: classSel.value,
      rank: Number(rankSel.value),
      disposition,
      res,
    });
    if (fromUser && window.innerWidth <= 860) resultsEl.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    return true;
  }

  // Nombre clave: el leído de la captura si calza con los stats; si no, el calculado
  // (el positivo con mejor roll da el prefijo, el segundo el núcleo y el peor el sufijo).
  function nameFor(res, lines) {
    const pos = res.results.filter((r, i) => !lines[i].isNegative);
    const stats = pos.map(r => r.stat);
    let name = Names.rivenName(pos.slice().sort((a, b) => b.deviation - a.deviation).map(r => r.stat));
    if (detectedName) {
      const ids = stats.map(s => s.id).sort().join();
      const fits = Names.decompose(detectedName, statsFor(classSel.value)).some(seq => seq.slice().sort().join() === ids);
      if (fits) name = detectedName;
    }
    const others = Names.allNames(stats).filter(n => n.toLowerCase() !== name.toLowerCase());
    const full = [weaponInput.value.trim(), name].filter(Boolean).join(' ');
    nameEl.hidden = !full;
    nameEl.textContent = full;
    return { name, full, others };
  }

  // ---------- Mostrar resultados ----------

  function render(res, lines, quiet) {
    resultsEl.innerHTML = '';
    const godRoll = res.godRoll && !res.results.some(r => r.outOfRange);
    form.classList.toggle('is-godroll', godRoll);

    if (godRoll) {
      const b = el('div', 'godroll-banner', 'God roll');
      b.appendChild(el('span', null, 'todos los positivos en S o S+'));
      resultsEl.appendChild(b);
    }

    const bad = res.results.some(r => r.outOfRange);
    const ov = el('div', 'overall tier-' + (bad ? 'x' : res.overall.tier));
    ov.appendChild(el('div', 'grade overall-grade', bad ? '?' : res.overall.grade));
    const ovText = el('div');
    ovText.appendChild(el('h2', null, res.naming.full || 'Tu riven'));
    const p = el('p');
    if (bad) {
      p.append('Hay stats fuera de rango para un riven ' + res.format + ' de rango ' + rankSel.value + '. Revisa los números, el tipo de riven y el rango.');
    } else {
      p.append('Nota general ' + res.overall.grade + ', puntaje ');
      p.appendChild(el('span', 'score', res.score + '/100'));
      p.append('. Tus positivos quedaron en promedio ' + signed(res.avgDev) + ' respecto a la media del formato ' + res.format + '.');
    }
    ovText.appendChild(p);
    if (res.naming.others.length) {
      ovText.appendChild(el('p', 'other-names', 'Otros nombres posibles: ' + res.naming.others.join(', ')));
    }
    const actions = el('div', 'overall-actions');
    actions.appendChild(button('btn-ghost btn-save', 'Guardar riven', saveCurrent));
    actions.appendChild(button('btn-ghost', 'Copiar enlace', copyLink));
    ovText.appendChild(actions);
    ov.appendChild(ovText);
    resultsEl.appendChild(ov);

    const list = el('ol', 'result-list');
    resultsEl.appendChild(list);

    const step = reducedMotion || quiet ? 0 : 220;
    res.results.forEach((r, i) => {
      const li = buildRow(r, lines[i].isNegative);
      li.style.animationDelay = (i * step) + 'ms';
      if (quiet) li.classList.add('is-static');
      list.appendChild(li);
      if (quiet) celebrate(li, r, true);
      else setTimeout(() => celebrate(li, r), i * step + 200);
    });
  }

  function buildRow(r, neg) {
    // Un valor imposible no recibe nota: casi siempre es un error de tipeo o de lectura.
    const letter = r.outOfRange ? '?' : r.grade;
    const li = el('li', 'result tier-' + (r.outOfRange ? 'x' : r.tier));
    // un negativo alto no es bueno: sin brillo dorado, color según cuánto te afecta
    if (neg) li.classList.add('is-neg', 'neg-' + (r.negativeImpact || 'normal'));
    const gradeEl = el('div', 'grade', letter);
    gradeEl.setAttribute('aria-label', r.outOfRange ? 'Sin nota: fuera de rango' : 'Nota ' + r.grade);
    li.appendChild(gradeEl);

    const body = el('div');
    const head = el('div', 'result-head');
    const name = el('span', 'result-name', UI.statName(r.stat));
    if (neg) name.appendChild(el('span', 'tag tag-neg', 'negativo'));
    if (r.stat.splice) name.appendChild(el('span', 'tag tag-splice', 'empalme'));
    head.appendChild(name);
    const val = el('span');
    val.appendChild(el('span', 'result-value', displayValue(r.stat, r.value, neg)));
    const dev = el('span', 'result-dev', signed(0));
    val.appendChild(dev);
    head.appendChild(val);
    body.appendChild(head);

    const label = el('div', 'result-label');
    if (r.outOfRange) {
      label.appendChild(el('strong', 'warn', 'Fuera de rango. '));
      label.append('Revisa el tipo de riven, el rango o el número.');
    } else if (neg) {
      const txt = {
        suave: ['Negativo suave', ': rodó bajo, te afecta poco.'],
        normal: ['Negativo normal', ': afecta lo de un negativo promedio.'],
        pesado: ['Negativo pesado', ': rodó alto, te afecta más de lo normal.'],
      }[r.negativeImpact];
      label.appendChild(el('strong', null, txt[0]));
      label.append(txt[1]);
    } else {
      label.appendChild(el('strong', null, r.label));
    }
    if (!r.outOfRange && r.uncertainty > 0.75) {
      label.append(' El juego redondea este número, así que la nota puede variar ±' + r.uncertainty.toFixed(1) + '%.');
    }
    body.appendChild(label);

    const range = el('div', 'range');
    const track = el('div', 'range-track');
    const marker = el('span', 'range-marker');
    marker.style.left = '50%';
    track.appendChild(marker);
    range.appendChild(track);
    const labels = el('div', 'range-labels');
    labels.appendChild(el('span', null, 'mín ' + rangeText(r.stat, r.min)));
    labels.appendChild(el('span', null, 'prom ' + rangeText(r.stat, r.avg)));
    labels.appendChild(el('span', null, 'máx ' + rangeText(r.stat, r.max)));
    range.appendChild(labels);
    body.appendChild(range);

    li.appendChild(body);
    li._dev = dev;
    li._marker = marker;
    return li;
  }

  // La parte de la "dopamina": contador, marcador, chispas y sonido.
  function celebrate(li, r, quiet) {
    li._marker.style.left = ((r.deviation + 10) / 20 * 100) + '%';
    if (quiet) { li._dev.textContent = signed(r.outOfRange ? r.rawDev : r.deviation); return; }
    countUp(li._dev, r.outOfRange ? r.rawDev : r.deviation);
    if (r.outOfRange || r.negativeImpact) return; // los negativos no se festejan
    if (r.grade === 'S+') {
      sparks(li.querySelector('.grade'));
      chime([523.25, 659.25, 783.99, 1046.5, 1318.5]);
    } else if (r.grade === 'S') {
      chime([659.25, 987.77]);
    }
  }

  function countUp(node, target) {
    if (reducedMotion) { node.textContent = signed(target); return; }
    const t0 = performance.now();
    const dur = 650;
    const tick = now => {
      const k = Math.min(1, (now - t0) / dur);
      node.textContent = signed(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function sparks(target) {
    if (reducedMotion) return;
    const host = target.closest('.result');
    const hr = host.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    const cx = tr.left - hr.left + tr.width / 2;
    const cy = tr.top - hr.top + tr.height / 2;
    for (let i = 0; i < 18; i++) {
      const s = el('span', 'spark' + (i % 3 === 0 ? ' violet' : ''));
      const a = (Math.PI * 2 * i) / 18 + Math.random() * .3;
      const d = 40 + Math.random() * 45;
      s.style.left = cx + 'px';
      s.style.top = cy + 'px';
      s.style.setProperty('--dx', Math.cos(a) * d + 'px');
      s.style.setProperty('--dy', Math.sin(a) * d + 'px');
      host.appendChild(s);
      setTimeout(() => s.remove(), 1000);
    }
  }

  const chime = notes => { if (soundBox.checked) UI.chime(notes); };

  // ---------- Leer captura ----------

  const scan = $('#scan');
  const scanInput = $('#scan-input');
  const scanStatus = $('#scan-status');
  const scanText = $('#scan-text');
  const scanBar = $('#scan-progress');
  const scanThumb = $('#scan-thumb');
  let scanning = false;

  $('#scan-btn').addEventListener('click', () => scanInput.click());
  scanInput.addEventListener('change', () => {
    readCaptures([...scanInput.files]);
    scanInput.value = '';
  });

  scan.addEventListener('dragover', e => { e.preventDefault(); scan.classList.add('is-drop'); });
  scan.addEventListener('dragleave', () => scan.classList.remove('is-drop'));
  scan.addEventListener('drop', e => {
    e.preventDefault();
    scan.classList.remove('is-drop');
    readCaptures([...(e.dataTransfer.files || [])]);
  });

  document.addEventListener('paste', e => {
    const items = e.clipboardData ? [...e.clipboardData.items] : [];
    const files = items.filter(i => i.type.startsWith('image/')).map(i => i.getAsFile());
    if (files.length) {
      e.preventDefault();
      readCaptures(files);
    }
  });

  const STEPS = {
    'loading tesseract core': 'Cargando el lector (solo la primera vez)…',
    'initializing tesseract': 'Preparando el lector…',
    'loading language traineddata': 'Cargando español e inglés (solo la primera vez)…',
    'initializing api': 'Preparando el lector…',
    'recognizing text': 'Leyendo los stats…',
  };

  function setScan(text, progress) {
    scanStatus.hidden = false;
    scanText.textContent = text;
    if (progress != null) scanBar.style.width = Math.round(progress * 100) + '%';
  }

  // Una captura: se califica y se muestra. Varias: se leen una por una y cada una se guarda en Mis rivens.
  async function readCaptures(files) {
    files = files.filter(f => f && f.type.startsWith('image/'));
    if (!files.length || scanning) return;
    if (!window.Tesseract) {
      setScan('El lector todavía se está cargando. Intenta de nuevo en unos segundos.', 0);
      return;
    }
    scanning = true;
    scan.classList.add('is-busy');
    const batch = files.length > 1;
    let ok = 0;
    const failed = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const prefix = batch ? 'Captura ' + (i + 1) + ' de ' + files.length + ': ' : '';
        const found = await readOne(files[i], prefix, (i + 1) / files.length);
        if (found && applyScan(found, batch ? prefix : '')) {
          if (batch) { saveCurrent(true); ok++; }
        } else if (batch) {
          failed.push(i + 1);
        }
      }
      if (batch) {
        let msg = 'Leí ' + ok + ' de ' + files.length + ' capturas y las guardé en Mis rivens.';
        if (failed.length) msg += ' No pude leer la ' + failed.join(', ') + '; súbela sola o escríbela a mano.';
        setScan(msg, 1);
        toast(ok + ' rivens guardados en Mis rivens.');
      }
    } finally {
      scanning = false;
      scan.classList.remove('is-busy');
    }
  }

  async function readOne(file, prefix, share) {
    if (scanThumb.src) URL.revokeObjectURL(scanThumb.src);
    scanThumb.src = URL.createObjectURL(file);
    setScan(prefix + 'abriendo la imagen…', 0.02);
    try {
      const { text, url } = await OCR.readImage(file, m => {
        if (STEPS[m.status]) setScan(prefix + STEPS[m.status], m.status === 'recognizing text' ? 0.4 + m.progress * 0.6 : m.progress * 0.4);
      });
      URL.revokeObjectURL(url);
      window.__lastOcrText = text; // para depurar desde la consola
      return bestParse(text);
    } catch (err) {
      console.error(err);
      setScan(prefix + 'no se pudo leer la imagen. Prueba con otra captura o escribe los stats a mano.', 0);
      return null;
    }
  }

  // Si no se reconoce el arma, se prueba cada tipo de riven y se queda con el que deja
  // todos los valores dentro de su rango (empezando por el elegido en el formulario).
  function bestParse(text) {
    // la revisión de plausibilidad corrige las confusiones típicas del OCR (un "1" o un signo perdidos)
    const parse = cls => window.RivenLive.repairCard(OCR.parseRivenText(text, { data: DATA, weapons: WEAPONS, names: Names, cls }), DATA);
    const first = parse(classSel.value);
    if (first.weapon) return first;
    const order = [classSel.value].concat(Object.keys(DATA).filter(c => c !== classSel.value));
    for (const cls of order) {
      const found = cls === classSel.value ? first : parse(cls);
      if (found.lines.length < MIN_LINES) continue;
      const lines = found.lines.map(l => ({ stat: findStat(cls, l.id), raw: l.raw, isNegative: l.neg }));
      if (G.inferRank(lines, {}) != null) return Object.assign(found, { guessedClass: cls !== classSel.value });
    }
    return first;
  }

  function applyScan(found, prefix) {
    if (found.lines.length < MIN_LINES) {
      setScan((prefix || '') + 'no logré leer los stats. Prueba recortando la captura a la carta del riven, o escríbelos a mano.', 0);
      return false;
    }
    weaponInput.value = found.weapon || '';
    changeClass(found.cls);
    detectedName = found.name;
    setLines(found.lines);

    const disposition = parseFloat(dispInput.value) || G.DEFAULT_DISPOSITION;
    const rank = G.inferRank(readForm(), { disposition });
    if (rank != null) rankSel.value = String(rank);

    const parts = [];
    if (found.weapon) parts.push('Leí ' + [found.weapon, found.name].filter(Boolean).join(' '));
    else if (found.guessedClass) parts.push('No reconocí el arma; por los valores parece riven de ' + classSel.options[classSel.selectedIndex].text.toLowerCase());
    else parts.push('No reconocí el arma (revisa el tipo de riven)');
    parts.push(found.lines.length + ' stats');
    parts.push(rank != null ? 'rango ' + rank + ' (deducido de los valores)' : 'no pude deducir el rango');
    let msg = parts.join(', ') + '.';
    // valores que el lector vio mal y se corrigieron porque así no eran posibles
    const fixed = found.lines.filter(l => l.fixedFrom != null);
    if (fixed.length) {
      const what = fixed.map(l => UI.statName(findStat(found.cls, l.id)) + ' (se leyó ' + l.fixedFrom + ')').join(', ');
      msg += ' Corregí ' + (fixed.length === 1 ? 'un valor mal leído: ' : fixed.length + ' valores mal leídos: ') + what + '. Revisa que coincida con tu captura.';
    }
    if (found.unmatched.length) msg += ' Algunas líneas no las entendí; revisa que estén todos los stats.';
    setScan(msg, 1);
    return grade(!prefix);
  }

  // ---------- Guardar rivens ----------

  function currentRiven() {
    if (!lastGrade) return null;
    const { res, lines } = lastGrade;
    return {
      name: res.naming.name,
      weapon: weaponInput.value.trim(),
      cls: classSel.value,
      rank: Number(rankSel.value),
      disposition: parseFloat(dispInput.value) || G.DEFAULT_DISPOSITION,
      format: res.format,
      grade: res.overall.grade,
      tier: res.overall.tier,
      score: res.score,
      lines: lines.map((l, i) => ({ id: l.stat.id, raw: l.raw, neg: l.isNegative, grade: res.results[i].grade })),
    };
  }

  function saveCurrent(silent) {
    silent = silent === true;
    const r = currentRiven();
    if (!r) return false;
    const out = Store.save(r);
    if (!out) {
      toast('No se pudo guardar: este navegador no permite guardar datos aquí.');
      return false;
    }
    if (!silent) toast(out.updated ? 'Riven actualizado en Mis rivens.' : 'Riven guardado en Mis rivens.');
    const btn = resultsEl.querySelector('.btn-save');
    if (btn) {
      btn.textContent = out.updated ? 'Actualizado' : 'Guardado';
      btn.classList.add('is-done');
    }
    renderSaved(out.entry.id);
    return true;
  }

  function renderSaved(highlightId) {
    const list = $('#saved-list');
    const rivens = Store.list();
    $('#saved-empty').hidden = rivens.length > 0;
    $('#saved-count').textContent = rivens.length ? String(rivens.length) : '';
    list.innerHTML = '';
    for (const r of rivens) {
      const li = el('li', 'saved-item tier-' + (r.tier || 'b') + (r.id === highlightId ? ' is-new' : ''));
      li.appendChild(el('span', 'grade saved-grade', r.grade));
      const info = el('div', 'saved-info');
      info.appendChild(el('span', 'saved-name', [r.weapon, r.name].filter(Boolean).join(' ') || 'Riven sin nombre'));
      info.appendChild(el('span', 'saved-meta', (CLASS_NAMES[r.cls] || r.cls) + ', ' + r.format + ', rango ' + r.rank + ', ' + r.score + '/100'));
      const stats = r.lines.map(l => {
        const s = findStat(r.cls, l.id);
        return (l.neg ? '−' : '+') + (s ? UI.statName(s) : l.id);
      }).join('   ');
      info.appendChild(el('span', 'saved-stats', stats));
      li.appendChild(info);
      const actions = el('div', 'saved-actions');
      actions.appendChild(button('btn-ghost', 'Abrir', () => openSaved(r)));
      const del = button('btn-ghost btn-del', 'Borrar', () => {
        if (del.dataset.confirm) {
          Store.remove(r.id);
          renderSaved();
          toast('Riven borrado.');
        } else {
          del.dataset.confirm = '1';
          del.textContent = 'Confirmar borrado';
          setTimeout(() => { if (del.isConnected) { delete del.dataset.confirm; del.textContent = 'Borrar'; } }, 3000);
        }
      });
      actions.appendChild(del);
      li.appendChild(actions);
      list.appendChild(li);
    }
  }

  // ---------- Respaldo ----------

  const backup = $('#backup');
  const backupText = $('#backup-text');
  backup.addEventListener('toggle', () => { if (backup.open) backupText.value = Store.exportText(); });
  $('#backup-copy').addEventListener('click', () => {
    backupText.value = Store.exportText();
    const fallback = () => { backupText.select(); toast('Selecciona el texto y cópialo con Ctrl+C.'); };
    if (navigator.clipboard) navigator.clipboard.writeText(backupText.value).then(() => toast('Respaldo copiado.'), fallback);
    else fallback();
  });
  $('#backup-import').addEventListener('click', () => {
    const out = Store.importText(backupText.value);
    if (out.error) { toast(out.error); return; }
    renderSaved();
    toast(out.added ? out.added + ' rivens importados.' : 'No había rivens nuevos en el respaldo.');
    backupText.value = Store.exportText();
  });

  function openSaved(r) {
    weaponInput.value = r.weapon || '';
    changeClass(r.cls);
    rankSel.value = String(r.rank);
    dispInput.value = String(r.disposition || 1.2);
    detectedName = r.name || '';
    setLines(r.lines);
    grade(false);
    form.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  }

  // ---------- Compartir por enlace ----------

  function saveToHash(lines, name) {
    const parts = lines.map(l => l.stat.id + ':' + (l.isNegative ? 'n' : 'p') + ':' + l.raw);
    const params = new URLSearchParams({ c: classSel.value, r: rankSel.value, s: parts.join(',') });
    if (weaponInput.value.trim()) params.set('w', weaponInput.value.trim());
    if (name) params.set('n', name);
    if (dispInput.value !== '1.2') params.set('d', dispInput.value);
    try { history.replaceState(null, '', '#' + params.toString()); } catch (_) { /* vista previa sin URL propia */ }
  }

  function loadFromHash() {
    const h = location.hash.slice(1);
    if (!h) return false;
    try {
      const p = new URLSearchParams(h);
      const cls = p.get('c');
      if (!DATA[cls]) return false;
      const lines = (p.get('s') || '').split(',').filter(Boolean).slice(0, MAX_LINES).map(part => {
        const [id, sign, val] = part.split(':');
        return { id, raw: val, neg: sign === 'n' };
      });
      if (lines.length < MIN_LINES || lines.some(l => !findStat(cls, l.id))) return false;
      weaponInput.value = p.get('w') || '';
      changeClass(cls);
      if (p.get('r')) rankSel.value = p.get('r');
      if (p.get('d')) dispInput.value = p.get('d');
      detectedName = p.get('n') || '';
      setLines(lines);
      return true;
    } catch (_) {
      return false;
    }
  }

  function copyLink() {
    const done = () => toast('Enlace copiado. Pégalo en Discord o donde quieras.');
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, () => toast('No se pudo copiar. Copia la dirección desde la barra del navegador.'));
    else toast('Copia la dirección desde la barra del navegador.');
  }

  // ---------- Ejemplo y tabla de escala ----------

  function loadExample() {
    weaponInput.value = 'Torid';
    changeClass('rifle');
    rankSel.value = '8';
    detectedName = '';
    setLines([
      { id: 'WeaponCritChanceMod', raw: '185.2' },
      { id: 'WeaponCritDamageMod', raw: '147.0' },
      { id: 'WeaponFireIterationsMod', raw: '108.0' },
      { id: 'WeaponZoomFovMod', raw: '49.5', neg: true },
    ]);
    grade(true);
  }

  function buildScale() {
    const body = $('#scale-body');
    const f1 = n => (n > 0 ? '+' : '') + n.toFixed(1) + '%';
    G.GRADES.forEach((g, i) => {
      const tr = el('tr', 'tier-' + g.tier);
      const upper = i === 0 ? 10 : G.GRADES[i - 1].min;
      const lower = g.min === -Infinity ? -10 : g.min;
      const td = el('td', 'grade', g.grade);
      td.style.fontSize = '1.1rem';
      td.style.textAlign = 'left';
      tr.appendChild(td);
      tr.appendChild(el('td', null, f1(lower) + ' a ' + f1(upper)));
      body.appendChild(tr);
    });
  }

  $('#load-example').addEventListener('click', loadExample);

  // Al cambiar el idioma de los stats se vuelven a dibujar las listas y el resultado.
  document.addEventListener('rg:lang', () => {
    for (const line of linesEl.children) {
      const select = line.querySelector('.stat-select');
      fillStatOptions(select, classSel.value, select.value);
    }
    renderSaved();
    if (lastGrade) grade(false, true);
  });

  // Otras pestañas pueden pedir abrir un riven aquí (por ejemplo desde el modo en vivo).
  document.addEventListener('rg:open-riven', e => openSaved(e.detail));
  document.addEventListener('rg:saved', () => renderSaved());

  // ---------- Inicio ----------
  UI.initTabs();
  buildScale();
  renderSaved();
  if (loadFromHash()) {
    grade(false);
  } else {
    setLines([
      { id: 'WeaponCritChanceMod' },
      { id: 'WeaponCritDamageMod' },
      { id: 'WeaponDamageAmountMod' },
      { id: 'WeaponZoomFovMod', neg: true },
    ]);
  }
})();
