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

  function remove(id) {
    return write(list().filter(r => r.id !== id));
  }

  const api = { list, save, remove, KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RivenStorage = api;
})(typeof self !== 'undefined' ? self : this);
