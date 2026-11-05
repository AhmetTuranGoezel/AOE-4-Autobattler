import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  rankBuildRecommendations, evaluateCompetitiveTeam, fourMemberSelections,
  combineAnswers, recommendationMember,
} from "../src/recommendation-engine.js";
import { normalizeCurrentBuild, buildRecommendationCandidates, validateTeamBuilds } from "../src/recommendation-builds.js";
import { recommendationFixtures } from "./recommendation-fixtures.mjs";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const byName = new Map(Object.entries(data.moves).map(([id, move]) => [move.name, Number(id)]));
const zero = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
function build(slug, names, ability, { nature = "modest", slow = false, item = "none" } = {}) {
  const physical = ["adamant", "jolly", "brave", "impish"].includes(nature);
  const spread = { ...zero, hp: slow ? 32 : 2, [physical ? "atk" : "spa"]: 32, spe: slow ? 0 : 32, [physical ? "spd" : "def"]: slow ? 2 : 0 };
  const mon = data.pokemon.find((m) => m.slug === slug);
  assert.ok(mon && mon.abilities.some((a) => a.slug === ability), `Verified fixture ability for ${slug}`);
  const moves = names.map((name) => byName.get(name));
  assert.ok(moves.every((id) => mon.moves.includes(id)), `Verified fixture moves for ${slug}: ${names}`);
  return normalizeCurrentBuild({ slug, moves, ability, nature, spread, item, picked: true }, data);
}
const eel = build("eelektross", ["Thunderbolt", "Flamethrower", "Giga Drain", "Protect"], "levitate", { slow: true });
const gardevoir = build("gardevoir", ["Moonblast", "Psychic", "Thunderbolt", "Protect"], "trace");
const raichu = build("raichu", ["Thunderbolt", "Fake Out", "Electroweb", "Protect"], "lightning-rod", { nature: "timid" });
const steelix = build("steelix", ["Heavy Slam", "Earthquake", "Body Press", "Protect"], "sturdy", { nature: "brave", slow: true });
const hydreigon = build("hydreigon", ["Dark Pulse", "Draco Meteor", "Heat Wave", "Protect"], "levitate");
const gyarados = build("gyarados", ["Waterfall", "Ice Fang", "Dragon Dance", "Protect"], "intimidate", { nature: "adamant", slow: true });
const venusaur = build("venusaur", ["Energy Ball", "Sludge Bomb", "Sleep Powder", "Protect"], "overgrow");
const garchomp = build("garchomp", ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"], "rough-skin", { nature: "jolly" });
const milotic = build("milotic", ["Scald", "Ice Beam", "Recover", "Protect"], "competitive", { slow: true });
const threats = [garchomp, milotic];
const candidates = [eel, gardevoir, raichu];
const rank = (team, options = {}) => rankBuildRecommendations({ data, activeTeam: team, candidates, threats, shortlistSize: 12, ...options });
const value = (result, slug) => result.ranked.find((row) => row.build.slug === slug)?.score;

// Real Champions counterexample to the old "few weaknesses wins" shortcut.
// Electric/Levitate remains legitimate, but a fast Fairy attacker supplies a
// different tested response to Ground/Dragon pressure. Neither species is given
// a name-based score or asserted first against the entire competitive roster.
const groundPressure = rank([steelix]);
assert.ok(value(groundPressure, "gardevoir") > value(groundPressure, "eelektross"), "Immediate Fairy pressure can outweigh a no-weakness defensive profile against modeled Ground/Dragon pressure");
const covered = rank([hydreigon, gyarados, venusaur]);
assert.ok(value(covered, "eelektross") < value(groundPressure, "eelektross"), "A third Ground answer has less incremental value than the first useful response");

// Eelektross is not artificially suppressed: its real Electric STAB, legal set
// and actual bulk offer a substantial improvement against Water pressure.
const waterPressure = rank([steelix], { threats: [milotic] });
assert.ok(value(waterPressure, "eelektross") > value(waterPressure, "gardevoir"), "A real Electric build is valuable when it directly improves a modeled Water matchup");
assert.ok(value(waterPressure, "eelektross") > 10);
assert.ok(waterPressure.ranked.find((r) => r.build.slug === "eelektross").changes.some((row) => row.gain > 0.05 && row.answer.move.mv.name === "Thunderbolt"));

// Same typing is no longer one ranking group. Speed, actual stats, legal moves
// and abilities make two pure-Electric Pokémon independent builds.
assert.deepEqual(eel.mon.types, raichu.mon.types);
assert.notEqual(value(waterPressure, "eelektross"), value(waterPressure, "raichu"));
assert.equal(waterPressure.ranked.filter((row) => row.build.mon.types.join() === "electric").length, 2);

// The second usable answer is discounted, and a third immunity does not create
// another resistance-only reward. The function operates on calculated action
// responses rather than type multipliers.
assert.ok(combineAnswers([0.7, 0.5]) - combineAnswers([0.7]) < 0.5);
assert.equal(combineAnswers([1]), combineAnswers([1, 1, 1]));
assert.equal(combineAnswers([0.7, 0.5, 0.1]), combineAnswers([0.7, 0.5]));

for (const result of [groundPressure, covered, waterPressure]) {
  for (const row of result.ranked) {
    assert.ok(Number.isFinite(row.score));
    assert.ok(Math.abs(row.score - (row.afterScore - row.beforeScore)) < 1e-9);
    assert.ok(Math.abs(row.score - Object.values(row.components).reduce((a, b) => a + b, 0)) < 1e-9, "Displayed improvement is traceable to exact component deltas");
    assert.ok(row.reasons.length > 0 && row.changes.length === result.threatCount);
    assert.ok(row.changes.every((change) => Math.abs(change.gain - (change.after - change.before)) < 1e-9));
    if (row.reasons.some((text) => text.includes("for ") && text.includes("% into"))) {
      assert.ok(row.changes.some((change) => change.gain >= 0.05 && change.answer.move), "Numerical explanations require an actual improved damage response");
    }
  }
  const display = [...result.best, ...result.creative, ...result.defensive];
  assert.equal(new Set(display.map((row) => row.build.mon.dex)).size, display.length, "Categories do not repeat near-identical species/forms");
  assert.ok(display.every((row) => row.score > 0));
}

const second = rank([steelix], { candidates: [...candidates].reverse() });
assert.deepEqual(second.ranked.map((r) => [r.build.id, r.score]), groundPressure.ranked.map((r) => [r.build.id, r.score]), "Ordering and scores are reproducible, independent of candidate enumeration order");

// Complete realistic six-member roster: every recommendation is a replacement,
// and the score is recomputed on the legal six, never on a hypothetical seventh.
const fixtures = recommendationFixtures(data);
const full = [...fixtures.balanced, fixtures.rain[0], venusaur].map((b) => normalizeCurrentBuild(b, data));
const original = JSON.stringify(full);
const fullResult = rank(full, { fullTeam: full });
assert.ok(fullResult.ranked.length > 0);
for (const row of fullResult.ranked) {
  assert.equal(row.action.type, "replace");
  assert.equal(row.teamSize, 6);
  assert.equal(row.selectedSize, 6);
  assert.ok(full.some((member) => member.slug === row.action.replaceSlug));
  const modified = full.map((b) => b.slug === row.action.replaceSlug ? row.build : b);
  assert.equal(validateTeamBuilds(modified).valid, true);
  assert.ok(Math.abs(evaluateCompetitiveTeam(modified, { data, threats }).score - row.afterScore) < 1e-8, "Replacement scores are numerical before/after evaluations of the actual six");
  const applied = recommendationMember(row);
  assert.equal(applied.slug, row.build.slug);
  assert.deepEqual(applied.moves, row.build.moves);
  assert.deepEqual(applied.spread, row.build.spread);
}
assert.equal(JSON.stringify(full), original, "Recommendations and apply payload construction never mutate saved/current teams");

// Held-item conflicts cannot produce actionable illegal additions. The same
// item is allowed only if a full-roster replacement actually removes its holder.
const orbHydreigon = { ...hydreigon, item: "life-orb" };
const orbEel = { ...eel, id: `${eel.id}:orb`, item: "life-orb" };
const itemResult = rank([orbHydreigon], { candidates: [orbEel, gardevoir] });
assert.equal(itemResult.ranked.some((row) => row.build.id === orbEel.id), false);

// All C(6,4)=15 usable selections are enumerated; bench promotion is evaluated
// against the chosen four rather than scoring an illegal fifth battle member.
const battleRoster = [steelix, fixtures.trickRoom[1], fixtures.balanced[0], fixtures.balanced[2], eel, gardevoir].map((b) => normalizeCurrentBuild(b, data));
const selected = battleRoster.slice(0, 4);
assert.equal(fourMemberSelections(battleRoster).length, 15);
assert.ok(fourMemberSelections(battleRoster).every((squad) => squad.length === 4 && validateTeamBuilds(squad, { maxSize: 4, maxMega: 1 }).valid));
const battleBefore = JSON.stringify(battleRoster);
const battleResult = rank(selected, { fullTeam: battleRoster, scope: "battle", candidates: [], threats: [milotic] });
const promotion = battleResult.ranked.find((row) => row.action.type === "selection");
assert.ok(promotion?.score > 0, "A bench Water answer can improve the selected four without acquiring a seventh Pokémon");
assert.equal(promotion.teamSize, 6);
assert.equal(promotion.selectedSize, 4);
assert.equal(promotion.action.selectedSlugs.length, 4);
assert.ok(promotion.action.selectedSlugs.some((slug) => !selected.some((b) => b.slug === slug)));
assert.equal(JSON.stringify(battleRoster), battleBefore);
const battleExternal = rank(selected, { fullTeam: battleRoster, scope: "battle", candidates: [raichu], threats: [milotic] });
assert.ok(battleExternal.ranked.every((row) => row.selectedSize === 4 && row.teamSize === 6));

// Offline estimates remain usable without fetching. This also exercises a fresh
// data object without tournamentTeams so cache setup cannot assume a snapshot.
const offline = { ...data };
delete offline.tournamentTeams;
const generated = buildRecommendationCandidates({ data: offline });
assert.ok(generated.builds.length > 300 && generated.builds.every((b) => b.sourceQuality === "estimated"));
const offlineResult = rankBuildRecommendations({ data: offline, activeTeam: fixtures.incomplete, shortlistSize: 12 });
assert.ok(offlineResult.threatCount > 0 && offlineResult.ranked.length > 0);
assert.ok(offlineResult.limitations.some((line) => line.includes("estimated")));
assert.equal(rankBuildRecommendations({ data: offline, activeTeam: fixtures.incomplete, shortlistSize: 12 }), offlineResult, "Unrelated rerenders reuse cached expensive results");
console.log("Recommendation engine passed: contextual Eelektross, real offensive pressure, distinct same-type builds, diminishing answers, deterministic evidence, valid six-member replacements, 15 Battle Four selections/bench promotion, item legality, no mutation and offline cache.");
