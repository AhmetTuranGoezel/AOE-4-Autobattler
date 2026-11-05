import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rankBuildRecommendations } from "../src/recommendation-engine.js";
import { normalizeCurrentBuild } from "../src/recommendation-builds.js";
import { recommendationFixtures } from "./recommendation-fixtures.mjs";
import { threatInspection, matchupChanges, fieldAssumptions, RESPONSE_GAP } from "../src/recommendation-threats-model.js";
import { renderEvaluatedOpponents, renderRecommendationMatchups } from "../src/recommendation-threats-view.js";
import { renderBuildRecommendations } from "../src/recommendation-view.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
data.metaRegulation = "M-C";
const fixture = recommendationFixtures(data);
const originalThreat = normalizeCurrentBuild(fixture.rain[1], data);
const variantThreat = normalizeCurrentBuild({ ...fixture.rain[1], nature: "jolly" }, data);
const provenance = {
  quality: "partial", label: "Partially observed set", regulation: "M-C", kind: "tournament",
  url: "https://example.test/published-set", date: "2026-09-14", fetchedAt: "2026-09-23T12:00:00Z", teamIds: ["actual-captured-id"],
  capturedForm: originalThreat.slug, capturedAbility: originalThreat.ability,
  observed: { moves: true, ability: true, item: true, nature: false, spread: false },
  estimatedFields: ["Nature (neutral baseline)", "spread (zero-point baseline)"],
};
const threats = [
  { ...originalThreat, weight: 2, source: provenance, nature: null, spread: null, id: "captured:partial" },
  { ...variantThreat, weight: 1.5 },
  { ...normalizeCurrentBuild(fixture.fastOffense[0], data), weight: 1 },
];
const result = rankBuildRecommendations({ data, activeTeam: fixture.incomplete, candidates: [fixture.rain[0], fixture.balanced[1]].map(build => normalizeCurrentBuild(build, data)), threats, limit: 2 });
const snapshot = JSON.stringify(result);
const sourceSnapshot = JSON.stringify(threats);
const inspection = threatInspection(result);
assert.equal(inspection.entries.length, result.threatCount);
assert.equal(inspection.entries.length, result.baseline.rows.length);
assert.equal(inspection.entries.filter(entry => entry.build.slug === originalThreat.slug).length, 2, "Distinct builds of one species are not collapsed");
assert.equal(new Set(inspection.entries.map(entry => entry.key)).size, threats.length);
for (const [index, entry] of inspection.entries.entries()) {
  assert.equal(entry.build, result.threats[index], "Display the exact cached opponent, never reassemble its build");
  assert.equal(entry.response, result.baseline.rows[index].value);
  assert.equal(entry.answers, result.baseline.rows[index].answers);
  assert.equal(entry.weight, result.threats[index].weight);
  assert.equal(entry.weightShare, entry.weight / 4.5);
  assert.equal(entry.difficulty, 1 - entry.response);
}
assert.equal(inspection.entries[0].build.source, provenance);
assert.equal(inspection.entries[0].build.nature, null);
assert.equal(inspection.entries[0].build.spread, null);
assert.ok(inspection.entries[0].uncertainties.some(note => /neutral/.test(note)));
assert.ok(inspection.dangerous.every(entry => entry.response < RESPONSE_GAP || !entry.answers.some(answer => answer.move && answer.value > 0)));
assert.deepEqual(inspection.dangerous.map(entry => entry.response), inspection.dangerous.map(entry => entry.response).sort((a, b) => a - b));

const header = renderBuildRecommendations(result, data);
assert.match(header, /data-toggle-evaluated-threats[^>]*aria-expanded="false"[^>]*>3 threats<\/button>/);
assert.match(header, /id="fit-evaluated-opponents"[^>]* hidden/);
assert.match(renderBuildRecommendations({ ...result, threatCount: 999 }, data), />3 threats<\/button>/,
  "The public count uses actual evaluated entries, never a stale or unique-species counter");
const all = renderEvaluatedOpponents(result, data, { view: "all", showAll: true });
assert.equal((all.match(/class="fit-threat-row"/g) || []).length, threats.length);
assert.match(all, /Opponents evaluated/);
assert.match(all, /Partially observed/i);
assert.match(all, /https:\/\/example.test\/published-set/);
assert.match(all, /2026-09-23/);
assert.match(all, /<dt>Nature<\/dt><dd>Undisclosed/i);
assert.match(all, /Stat Points undisclosed/i);
assert.match(all, /Trick Room[^<]*not simulated/i);

