// Nombres clave: se comprueban con rivens reales (capturas en tests/fixtures).
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../js/data.js');
const G = require('../js/grader.js');
const N = require('../js/names.js');

const stat = id => DATA.rifle.find(s => s.id === id);

// [nombre en el juego, [stat, valor, negativo?]...]
const REAL = [
  ['Manti-saticron', [['WeaponCritChanceMod', 171.5], ['WeaponFactionDamageCorpus', '1.56'], ['WeaponFireIterationsMod', 106.8], ['WeaponFactionDamageGrineer', '0.61', true]]],
  ['Crita-caritis', [['WeaponCritDamageMod', 127.1], ['WeaponViralDamageMod', 103.2], ['WeaponCritChanceMod', 178.9], ['WeaponRecoilReductionMod', 84.7, true]]],
  ['Crita-cariata', [['WeaponDamageAmountMod', 176.5], ['WeaponViralDamageMod', 103.2], ['WeaponCritChanceMod', 178.9], ['WeaponStunChanceMod', 77.1, true]]],
  ['Pura-gelitox', [['WeaponToxinDamageMod', 95.1], ['WeaponFactionDamageInfested', '1.55'], ['WeaponFreezeDamageMod', 103.2], ['WeaponReloadSpeedMod', 42.8, true]]],
  ['Manti-argican', [['WeaponFactionDamageCorpus', '1.55'], ['WeaponFactionDamageGrineer', '1.51'], ['WeaponFireIterationsMod', 92.2], ['WeaponCritDamageMod', 105.7, true]]],
];

for (const [name, lines] of REAL) {
  test('el nombre sale del orden de los rolls: ' + name, () => {
    const riven = lines.map(([id, raw, neg]) => ({ stat: stat(id), raw, isNegative: !!neg }));
    const res = G.gradeRiven(riven, {});
    assert.equal(res.format, '3P1N');
    assert.ok(res.results.every(r => !r.outOfRange), 'todos en rango');
    const pos = res.results.filter((r, i) => !riven[i].isNegative).sort((a, b) => b.deviation - a.deviation);
    assert.equal(N.rivenName(pos.map(r => r.stat)), name);
  });

  test('el nombre se descompone en sus stats: ' + name, () => {
    const posIds = lines.filter(l => !l[2]).map(l => l[0]).sort().join();
    const seqs = N.decompose(name, DATA.rifle);
    assert.ok(seqs.some(s => s.slice().sort().join() === posIds));
  });
}

test('pistola: Toxocyst Dobles Hexa-saticron', () => {
  const p = id => DATA.pistol.find(s => s.id === id);
  const riven = [['WeaponFireIterationsMod', 128.1], ['WeaponStunChanceMod', 98.7], ['WeaponCritChanceMod', 157.9], ['WeaponFireRateMod', 63.5, true]]
    .map(([id, raw, neg]) => ({ stat: p(id), raw, isNegative: !!neg }));
  const res = G.gradeRiven(riven, {});
  assert.ok(res.results.every(r => !r.outOfRange));
  const pos = res.results.filter((r, i) => !riven[i].isNegative).sort((a, b) => b.deviation - a.deviation);
  assert.equal(N.rivenName(pos.map(r => r.stat)), 'Hexa-saticron');
});

test('ejemplo de la wiki: Sati-critaata', () => {
  const s = ['WeaponFireIterationsMod', 'WeaponCritChanceMod', 'WeaponDamageAmountMod'].map(stat);
  assert.equal(N.rivenName(s), 'Sati-critaata');
});

test('dos positivos: núcleo + sufijo', () => {
  assert.equal(N.rivenName([stat('WeaponCritChanceMod'), stat('WeaponCritDamageMod')]), 'Critatis');
  assert.equal(N.allNames([stat('WeaponCritChanceMod'), stat('WeaponCritDamageMod')]).length, 2);
});

test('nombre inválido no se descompone', () => {
  assert.deepEqual(N.decompose('Hola-mundo', DATA.rifle), []);
});

test('rango deducido: riven al máximo da 8', () => {
  const riven = REAL[1][1].map(([id, raw, neg]) => ({ stat: stat(id), raw, isNegative: !!neg }));
  assert.equal(G.inferRank(riven, {}), 8);
});

test('rango deducido: valores de rango 0', () => {
  const riven = REAL[1][1].map(([id, raw, neg]) => ({ stat: stat(id), raw: Number(String(raw)) / 9, isNegative: !!neg }));
  riven.forEach(l => { if (l.stat.unit === 'x') l.raw = l.raw; });
  assert.equal(G.inferRank(riven, {}), 0);
});
