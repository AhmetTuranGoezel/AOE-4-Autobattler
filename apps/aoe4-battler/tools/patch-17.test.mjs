import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyBuffs, applyRosterTech, calcWeaponDamage, effectiveUnitCost } from "../src/shared/combat.js";
import { applyBundledDamageToTeam, createTrackedTeamHealth } from "../src/shared/health-tracking.js";

const json = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const units = json("units_restructured.json");
const index = json("units_index.json");
const stats = (name, age) => units[name].weapons.primary.ages[age];

test("Raiders roster and group assignments match both new civilization selectors", () => {
  const expected = {
    Scots: ["Border Reiver", "Cateran", "Gallowglass", "Ghillie", "Highland Archer", "Highland Cattle", "Kirkman", "Pikeman", "Tacksman"],
    Vikings: ["Berserker", "Bondi", "Drakkar", "Fishing Knarr", "Hirdman", "Jylland Knight", "Longship", "Shield Maiden", "Sk\u00e5ne Crossbowmen", "V\u00f6lur"],
  };
  for (const [civ, names] of Object.entries(expected)) {
    for (const name of names) assert.ok(index.unitsByCiv[civ].includes(name), name);
    assert.ok(!index.unitsByCiv[civ].includes("Spearman"));
  }
  assert.equal(index.units["Longship"].category, "Naval");
  assert.equal(index.units["Border Reiver"].category, "Ranged Cavalry");
  assert.equal(index.units["V\u00f6lur"].category, "Support");
  assert.equal(calcWeaponDamage("none", 100, {}, [], {}), 0);
});

test("17.0 age-specific balance and siege health", () => {
  assert.deepEqual([3, 4].map(a => stats("Sk\u00e5ne Crossbowmen", a).bonus.Heavy), [9, 11]);
  assert.deepEqual([2, 3, 4].map(a => stats("Iron Pagoda", a).hp), [210, 255, 295]);
  assert.deepEqual([2, 3, 4].map(a => stats("Bed Crossbow", a).bonus["Melee Infantry"]), [6, 6, 7]);
  assert.deepEqual([3, 4].map(a => stats("Jannisary", a).bonus.Cavalry), [10, 12]);
  assert.equal(stats("Ozutsu", 3).attack + stats("Ozutsu", 3).bonus.Building, 104);
  for (const [name, hp] of [["Battering Ram", 410], ["Cheirosiphon", 330]]) {
    for (const age of index.units[name].ages) assert.equal(stats(name, age).hp, hp);
  }
  assert.equal(units["Sipahi"].weapons.primary.range, 0.6);
  assert.ok(units["Condottiero"].tags.includes("Heavy"));
});

test("conditional upgrades use their real expiry, age and cost rather than changing unrelated buffs", () => {
  const unit = {
    stats: { hp: 100, attack: 20, meleeArmor: 2, rangedArmor: 3, attackSpeed: 1 },
    buffs: { attackPct: 25, attackPctDur: 0, meleeArmor: 2, rangedArmor: 2, armorDur: 0 },
    effects: {},
  };
  applyRosterTech(unit.effects, "Inspiration Bonus|attack", 3);
  applyRosterTech(unit.effects, "Inspiration Bonus|armor", 3);
  assert.equal(applyBuffs(unit, 89.9).attack, 25);
  assert.equal(applyBuffs(unit, 90).attack, 23);
  assert.equal(applyBuffs(unit, 90).meleeArmor, 3);
  const rates = [1, 2, 3, 4].map(age => {
    const effects = {};
    applyRosterTech(effects, "Field Work|hitpoints", age);
    return effects.passiveRegen.hps;
  });
  assert.deepEqual(rates, [0.5, 0.8, 2, 3]);
  assert.deepEqual(effectiveUnitCost(units.Torguud.costs, true), { food: 75, stone: 85 });
});

test("Iron Pagoda's far splash is one fifth of the main hit", () => {
  const team = { ...createTrackedTeamHealth(2, 100), units: 2, stats: { hp: 100 } };
  const fx = units["Iron Pagoda"].effects.aoeFalloff;
  const result = applyBundledDamageToTeam(team, 20, 1, false, 1, false, fx.unitsHit, fx.farMultiplier);
  assert.equal(result.dealt, 24);
});
