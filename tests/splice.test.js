// Empalmes: combinaciones del juego y valor aproximado del stat empalmado.
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../js/data.js');
const G = require('../js/grader.js');
const S = require('../js/splice.js');

const stat = (cls, id) => DATA[cls].find(s => s.id === id);

test('captura real: Daga Oscura (rango 0) calor + toxina -> gas +12.1%', () => {
  // Daga Oscura Acri-toxipha: +11.5% calor, +12.3% daño crítico, +12.1% toxina, -0.2 alcance
  const lines = [
    { stat: stat('melee', 'WeaponFireDamageMod'), raw: 11.5, isNegative: false },
    { stat: stat('melee', 'WeaponCritDamageMod'), raw: 12.3, isNegative: false },
    { stat: stat('melee', 'WeaponToxinDamageMod'), raw: 12.1, isNegative: false },
    { stat: stat('melee', 'WeaponMeleeRangeIncMod'), raw: 0.2, isNegative: true },
  ];
  const res = G.gradeRiven(lines, { rank: 0 });
  res.results.forEach((r, i) => { r.isNegative = lines[i].isNegative; });
  const opts = S.spliceOptions(res, { stats: DATA.melee, rank: 0 });
  const gas = opts.find(o => o.result.id === 'WeaponGasDamageMod');
  assert.ok(gas, 'aparece el empalme a gas');
  assert.ok(Math.abs(gas.value - 12.1) < 0.05, 'el juego mostró +12.1%, calculado ' + gas.value.toFixed(2));
  assert.equal(opts.length, 1);
});

test('el stat empalmado conserva el mejor de los dos rolls', () => {
  const lines = [
    { stat: stat('rifle', 'WeaponToxinDamageMod'), raw: 95.1, isNegative: false },   // C
    { stat: stat('rifle', 'WeaponFreezeDamageMod'), raw: 110.0, isNegative: false },  // casi máximo
    { stat: stat('rifle', 'WeaponCritChanceMod'), raw: 170, isNegative: false },
    { stat: stat('rifle', 'WeaponZoomFovMod'), raw: 50, isNegative: true },
  ];
  const res = G.gradeRiven(lines, { rank: 8 });
  res.results.forEach((r, i) => { r.isNegative = lines[i].isNegative; });
  const viral = S.spliceOptions(res, { stats: DATA.rifle, rank: 8 }).find(o => o.result.id === 'WeaponViralDamageMod');
  assert.equal(viral.from.length, 2);
  assert.equal(viral.deviation, res.results[1].deviation);
  assert.equal(viral.grade, res.results[1].grade);
});

test('combinaciones por tipo de arma', () => {
  const melee = S.combosFor(DATA.melee).map(c => c.result.id);
  assert.ok(melee.includes('WeaponMeleeSlamDamageMod'));
  assert.ok(melee.includes('WeaponFactionDamageTechrot'));
  assert.ok(!melee.includes('WeaponWeakpointDamage'));
  const rifle = S.combosFor(DATA.rifle).map(c => c.result.id);
  assert.ok(rifle.includes('WeaponWeakpointDamage'));
  assert.ok(!rifle.includes('WeaponMeleeSlamDamageMod'));
  // en melee las facciones tienen otro identificador, pero se reconocen igual
  const techrot = S.combosFor(DATA.melee).find(c => c.result.id === 'WeaponFactionDamageTechrot');
  assert.deepEqual(techrot.pairs[0].map(s => s.id), ['WeaponMeleeFactionDamageCorpus', 'WeaponMeleeFactionDamageInfested']);
});

test('no ofrece empalmar a un stat que el riven ya tiene', () => {
  const lines = [
    { stat: stat('rifle', 'WeaponToxinDamageMod'), raw: 101, isNegative: false },
    { stat: stat('rifle', 'WeaponFreezeDamageMod'), raw: 101, isNegative: false },
    { stat: stat('rifle', 'WeaponViralDamageMod'), raw: 101, isNegative: false },
  ];
  const res = G.gradeRiven(lines, { rank: 8 });
  res.results.forEach(r => { r.isNegative = false; });
  assert.equal(S.spliceOptions(res, { stats: DATA.rifle, rank: 8 }).filter(o => o.result.id === 'WeaponViralDamageMod').length, 0);
});
