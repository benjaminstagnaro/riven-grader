// Modo en vivo: clasificación de pantallas y comparación, con el texto real leído de 14 capturas del juego.
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../js/data.js');
const WEAPONS = require('../js/weapons.js');
const N = require('../js/names.js');
const L = require('../js/live.js');
const TEXTS = require('./fixtures/live-texts.json');
const OCR = require('../js/ocr.js');
// lectura cruda, sin la revisión de plausibilidad (como saldría con un error del OCR)
const OCRparse = text => OCR.parseRivenText(text, { data: DATA, weapons: WEAPONS, names: N, cls: 'rifle' });

const ctx = { data: DATA, weapons: WEAPONS, names: N, cls: 'rifle' };
const screen = file => {
  const t = TEXTS[file];
  return L.classify({ center: L.parseCard(t.center, ctx), left: L.parseCard(t.left, ctx), right: L.parseCard(t.right, ctx) });
};
const ids = card => card.lines.map(l => [l.id, l.raw, l.neg]);

const EXPECTED = {
  '01-burston-antes.webp': ['single', 'Burston Critatis'],
  '02-dialogo-bloquear.webp': ['none'],
  '03-magistar-1-bloqueo.webp': ['single', 'Magistar Crita-visitor'],
  '04-burston-eleccion.webp': ['choice', 'Burston Critatis', 'Burston Decidra', 'next'],
  '05-magistar-eleccion-1-bloqueo.webp': ['choice', 'Magistar Crita-visitor', 'Magistar Crita-magnadra', 'next'],
  '06-torid-2-bloqueos.webp': ['single', 'Torid Crita-caritis'],
  '07-empalme-menu.webp': ['none'],
  '08-empalme-seleccion.webp': ['none'],
  '09-inventario-rivens.webp': ['none'],
  '10-okina-eleccion-2-bloqueos.webp': ['choice', 'Okina Locti-calitis', 'Okina Cali-acritor', 'next'],
  '11-okina-eleccion-invertida.webp': ['choice', 'Okina Locti-calitis', 'Okina Cali-acritor', 'current'],
  '12-empalme-combinaciones-1.webp': ['none'],
  '13-empalme-combinaciones-2.webp': ['none'],
  '14-dialogo-variar.webp': ['none'],
};

const full = c => c.weapon + ' ' + c.name;

for (const [file, [kind, a, b, selected]] of Object.entries(EXPECTED)) {
  test('pantalla ' + file + ': ' + kind, () => {
    const s = screen(file);
    assert.equal(s.kind, kind);
    if (kind === 'single') assert.equal(full(s.current), a);
    if (kind === 'choice') {
      assert.equal(full(s.current), a);
      assert.equal(full(s.next), b);
      assert.equal(s.selected, selected);
    }
  });
}

test('las cartas se leen completas, con su negativo', () => {
  assert.deepEqual(ids(screen('04-burston-eleccion.webp').current), [
    ['WeaponCritChanceMod', 210.7, false], ['WeaponCritDamageMod', 160.7, false], ['WeaponFactionDamageGrineer', 0.75, true]]);
  assert.deepEqual(ids(screen('05-magistar-eleccion-1-bloqueo.webp').next), [
    ['WeaponFireRateMod', 55.9, false], ['WeaponImpactDamageMod', 195.5, false], ['WeaponCritChanceMod', 213.9, false], ['WeaponCritDamageMod', 76.6, true]]);
});

test('un stat bloqueado no avisa aunque esté marcado', () => {
  const s = L.createSession({ data: DATA, alertIds: ['WeaponCritChanceMod', 'WeaponMeleeDamageMod'] });
  assert.equal(s.feed(screen('03-magistar-1-bloqueo.webp')).type, 'current');
  const ev = s.feed(screen('05-magistar-eleccion-1-bloqueo.webp'));
  assert.equal(ev.type, 'roll');
  const cc = ev.cmp.kept.find(k => k.stat.id === 'WeaponCritChanceMod');
  assert.equal(cc.same, true);
  assert.deepEqual(ev.alerts, []);
});

