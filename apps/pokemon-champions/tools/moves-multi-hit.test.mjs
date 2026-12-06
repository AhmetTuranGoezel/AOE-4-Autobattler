import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expectedHitsForAccuracy, expectedPowerForAccuracy } from "../src/offense-model.js";
import { expData } from "../src/moves-view.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const tripleAxel = Object.values(data.moves).find((m) => m.name === "Triple Axel");
assert.ok(tripleAxel, "Triple Axel must exist in champions-data.json");

const ep = expData(tripleAxel);
assert.equal(ep.hits, 3);
assert.equal(ep.hitNote, "20+40+60");

// Full accuracy (weight by accuracy off, or 100% acc): 20 + 40 + 60 = 120 BP (not 60!).
assert.equal(expectedPowerForAccuracy(tripleAxel, tripleAxel.power, ep.hits, 1), 120);
// 90% per-hit accuracy stopping on miss: 20*0.9 + 40*0.81 + 60*0.729 = 94.14 BP.
assert.ok(Math.abs(expectedPowerForAccuracy(tripleAxel, tripleAxel.power, ep.hits, 0.9) - 94.14) < 1e-9);
assert.ok(Math.abs(expectedHitsForAccuracy(tripleAxel, ep.hits, 0.9) - 2.439) < 1e-9);
// Skill Link: accuracy checked once -> 120 * 0.9 = 108 BP.
assert.ok(Math.abs(expectedPowerForAccuracy(tripleAxel, tripleAxel.power, ep.hits, 0.9, true) - 108) < 1e-9);

// Triple Kick: 10 + 20 + 30 = 60 BP at 100%, 47.07 BP at 90%.
const tripleKick = { name: "Triple Kick", class: "physical", power: 10, accuracy: 90, effect: "Hits three times." };
assert.equal(expData(tripleKick).hitNote, "10+20+30");
assert.equal(expectedPowerForAccuracy(tripleKick, 10, 3, 1), 60);
assert.ok(Math.abs(expectedPowerForAccuracy(tripleKick, 10, 3, 0.9) - 47.07) < 1e-9);

// Constant-power multi-hit moves still work as before.
const bulletSeed = Object.values(data.moves).find((m) => m.name === "Bullet Seed");
assert.equal(expData(bulletSeed).hitNote, "×3.1 hits");
assert.ok(Math.abs(expectedPowerForAccuracy(bulletSeed, 25, 3.1, 1) - 77.5) < 1e-9);

const popBomb = Object.values(data.moves).find((m) => m.name === "Population Bomb");
const popExpected = 20 * 0.9 * (1 - 0.9 ** 10) / (1 - 0.9);
assert.ok(Math.abs(expectedPowerForAccuracy(popBomb, 20, 10, 0.9) - popExpected) < 1e-9);

console.log("Multi-hit move power tests passed: Triple Axel 20+40+60 = 120 max / 94.14 at 90% acc");
