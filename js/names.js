// Nombre clave de un riven (ej. "Sati-critaata").
// Regla de la wiki: el prefijo y el núcleo salen de los rasgos con el modificador aleatorio más alto
// y el segundo más alto; el sufijo, del rasgo con el modificador más bajo. Los negativos no cuentan.
//   2 positivos: Núcleo + sufijo          -> "Critatis"
//   3 positivos: Prefijo-Núcleo + sufijo  -> "Sati-critaata"
(function (root) {
  'use strict';

  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // stats: rasgos positivos ordenados del modificador más alto al más bajo
  function rivenName(stats) {
    if (stats.length === 2) return cap(stats[0].pre + stats[1].suf);
    if (stats.length === 3) return cap(stats[0].pre) + '-' + stats[1].pre + stats[2].suf;
    return '';
  }

  function permutations(arr) {
    if (arr.length <= 1) return [arr];
    const out = [];
    arr.forEach((x, i) => {
      for (const p of permutations(arr.slice(0, i).concat(arr.slice(i + 1)))) out.push([x].concat(p));
    });
    return out;
  }

  // Todos los nombres que puede tener un riven con estos positivos (warframe.market deja elegir).
  function allNames(stats) {
    return [...new Set(permutations(stats).map(rivenName))];
  }

  /**
   * Descompone un nombre en los rasgos que lo forman.
   * Devuelve una lista de posibilidades (algunas sílabas se repiten entre rasgos), cada una
   * una lista de ids ordenada como en el nombre. Lista vacía si el nombre no es válido.
   */
  function decompose(name, stats) {
    const n = String(name || '').toLowerCase().trim();
    if (!/^[a-z]+(-[a-z]+)?$/.test(n)) return [];
    const withPre = stats.filter(s => s.pre);
    const results = [];
    const coreSuffix = (part, used) => {
      const out = [];
      for (const a of withPre) {
        if (used.includes(a.id) || !part.startsWith(a.pre)) continue;
        const rest = part.slice(a.pre.length);
        for (const b of withPre) {
          if (b.id === a.id || used.includes(b.id) || b.suf !== rest) continue;
          out.push([a.id, b.id]);
        }
      }
      return out;
    };
    if (n.includes('-')) {
      const [first, second] = n.split('-');
      for (const p of withPre.filter(s => s.pre === first)) {
        for (const cs of coreSuffix(second, [p.id])) results.push([p.id].concat(cs));
      }
    } else {
      for (const cs of coreSuffix(n, [])) results.push(cs);
    }
    return results;
  }

  const api = { rivenName, allNames, decompose };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RivenNames = api;
})(typeof self !== 'undefined' ? self : this);