test('avisa una sola vez cuando sale un stat marcado en S o S+', () => {
  const s = L.createSession({ data: DATA, alertIds: ['WeaponCritChanceMod'] });
  const base = screen('05-magistar-eleccion-1-bloqueo.webp');
  // mismo roll pero con Critical Chance nuevo y casi al máximo (melee 3P1N: máximo ~222.8%)
  const next = JSON.parse(JSON.stringify(base.next));
  next.lines.find(l => l.id === 'WeaponCritChanceMod').raw = 222.0;
  const ev = s.feed({ kind: 'choice', current: base.current, next, selected: 'next' });
  assert.equal(ev.alerts.length, 1);
  assert.equal(ev.alerts[0].stat.id, 'WeaponCritChanceMod');
  assert.equal(ev.alerts[0].grade, 'S+');
  // la misma pantalla otra vez (por ejemplo al cambiar la selección) no repite ni el aviso ni el historial
  assert.equal(s.feed({ kind: 'choice', current: base.current, next, selected: 'current' }).type, 'same');
  assert.equal(s.history.length, 1);
});

test('cambiar la selección entre las dos cartas no cuenta como roll nuevo', () => {
  const s = L.createSession({ data: DATA, alertIds: [] });
  assert.equal(s.feed(screen('10-okina-eleccion-2-bloqueos.webp')).type, 'roll');
  assert.equal(s.feed(screen('11-okina-eleccion-invertida.webp')).type, 'same');
  assert.equal(s.history.length, 1);
});

test('las pantallas que no son de rivens no cambian nada', () => {
  const s = L.createSession({ data: DATA, alertIds: [] });
  s.feed(screen('06-torid-2-bloqueos.webp'));
  for (const f of ['02-dialogo-bloquear.webp', '07-empalme-menu.webp', '09-inventario-rivens.webp', '14-dialogo-variar.webp']) {
    assert.equal(s.feed(screen(f)).type, 'idle');
  }
  assert.equal(full(s.current), 'Torid Crita-caritis');
});

test('comparación: mismos stats, cambia el negativo -> depende', () => {
  const s = screen('10-okina-eleccion-2-bloqueos.webp');
  const cmp = L.compareCards(s.current, s.next, { data: DATA, alertIds: [] });
  assert.equal(cmp.added.length, 0);
  assert.equal(cmp.removed.length, 0);
  assert.equal(cmp.kept.filter(k => k.same).length, 2); // gas y daño crítico bloqueados
  assert.equal(cmp.neg.kind, 'changed');
  assert.equal(cmp.verdict, 'mixed');
});

test('comparación: stats distintos y stats marcados -> gana el que tiene más de los marcados', () => {
  const s = screen('04-burston-eleccion.webp');
  const plain = L.compareCards(s.current, s.next, { data: DATA, alertIds: [] });
  assert.equal(plain.verdict, 'mixed');
  const marked = L.compareCards(s.current, s.next, { data: DATA, alertIds: ['WeaponCritChanceMod', 'WeaponCritDamageMod'] });
  assert.equal(marked.verdict, 'current');
  assert.equal(marked.basis, 'marked');
});

test('comparación: mismos stats, todos mejores y mismo negativo -> el nuevo', () => {
  const s = screen('03-magistar-1-bloqueo.webp');
  const next = JSON.parse(JSON.stringify(s.current));
  next.lines.find(l => l.id === 'WeaponMeleeDamageMod').raw = 200.1;
  const cmp = L.compareCards(s.current, next, { data: DATA, alertIds: [] });
  assert.equal(cmp.verdict, 'next');
  const back = L.compareCards(next, s.current, { data: DATA, alertIds: [] });
  assert.equal(back.verdict, 'current');
});

test('brillo y diferencia de cuadros', () => {
  const bright = new Uint8ClampedArray(400 * 4).fill(40);
  for (let i = 0; i < 40; i++) bright[i * 4] = 250;
  assert.ok(L.brightness(bright, 1) >= 240);
  assert.ok(L.brightness(new Uint8ClampedArray(400 * 4).fill(60), 1) < L.MIN_BRIGHTNESS);
  assert.equal(L.frameDiff(new Uint8Array([10, 20]), new Uint8Array([10, 20])), 0);
  assert.equal(L.frameDiff(new Uint8Array([0, 0]), new Uint8Array([10, 30])), 20);
});

