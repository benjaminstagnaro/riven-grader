// Pruebas con rolls reales calificados por el bot Cat (Acceltra, disposición 1.20, formato 3P1N).
// Ejecutar: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../js/data.js');
const G = require('../js/grader.js');

const rifle = id => DATA.rifle.find(s => s.id === id);

const CAT_EXAMPLES = [
  // [stat, valor, negativo?, desviación de Cat, nota de Cat]
  ['WeaponFactionDamageInfested', 54.0, false, 6.67, 'A'],
  ['WeaponReloadSpeedMod', 59.3, false, 5.42, 'A'],
  ['WeaponZoomFovMod', 62.5, false, -7.39, 'C'],
  ['WeaponElectricityDamageMod', 95.9, false, -5.28, 'C'],
  ['WeaponRecoilReductionMod', 93.3, false, -7.85, 'C'],
  ['WeaponToxinDamageMod', 91.7, false, -9.43, 'C'],
  ['WeaponCritChanceMod', 123.2, true, -8.73, 'C'],
  ['WeaponProjectileSpeedMod', 86.0, true, 6.17, 'A'],
];

for (const [id, value, neg, dev, grade] of CAT_EXAMPLES) {
  test(`coincide con Cat: ${id} ${neg ? '-' : '+'}${value}`, () => {
    const r = G.gradeStat(rifle(id), value, { format: '3P1N', isNegative: neg });
    assert.ok(Math.abs(r.deviation - dev) < 0.05, `desviación ${r.deviation.toFixed(2)} vs Cat ${dev}`);
    assert.equal(r.grade, grade);
    assert.equal(r.outOfRange, false);
  });
}

test('rangos de la wiki: Damage de rifle 3P1N es 167.1% a 204.2%', () => {
  const r = G.gradeStat(rifle('WeaponDamageAmountMod'), 180, { format: '3P1N', isNegative: false });
  assert.equal(r.min.toFixed(1), '167.1');
  assert.equal(r.max.toFixed(1), '204.2');
});

test('rangos de la wiki: Melee Damage 2P1N es 220.1% a 269.0%', () => {
  const s = DATA.melee.find(x => x.id === 'WeaponMeleeDamageMod');
  const r = G.gradeStat(s, 250, { format: '2P1N', isNegative: false });
  assert.equal(r.min.toFixed(1), '220.1');
  assert.equal(r.max.toFixed(1), '269.0');
});

test('rangos de la wiki: Combo Duration 3P1N es 8.2s a 10.0s', () => {
  const s = DATA.melee.find(x => x.id === 'ComboDurationMod');
  const r = G.gradeStat(s, 9, { format: '3P1N', isNegative: false });
  assert.equal(r.min.toFixed(1), '8.2');
  assert.equal(r.max.toFixed(1), '10.0');
});

test('un máximo exacto es S+ y un mínimo exacto es F', () => {
  const s = rifle('WeaponCritChanceMod');
  assert.equal(G.gradeStat(s, 185.6, { format: '3P1N', isNegative: false }).grade, 'S+');
  assert.equal(G.gradeStat(s, 151.9, { format: '3P1N', isNegative: false }).grade, 'F');
});

test('Punch Through: 3.3 m está en rango y avisa el margen por redondeo', () => {
  const r = G.gradeStat(rifle('WeaponPunctureDepthMod'), 3.3, { format: '3P1N', isNegative: false });
  assert.equal(r.outOfRange, false);
  assert.equal(r.grade, 'S');
  assert.ok(r.uncertainty > 1.5);
});

test('facción escrita como x1.54 equivale a 54', () => {
  const s = rifle('WeaponFactionDamageInfested');
  assert.ok(Math.abs(G.normalizeValue(s, '1.54', false) - 54) < 1e-9);
  assert.ok(Math.abs(G.normalizeValue(s, 'x0.57'.replace('x', ''), true) - 43) < 1e-9);
});

test('un valor imposible se marca fuera de rango', () => {
  const r = G.gradeStat(rifle('WeaponCritChanceMod'), 250, { format: '3P1N', isNegative: false });
  assert.equal(r.outOfRange, true);
});

test('detecta el formato y rechaza combinaciones inválidas', () => {
  const s = rifle('WeaponCritChanceMod');
  const ok = G.gradeRiven([
    { stat: s, raw: 170, isNegative: false },
    { stat: rifle('WeaponCritDamageMod'), raw: 140, isNegative: false },
    { stat: rifle('WeaponZoomFovMod'), raw: 50, isNegative: true },
  ]);
  assert.equal(ok.format, '2P1N');
  const bad = G.gradeRiven([{ stat: s, raw: 170, isNegative: false }]);
  assert.ok(bad.error);
});

test('valores de 3P1N metidos como 3P0N quedan fuera de rango', () => {
  const r = G.gradeRiven([
    { stat: rifle('WeaponCritChanceMod'), raw: 185.0, isNegative: false },
    { stat: rifle('WeaponCritDamageMod'), raw: 147.5, isNegative: false },
    { stat: rifle('WeaponDamageAmountMod'), raw: 203, isNegative: false },
  ]);
  assert.equal(r.format, '3P0N');
  // 3P0N usa 0.75: CC máx = 150*1.2*0.75*1.1 = 148.5, así que 185 está fuera de rango
  assert.ok(r.results[0].outOfRange);
});

test('god roll: todos los positivos en S o S+', () => {
  const r = G.gradeRiven([
    { stat: rifle('WeaponCritChanceMod'), raw: 185.0, isNegative: false },
    { stat: rifle('WeaponCritDamageMod'), raw: 147.5, isNegative: false },
    { stat: rifle('WeaponDamageAmountMod'), raw: 201, isNegative: false },
    { stat: rifle('WeaponZoomFovMod'), raw: 49, isNegative: true },
  ]);
  assert.equal(r.format, '3P1N');
  assert.equal(r.godRoll, true);
  assert.equal(r.results[3].negativeImpact, 'suave');
});

test('respaldo: exportar e importar sin duplicar', () => {
  const mem = {};
  global.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
  delete require.cache[require.resolve('../js/storage.js')];
  const S = require('../js/storage.js');
  const r = { name: 'Critatis', weapon: 'Torid', cls: 'rifle', rank: 8, lines: [{ id: 'WeaponCritChanceMod', raw: 170, neg: false }, { id: 'WeaponCritDamageMod', raw: 140, neg: false }] };
  S.save(r);
  const text = S.exportText();
  assert.deepEqual(S.importText(text), { added: 0, skipped: 1 });
  mem[S.KEY] = '[]';
  assert.deepEqual(S.importText(text), { added: 1, skipped: 0 });
  assert.ok(S.importText('hola').error);
  delete global.localStorage;
});
