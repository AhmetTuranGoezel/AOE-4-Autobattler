import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attackTyping, damageAbilities, offenseMult } from "../src/offense-model.js";
import { buildOffensiveProfile } from "../src/team-analysis.js";
import { evaluateBuildMatchup } from "../src/matchup-model.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const getMon = (slug) => data.pokemon.find((mon) => mon.slug === slug);
const getId = (name) => Number(Object.keys(data.moves).find((id) => data.moves[id].name === name));
const move = (name) => data.moves[getId(name)];

for (const [slug, ability, name, type, boost] of [
  ["sylveon", "pixilate", "Hyper Voice", "fairy", 1.2],
  ["pinsir-mega", "aerilate", "Quick Attack", "flying", 1.2],
  ["feraligatr-mega", "dragonize", "Double-Edge", "dragon", 1.2],
  ["glalie-mega", "refrigerate", "Explosion", "ice", 1.2],
  ["primarina", "liquid-voice", "Hyper Voice", "water", 1],
]) {
  const mon = getMon(slug), id = getId(name), mv = Object.freeze(move(name));
  assert.ok(mon.moves.includes(id) && damageAbilities(mon).includes(ability), `${slug}'s real build and Moves ability option`);
  assert.deepEqual(attackTyping(mv, ability), { type, baseType: "normal", ability, powerMult: boost });
  assert.deepEqual(attackTyping(mv, null), { type: "normal", baseType: "normal", ability: null, powerMult: 1 });
  const exp = offenseMult(ability, mon, mv, mv.power, false);
  assert.equal(exp.type, type);
  assert.equal(exp.mult, boost);
  const hit = evaluateBuildMatchup({ mon, ability, moveIds: [id] }, { slug: "snorlax" }, data).best;
  assert.equal(hit.effType, type);
  assert.equal(hit.stab, 1.5);
  assert.equal(hit.id, id);
  assert.equal(mv.type, "normal", "The catalog remains unchanged even when a build uses another type");
}

assert.equal(attackTyping(move("Quick Attack"), "galvanize").type, "electric");
assert.equal(attackTyping({ ...move("Hyper Voice"), type: "fairy" }, "liquid-voice").type, "water", "Sound, not Normal, is Liquid Voice's trigger");
for (const [name, ability, type] of [
  ["Protect", "pixilate", "normal"],
  ["Moonblast", "pixilate", "fairy"],
  ["Sparkling Aria", "liquid-voice", "water"],
  ["Hyper Beam", "liquid-voice", "normal"],
  ["Quick Attack", "protean", "normal"],
  ["Quick Attack", "libero", "normal"],
]) {
  assert.deepEqual(attackTyping(move(name), ability), { baseType: type, type, ability: null, powerMult: 1 });
}

const sylveon = getMon("sylveon"), balloon = move("Weather Ball"), pulse = move("Terrain Pulse");
for (const [mv, field, type] of [
  [balloon, {}, "normal"],
  [balloon, { weather: "rain" }, "water"],
  [pulse, {}, "normal"],
  [pulse, { terrain: "grassy", grounded: false }, "normal"],
  [pulse, { terrain: "grassy", grounded: true }, "grass"],
]) {
  assert.deepEqual(attackTyping(mv, "pixilate", field), { baseType: "normal", type, ability: null, powerMult: 1 });
  const power = offenseMult("pixilate", sylveon, mv, mv.power, false, field);
  assert.equal(power.type, type);
  assert.equal(power.mult, 1);
}
const weatherBuild = { mon: sylveon, ability: "pixilate", moves: [getId("Weather Ball")] };
const rainHit = evaluateBuildMatchup(weatherBuild, { slug: "snorlax" }, data, { weather: "rain" }).best;
assert.equal(rainHit.effType, "water");
assert.equal(rainHit.maxPct, evaluateBuildMatchup({ ...weatherBuild, ability: null }, { slug: "snorlax" }, data, { weather: "rain" }).best.maxPct);

const coverage = (mon, ability, moves, against) => buildOffensiveProfile(
  [{ mon, ability, moveIds: moves.map(getId) }], data.typeChart, data.moves).rows
  .find((row) => row.defendingType === against).cells[0];
const fairy = coverage(sylveon, "pixilate", ["Hyper Voice", "Protect"], "fighting");
assert.equal(fairy.move.name, "Hyper Voice");
assert.equal(fairy.mult, 2);
assert.equal(fairy.stab, true);
assert.equal(fairy.type, "fairy");
assert.equal(fairy.move.type, "normal");
assert.equal(coverage(sylveon, null, ["Hyper Voice"], "fighting").mult, 1);
assert.equal(coverage(sylveon, null, ["Hyper Voice"], "ghost").mult, 0);
assert.equal(coverage(sylveon, "pixilate", ["Protect"], "fighting").category, "none");
assert.equal(coverage(getMon("feraligatr-mega"), "dragonize", ["Double-Edge"], "fairy").mult, 0);
assert.equal(coverage(getMon("primarina"), "liquid-voice", ["Hyper Voice"], "fire").mult, 2);

console.log("Attack typing passed: real builds, Galvanize, ability/no ability parity, field exceptions, canonical moves and Team type-chart/STAB.");
