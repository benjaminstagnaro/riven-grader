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
