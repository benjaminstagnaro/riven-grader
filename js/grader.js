// Lógica pura del calificador: sin DOM, para poder probarla con Node.
// Fórmula (wiki de Warframe): valor = base × disposición × multiplicador_formato × (rango+1)/9 × calidad
// La calidad del roll va de 0.9 a 1.1, así que cada stat cae entre -10% y +10% de su promedio.
(function (root) {
  'use strict';

  // Multiplicador según cuántos positivos/negativos tiene el riven.
  const FORMATS = {
    '2P0N': { pos: 0.99, neg: 0 },
    '2P1N': { pos: 1.2375, neg: 0.495 },
    '3P0N': { pos: 0.75, neg: 0 },
    '3P1N': { pos: 0.9375, neg: 0.75 },
  };

  // Escala de notas por desviación (%) respecto al promedio del formato.
  // Escala propia. El bot "Cat" usa tramos de 2% (S desde +9.5%, A+ desde +7.5%...); ver CAT_EQUIV.
  const GRADES = [
    { min: 9.5, grade: 'S+', tier: 'splus', label: '¡Stat perfecto!' },
    { min: 7, grade: 'S', tier: 's', label: '¡Stat casi perfecto!' },
    { min: 4, grade: 'A', tier: 'a', label: 'Muy buen stat' },
    { min: 1.5, grade: 'B+', tier: 'b', label: 'Sobre el promedio' },
    { min: -1.5, grade: 'B', tier: 'b', label: 'En el promedio' },
    { min: -4, grade: 'B-', tier: 'b', label: 'Bajo el promedio' },
    { min: -9.5, grade: 'C', tier: 'c', label: 'Stat bajo' },
    { min: -Infinity, grade: 'F', tier: 'f', label: 'Stat en el mínimo' },
  ];

  // Nota equivalente en el bot Cat para cada nota de esta escala (se muestra en la tabla de la página).
  const CAT_EQUIV = { 'S+': 'S', 'S': 'A+ o A', 'A': 'A o A−', 'B+': 'B+ o A−', 'B': 'B', 'B-': 'B− o C+', 'C': 'C+, C o C−', 'F': 'F' };

  const DEFAULT_DISPOSITION = 1.2;

  function formatOf(positives, negatives) {
    const key = positives + 'P' + negatives + 'N';
    return FORMATS[key] ? key : null;
  }

  function gradeFor(deviation) {
    for (const g of GRADES) if (deviation >= g.min) return g;
    return GRADES[GRADES.length - 1];
  }

  // Convierte lo que escribe el usuario al número interno del rasgo.
  // Facción: el juego muestra x1.54 (positivo) o x0.57 (negativo); internamente es 54 o 43.
  function normalizeValue(stat, raw, isNegative) {
    let v = Math.abs(Number(raw));
    if (!Number.isFinite(v)) return NaN;
    if (stat.unit === 'x' && v > 0 && v < 2.5) {
      v = isNegative ? (1 - v) * 100 : (v - 1) * 100;
      v = Math.abs(v);
    }
    return v;
  }

  // Precisión con la que el juego muestra el número (para tolerar redondeo).
  function displayStep(stat) {
    return stat.unit === 'x' ? 1 : 0.1;
  }

  /**
   * Califica un stat.
   * @param {object} stat  entrada de RIVEN_DATA
   * @param {number} value valor ya normalizado (positivo)
   * @param {object} opts  { format, isNegative, rank, disposition }
   */
  function gradeStat(stat, value, opts) {
    const fmt = FORMATS[opts.format];
    const rank = opts.rank == null ? 8 : opts.rank;
    const disp = opts.disposition || DEFAULT_DISPOSITION;
    const mult = opts.isNegative ? fmt.neg : fmt.pos;
    const avg = stat.base * disp * mult * (rank + 1) / 9;
    const min = avg * 0.9;
    const max = avg * 1.1;
    const rawDev = (value / avg - 1) * 100;
    const tol = (displayStep(stat) * 0.51 / avg) * 100 + 0.05;
    const outOfRange = rawDev > 10 + tol || rawDev < -10 - tol;
    const deviation = Math.max(-10, Math.min(10, rawDev));
    const g = gradeFor(deviation);
    return {
      stat, value, avg, min, max,
      deviation, rawDev, outOfRange,
      // Margen de error por el redondeo con que el juego muestra el número (ej. 3.3 m).
      uncertainty: (displayStep(stat) / 2 / avg) * 100,
      grade: g.grade, tier: g.tier, label: g.label,
      // Para un negativo, rodar bajo es lo que te conviene.
      negativeImpact: opts.isNegative
        ? (deviation <= -4 ? 'suave' : deviation >= 4 ? 'pesado' : 'normal')
        : null,
    };
  }

  /**
   * Califica un riven completo.
   * @param {Array<{stat, raw, isNegative}>} lines
   */
  function gradeRiven(lines, opts) {
    const positives = lines.filter(l => !l.isNegative).length;
    const negatives = lines.filter(l => l.isNegative).length;
    const format = formatOf(positives, negatives);
    if (!format) {
      return { error: 'Un riven tiene 2 o 3 positivos y como máximo 1 negativo.', positives, negatives };
    }
    const results = lines.map(l => gradeStat(l.stat, normalizeValue(l.stat, l.raw, l.isNegative), {
      format, isNegative: l.isNegative, rank: opts && opts.rank, disposition: opts && opts.disposition,
    }));
    const pos = results.filter((r, i) => !lines[i].isNegative);
    const avgDev = pos.reduce((s, r) => s + r.deviation, 0) / pos.length;
    const overall = gradeFor(avgDev);
    const score = Math.round(((avgDev + 10) / 20) * 100);
    const godRoll = pos.every(r => r.grade === 'S' || r.grade === 'S+');
    return { format, results, avgDev, overall, score, godRoll };
  }

  /**
   * Deduce el rango del riven a partir de los valores (útil al leer una captura).
   * Entre los rangos donde todos los stats quedan dentro de su rango, elige el que deja
   * la desviación promedio más cerca de 0; si empatan, el más alto. null si ninguno calza.
   */
  function inferRank(lines, opts) {
    let best = null;
    for (let r = 8; r >= 0; r--) {
      const res = gradeRiven(lines, Object.assign({}, opts, { rank: r }));
      if (res.error) return null;
      if (res.results.some(x => x.outOfRange || !Number.isFinite(x.value))) continue;
      const mean = Math.abs(res.results.reduce((s, x) => s + x.rawDev, 0) / res.results.length);
      if (!best || mean < best.mean - 0.01) best = { rank: r, mean };
    }
    return best ? best.rank : null;
  }

  const api = { FORMATS, GRADES, CAT_EQUIV, DEFAULT_DISPOSITION, formatOf, gradeFor, normalizeValue, gradeStat, gradeRiven, inferRank };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RivenGrader = api;
})(typeof self !== 'undefined' ? self : this);
