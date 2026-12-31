// Empalmes: combinaciones del juego y valor aproximado del stat empalmado.
// Al empalmar, dos stats positivos se combinan en uno nuevo que conserva el mejor de los dos rolls,
// y entra un stat al azar. La cantidad de positivos no cambia, así que el formato tampoco.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const G = isNode ? require('./grader.js') : root.RivenGrader;

  // Pantalla "Todas las posibles evoluciones" del juego.
  // Las facciones se buscan por nombre ("@Corpus") porque en melee tienen otro identificador.
  const COMBOS = [
    { group: 'Elementos', result: 'WeaponCorrosiveDamageMod', from: [['WeaponToxinDamageMod', 'WeaponElectricityDamageMod']] },
    { group: 'Elementos', result: 'WeaponBlastDamageMod', from: [['WeaponFireDamageMod', 'WeaponFreezeDamageMod']] },
    { group: 'Elementos', result: 'WeaponGasDamageMod', from: [['WeaponToxinDamageMod', 'WeaponFireDamageMod']] },
    { group: 'Elementos', result: 'WeaponMagneticDamageMod', from: [['WeaponElectricityDamageMod', 'WeaponFreezeDamageMod']] },
    { group: 'Elementos', result: 'WeaponRadiationDamageMod', from: [['WeaponFireDamageMod', 'WeaponElectricityDamageMod']] },
    { group: 'Elementos', result: 'WeaponViralDamageMod', from: [['WeaponToxinDamageMod', 'WeaponFreezeDamageMod']] },
    { group: 'Facciones', result: 'WeaponFactionDamageTechrot', from: [['@Corpus', '@Infested']] },
    { group: 'Facciones', result: 'WeaponFactionDamageOrokin', from: [['@Grineer', '@Corpus']] },
    { group: 'Facciones', result: 'WeaponFactionDamageScaldra', from: [['@Infested', '@Grineer']] },
    { group: 'Daño', result: 'WeaponWeakpointDamage', from: [['WeaponDamageAmountMod', 'WeaponZoomFovMod'], ['WeaponDamageAmountMod', 'WeaponFireIterationsMod']] },
    { group: 'Daño', result: 'WeaponWeakpointCriticalChance', from: [['WeaponCritChanceMod', 'WeaponZoomFovMod'], ['WeaponCritChanceMod', 'WeaponFireIterationsMod']] },
    { group: 'Daño', result: 'WeaponStatusDamage', from: [['WeaponDamageAmountMod', 'WeaponStunChanceMod'], ['WeaponMeleeDamageMod', 'WeaponStunChanceMod']] },
    { group: 'Munición', result: 'WeaponAmmoEfficiency', from: [['WeaponClipMaxMod', 'WeaponReloadSpeedMod'], ['WeaponRecoilReductionMod', 'WeaponAmmoMaxMod']] },
    { group: 'Munición', result: 'WeaponMagazineReloadHolstered', from: [['WeaponAmmoMaxMod', 'WeaponReloadSpeedMod'], ['WeaponAmmoMaxMod', 'WeaponClipMaxMod']] },
    { group: 'Cuerpo a cuerpo', result: 'WeaponMeleeSlamDamageMod', from: [['WeaponMeleeDamageMod', 'WeaponFireRateMod']] },
    { group: 'Cuerpo a cuerpo', result: 'WeaponMeleeHeavyAttackDamageMod', from: [['WeaponMeleeComboEfficiencyMod', 'WeaponMeleeComboBonusOnHitMod']] },
    { group: 'Cuerpo a cuerpo', result: 'WeaponMeleeHeavyAttackChargeMod', from: [['WeaponMeleeComboEfficiencyMod', 'ComboDurationMod']] },
    { group: 'Cuerpo a cuerpo', result: 'WeaponMeleeParryAngleMod', from: [['WeaponFireRateMod', 'WeaponMeleeRangeIncMod']] },
  ];

  function resolve(key, stats) {
    if (key.charAt(0) === '@') return stats.find(s => s.unit === 'x' && s.name === 'Damage to ' + key.slice(1)) || null;
    return stats.find(s => s.id === key) || null;
  }

  // Combinaciones posibles para un tipo de riven, con los stats ya resueltos.
  function combosFor(stats) {
    const out = [];
    for (const c of COMBOS) {
      const result = resolve(c.result, stats);
      if (!result) continue;
      const pairs = c.from.map(p => p.map(k => resolve(k, stats))).filter(p => p[0] && p[1]);
      if (pairs.length) out.push({ group: c.group, result, pairs });
    }
    return out;
  }

  /**
   * Empalmes que puede hacer un riven ya calificado y el valor aproximado del stat que saldría.
   * res: resultado de gradeRiven (con isNegative en cada resultado)
   * opts: { stats, rank, disposition }
   */
  function spliceOptions(res, opts) {
    const pos = res.results.filter(r => !r.isNegative && !r.outOfRange);
    const has = id => pos.find(r => r.stat.id === id);
    const fmt = G.FORMATS[res.format];
    const rank = opts.rank == null ? 8 : opts.rank;
    const disp = opts.disposition || G.DEFAULT_DISPOSITION;
    const out = [];
    for (const c of combosFor(opts.stats)) {
      if (res.results.some(r => r.stat.id === c.result.id)) continue; // ya lo tiene
      for (const [sa, sb] of c.pairs) {
        const a = has(sa.id), b = has(sb.id);
        if (!a || !b) continue;
        const deviation = Math.max(a.deviation, b.deviation);
        const value = c.result.base * disp * fmt.pos * (rank + 1) / 9 * (1 + deviation / 100);
        const g = G.gradeFor(deviation);
        out.push({ result: c.result, from: [a, b], value, deviation, grade: g.grade, tier: g.tier });
      }
    }
    return out;
  }

  const api = { COMBOS, combosFor, spliceOptions, resolve };
  if (isNode) module.exports = api;
  else root.RivenSplice = api;
})(typeof self !== 'undefined' ? self : this);
