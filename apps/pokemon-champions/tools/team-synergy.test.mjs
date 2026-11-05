import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateTeamSynergies, synergyProfile } from "../src/team-synergy.js";
import { buildSpeed } from "../src/matchup-model.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const ids = Object.fromEntries(Object.entries(data.moves).map(([id, move]) => [move.name, Number(id)]));
const zero = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const fixture = (slug, moves, ability, other = {}) => {
  const mon = data.pokemon.find(mon => mon.slug === slug);
  assert.ok(mon, slug);
  for (const name of moves) assert.ok(mon.moves.includes(ids[name]), `${slug}: ${name} is confirmed`);
  return { mon, slug, moves: moves.map(name => ids[name]), ability, nature: "serious", item: "none", spread: { ...zero }, ...other };
};
const fake = (slug, moves, ability = null, speed = 80, other = {}) => ({
  mon: { slug, name: slug, types: ["normal"], weight: 100, stats: { hp: 80, atk: 110, def: 80, spa: 110, spd: 80, spe: speed },
    abilities: ability ? [{ slug: ability }] : [], moves: moves.map(name => ids[name]), ...other.mon },
  slug, moves: moves.map(name => ids[name]), ability, item: "none", nature: "serious", spread: { ...zero }, ...other,
});
const hits = (result, id) => result.relationships.filter(row => row.id === id);
const sum = (result, id) => hits(result, id).reduce((sum, row) => sum + row.score, 0);
const threats = [fixture("garchomp", ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"], "rough-skin", { nature: "jolly", spread: { ...zero, atk: 32, spe: 32, hp: 2 } }),
  fixture("hydreigon", ["Dark Pulse", "Draco Meteor", "Flamethrower", "Protect"], "levitate", { nature: "modest", spread: { ...zero, spa: 32, spe: 32, hp: 2 } })];

// Real Champions fixtures: speed comparisons use the same Lv50/build/item model
// as Damage, and rain needs an actual partner benefit rather than two Water tags.
const pelipper = fixture("pelipper", ["Tailwind", "Hurricane", "Hydro Pump", "Protect"], "drizzle");
const swampert = fixture("swampert-mega", ["Waterfall", "Earthquake", "Ice Punch", "Protect"], "swift-swim", { item: "mega-stone", nature: "adamant", spread: { ...zero, atk: 32, spe: 32, hp: 2 } });
const rain = evaluateTeamSynergies([pelipper, swampert], threats, data);
assert.ok(hits(rain, "weather-speed").length);
assert.ok(hits(rain, "weather-pressure").length);
const rainSpeed = hits(rain, "weather-speed")[0];
assert.equal(rainSpeed.evidence.afterSpeed, buildSpeed(swampert, data, { weather: "rain" }));
assert.ok(rainSpeed.evidence.threats.length > 0);
assert.equal(hits(evaluateTeamSynergies([pelipper, fake("unrelated", ["Tackle"])], threats, data), "weather-speed").length, 0);
assert.equal(hits(evaluateTeamSynergies([pelipper, fake("unrelated", ["Tackle"])], threats, data), "weather-pressure").length, 0);
const ambiguousWeather = fake("ambiguous-weather", ["Rain Dance", "Sunny Day"], "drizzle");
const ambiguousWeatherResult = evaluateTeamSynergies([ambiguousWeather, swampert], threats, data);
assert.deepEqual(synergyProfile(ambiguousWeather, data).weatherOptions, ["rain", "sun"]);
assert.equal(hits(ambiguousWeatherResult, "weather-speed").length, 0);
assert.equal(hits(ambiguousWeatherResult, "weather-pressure").length, 0);
assert.ok(ambiguousWeatherResult.limitations.some(text => text.includes("ambiguous-weather") && text.includes("withheld")));
const ambiguousTerrain = fake("ambiguous-terrain", ["Psychic Terrain", "Electric Terrain"]);
assert.deepEqual(synergyProfile(ambiguousTerrain, data).terrain, []);
assert.equal(synergyProfile(ambiguousTerrain, data).terrainOptions.length, 2);

// Tailwind reverses specific thresholds; Trick Room helps slow attackers and
// actively hurts an already-fast partner, rather than sharing a speed tag.
const setter = fake("setter", ["Tailwind", "Trick Room"]);
const middle = fake("middle", ["Hyper Voice"], null, 70);
const fast = fake("fast", ["Hyper Voice"], null, 180);
const slow = fake("slow", ["Hyper Voice"], null, 20);
const speedThreats = [fake("opponent-a", ["Hyper Voice"], null, 90), fake("opponent-b", ["Hyper Voice"], null, 130)];
assert.ok(sum(evaluateTeamSynergies([setter, middle], speedThreats, data), "tailwind-threshold") > 0);
assert.equal(sum(evaluateTeamSynergies([setter, fast], speedThreats, data), "tailwind-threshold"), 0);
assert.ok(sum(evaluateTeamSynergies([setter, slow], speedThreats, data), "trick-room-order") > 0);
assert.ok(sum(evaluateTeamSynergies([setter, fast], speedThreats, data), "trick-room-order") < 0);
assert.equal(hits(evaluateTeamSynergies([setter, middle], [], data), "tailwind-threshold").length, 0);

// Repeated support roles have diminishing returns for the same partner.
const oneSetter = evaluateTeamSynergies([fake("setter-a", ["Tailwind"]), middle], speedThreats, data);
const twoSetters = evaluateTeamSynergies([fake("setter-a", ["Tailwind"]), fake("setter-b", ["Tailwind"]), middle], speedThreats, data);
const forMiddle = hits(twoSetters, "tailwind-threshold").filter(row => row.partner === "middle");
assert.deepEqual(forMiddle.map(row => row.redundancyFactor), [1, 0.2]);
assert.ok(forMiddle.reduce((sum, row) => sum + row.score, 0) < sum(oneSetter, "tailwind-threshold") * 1.3);
assert.deepEqual(twoSetters.roles.tailwind.marginalWeights, [1, 0.2]);

// Ground immunity has no partner bonus without an actually selected Earthquake.
const garchomp = fixture("garchomp", ["Earthquake", "Dragon Claw", "Protect", "Rock Slide"], "rough-skin");
const rotom = fixture("rotom-wash", ["Hydro Pump", "Thunder", "Protect", "Helping Hand"], "levitate");
assert.ok(hits(evaluateTeamSynergies([garchomp, rotom], threats, data), "earthquake-immunity").length);
assert.equal(hits(evaluateTeamSynergies([{ ...garchomp, moves: [ids["Dragon Claw"]] }, rotom], threats, data), "earthquake-immunity").length, 0);
assert.equal(hits(evaluateTeamSynergies([garchomp, { ...rotom, item: "iron-ball" }], threats, data), "earthquake-immunity").length, 0);
const mold = fake("mold", ["Earthquake"], "mold-breaker");
assert.equal(hits(evaluateTeamSynergies([mold, rotom], threats, data), "earthquake-immunity").length, 0);
assert.ok(hits(evaluateTeamSynergies([mold, fake("vulnerable", ["Tackle"])], threats, data), "earthquake-friendly-fire").length);

// Surf only earns absorption credit when a selected Surf meets an actual
// absorbing ability. Unrelated Water typing / vague related abilities do not.
const surf = fake("surfer", ["Surf"]), absorb = fake("absorber", ["Tackle"], "water-absorb");
assert.equal(hits(evaluateTeamSynergies([surf, absorb], threats, data), "surf-absorption").length, 1);
assert.equal(hits(evaluateTeamSynergies([{ ...surf, moves: [] }, absorb], threats, data), "surf-absorption").length, 0);
assert.ok(hits(evaluateTeamSynergies([surf, fake("ally", ["Tackle"])], threats, data), "surf-friendly-fire").length);

// Negative weather/terrain and setup interactions are explicit and traceable.
const torkoal = fixture("torkoal", ["Eruption", "Flamethrower", "Solar Beam", "Protect"], "drought");
const weatherConflict = evaluateTeamSynergies([pelipper, torkoal], threats, data);
assert.ok(sum(weatherConflict, "weather-conflict") < 0);
assert.ok(sum(weatherConflict, "weather-pressure-loss") < 0);
const psychic = fake("psychic-setter", ["Psychic"], "psychic-surge");
const priority = fake("priority", ["Fake Out", "Tackle"]);
assert.ok(sum(evaluateTeamSynergies([psychic, priority], threats, data), "psychic-priority-conflict") < 0);
assert.ok(sum(evaluateTeamSynergies([fake("setup-one", ["Swords Dance"]), fake("setup-two", ["Dragon Dance"])], threats, data), "setup-competition") < 0);

// Action enablers need a selected setup/control action; uncertain strategy is
// labelled and does not claim guaranteed protection.
const fakeOut = fake("fake-out", ["Fake Out"]);
assert.ok(hits(evaluateTeamSynergies([fakeOut, setter], threats, data), "fake-out-enables").every(row => row.confidence === "strategic"));
assert.equal(hits(evaluateTeamSynergies([fakeOut, middle], threats, data), "fake-out-enables").length, 0);

// Unsupported saved moves and abilities cannot manufacture partner benefits.
const unconfirmed = { ...middle, moves: [ids.Tailwind], ability: "drizzle" };
assert.equal(synergyProfile(unconfirmed, data).roles.tailwind, false);
assert.equal(synergyProfile(unconfirmed, data).weather.length, 0);
assert.equal(hits(evaluateTeamSynergies([unconfirmed, swampert], threats, data), "weather-speed").length, 0);

// Calculated incoming damage demonstrates Intimidate protection, while anti-
// Intimidate credit requires an opposing setter and usable relevant attacks.
const intimidate = fixture("incineroar", ["Fake Out", "Flare Blitz", "Parting Shot", "Protect"], "intimidate");
const protection = hits(evaluateTeamSynergies([intimidate, pelipper], threats, data), "intimidate-protection");
assert.ok(protection.length > 0);
assert.ok(protection.every(row => row.evidence.targets.every(target => target.afterMaxPct < target.beforeMaxPct)));
const competitive = fixture("milotic", ["Scald", "Ice Beam", "Protect", "Recover"], "competitive");
assert.equal(hits(evaluateTeamSynergies([competitive], threats, data), "intimidate-response").length, 0);
assert.ok(hits(evaluateTeamSynergies([competitive], [intimidate], data), "intimidate-response").length);
const helper = fake("helper", ["Helping Hand"]);
assert.ok(hits(evaluateTeamSynergies([helper, garchomp], threats, data), "helping-hand-pressure").length);
assert.equal(hits(evaluateTeamSynergies([helper, fake("no-attack", ["Protect"])], threats, data), "helping-hand-pressure").length, 0);
assert.doesNotThrow(() => evaluateTeamSynergies([helper, intimidate], threats, data, { cheap: true, matchup() { throw new Error("Deep evaluator should not be used in cheap mode"); } }));
const megaSetter = { ...setter, slug: "mega-setter", mon: { ...setter.mon, slug: "mega-setter", isMega: true } };
const megaMiddle = { ...middle, mon: { ...middle.mon, isMega: true } };
assert.equal(hits(evaluateTeamSynergies([megaSetter, megaMiddle], speedThreats, data), "tailwind-threshold").length, 0, "Two active Mega forms cannot receive simultaneous partner credit");

// Reproducibility, additive explanations, and bounded scores with real teams.
const serializedInputs = JSON.stringify([pelipper, swampert, threats]);
assert.deepEqual(evaluateTeamSynergies([pelipper, swampert], threats, data), rain);
assert.equal(JSON.stringify([pelipper, swampert, threats]), serializedInputs, "Evaluation does not mutate builds or snapshots");
assert.equal(Math.round(rain.relationships.reduce((total, relation) => total + relation.score, 0) * 1000) / 1000, rain.score);
for (const relation of rain.relationships) {
  assert.ok(relation.source && relation.partner && relation.mechanic && relation.reason && Object.keys(relation.evidence).length);
  assert.ok(["mechanics", "conditional", "strategic"].includes(relation.confidence));
}
console.log("Team synergy passed: real rain fixtures, exact Speed thresholds, Tailwind vs Trick Room, diminishing returns, conditional Earthquake/Surf, conflicts, action enablers, legal moves/abilities, calculated Intimidate, deterministic evidence");
