// Lectura de capturas de rivens: prepara la imagen, la pasa por Tesseract (OCR) y
// convierte el texto en arma, nombre clave y stats. parseRivenText es pura para poder probarla.
(function (root) {
  'use strict';

  // ---------- Texto -> riven ----------

  const norm = s => String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9()% ]+/g, ' ')
    .replace(/\b(de|del|los|las|la|el|al|a|en|para|for|to)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const squash = s => norm(s).replace(/[^a-z]/g, '');
  // solo letras, sin quitar palabras: "de daño alos grineer" (el lector juntó "a los") sigue calzando
  const letters = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');

  function bigrams(s) {
    const out = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const b = s.slice(i, i + 2);
      out.set(b, (out.get(b) || 0) + 1);
    }
    return out;
  }

  // Parecido entre dos textos (coeficiente de Dice sobre pares de letras), de 0 a 1.
  function similarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a), B = bigrams(b);
    let inter = 0, total = 0;
    for (const [k, v] of A) { total += v; if (B.has(k)) inter += Math.min(v, B.get(k)); }
    for (const v of B.values()) total += v;
    return total ? (2 * inter) / total : 0;
  }

  // Rótulos con los que se puede reconocer un stat (inglés, español y nombre corto).
  function statKeys(stat) {
    return [stat.en, stat.es, stat.name].filter(Boolean).map(squash).filter(k => k.length > 1);
  }

  function matchStat(label, stats) {
    // fuera las letras sueltas (ruido del OCR) y se prueba también quitando palabras del final
    const words = norm(label).split(' ').filter(w => w.length > 1 || /\d/.test(w));
    let best = null;
    for (let n = words.length; n >= 1; n--) {
      const key = words.slice(0, n).join('').replace(/[^a-z]/g, '');
      const penalty = (words.length - n) * 0.1; // cada palabra quitada resta, para no preferir "daño" a "daño grineer"
      if (key.length < 3) continue;
      for (const s of stats) {
        for (const k of statKeys(s)) {
          // si el texto viene cortado o con ruido al final, comparar también contra el comienzo
          const score = Math.max(similarity(key, k), k.length > 4 ? similarity(key.slice(0, k.length + 2), k) * 0.97 : 0) - penalty;
          if (!best || score > best.score) best = { stat: s, score };
        }
      }
    }
    // también el rótulo completo, letra por letra, contra los rótulos completos
    const raw = letters(label.replace(/(^|\s)\S(?=\s|$)/g, ' '));
    if (raw.length >= 3) {
      for (const s of stats) {
        for (const k of [s.en, s.es, s.name].map(letters)) {
          if (k.length < 3) continue;
          const score = Math.max(similarity(raw, k), k.length > 4 ? similarity(raw.slice(0, k.length + 2), k) * 0.97 : 0);
          if (!best || score > best.score) best = { stat: s, score };
        }
      }
    }
    return best && best.score >= 0.62 ? best : null;
  }

  // Línea de stat: "+185,2% de probabilidad crítica", "-49.5% Zoom", "x1.54 Damage to Grineer", "+9.1s Combo Duration".
  // Primero se busca un número con signo o con "x" (así el candado leído como "6" no se confunde con el valor).
  const SIGNED = /([+\-–−—])\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*(%|s\b|m\b)?\s*(.+)$/i;
  const MULT = /(?:^|[^a-z])([x×])\s*(\d(?:[.,]\d{1,3})?)\s*(.+)$/i;
  const BARE = /(\d{1,3}(?:[.,]\d{1,3})?)\s*(%|s\b|m\b)?\s*(.+)$/i;

  function parseStatLine(line) {
    // El OCR a veces lee el "1" pegado al signo como "l", "I" o "|": "-l12.2%" es "-112.2%".
    line = line.replace(/([+\-–−—]\s*)[lI|!](?=\d)/g, '$11').replace(/(^|\s)[lI|](?=\d{2})/g, '$11');
    let m, out = null;
    if ((m = line.match(SIGNED))) out = { sign: m[1] === '+' ? '+' : '-', multiplier: false, value: m[2], label: m[4] };
    else if ((m = line.match(MULT))) out = { sign: '', multiplier: true, value: m[2], label: m[3] };
    else if ((m = line.match(BARE))) out = { sign: '', multiplier: false, value: m[1], label: m[3], unsigned: true };
    if (!out) return null;
    out.value = parseFloat(out.value.replace(',', '.'));
    out.label = out.label.replace(/[|_~=*]+/g, ' ').trim();
    if (!/[a-záéíóúñ]{3,}/i.test(out.label)) return null;
    return out;
  }

  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function findWeaponAndName(lines, weapons, stats, Names) {
    const sorted = weapons.slice().sort((a, b) => b[0].length - a[0].length);
    let best = null;
    for (const raw of lines) {
      // sin tildes, para que "Vándalo" leído como "Vandalo" igual calce (mismo largo que el original)
      const line = plain(raw).replace(/[^a-z0-9\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!line) continue;
      const lower = line;
      for (const [wname, cls] of sorted) {
        const w = plain(wname);
        const idx = lower.indexOf(w);
        if (idx === -1) continue;
        const before = lower[idx - 1], after = lower[idx + w.length];
        if ((before && /[a-z0-9]/.test(before)) || (after && /[a-z0-9]/.test(after))) continue;
        // el nombre clave va justo después del arma: "Torid Crita-caritis"
        const rest = line.slice(idx + w.length).trim().split(' ')[0] || '';
        const valid = rest && Names.decompose(rest, stats[cls]).length > 0;
        const score = w.length + (valid ? 100 : 0) + (idx === 0 ? 5 : 0);
        if (!best || score > best.score) best = { weapon: wname, cls, name: valid ? rest : '', line: raw, score };
        break;
      }
    }
    return best;
  }

  /**
   * @param {string} text   texto que devolvió el OCR
   * @param {object} ctx    { data, weapons, names, cls }  cls: tipo elegido si no se reconoce el arma
   */
  // La carta corta las líneas largas ("+171.5% de probabilidad" / "crítica", "Verglas Manti-" / "saticron").
  // Une cada renglón que no empieza con un número a la línea anterior.
  // Puede haber ruido corto antes del número (el candado de un stat bloqueado se lee como "a" o "@").
  const STARTS_STAT = /^\S{0,3}\s*([+\-–−—]\s*[\dlI|]|[x×]\s*\d)|^\S{0,2}\s*\d/i;
  const SIGNED_START = /^\S{0,3}\s*([+\-–−—]\s*[\dlI|]|[x×]\s*\d)/i;
  const FOOTER = /^[^A-Za-z0-9]{0,3}(rm|mr)\s*\d/i;

  // Un stat se corta como mucho en dos renglones; más que eso suele ser ruido del borde de la carta.
  function joinLines(raw) {
    const out = [];
    let joins = 0;
    for (const line of raw) {
      if (FOOTER.test(line)) { out.push(line); out.push(''); continue; }
      const prev = out.length ? out[out.length - 1] : '';
      const prevIsStat = SIGNED_START.test(prev);
      const hyphen = /-$/.test(prev); // nombre cortado: "Verglas Manti-" / "saticron"
      if (prev && !STARTS_STAT.test(line) && (hyphen || !(prevIsStat && joins >= 1))) {
        out[out.length - 1] = /-$/.test(prev) ? prev + line : prev + ' ' + line;
        joins++;
      } else {
        out.push(line);
        joins = 0;
      }
    }
    return out.filter(Boolean);
  }

  function parseRivenText(text, ctx) {
    const lines = joinLines(String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean));
    const found = findWeaponAndName(lines, ctx.weapons, ctx.data, ctx.names);
    let cls = found ? found.cls : ctx.cls || 'rifle';
    const stats = ctx.data[cls];

    // Los stats van debajo del nombre; lo de arriba suele ser ruido del arte de la carta.
    const nameIdx = found ? lines.findIndex(l => l === found.line) : -1;
    const out = [];
    const unmatched = [];
    for (const line of lines.slice(nameIdx + 1)) {
      const p = parseStatLine(line);
      if (!p) continue;
      const m = matchStat(p.label, stats);
      if (!m || (p.unsigned && m.score < 0.8)) {
        if (!p.unsigned) unmatched.push(line);
        continue;
      }
      if (out.some(o => o.id === m.stat.id)) continue;
      const s = m.stat;
      let neg;
      if (s.unit === 'x' || p.multiplier) neg = p.value < 1;
      else if (s.inverted) neg = p.sign === '+';
      else neg = p.sign === '-';
      if (!s.neg) neg = false;
      if (!s.pos) neg = true;
      // signed: el signo se vio (o es un multiplicador x1.xx); si no, la revisión de plausibilidad puede invertirlo
      out.push({ id: s.id, raw: p.value, neg, signed: !!p.sign || p.multiplier, text: line, score: m.score });
    }

    // Si no se reconoció el arma, el nombre clave igual puede estar en la captura.
    let name = found ? found.name : '';
    if (!name) {
      for (const line of lines) {
        for (const tok of line.split(/\s+/)) {
          const t = tok.replace(/[^A-Za-z\-]/g, '');
          if (t.length > 5 && ctx.names.decompose(t, stats).length) { name = t; break; }
        }
        if (name) break;
      }
    }

    return {
      weapon: found ? found.weapon : '',
      cls,
      name: name ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() : '',
      lines: out.slice(0, 4),
      unmatched,
    };
  }

  // ---------- Imagen ----------

  // Umbral de Otsu: separa texto claro del fondo violeta.
  function otsu(hist, total) {
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, threshold = 127;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; threshold = i; }
    }
    return threshold;
  }

  // Devuelve un canvas en blanco y negro (texto negro sobre blanco), agrandado si el texto es chico.
  // src puede ser una imagen, un canvas o un video; rect (opcional) recorta una zona en píxeles de src.
  // opts.adaptive ajusta el umbral al brillo de la zona (sirve para la carta atenuada de la elección).
  function prepareImage(src, rect, opts) {
    opts = opts || {};
    const sw = src.videoWidth || src.naturalWidth || src.width;
    const sh = src.videoHeight || src.naturalHeight || src.height;
    const r = rect || { x: 0, y: 0, w: sw, h: sh };
    // opts.scale permite una segunda lectura con otro tamaño de letra cuando la primera salió dudosa
    const scale = opts.scale || Math.min(3, Math.max(1, 1400 / r.w));
    const w = Math.round(r.w * scale), h = Math.round(r.h * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h);
    const px = d.data;
    const hist = new Array(256).fill(0);
    const lum = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      // el canal más alto conserva el texto de colores (elementos) sobre el violeta
      const v = Math.max(px[i], px[i + 1], px[i + 2]) * 0.6 + (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) * 0.4;
      lum[j] = v;
      hist[lum[j]]++;
    }
    let floor = 120;
    if (opts.adaptive) {
      // percentil 98 del brillo: en una carta atenuada el texto llega a ~125 en vez de ~250
      let acc = 0, p98 = 255;
      for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= w * h * 0.02) { p98 = i; break; } }
      floor = Math.max(55, p98 * 0.45);
    }
    const t = Math.max(otsu(hist, w * h), floor);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      const ink = lum[j] > t ? 0 : 255;
      px[i] = px[i + 1] = px[i + 2] = ink;
      px[i + 3] = 255;
    }
    if (opts.trimFrame) trimFrame(px, w, h);
    g.putImageData(d, 0, 0);
    return c;
  }

  /**
   * Borra lo que queda fuera del panel de texto de la carta. El borde del marco es una franja
   * vertical larga cerca de los lados; si un "-" toca el marco (pasa en las líneas más anchas),
   * el lector los junta y pierde el signo y el primer dígito. px ya está en blanco y negro.
   */
  function trimFrame(px, w, h) {
    const band = Math.round(w * 0.18);
    const minRun = h * 0.3;
    const longestRun = x => {
      let best = 0, run = 0;
      for (let y = 0, i = x * 4; y < h; y++, i += w * 4) {
        if (px[i] === 0) { if (++run > best) best = run; } else run = 0;
      }
      return best;
    };
    let left = -1, right = w;
    for (let x = 0; x < band; x++) if (longestRun(x) > minRun) left = x;
    for (let x = w - 1; x >= w - band; x--) if (longestRun(x) > minRun) right = x;
    if (left < 0 && right >= w) return;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x <= left + 1 && x < w; x++) { const i = row + x * 4; px[i] = px[i + 1] = px[i + 2] = 255; }
      for (let x = Math.max(0, right - 1); x < w; x++) { const i = row + x * 4; px[i] = px[i + 1] = px[i + 2] = 255; }
    }
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la imagen.')); };
      img.src = url;
    });
  }

  let workerPromise = null;
  let progressCb = () => {};

  // Tesseract y los idiomas vienen incluidos en vendor/, así no depende de servidores externos.
  function getWorker() {
    if (!workerPromise) {
      const base = new URL('vendor/tesseract/', document.baseURI).href;
      workerPromise = root.Tesseract.createWorker(['eng', 'spa'], 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/',
        langPath: base + 'lang/',
        gzip: true,
        logger: m => progressCb(m),
      }).then(async w => {
        await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
        return w;
      });
      workerPromise.catch(() => { workerPromise = null; });
    }
    return workerPromise;
  }

  async function readImage(file, onProgress) {
    progressCb = onProgress || (() => {});
    const { img, url } = await loadImage(file);
    try {
      const canvas = prepareImage(img);
      const worker = await getWorker();
      const { data } = await worker.recognize(canvas);
      return { text: data.text, url };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }

  // Lee solo una zona de una imagen, canvas o video (lo usa el modo en vivo).
  async function readRegion(src, rect, opts, onProgress) {
    progressCb = onProgress || (() => {});
    const canvas = prepareImage(src, rect, opts);
    const worker = await getWorker();
    const { data } = await worker.recognize(canvas);
    return data.text;
  }

  // Avisa si el lector ya está cargado (para no mostrar "cargando" de más).
  const isReady = () => !!workerPromise;

  const api = { parseRivenText, joinLines, parseStatLine, matchStat, similarity, trimFrame, readImage, readRegion, prepareImage, loadImage, isReady };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RivenOCR = api;
})(typeof self !== 'undefined' ? self : this);
