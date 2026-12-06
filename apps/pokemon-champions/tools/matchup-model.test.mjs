import assert from "node:assert/strict";
import fs from "node:fs";
import {
  computeDamage, effectivePower, evaluateMove, evaluateBuildMatchup,
  buildStats, buildSpeed, simKO,
} from "../src/matchup-model.js";
import { statsFor } from "../src/effective-stats.js";

const data = JSON.parse(fs.readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const calcSource = fs.readFileSync(new URL("../src/calc-view.js", import.meta.url), "utf8");
const mid = name => Number(Object.keys(data.moves).find(id => data.moves[id].name === name));
const build = (slug, names, extra = {}) => ({ slug, ability: null, item: "none", nature: "serious",
  spread: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, moves: names.map(mid), ...extra });
const pct = row => [Math.round(row.minPct), Math.round(row.maxPct)];
const steelix = build("steelix", ["Heavy Slam"]);
const floette = build("floette-mega", ["Moonblast"]);

// These are the pre-extraction Damage browser regressions, not targets chosen
// to improve recommendation rankings. A change to either consumer's numerical
// path must retain these exact displayed ranges.
assert.deepEqual(pct(evaluateBuildMatchup(steelix, floette, data).best), [60, 72]);
assert.deepEqual(pct(evaluateBuildMatchup({ ...steelix, item: "metal-coat" }, floette, data).best), [72, 87]);
const sirfetchd = build("sirfetchd", ["Leaf Blade"]), rotom = build("rotom-wash", ["Hydro Pump"]);
const leaf = evaluateBuildMatchup(sirfetchd, rotom, data).best;
assert.ok(evaluateBuildMatchup({ ...sirfetchd, item: "leek" }, rotom, data).best.expected > leaf.expected);

// The Damage UI delegates its forward calculation rather than retaining an
// independent formula. Keep this structural guard alongside golden numbers.
assert.match(calcSource, /from "\.\/matchup-model\.js"/);
assert.match(calcSource, /const evalMove = \(\.\.\.args\) => evaluateMove\(\.\.\.args, data, eb\)/);
assert.doesNotMatch(calcSource, /function computeDamage\(/);
assert.doesNotMatch(calcSource, /function effectivePower\(/);

const core = computeDamage({ level: 50, power: 80, atk: 105, def: 107,
  type: 2, stab: 1.5, weather: 1, crit: 1, burn: 1, other: 1 });
assert.deepEqual([core.min, core.max], [90, 108]);
assert.equal(core.rolls.length, 16);
assert.equal(simKO(100, 100, { absorb: true }), 2);
assert.equal(simKO(50, 50, { leftovers: true }), 3);

// Exact spread/Nature conversion, weather and speed items reuse the same Lv50
// convention as Damage. No auto-Nature or illegal independent max-stat preset.
assert.deepEqual(buildStats(steelix, data), { hp: 150, atk: 105, def: 220, spa: 75, spd: 85, spe: 50 });
assert.equal(buildStats({ ...steelix, nature: "adamant", spread: { atk: 32 } }, data).atk, 150);
assert.equal(buildSpeed({ ...steelix, item: "choice-scarf" }, data), 75);
assert.equal(buildSpeed(steelix, data, { tailwind: true }), 100);
assert.equal(buildSpeed(steelix, data, { userStatus: "par" }), 25);
const ludicolo = build("ludicolo", ["Hydro Pump"], { ability: "swift-swim" });
if (data.pokemon.some(mon => mon.slug === ludicolo.slug)) {
  assert.equal(buildSpeed(ludicolo, data, { weather: "rain" }), 2 * buildSpeed(ludicolo, data));
}

// Typed immunity, abilities, actual move power and spread properties are part
// of the shared engine, not a type-only recommendation heuristic.
const garchomp = build("garchomp", ["Earthquake"]);
const eelektross = build("eelektross", ["Thunderbolt"], { ability: "levitate" });
assert.equal(evaluateBuildMatchup(garchomp, eelektross, data).best, null);
assert.ok(evaluateBuildMatchup({ ...garchomp, ability: "mold-breaker" }, eelektross, data).best);
const singles = evaluateBuildMatchup(garchomp, steelix, data, { doubles: false }).best;
const doubles = evaluateBuildMatchup(garchomp, steelix, data, { doubles: true }).best;
assert.ok(singles.maxPct > doubles.maxPct);
assert.equal(effectivePower(data.moves[mid("Heavy Slam")], { userWeight: 400, targetWeight: 100 }).bp, 100);

// The patch changes expected output via accuracy, not damage on a hit.
const rockId = mid("Rock Slide");
const rockAttacker = build("garchomp", ["Rock Slide"]);
const patchedRock = evaluateBuildMatchup(rockAttacker, steelix, data).best;
const priorRules = { ...data, moves: { ...data.moves, [rockId]: { ...data.moves[rockId], accuracy: 90 } } };
const priorRock = evaluateBuildMatchup(rockAttacker, steelix, priorRules).best;
assert.equal(patchedRock.acc, 95);
assert.deepEqual([patchedRock.minPct, patchedRock.maxPct], [priorRock.minPct, priorRock.maxPct]);
assert.ok(Math.abs(patchedRock.expected / priorRock.expected - 95 / 90) < 1e-12);
// A new move is usable by the exact learned form in the shared evaluator.
const umbreon = build("umbreon", ["Play Rough"]);
assert.equal(evaluateBuildMatchup(umbreon, garchomp, data).best.mv.name, "Play Rough");

// An unselected or non-learnable attack cannot create imagined pressure.
assert.equal(evaluateBuildMatchup({ ...steelix, moves: [] }, floette, data).best, null);
assert.equal(evaluateBuildMatchup({ ...steelix, moves: [mid("Moonblast")] }, floette, data).best, null);

// Starting-turn utility cannot be repeated into an invented 2HKO. Self-KO
// attacks remain possible trades, not repeatable damage. Delayed/recharge
// attacks consume real action turns, and Psychic Terrain blocks priority.
const fakeOut = build("incineroar", ["Fake Out"]);
const fake = evaluateBuildMatchup(fakeOut, steelix, data).best;
assert.equal(fake.nMin, 99);
assert.equal(fake.repeatable, false);
assert.equal(evaluateBuildMatchup(fakeOut, steelix, data, { terrain: "psychic" }).best, null);
const explosion = evaluateBuildMatchup(build("glalie-mega", ["Explosion"]), steelix, data).best;
assert.equal(explosion.repeatable, false);
assert.equal(explosion.nMin, 99);
assert.ok(explosion.notes.includes("not repeatable: user faints"));
const recharge = evaluateBuildMatchup(build("hydreigon", ["Hyper Beam"]), steelix, data).best;
assert.equal(recharge.nMin, recharge.attackCountMin * 2 - 1);
const solar = build("charizard", ["Solar Beam"]);
const charged = evaluateBuildMatchup(solar, rotom, data).best;
const instant = evaluateBuildMatchup(solar, rotom, data, { weather: "sun" }).best;
assert.equal(charged.requiresChargeTurn, true);
assert.equal(charged.nMin, charged.attackCountMin * 2);
assert.equal(instant.requiresChargeTurn, false);
assert.equal(instant.nMin, instant.attackCountMin);

// Adapter parity with Damage's direct low-level eval path for a complete build.
// The target is assembled independently here using the view's ordinary target
// contract; the adapter's zero-point/neutral result must remain identical.
const aMon = data.pokemon.find(mon => mon.slug === "steelix"), dMon = data.pokemon.find(mon => mon.slug === "floette-mega");
const aLv = statsFor(aMon, "lv50"), dLv = statsFor(dMon, "lv50");
const target = { mon: dMon, hp: dLv.hp, lv: dLv, def: dLv.def, spd: dLv.spd, spe: dLv.spe,
  defRaw: dLv.def, spdRaw: dLv.spd, item: "mega-stone", ability: null, threat: { atk: dLv.atk } };
const st = { ability: null, item: "none", nature: "serious", spread: steelix.spread, invest: 0, boost: 0, stages: {} };
const context = { userWeight: aMon.weight, targetWeight: dMon.weight, userSpe: aLv.spe, targetSpe: dLv.spe, skillLink: false };
const field = { weather: "none", terrain: "none", screen: "none", userStatus: "none", targetStatus: "none", doubles: true, useAccuracy: true, moveTypesOff: new Set() };
const direct = evaluateMove({ mon: aMon, lv: aLv }, target, data.moves[mid("Heavy Slam")], st, context, false, data, field);
const adapted = evaluateBuildMatchup(steelix, floette, data).best;
for (const key of ["minPct", "maxPct", "nMin", "nBest", "acc", "prio", "pw", "typeEff", "expected"]) assert.equal(adapted[key], direct[key], key);

// Triple Axel: 20+40+60 escalating 3-hit move (per-hit accuracy, breaks Sash/Sturdy/Disguise,
// triggers Technician, and 1st-hit shields only halve the 20 BP strike).
const tripleAxel = data.moves[mid("Triple Axel")];
const taEp = effectivePower(tripleAxel, context);
assert.equal(taEp.bp, 40);
assert.equal(taEp.hits, 3);
assert.deepEqual(taEp.hitBPs, [20, 40, 60]);
const weavile = data.pokemon.find(mon => mon.slug === "weavile");
const weavileLv = statsFor(weavile, "lv50");
const sashTarget = { ...target, item: "focus-sash" };
const garchompMon = data.pokemon.find(mon => mon.slug === "garchomp"), garchompLv = statsFor(garchompMon, "lv50");
const garchompTarget = { mon: garchompMon, hp: garchompLv.hp, lv: garchompLv, def: garchompLv.def, spd: garchompLv.spd, spe: garchompLv.spe,
  defRaw: garchompLv.def, spdRaw: garchompLv.spd, item: "none", ability: null, threat: { atk: garchompLv.atk } };
const taBase = evaluateMove({ mon: weavile, lv: weavileLv }, target, tripleAxel, { ...st, ability: "pressure" }, context, true, data, field);
const taSash = evaluateMove({ mon: weavile, lv: weavileLv }, sashTarget, tripleAxel, { ...st, ability: "pressure" }, context, true, data, field);
const taTech = evaluateMove({ mon: weavile, lv: weavileLv }, target, tripleAxel, { ...st, ability: "technician" }, context, true, data, field);
const taGarchomp = evaluateMove({ mon: weavile, lv: weavileLv }, garchompTarget, tripleAxel, { ...st, ability: "pressure" }, context, true, data, field);
const taYache = evaluateMove({ mon: weavile, lv: weavileLv }, { ...garchompTarget, item: "yache-berry" }, tripleAxel, { ...st, ability: "pressure" }, context, true, data, field);
assert.equal(taSash.sash, false);
assert.equal(taSash.guard, null);
assert.ok(taTech.notes.includes("Technician"));
assert.ok(taTech.maxPct > taBase.maxPct * 1.45);
assert.ok(taYache.maxPct > taGarchomp.maxPct * 0.88 && taYache.maxPct < taGarchomp.maxPct * 0.95);
const taNoAcc = evaluateMove({ mon: weavile, lv: weavileLv }, target, tripleAxel, { ...st, ability: "pressure" }, context, true, data, { ...field, useAccuracy: false });
assert.ok(Math.abs((taBase.expected / taNoAcc.expected) - (20 * 0.9 + 40 * 0.81 + 60 * 0.729) / 120) < 1e-12);

console.log("Shared Damage/recommendation mechanics: golden ranges, direct-path parity, guards, stats, Speed, fields and legal selected moves passed");
