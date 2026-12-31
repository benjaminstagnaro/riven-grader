// Lectura del texto que devuelve el OCR (sin imagen): líneas cortadas, íconos y signos.
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../js/data.js');
const WEAPONS = require('../js/weapons.js');
const N = require('../js/names.js');
const OCR = require('../js/ocr.js');

const ctx = { data: DATA, weapons: WEAPONS, names: N, cls: 'rifle' };

test('captura de Verglas con líneas cortadas', () => {
  const text = [
    'ee 18 Y',
    'Verglas Manti-',
    'saticron',
    '+171.5% de probabilidad',
    'crítica',
    'x1.56 de daño a los',
    'corpus',
    '+106.8% de multidisparo',
    'x0.61 de daño a los',
    'grineer',
    'RM 8 © 50',
  ].join('\n');
  const r = OCR.parseRivenText(text, ctx);
  assert.equal(r.weapon, 'Verglas');
  assert.equal(r.cls, 'rifle');
  assert.equal(r.name, 'Manti-saticron');
  assert.deepEqual(r.lines.map(l => [l.id, l.raw, l.neg]), [
    ['WeaponCritChanceMod', 171.5, false],
    ['WeaponFactionDamageCorpus', 1.56, false],
    ['WeaponFireIterationsMod', 106.8, false],
    ['WeaponFactionDamageGrineer', 0.61, true],
  ]);
});

test('captura de Torid con candados, íconos y retroceso negativo', () => {
  const text = [
    'Torid Crita-caritis',
    '+127.1% de daño crítico',
    'a +103.2% de % viral',
    '@ +178.9% de',
    'probabilidad crítica',
    '+84.7% retroceso',
    'RM 10 © 165',
  ].join('\n');
  const r = OCR.parseRivenText(text, ctx);
  assert.equal(r.weapon, 'Torid');
  assert.equal(r.name, 'Crita-caritis');
  assert.deepEqual(r.lines.map(l => [l.id, l.raw, l.neg]), [
    ['WeaponCritDamageMod', 127.1, false],
    ['WeaponViralDamageMod', 103.2, false],
    ['WeaponCritChanceMod', 178.9, false],
    ['WeaponRecoilReductionMod', 84.7, true],
  ]);
});

test('textos en inglés y coma decimal', () => {
  const text = 'Hek Critatis\n+120,5% Critical Chance\n+95.0% Critical Damage\n-30.1% Zoom';
  const r = OCR.parseRivenText(text, ctx);
  assert.equal(r.cls, 'shotgun');
  assert.deepEqual(r.lines.map(l => [l.id, l.raw, l.neg]), [
    ['WeaponCritChanceMod', 120.5, false],
    ['WeaponCritDamageMod', 95, false],
    ['WeaponZoomFovMod', 30.1, true],
  ]);
});

test('arma con nombre en español y "%" separado del número', () => {
  const r = OCR.parseRivenText('Toxocyst Dobles\nHexa-saticron\n+128.1% de multidisparo\n-63.5 % de cadencia de\nfuego', ctx);
  assert.equal(r.weapon, 'Toxocyst Dobles');
  assert.equal(r.cls, 'pistol');
  assert.deepEqual(r.lines.map(l => [l.id, l.raw, l.neg]), [['WeaponFireIterationsMod', 128.1, false], ['WeaponFireRateMod', 63.5, true]]);
});

test('no confunde probabilidad crítica con probabilidad de estado', () => {
  const m = OCR.matchStat('de probabilidad de estado', DATA.rifle);
  assert.equal(m.stat.id, 'WeaponStunChanceMod');
});

