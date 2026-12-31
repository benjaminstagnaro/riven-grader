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

  // Máscara del texto de una miniatura RGBA: 1 donde hay texto claro, 0 en el fondo.
  // Comparar máscaras ignora los efectos animados del juego (destellos, rayos del fondo),
  // que cambian el color de los píxeles pero casi no cambian dónde está el texto.
  function textMask(rgba, threshold) {
    const t = threshold || 140;
    const out = new Uint8Array(rgba.length / 4);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j++) out[j] = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > t ? 1 : 0;
    return out;
  }

  // Fracción de píxeles distintos entre dos máscaras (0 a 1).
  function maskDiff(a, b) {
    if (!a || !b || a.length !== b.length) return 1;
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
    return n / a.length;
  }

  // ---------- Cartas ----------

  // Interpreta el texto de una zona. Devuelve la carta, o null si ahí no hay un riven
  // (hace falta reconocer el arma y al menos 2 stats con un formato válido).
  function parseCard(text, ctx) {
    const found = repairCard(OCR.parseRivenText(text, ctx), ctx.data);
    if (!found.weapon || found.lines.length < 2) return null;
    const neg = found.lines.filter(l => l.neg).length;
    if (!G.formatOf(found.lines.length - neg, neg)) return null;
    return found;
  }

  // ---------- Revisión de plausibilidad ----------

  function toGradeLines(card, data) {
    const stats = data[card.cls] || [];
    return card.lines.map(l => ({ stat: stats.find(s => s.id === l.id), raw: l.raw, isNegative: l.neg }));
  }

  function fits(lines, disposition) {
    if (!lines.length || lines.some(l => !l.stat)) return false;
    const neg = lines.filter(l => l.isNegative).length;
    if (!G.formatOf(lines.length - neg, neg)) return false;
    return G.inferRank(lines, { disposition }) != null;
  }

  // Una lectura es posible si todos sus valores caben en los rangos reales de algún rango del riven.
  function plausible(card, data, disposition) {
    return !!(card && card.lines && data && data[card.cls]) && fits(toGradeLines(card, data), disposition);
  }

  // Dígitos que el lector confunde con la fuente del juego.
  const DIGIT_SWAPS = { 0: '8', 1: '7', 3: '8', 5: '6', 6: '85', 7: '1', 8: '3690', 9: '8' };
  const MAX_COST = 2.5;

  // Valores que pudo tener una línea mal leída, con lo que cuesta creer cada uno.
  function valueVariants(line, stat) {
    const out = [{ raw: line.raw, cost: 0 }];
    const add = (v, cost) => {
      v = Math.round(v * 1000) / 1000;
      if (v > 0 && !out.some(o => Math.abs(o.raw - v) < 1e-9)) out.push({ raw: v, cost });
    };
    const pct = stat.unit === '%';
    if (pct && line.raw < 100) add(line.raw + 100, 1);                          // "-112.2" leído como "12.2"
    if (!line.signed && line.raw >= 100) add(Number(String(line.raw).slice(1)), 1); // el signo leído como dígito: "+91.9" → "491.9"
    if (pct && Number.isInteger(line.raw) && line.raw >= 10) add(line.raw / 10, 1); // se perdió el punto: "884" → "88.4"
    const text = String(line.raw);
    for (let i = 0; i < text.length; i++) {
      for (const d of DIGIT_SWAPS[text[i]] || '') add(Number(text.slice(0, i) + d + text.slice(i + 1)), 1.5);
    }
    return out;
  }

  function lineOptions(line, stat) {
    const list = [];
    for (const v of valueVariants(line, stat)) {
      list.push({ line: v.cost ? Object.assign({}, line, { raw: v.raw, fixedFrom: line.raw }) : line, cost: v.cost });
      // sin signo visible, el stat también puede ser negativo (o positivo)
      const neg = !line.neg;
      if (!line.signed && ((neg && stat.neg) || (!neg && stat.pos))) {
        list.push({ line: Object.assign({}, line, { raw: v.raw, neg, fixedFrom: line.raw }), cost: v.cost + 1 });
      }
    }
    return list.filter(o => o.cost <= MAX_COST);
  }

  /**
   * Si con lo leído algún stat queda imposible, prueba las confusiones típicas del lector
   * (un "1" o un signo perdidos, un punto que no se vio, un 8 leído como 3) y usa la lectura
   * que calza con los rangos reales cambiando lo menos posible. Si hay más de una igual de
   * probable, no adivina: deja la carta como se leyó y la página la marca con "?".
   */
  function repairCard(card, data, disposition) {
    if (!card || !card.lines || card.lines.length < 2 || !data || !data[card.cls]) return card;
    if (plausible(card, data, disposition)) return card;
    const stats = data[card.cls];
    if (card.lines.some(l => !stats.find(s => s.id === l.id))) return card;
    const options = card.lines.map(l => lineOptions(l, stats.find(s => s.id === l.id)));
    let bestCost = Infinity, found = [];
    const walk = (i, chosen, cost) => {
      if (cost > bestCost || cost > MAX_COST) return;
      if (i === options.length) {
        if (cost === 0) return;
        const lines = chosen.map(o => o.line);
        if (!fits(toGradeLines({ cls: card.cls, lines }, data), disposition)) return;
        if (cost < bestCost) { bestCost = cost; found = []; }
        found.push(lines);
        return;
      }
      for (const o of options[i]) walk(i + 1, chosen.concat(o), cost + o.cost);
    };
    walk(0, [], 0);
    if (found.length !== 1) return card;
    return Object.assign({}, card, { lines: found[0], repaired: true });
  }

  // Calidad de una lectura, para quedarse con la mejor de dos lecturas de la misma carta.
  function readingQuality(card, data) {
    const lines = toGradeLines(card, data);
    if (lines.some(l => !l.stat)) return -100;
    const neg = lines.filter(l => l.isNegative).length;
    if (!G.formatOf(lines.length - neg, neg)) return -50;
    if (fits(lines)) return 1000 + lines.length;
    const res = G.gradeRiven(lines, { rank: 8 });
    if (res.error) return -50;
    return lines.length * 10 - res.results.filter(r => r.outOfRange).length * 25;
  }

  // Dos lecturas iguales (el OCR puede variar un poco los decimales): mismo arma y stats.
  function sameCard(a, b) {
    if (!a || !b) return false;
    if (a.weapon.toLowerCase() !== b.weapon.toLowerCase() || a.lines.length !== b.lines.length) return false;
    return a.lines.every(l => b.lines.some(m => m.id === l.id && m.neg === l.neg && Math.abs(m.raw - l.raw) < 0.15));
  }

  /**
   * ¿Son la misma carta? Sí si las lecturas son iguales, o si son casi iguales (todo coincide menos
   * una línea, o falta una) y una de las dos es imposible: esa diferencia es un error de lectura.
   * Dos lecturas posibles que difieren son cartas distintas, porque con stats bloqueados un roll
   * nuevo puede cambiar solo el negativo.
   */
  function sameRiven(a, b, data) {
    if (sameCard(a, b)) return true;
    if (!a || !b || a.weapon.toLowerCase() !== b.weapon.toLowerCase()) return false;
    if (Math.abs(a.lines.length - b.lines.length) > 1) return false;
    if (a.name && b.name && OCR.similarity(a.name.toLowerCase(), b.name.toLowerCase()) < 0.75) return false;
    const [small, big] = a.lines.length <= b.lines.length ? [a, b] : [b, a];
    const matches = small.lines.filter(l => big.lines.some(m => m.id === l.id && Math.abs(m.raw - l.raw) < 0.15)).length;
    if (matches < big.lines.length - 1) return false;
    return !plausible(a, data) || !plausible(b, data);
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
  //   { type: 'idle' }                       no hay riven en pantalla
  //   { type: 'same' }                       nada nuevo
  //   { type: 'current', card, update }      se vio el riven actual (antes de variar o tras confirmar);
  //                                          update: es una lectura mejor de la misma carta
  //   { type: 'roll', cmp, entry, alerts }   apareció un roll nuevo; alerts trae solo avisos nuevos
  //   { type: 'update', cmp, entry, alerts } una lectura mejor del mismo roll (corrige lo que se ve)
  function createSession(opts) {
    const s = {
      opts,
      current: null,
      pair: null,
      history: [],
      alerted: new Set(),
    };
    const data = () => s.opts.data;
    const better = (a, b) => readingQuality(a, data()) > readingQuality(b, data());
    const freshAlerts = (cmp, card) => {
      const fresh = [];
      for (const r of cmp.alerts) {
        const key = card.weapon + '|' + r.stat.id + '|' + r.value.toFixed(1);
        if (!s.alerted.has(key)) { s.alerted.add(key); fresh.push(r); }
      }
      return fresh;
    };

    s.feed = function (screen) {
      if (screen.kind === 'none') return { type: 'idle' };
      if (screen.kind === 'single') {
        if (sameRiven(s.current, screen.current, data())) {
          // misma carta: si esta lectura salió mejor, se reemplaza sin contarla como nueva
          if (!sameCard(s.current, screen.current) && better(screen.current, s.current)) {
            s.current = screen.current;
            return { type: 'current', card: s.current, update: true };
          }
          return { type: 'same' };
        }
        s.current = screen.current;
        return { type: 'current', card: s.current };
      }

      // Pantalla de elección. Si es el mismo par (al cambiar la selección, o una lectura con un
      // error), no es un roll nuevo: solo se corrige si esta lectura salió mejor.
      if (s.pair && sameRiven(s.pair.current, screen.current, data()) && sameRiven(s.pair.next, screen.next, data())) {
        const cur = better(screen.current, s.pair.current) ? screen.current : s.pair.current;
        const nxt = better(screen.next, s.pair.next) ? screen.next : s.pair.next;
        if (cur === s.pair.current && nxt === s.pair.next) return { type: 'same' };
        const cmp = compareCards(cur, nxt, s.opts);
        if (!cmp) return { type: 'same' };
        s.pair = { current: cur, next: nxt, entry: s.pair.entry };
        s.current = cur;
        const entry = s.pair.entry;
        if (entry) { entry.card = nxt; entry.from = cur; entry.cmp = cmp; }
        return { type: 'update', cmp, entry, alerts: freshAlerts(cmp, nxt) };
      }

      const cmp = compareCards(screen.current, screen.next, s.opts);
      if (!cmp) return { type: 'same' };
      s.current = screen.current;
      // si la misma carta ya se vio antes en la sesión, no se repite en el historial
      let entry = s.history.find(h => sameRiven(h.card, screen.next, data()) && sameRiven(h.from, screen.current, data()));
      if (!entry) {
        entry = { card: screen.next, from: screen.current, cmp, time: Date.now() };
        s.history.unshift(entry);
      } else if (better(screen.next, entry.card) || better(screen.current, entry.from)) {
        Object.assign(entry, { card: screen.next, from: screen.current, cmp });
      }
      s.pair = { current: entry.from, next: entry.card, entry };
      return { type: 'roll', cmp: entry.cmp, entry, alerts: freshAlerts(entry.cmp, entry.card) };
    };
    return s;
  }

  const api = {
    cardRegions, MIN_BRIGHTNESS, brightness, frameDiff, textMask, maskDiff,
    parseCard, plausible, repairCard, readingQuality, sameCard, sameRiven, classify, gradeCard, compareCards, createSession,
  };
  if (isNode) module.exports = api;
  else root.RivenLive = api;
})(typeof self !== 'undefined' ? self : this);
