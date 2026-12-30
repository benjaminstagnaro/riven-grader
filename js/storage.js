// Rivens guardados en el navegador (localStorage). Formato pensado para usarlo luego en builds.
(function (root) {
  'use strict';

  const KEY = 'riven-grader:rivens:v1';

  function list() {
    try {
      const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function write(arr) {
    try {
      localStorage.setItem(KEY, JSON.stringify(arr));
      return true;
    } catch (_) {
      return false;
    }
  }

  // Si ya existe un riven con el mismo arma, nombre y stats, lo reemplaza en vez de duplicarlo.
  function save(riven) {
    const arr = list();
    const sig = r => [r.weapon, r.name, r.cls, r.lines.map(l => l.id + l.raw + l.neg).join()].join('|');
    const i = arr.findIndex(r => sig(r) === sig(riven));
    const entry = Object.assign({}, riven, {
      id: i >= 0 ? arr[i].id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      savedAt: new Date().toISOString(),
    });
    if (i >= 0) arr[i] = entry; else arr.unshift(entry);
    return write(arr) ? { entry, updated: i >= 0 } : null;
  }

  // Respaldo: texto JSON para copiar a otro navegador o guardar aparte.
  function exportText() {
    return JSON.stringify({ app: 'riven-grader', version: 1, rivens: list() }, null, 1);
  }

  const valid = r => r && typeof r === 'object' && typeof r.cls === 'string' && Array.isArray(r.lines) &&
    r.lines.length >= 2 && r.lines.length <= 4 && r.lines.every(l => l && typeof l.id === 'string' && Number.isFinite(Number(l.raw)));

  // Junta los rivens del respaldo con los guardados (no duplica los que ya están).
  function importText(text) {
    let data;
    try { data = JSON.parse(text); } catch (_) { return { error: 'El texto no es un respaldo válido.' }; }
    const incoming = Array.isArray(data) ? data : data && data.rivens;
    if (!Array.isArray(incoming)) return { error: 'El texto no es un respaldo válido.' };
    const arr = list();
    const ids = new Set(arr.map(r => r.id));
    let added = 0, skipped = 0;
    for (const r of incoming) {
      if (!valid(r) || (r.id && ids.has(r.id))) { skipped++; continue; }
      const entry = Object.assign({}, r, { id: r.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
      arr.push(entry);
      ids.add(entry.id);
      added++;
    }
    if (!write(arr)) return { error: 'Este navegador no permite guardar datos aquí.' };
    return { added, skipped };
  }

  function remove(id) {
    return write(list().filter(r => r.id !== id));
  }

  const api = { list, save, remove, exportText, importText, KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RivenStorage = api;
})(typeof self !== 'undefined' ? self : this);