for (const row of result.ranked) {
  const groups = matchupChanges(row, result);
  const displayed = [...groups.improved, ...groups.worse, ...groups.unchanged, ...groups.unavailable];
  assert.equal(displayed.length, threats.length, "Every evaluated matchup is classified exactly once");
  for (const change of displayed) {
    const original = row.changes.find(source => source.threat.id === change.build.id);
    assert.equal(change.before, original.before);
    assert.equal(change.after, original.after);
    assert.equal(change.gain, original.gain);
    assert.equal(change.fieldBefore, result.baseline.field);
    assert.equal(change.fieldAfter, row.afterField);
    assert.equal(change.resolved, original.before < RESPONSE_GAP && original.after >= RESPONSE_GAP && original.gain >= 0.01);
  }
  assert.ok(groups.improved.every(change => change.gain >= 0.01));
  assert.ok(groups.worse.every(change => change.gain <= -0.01));
  assert.ok(groups.unchanged.every(change => Math.abs(change.gain) < 0.01));
  const html = renderRecommendationMatchups(row, result, data);
  assert.match(html, /Evaluated matchup changes/);
  assert.doesNotMatch(html, /guaranteed (?:win|loss)/i);
}

// Missing change data is never manufactured into a zero change. The display
// threshold is only grouping; tiny real deltas retain their original values.
const changes = threats.map((threat, index) => ({ threat, before: [0.3, 0.8, 0.4][index], after: [0.7, 0.7, 0.405][index], gain: [0.4, -0.1, 0.005][index] }));
const classified = matchupChanges({ changes, afterField: { weather: "rain", terrain: "none" } }, result);
assert.equal(classified.improved.length, 1);
assert.equal(classified.worse.length, 1);
assert.equal(classified.unchanged.length, 1);
assert.equal(classified.improved[0].resolved, true);
assert.equal(classified.unchanged[0].gain, 0.005);
assert.equal(matchupChanges({ changes: [] }, result).unavailable.length, threats.length);

// Opening/rendering is pure and cannot rerun evaluation or mutate provenance.
assert.equal(JSON.stringify(result), snapshot);
assert.equal(JSON.stringify(threats), sourceSnapshot);
const empty = { ...result, threats: [], threatCount: 0, baseline: { ...result.baseline, rows: [] } };
assert.equal(threatInspection(empty).entries.length, 0);
assert.match(renderEvaluatedOpponents(empty, data), /no (?:evaluated opponents|cached opponent evaluations)|pool is empty/i);
const incomplete = { ...result, baseline: { team: [], rows: [] } };
assert.equal(threatInspection(incomplete).missingCount, threats.length);
assert.equal(threatInspection(incomplete).dangerous.length, 0);
assert.ok(threatInspection(incomplete).entries.every(entry => entry.response === null));
assert.match(renderEvaluatedOpponents(incomplete, data), /unavailable/i);
assert.match(fieldAssumptions(undefined).join(" "), /unavailable/);
const unsafe = { ...result, threats: [{ ...threats[0], mon: { ...threats[0].mon, name: '<script>bad()</script>' },
  source: { ...provenance, url: 'javascript:bad()' } }], baseline: { ...result.baseline, rows: [] } };
const safeMarkup = renderEvaluatedOpponents(unsafe, data, { showAll: true });
assert.doesNotMatch(safeMarkup, /<script>|href="javascript:/);
assert.match(safeMarkup, /&lt;script&gt;/);

// A changed team/scope projects that result's rows, not stale UI data.
const roster = [...fixture.balanced, ...fixture.rain];
const battle = rankBuildRecommendations({ data, activeTeam: roster.slice(0, 4), fullTeam: roster, scope: "battle", candidates: [], threats });
const battleInspection = threatInspection(battle);
assert.equal(battleInspection.scope, "battle");
assert.equal(battleInspection.entries[0].answers.length, 4);
assert.notDeepEqual(battleInspection.entries.map(entry => entry.response), inspection.entries.map(entry => entry.response));
assert.equal(battle.regulation, "M-C");
assert.match(renderBuildRecommendations(battle, data), /data-analysis-scope="battle"/);

console.log("Threat inspection passed: exact pool/builds/weights, duplicate-species variants, provenance, difficulty, scope updates, ranking deltas, assumptions, missing/empty states and no mutation");
