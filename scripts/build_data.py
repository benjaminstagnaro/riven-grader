"""Genera js/data.js y js/weapons.js a partir del export público de Warframe.

Uso:
    python3 -I scripts/build_data.py carpeta_con_export

La carpeta debe tener ExportUpgrades.json, ExportWeapons.json, dict.en.json y dict.es.json.

Fuente del export: https://github.com/calamity-inc/warframe-public-export-plus
"""
import json
import os
import re
import sys

RIVENS = {
    "rifle": "LotusRifleRandomModRare",
    "shotgun": "LotusShotgunRandomModRare",
    "pistol": "LotusPistolRandomModRare",
    "archgun": "LotusArchgunRandomModRare",
    "melee": "PlayerMeleeWeaponRandomModRare",
    "kitgun": "LotusModularPistolRandomModRare",
    "zaw": "LotusModularMeleeRandomModRare",
}

# tag -> (nombre en inglés, como aparece en el juego, unidad)
# unidad: "%" porcentaje, "m" metros, "s" segundos, "" número, "x" multiplicador de facción
NAMES = {
    "WeaponDamageAmountMod": ("Damage", "%"),
    "WeaponMeleeDamageMod": ("Melee Damage", "%"),
    "WeaponCritChanceMod": ("Critical Chance", "%"),
    "WeaponCritDamageMod": ("Critical Damage", "%"),
    "WeaponFireIterationsMod": ("Multishot", "%"),
    "WeaponFireRateMod": ("Fire Rate", "%"),
    "WeaponStunChanceMod": ("Status Chance", "%"),
    "WeaponProcTimeMod": ("Status Duration", "%"),
    "WeaponStatusDamage": ("Status Damage", "%"),
    "WeaponArmorPiercingDamageMod": ("Puncture", "%"),
    "WeaponImpactDamageMod": ("Impact", "%"),
    "WeaponSlashDamageMod": ("Slash", "%"),
    "WeaponElectricityDamageMod": ("Electricity", "%"),
    "WeaponFireDamageMod": ("Heat", "%"),
    "WeaponFreezeDamageMod": ("Cold", "%"),
    "WeaponToxinDamageMod": ("Toxin", "%"),
    "WeaponGasDamageMod": ("Gas", "%"),
    "WeaponCorrosiveDamageMod": ("Corrosive", "%"),
    "WeaponViralDamageMod": ("Viral", "%"),
    "WeaponRadiationDamageMod": ("Radiation", "%"),
    "WeaponBlastDamageMod": ("Blast", "%"),
    "WeaponMagneticDamageMod": ("Magnetic", "%"),
    "WeaponAmmoMaxMod": ("Ammo Maximum", "%"),
    "WeaponClipMaxMod": ("Magazine Capacity", "%"),
    "WeaponReloadSpeedMod": ("Reload Speed", "%"),
    "WeaponProjectileSpeedMod": ("Projectile Speed", "%"),
    "WeaponPunctureDepthMod": ("Punch Through", "m"),
    "WeaponRecoilReductionMod": ("Weapon Recoil", "%"),
    "WeaponZoomFovMod": ("Zoom", "%"),
    "WeaponFactionDamageCorpus": ("Damage to Corpus", "x"),
    "WeaponFactionDamageGrineer": ("Damage to Grineer", "x"),
    "WeaponFactionDamageInfested": ("Damage to Infested", "x"),
    "WeaponFactionDamageOrokin": ("Damage to Corrupted", "x"),
    "WeaponFactionDamageTechrot": ("Damage to Techrot", "x"),
    "WeaponFactionDamageScaldra": ("Damage to Scaldra", "x"),
    "WeaponMeleeFactionDamageCorpus": ("Damage to Corpus", "x"),
    "WeaponMeleeFactionDamageGrineer": ("Damage to Grineer", "x"),
    "WeaponMeleeFactionDamageInfested": ("Damage to Infested", "x"),
    "WeaponWeakpointDamage": ("Weak Point Damage", "%"),
    "WeaponWeakpointCriticalChance": ("Weak Point Critical Chance", "%"),
    "WeaponAmmoEfficiency": ("Ammo Efficiency", "%"),
    "WeaponMagazineReloadHolstered": ("Holster Reload Rate", "%"),
    "ComboDurationMod": ("Combo Duration", "s"),
    "SlideAttackCritChanceMod": ("Critical Chance for Slide Attack", "%"),
    "WeaponMeleeRangeIncMod": ("Range", "m"),
    "WeaponMeleeFinisherDamageMod": ("Finisher Damage", "%"),
    "WeaponMeleeComboEfficiencyMod": ("Heavy Attack Efficiency", "%"),
    "WeaponMeleeComboInitialBonusMod": ("Initial Combo", ""),
    "WeaponMeleeComboPointsOnHitMod": ("Chance to Gain Combo Count", "%"),
    "WeaponMeleeComboBonusOnHitMod": ("Additional Combo Count Chance", "%"),
    "WeaponMeleeHeavyAttackDamageMod": ("Melee Damage on Heavy Attack", "%"),
    "WeaponMeleeHeavyAttackChargeMod": ("Heavy Attack Wind Up", "%"),
    "WeaponMeleeParryAngleMod": ("Parry Angle", "%"),
    "WeaponMeleeSlamDamageMod": ("Slam Attack Damage", "%"),
}

MELEE_RENAMES = {
    "WeaponFireRateMod": "Attack Speed",
    "WeaponCritChanceMod": "Critical Chance (x2 for Heavy Attacks)",
}

# Rasgos con valor plano: el valor de rango 8 es value * 90 (no * 9000)
FLAT = {"WeaponPunctureDepthMod", "ComboDurationMod", "WeaponMeleeRangeIncMod",
        "WeaponMeleeComboInitialBonusMod"}