test('zonas de la pantalla escalan con el alto', () => {
  const a = L.cardRegions(2560, 1440), b = L.cardRegions(1920, 1080);
  assert.ok(Math.abs(a.center.x / 2560 - b.center.x / 1920) < 0.002);
  assert.ok(a.left.x + a.left.w < a.center.x && a.center.x + a.center.w < a.right.x);
});

// ---------- Rivens reales de Furis (pistola) que fallaban en vivo ----------

const CRONI = 'Furis Croni-insiada\n+91.9 % de cadencia de\nfuego\n+203.5% de\n¥perforación\nx1.49 de daño a los\ninfestados\n-88.4% de duración de\nestado\nRM 12';
const CRITAPHA = 'Furis Critapha\n+135.2% de calor\n+239.2% de probabilidad\ncrítica\n-44.3 % de cadencia de\nfuego\nRM 12 © 2';
// "-112.2% de perforación" leído sin el "-1"
const SATICON_MISREAD = 'Furis Saticon\nx1.61 de daño a los\ngrineer\n+175.8% de multidisparo\n12.2% de ¥perforación\nRM 12 © 2';
const SATICON_OK = 'Furis Saticon\nx1.61 de daño a los\ngrineer\n+175.8% de multidisparo\n-112.2% de ¥perforación\nRM 12 © 2';

test('Furis Croni-insiada: +203.5% de perforación queda dentro de rango (base 180%)', () => {
  const card = L.parseCard(CRONI, ctx);
  assert.equal(card.cls, 'pistol');
  const res = L.gradeCard(card, { data: DATA });
  assert.equal(res.format, '3P1N');
  const punct = res.results.find(r => r.stat.id === 'WeaponArmorPiercingDamageMod');
  assert.equal(punct.outOfRange, false);
  assert.ok(Math.abs(punct.deviation - 0.49) < 0.05);
  assert.ok(res.results.every(r => !r.outOfRange));
});

test('Furis Saticon: un "-112.2%" mal leído como "12.2%" se corrige solo', () => {
  const card = L.parseCard(SATICON_MISREAD, ctx);
  assert.equal(card.repaired, true);
  const punct = card.lines.find(l => l.id === 'WeaponArmorPiercingDamageMod');
  assert.equal(punct.raw, 112.2);
  assert.equal(punct.neg, true);
  const res = L.gradeCard(card, { data: DATA });
  assert.equal(res.format, '2P1N');
  assert.ok(res.results.every(r => !r.outOfRange));
});

test('una lectura correcta no se toca', () => {
  const card = L.parseCard(SATICON_OK, ctx);
  assert.equal(card.repaired, undefined);
  assert.equal(card.lines.find(l => l.id === 'WeaponArmorPiercingDamageMod').neg, true);
});

test('la misma carta leída con un error no se guarda dos veces en el historial', () => {
  const s = L.createSession({ data: DATA, alertIds: [] });
  const critapha = L.parseCard(CRITAPHA, ctx);
  // lectura cruda, sin la revisión: el "-112.2%" quedó como "+12.2%" y la carta es imposible
  const first = s.feed({ kind: 'choice', current: critapha, next: OCRparse(SATICON_MISREAD), selected: 'next' });
  assert.equal(first.type, 'roll');
  const second = s.feed({ kind: 'choice', current: critapha, next: L.parseCard(SATICON_OK, ctx), selected: 'next' });
  assert.equal(second.type, 'update');
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].cmp.next.res.format, '2P1N');
  // la lectura mala otra vez ya no reemplaza a la buena
  assert.equal(s.feed({ kind: 'choice', current: critapha, next: OCRparse(SATICON_MISREAD), selected: 'next' }).type, 'same');
  assert.equal(s.feed({ kind: 'choice', current: critapha, next: L.parseCard(SATICON_OK, ctx), selected: 'current' }).type, 'same');
});

