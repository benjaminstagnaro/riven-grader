// Pestaña "Empalmes": qué empalmes puede hacer el riven calificado (y cómo quedaría el stat)
// y la tabla completa de combinaciones del juego.
(function () {
  'use strict';

  const DATA = window.RIVEN_DATA;
  const S = window.RivenSplice;
  const UI = window.RivenUI;
  const { el, displayValue } = UI;
  const $ = sel => document.querySelector(sel);

  const sourceEl = $('#splice-source');
  const optionsEl = $('#splice-options');
  const tableEl = $('#splice-table');

  let riven = null;

  const label = s => UI.statName(s);
  const value = r => displayValue(r.stat, r.value, false);

  function renderMine() {
    sourceEl.innerHTML = '';
    optionsEl.innerHTML = '';
    if (!riven) {
      sourceEl.appendChild(el('p', 'hint', 'Califica un riven en «Calificar» o usa el modo en vivo, y aquí verás qué empalmes puede hacer y cómo quedaría el stat empalmado.'));
      return;
    }
    const head = el('div', 'splice-riven');
    head.appendChild(el('h3', null, riven.title));
    head.appendChild(el('p', 'hint', 'De ' + riven.source + ', ' + riven.res.format + ', rango ' + riven.rank + '.'));
    const stats = el('ul', 'splice-stats');
    riven.res.results.forEach(r => {
      const li = el('li', 'tier-' + (r.outOfRange ? 'x' : r.tier));
      li.appendChild(el('span', 'grade', r.outOfRange ? '?' : r.grade));
      const txt = el('span', null, label(r.stat) + ' ' + displayValue(r.stat, r.value, r.isNegative));
      if (r.isNegative) txt.appendChild(el('span', 'tag tag-neg', 'negativo'));
      li.appendChild(txt);
      stats.appendChild(li);
    });
    head.appendChild(stats);
    sourceEl.appendChild(head);

    const options = S.spliceOptions(riven.res, { stats: DATA[riven.cls], rank: riven.rank, disposition: riven.disposition });
    if (!options.length) {
      optionsEl.appendChild(el('p', 'hint', 'Este riven no tiene dos stats positivos que se puedan empalmar entre sí. Revisa la tabla para ver qué pares sirven.'));
      return;
    }
    options.sort((a, b) => b.deviation - a.deviation);
    options.forEach(o => {
      const box = el('article', 'splice-option tier-' + o.tier);
      box.appendChild(el('span', 'grade', o.grade));
      const body = el('div');
      body.appendChild(el('strong', null, label(o.result) + ' ≈ ' + displayValue(o.result, o.value, false)));
      const [a, b] = o.from;
      body.appendChild(el('span', 'splice-from', label(a.stat) + ' ' + value(a) + ' (' + a.grade + ') + ' + label(b.stat) + ' ' + value(b) + ' (' + b.grade + ')'));
      const best = a.deviation >= b.deviation ? a : b;
      body.appendChild(el('span', 'hint', 'Se van ' + label(a.stat) + ' y ' + label(b.stat) + '; entra ' + label(o.result) + ' con el roll de ' + label(best.stat) + ' y un stat nuevo al azar.'));
      box.appendChild(body);
      optionsEl.appendChild(box);
    });
  }

  // Para la tabla general, cada par se muestra con los nombres del tipo de arma donde existe.
  function resolvePair(combo, pair) {
    for (const cls of ['rifle', 'melee']) {
      const stats = DATA[cls];
      const result = S.resolve(combo.result, stats);
      const a = S.resolve(pair[0], stats), b = S.resolve(pair[1], stats);
      if (result && a && b) return { cls, result, a, b };
    }
    return null;
  }

  function nameCell(stat) {
    const td = el('td');
    td.appendChild(el('span', 'n-main', label(stat)));
    td.appendChild(el('span', 'n-alt', UI.otherName(stat)));
    return td;
  }

  function renderTable() {
    tableEl.innerHTML = '';
    // por par: atenuado si alguno de sus stats no existe para el arma del riven; resaltado si el riven tiene los dos
    const clsStats = riven ? DATA[riven.cls] : null;
    const possible = riven
      ? new Set(S.spliceOptions(riven.res, { stats: clsStats, rank: riven.rank }).map(o => o.result.id + '|' + o.from.map(r => r.stat.id).sort().join()))
      : new Set();
    const groups = [];
    S.COMBOS.forEach(c => {
      let g = groups.find(x => x.name === c.group);
      if (!g) { g = { name: c.group, rows: [] }; groups.push(g); }
      g.rows.push(c);
    });
    for (const g of groups) {
      const section = el('section', 'combo-group');
      section.appendChild(el('h3', null, g.name));
      const table = el('table', 'combo-table');
      // anchos fijos para que las columnas calcen entre todos los grupos
      const cols = el('colgroup');
      ['col-result', 'col-a', 'col-plus', 'col-b'].forEach(c => cols.appendChild(el('col', c)));
      table.appendChild(cols);
      const head = el('thead');
      const hr = el('tr');
      ['Resultado', 'Stat 1', '', 'Stat 2'].forEach(t => hr.appendChild(el('th', null, t)));
      head.appendChild(hr);
      table.appendChild(head);
      const body = el('tbody');
      for (const c of g.rows) {
        c.from.forEach((pair, i) => {
          const r = resolvePair(c, pair);
          if (!r) return;
          const tr = el('tr');
          if (clsStats) {
            const res = S.resolve(c.result, clsStats), a = S.resolve(pair[0], clsStats), b = S.resolve(pair[1], clsStats);
            if (!res || !a || !b) tr.classList.add('is-na');
            else if (possible.has(res.id + '|' + [a.id, b.id].sort().join())) tr.classList.add('is-possible');
          }
          if (i === 0) {
            const td = nameCell(r.result);
            td.className = 'combo-result';
            if (c.from.length > 1) td.rowSpan = c.from.length;
            tr.appendChild(td);
          }
          tr.appendChild(nameCell(r.a));
          tr.appendChild(el('td', 'combo-plus', '+'));
          tr.appendChild(nameCell(r.b));
          body.appendChild(tr);
        });
      }
      table.appendChild(body);
      section.appendChild(table);
      tableEl.appendChild(section);
    }
    if (riven) {
      const note = el('p', 'hint combo-note', 'Resaltado: lo que puede hacer tu riven. Atenuado: no existe para ' + UI.CLASS_NAMES[riven.cls] + '.');
      tableEl.prepend(note);
    }
  }

  function render() {
    renderMine();
    renderTable();
  }

  document.addEventListener('rg:riven', e => { riven = e.detail; render(); });
  document.addEventListener('rg:lang', render);
  render();
})();