# Rasgos cuyo número en el juego va con el signo invertido (un positivo se ve "-93.3%")
INVERTED = {"WeaponRecoilReductionMod"}

# Corrección manual: la tabla actual de la wiki (dic 2026) da 180% base para Impact/Puncture/Slash
# en todos los tipos de arma (182.2% a 222.8% en 3P1N), aunque el export marca 0.0133 (120%).
# Comprobado con un riven real de Furis: +203.5% de perforación en 3P1N.
PHYSICAL = {"WeaponArmorPiercingDamageMod", "WeaponImpactDamageMod", "WeaponSlashDamageMod"}
OVERRIDES = {(cls, tag): 180.0 for cls in RIVENS for tag in PHYSICAL}


KITGUNS = ["Catchmoon", "Gaze", "Rattleguts", "Tombfinger", "Sporelacer", "Vermisplicer"]
ZAWS = ["Balla", "Cyath", "Dehtat", "Dokrahm", "Kronsh", "Mewan", "Ooltha", "Rabvee", "Sepfahn",
        "Plague Keewar", "Plague Kripath"]
CATEGORY = {"LongGuns": "rifle", "Pistols": "pistol", "Melee": "melee", "SpaceGuns": "archgun"}


def label(text):
    """'|val|% de <DT_FIRE_COLOR>calor' -> '% de calor' (lo que se ve en la carta, sin el número)."""
    text = re.sub(r"<[^>]+>", "", text or "")
    text = re.sub(r"\|[A-Z0-9]+\|", "", text, flags=re.I)
    return re.sub(r"\s+", " ", text).strip()


def build_weapons(folder, en, es):
    weapons = json.load(open(os.path.join(folder, "ExportWeapons.json"), encoding="utf-8"))
    out = {}
    for v in weapons.values():
        cat = v.get("productCategory")
        cls = CATEGORY.get(cat)
        if cat == "SentinelWeapons":  # armas de sentinela: el riven sigue el tipo de arma
            cls = {"SHOTGUN": "shotgun", "MELEE": "melee"}.get(v.get("holsterCategory"), "rifle")
        if not cls or not v.get("omegaAttenuation"):
            continue
        name = en.get(v["name"])
        if not name:
            continue
        if cls == "rifle" and v.get("holsterCategory") == "SHOTGUN":
            cls = "shotgun"
        out[name] = cls
        # nombre en español, como sale en la carta con el juego en español ("Toxocyst Dobles")
        if es.get(v["name"]):
            out[es[v["name"]]] = cls
    for n in KITGUNS:
        out[n] = "kitgun"
    for n in ZAWS:
        out[n] = "zaw"
    return sorted(([n, c] for n, c in out.items()), key=lambda x: x[0])


def main(folder):
    data = json.load(open(os.path.join(folder, "ExportUpgrades.json"), encoding="utf-8"))
    en = json.load(open(os.path.join(folder, "dict.en.json"), encoding="utf-8"))
    es = json.load(open(os.path.join(folder, "dict.es.json"), encoding="utf-8"))
    out = {}
    for cls, key in RIVENS.items():
        entry = data["/Lotus/Upgrades/Mods/Randomized/" + key]
        stats = []
        for e in entry["upgradeEntries"]:
            tag = e["tag"]
            name, unit = NAMES[tag]
            if cls in ("melee", "zaw"):
                name = MELEE_RENAMES.get(tag, name)
            v = abs(e["upgradeValues"][0]["value"])
            base = v * 90 if tag in FLAT else v * 9000
            base = OVERRIDES.get((cls, tag), base)
            if unit == "x":
                base = v * 9000  # se muestra como x1.xx, el número interno es el %
            loc = e["upgradeValues"][0].get("locTag")
            stats.append({
                "id": tag,
                "en": label(en.get(loc)),
                "es": label(es.get(loc)),
                "pre": en.get(e.get("prefixTag", ""), ""),
                "suf": en.get(e.get("suffixTag", ""), ""),
                "name": name,
                "unit": unit,
                "base": round(base, 3),
                "pos": bool(e.get("canBeBuff")),
                "neg": bool(e.get("canBeCurse")),
                "splice": bool(e.get("isAdvancedTrait")),
                "inverted": tag in INVERTED,
            })
        stats.sort(key=lambda s: (s["splice"], s["name"]))
        out[cls] = stats

    js = ("// Generado por scripts/build_data.py desde el export público de Warframe.\n"
          "// No editar a mano: vuelve a ejecutar el script.\n"
          "(function (root) {\n"
          "  const RIVEN_DATA = " + json.dumps(out, indent=2, ensure_ascii=False) + ";\n"
          "  if (typeof module !== 'undefined' && module.exports) module.exports = RIVEN_DATA;\n"
          "  else root.RIVEN_DATA = RIVEN_DATA;\n"
          "})(typeof self !== 'undefined' ? self : this);\n")
    open("js/data.js", "w", encoding="utf-8").write(js)
    print({k: len(v) for k, v in out.items()})

    weapons = build_weapons(folder, en, es)
    js = ("// Generado por scripts/build_data.py: nombre del arma (inglés y español) -> tipo de riven.\n"
          "(function (root) {\n"
          "  const RIVEN_WEAPONS = " + json.dumps(weapons, ensure_ascii=False) + ";\n"
          "  if (typeof module !== 'undefined' && module.exports) module.exports = RIVEN_WEAPONS;\n"
          "  else root.RIVEN_WEAPONS = RIVEN_WEAPONS;\n"
          "})(typeof self !== 'undefined' ? self : this);\n")
    open("js/weapons.js", "w", encoding="utf-8").write(js)
    print(len(weapons), "armas")


if __name__ == "__main__":
    main(sys.argv[1])
