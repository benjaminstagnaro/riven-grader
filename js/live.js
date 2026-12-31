// Modo en vivo: lógica sin DOM. Ubica las cartas en la pantalla del juego, decide qué pantalla
// se está viendo, compara el riven actual con el roll nuevo y decide cuándo avisar.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const G = isNode ? require('./grader.js') : root.RivenGrader;
  const OCR = isNode ? require('./ocr.js') : root.RivenOCR;

  // ---------- Zonas de la pantalla ----------

  // El menú de rivens de Warframe queda centrado y escala con el alto de la pantalla,
  // así que las zonas se miden desde el centro en proporción al alto (tomadas a 2560x1440).
  //   center: la carta grande (la seleccionada)
  //   left / right: la carta chica y atenuada de la pantalla de elección
  function cardRegions(W, H) {
    const cx = W / 2;
    const r = (x0, y0, x1, y1) => {
      const x = Math.max(0, Math.round(cx + x0 * H));
      const y = Math.max(0, Math.round(y0 * H));
      return { x, y, w: Math.min(W - x, Math.round((x1 - x0) * H)), h: Math.min(H - y, Math.round((y1 - y0) * H)) };
    };
    return {
      center: r(-0.165, 0.53, 0.165, 0.80),
      left: r(-0.475, 0.55, -0.20, 0.78),
      right: r(0.20, 0.55, 0.475, 0.78),
      // parte opaca del texto de la carta grande: sirve para notar cambios sin que
      // las animaciones del fondo cuenten como cambio
      watch: r(-0.12, 0.60, 0.12, 0.78),
    };
  }

  // Con un aviso encima ("¿Variar el agrietado?", "Elige un rasgo para bloquear") la carta grande
  // queda oscura: su brillo máximo baja de ~250 a menos de 200.
  const MIN_BRIGHTNESS = 225;

  // Percentil 98 del canal más alto, a partir de los píxeles RGBA de una zona.
  function brightness(rgba, stride) {
    stride = stride || 3;
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4 * stride) {
      hist[Math.max(rgba[i], rgba[i + 1], rgba[i + 2])]++;
      n++;
    }
    let acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v];
      if (acc >= n * 0.02) return v;
    }
    return 0;
  }

  // Diferencia promedio (0 a 255) entre dos miniaturas en escala de grises del mismo tamaño.
  function frameDiff(a, b) {
    if (!a || !b || a.length !== b.length) return 255;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  }

  // ---------- Cartas ----------

  // Interpreta el texto de una zona. Devuelve la carta, o null si ahí no hay un riven
  // (hace falta reconocer el arma y al menos 2 stats con un formato válido).
  function parseCard(text, ctx) {
    const found = OCR.parseRivenText(text, ctx);
    if (!found.weapon || found.lines.length < 2) return null;
    const neg = found.lines.filter(l => l.neg).length;
    if (!G.formatOf(found.lines.length - neg, neg)) return null;
    return found;
  }

  // Dos lecturas de la misma carta pueden variar un poco (el OCR no es perfecto): se comparan
  // por arma y stats, con un margen pequeño en los valores.
  function sameCard(a, b) {
    if (!a || !b) return false;
    if (a.weapon.toLowerCase() !== b.weapon.toLowerCase() || a.lines.length !== b.lines.length) return false;
    return a.lines.every(l => b.lines.some(m => m.id === l.id && m.neg === l.neg && Math.abs(m.raw - l.raw) < 0.15));
  }

  // Con las cartas encontradas en cada zona decide qué pantalla es:
  //   choice  elección entre el riven actual y el roll nuevo. En el juego el actual va
  //           siempre a la izquierda del nuevo; la carta grande es la que está seleccionada.
  //   single  un solo riven (antes de variar)
  //   none    cualquier otra pantalla
  function classify(cards) {
    const c = cards.center;
    if (!c) return { kind: 'none' };
    const same = x => x && x.weapon.toLowerCase() === c.weapon.toLowerCase();
    if (same(cards.left)) return { kind: 'choice', current: cards.left, next: c, selected: 'next' };
    if (same(cards.right)) return { kind: 'choice', current: c, next: cards.right, selected: 'current' };
    return { kind: 'single', current: c };
  }

  // Califica una carta. El rango se deduce de los valores (8 si no se puede).
  function gradeCard(card, opts) {
    const stats = opts.data[card.cls];
    const lines = card.lines.map(l => ({ stat: stats.find(s => s.id === l.id), raw: l.raw, isNegative: l.neg }));
    if (lines.some(l => !l.stat)) return null;
    const disposition = opts.disposition || G.DEFAULT_DISPOSITION;
    const inferred = G.inferRank(lines, { disposition });
    const rank = inferred == null ? 8 : inferred;
    const res = G.gradeRiven(lines, { rank, disposition });
    if (res.error) return null;
    res.results.forEach((r, i) => { r.isNegative = lines[i].isNegative; });
    res.rank = rank;
    res.rankGuessed = inferred == null;
    return res;
  }

  const isTop = r => !r.outOfRange && (r.grade === 'S' || r.grade === 'S+');

  /**
   * Compara el riven actual con el roll nuevo. Solo hechos; el veredicto es claro únicamente
   * cuando uno es igual o mejor en todo lo comparable.
   * opts: { data, disposition, alertIds }
   */
  function compareCards(current, next, opts) {
    const a = gradeCard(current, opts), b = gradeCard(next, opts);
    if (!a || !b) return null;
    const alertIds = new Set(opts.alertIds || []);
    const posA = a.results.filter(r => !r.isNegative), posB = b.results.filter(r => !r.isNegative);
    const negA = a.results.find(r => r.isNegative) || null, negB = b.results.find(r => r.isNegative) || null;
    const find = (list, id) => list.find(r => r.stat.id === id);

    const added = posB.filter(r => !find(posA, r.stat.id));
    const removed = posA.filter(r => !find(posB, r.stat.id));
    const kept = posB.filter(r => find(posA, r.stat.id)).map(r => {
      const o = find(posA, r.stat.id);
      // un stat bloqueado conserva exactamente el mismo valor
      return { stat: r.stat, current: o, next: r, same: Math.abs(o.value - r.value) < 0.05 };
    });

    let neg;
    if (!negA && !negB) neg = { kind: 'none' };
    else if (negA && negB && negA.stat.id === negB.stat.id) {
      const same = Math.abs(negA.value - negB.value) < 0.05;
      // en un negativo, más bajo es mejor
      neg = { kind: same ? 'same' : negB.deviation < negA.deviation ? 'better' : 'worse', current: negA, next: negB };
    } else neg = { kind: 'changed', current: negA, next: negB };

    // Aviso: stats marcados que salieron en S o S+ y que son nuevos (no estaban con el mismo valor).
    const alerts = posB.filter(r => alertIds.has(r.stat.id) && isTop(r) && !kept.some(k => k.same && k.stat.id === r.stat.id));

    let verdict = 'mixed';
    let basis = '';
    const negEqual = neg.kind === 'none' || neg.kind === 'same';
    if (!added.length && !removed.length) {
      const better = kept.filter(k => !k.same && k.next.deviation > k.current.deviation + 0.05);
      const worse = kept.filter(k => !k.same && k.next.deviation < k.current.deviation - 0.05);
      if (!better.length && !worse.length && negEqual) verdict = 'same';
      else if (!worse.length && (negEqual || neg.kind === 'better')) verdict = 'next';
      else if (!better.length && (negEqual || neg.kind === 'worse')) verdict = 'current';
      basis = 'rolls';
    } else if (alertIds.size) {
      const marked = list => list.filter(r => alertIds.has(r.stat.id)).map(r => r.stat.id);
      const mA = marked(posA), mB = marked(posB);
      if (mB.length > mA.length && mA.every(id => mB.includes(id))) { verdict = 'next'; basis = 'marked'; }
      else if (mA.length > mB.length && mB.every(id => mA.includes(id))) { verdict = 'current'; basis = 'marked'; }
    }

    return { current: { card: current, res: a }, next: { card: next, res: b }, added, removed, kept, neg, alerts, verdict, basis };
  }

  // ---------- Sesión ----------

  // Recibe las pantallas que se van leyendo y devuelve qué pasó:
  //   { type: 'idle' }                     no hay riven en pantalla
  //   { type: 'same' }                     nada nuevo
  //   { type: 'current', card }            se vio el riven actual (antes de variar o tras confirmar)
  //   { type: 'roll', cmp, entry, alerts } apareció un roll nuevo; alerts trae solo avisos nuevos
  function createSession(opts) {
    const s = {
      opts,
      current: null,
      pair: null,
      history: [],
      alerted: new Set(),
    };
    s.feed = function (screen) {
      if (screen.kind === 'none') return { type: 'idle' };
      if (screen.kind === 'single') {
        if (sameCard(s.current, screen.current)) return { type: 'same' };
        s.current = screen.current;
        return { type: 'current', card: s.current };
      }
      // pantalla de elección
      if (s.pair && sameCard(s.pair.current, screen.current) && sameCard(s.pair.next, screen.next)) return { type: 'same' };
      s.current = screen.current;
      s.pair = { current: screen.current, next: screen.next };
      const cmp = compareCards(screen.current, screen.next, s.opts);
      if (!cmp) return { type: 'same' };
      // si la misma carta ya se vio (por ejemplo al cambiar la selección), no se repite en el historial
      let entry = s.history.find(h => sameCard(h.card, screen.next) && sameCard(h.from, screen.current));
      const fresh = [];
      if (!entry) {
        entry = { card: screen.next, from: screen.current, cmp, time: Date.now() };
        s.history.unshift(entry);
      }
      for (const r of cmp.alerts) {
        const key = screen.next.weapon + '|' + r.stat.id + '|' + r.value.toFixed(1);
        if (!s.alerted.has(key)) { s.alerted.add(key); fresh.push(r); }
      }
      return { type: 'roll', cmp, entry, alerts: fresh };
    };
    return s;
  }

  const api = { cardRegions, MIN_BRIGHTNESS, brightness, frameDiff, parseCard, sameCard, classify, gradeCard, compareCards, createSession };
  if (isNode) module.exports = api;
  else root.RivenLive = api;
})(typeof self !== 'undefined' ? self : this);