// Texto real que devolvió Tesseract con las capturas de tests/fixtures (con todo su ruido).
const REAL = require('./fixtures/ocr-texts.json');
const EXPECTED = {
  'torid-crita-cariata.webp': ['Torid', 'Crita-cariata', [['WeaponDamageAmountMod', 176.5, false], ['WeaponViralDamageMod', 103.2, false], ['WeaponCritChanceMod', 178.9, false], ['WeaponStunChanceMod', 77.1, true]]],
  'torid-crita-caritis.webp': ['Torid', 'Crita-caritis', [['WeaponCritDamageMod', 127.1, false], ['WeaponViralDamageMod', 103.2, false], ['WeaponCritChanceMod', 178.9, false], ['WeaponRecoilReductionMod', 84.7, true]]],
  'torid-manti-argican.webp': ['Torid', 'Manti-argican', [['WeaponFactionDamageCorpus', 1.55, false], ['WeaponFactionDamageGrineer', 1.51, false], ['WeaponFireIterationsMod', 92.2, false], ['WeaponCritDamageMod', 105.7, true]]],
  'torid-pura-gelitox.webp': ['Torid', 'Pura-gelitox', [['WeaponToxinDamageMod', 95.1, false], ['WeaponFactionDamageInfested', 1.55, false], ['WeaponFreezeDamageMod', 103.2, false], ['WeaponReloadSpeedMod', 42.8, true]]],
  'toxocyst-dobles-hexa-saticron.webp': ['Toxocyst Dobles', 'Hexa-saticron', [['WeaponFireIterationsMod', 128.1, false], ['WeaponStunChanceMod', 98.7, false], ['WeaponCritChanceMod', 157.9, false], ['WeaponFireRateMod', 63.5, true]]],
  'verglas-manti-saticron.webp': ['Verglas', 'Manti-saticron', [['WeaponCritChanceMod', 171.5, false], ['WeaponFactionDamageCorpus', 1.56, false], ['WeaponFireIterationsMod', 106.8, false], ['WeaponFactionDamageGrineer', 0.61, true]]],
};

for (const [file, [weapon, name, lines]] of Object.entries(EXPECTED)) {
  test('texto real de ' + file, () => {
    const r = OCR.parseRivenText(REAL[file], ctx);
    assert.equal(r.weapon, weapon);
    assert.equal(r.name, name);
    assert.deepEqual(r.lines.map(l => [l.id, l.raw, l.neg]), lines);
    assert.deepEqual(r.unmatched, []);
  });
}

test('el "1" pegado al signo leído como "l" o "I" se corrige', () => {
  assert.equal(OCR.parseStatLine('-l12.2% de perforación').value, 112.2);
  assert.equal(OCR.parseStatLine('-l12.2% de perforación').sign, '-');
  assert.equal(OCR.parseStatLine('+l35.2% de calor').value, 135.2);
});

test('raya larga como signo negativo', () => {
  const p = OCR.parseStatLine('—44.3 % de cadencia de fuego');
  assert.equal(p.sign, '-');
  assert.equal(p.value, 44.3);
});

test('recorte del marco: se borra el borde de la carta y el "-" pegado a él se conserva', () => {
  const w = 100, h = 60;
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x, y) => { const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; };
  for (let y = 0; y < h; y++) { ink(8, y); ink(9, y); ink(91, y); }   // bordes del marco
  for (let x = 10; x < 16; x++) { ink(x, 30); ink(x, 31); }         // un "-" que toca el borde izquierdo
  for (let y = 25; y < 37; y++) ink(20, y);                          // un "1"
  for (let x = 0; x < 6; x++) for (let y = 0; y < h; y += 7) ink(x, y); // chispas fuera de la carta
  OCR.trimFrame(px, w, h);
  const at = (x, y) => px[(y * w + x) * 4];
  assert.equal(at(8, 10), 255);   // borde borrado
  assert.equal(at(91, 10), 255);
  assert.equal(at(2, 14), 255);   // chispas de afuera borradas
  assert.equal(at(12, 30), 0);    // el "-" sigue
  assert.equal(at(20, 30), 0);    // el "1" sigue
});

test('recorte del marco: sin bordes no se toca nada', () => {
  const w = 50, h = 40;
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let x = 2; x < 10; x++) { const i = (20 * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  const before = px.slice();
  OCR.trimFrame(px, w, h);
  assert.deepEqual(px, before);
});