test('el aviso sale cuando una lectura corregida muestra el stat marcado en S', () => {
  const s = L.createSession({ data: DATA, alertIds: ['WeaponCritChanceMod'] });
  const croni = L.parseCard(CRONI, ctx);
  // "+239.2%" leído como "+289.2%": podría ser 239.2 o 209.2, así que no se adivina
  const misread = L.parseCard(CRITAPHA.replace('+239.2%', '+289.2%'), ctx);
  assert.equal(misread.repaired, undefined);
  const first = s.feed({ kind: 'choice', current: croni, next: misread, selected: 'next' });
  assert.equal(first.type, 'roll');
  assert.equal(first.alerts.length, 0);
  const second = s.feed({ kind: 'choice', current: croni, next: L.parseCard(CRITAPHA, ctx), selected: 'next' });
  assert.equal(second.type, 'update');
  assert.deepEqual(second.alerts.map(r => r.stat.id), ['WeaponCritChanceMod']);
  assert.equal(s.history.length, 1);
});

test('un 8 leído como 3 se corrige cuando solo un valor calza', () => {
  const card = L.parseCard(CRONI.replace('-88.4%', '-38.4%'), ctx);
  assert.equal(card.repaired, true);
  const line = card.lines.find(l => l.id === 'WeaponProcTimeMod');
  assert.equal(line.raw, 88.4);
  assert.equal(line.fixedFrom, 38.4);
});

test('texto real del lector con el marco pegado al signo: "nN 12.2%" se corrige a -112.2%', () => {
  const text = '? IPE E\nNN. ENO   EE\nFuris Saticon\nX1.61 de daño a los\ngrineer\n+175.8% de multidisparo    7\n nN 12.2% de Xperforacion\nq    ee\n«4 RM 12            52 3,';
  const card = L.parseCard(text, ctx);
  const punct = card.lines.find(l => l.id === 'WeaponArmorPiercingDamageMod');
  assert.equal(punct.raw, 112.2);
  assert.equal(punct.neg, true);
});

test('con dos stats bloqueados, un roll que solo cambia el negativo sí cuenta como nuevo', () => {
  const critapha = L.parseCard(CRITAPHA, ctx);
  const mean = id => {
    const st = DATA.pistol.find(x => x.id === id);
    return Math.round(st.base * 1.2 * 0.495 * 10) / 10;
  };
  const other = JSON.parse(JSON.stringify(critapha));
  other.lines = other.lines.map(l => (l.neg ? { id: 'WeaponCritDamageMod', raw: mean('WeaponCritDamageMod'), neg: true, signed: true } : l));
  assert.equal(L.plausible(other, DATA), true);
  assert.equal(L.sameRiven(critapha, other, DATA), false);
  const s = L.createSession({ data: DATA, alertIds: [] });
  const croni = L.parseCard(CRONI, ctx);
  assert.equal(s.feed({ kind: 'choice', current: croni, next: critapha, selected: 'next' }).type, 'roll');
  assert.equal(s.feed({ kind: 'choice', current: critapha, next: other, selected: 'next' }).type, 'roll');
  assert.equal(s.history.length, 2);
});

test('con dos stats bloqueados, un roll de verdad nuevo sí cuenta', () => {
  const s = L.createSession({ data: DATA, alertIds: [] });
  const base = screen('10-okina-eleccion-2-bloqueos.webp');
  assert.equal(s.feed(base).type, 'roll');
  const next = JSON.parse(JSON.stringify(base.next));
  next.name = 'Cali-acrisus';
  next.lines = next.lines.filter(l => l.id !== 'WeaponMeleeRangeIncMod' && !l.neg)
    .concat([{ id: 'WeaponSlashDamageMod', raw: 198.6, neg: false }, { id: 'WeaponMeleeFactionDamageCorpus', raw: 0.6, neg: true }]);
  assert.equal(s.feed({ kind: 'choice', current: base.current, next, selected: 'next' }).type, 'roll');
  assert.equal(s.history.length, 2);
});

test('máscara de texto: los efectos animados casi no cuentan como cambio', () => {
  const frame = (fn) => { const a = new Uint8ClampedArray(100 * 4); for (let i = 0; i < 100; i++) { const v = fn(i); a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = v; } return a; };
  const text = frame(i => (i % 10 < 3 ? 230 : 30));           // texto
  const glow = frame(i => (i % 10 < 3 ? 230 : 90));           // mismo texto, fondo más brillante por un destello
  const other = frame(i => (i % 10 > 6 ? 230 : 30));          // otro texto
  assert.equal(L.maskDiff(L.textMask(text), L.textMask(glow)), 0);
  assert.ok(L.maskDiff(L.textMask(text), L.textMask(other)) > 0.5);
});
