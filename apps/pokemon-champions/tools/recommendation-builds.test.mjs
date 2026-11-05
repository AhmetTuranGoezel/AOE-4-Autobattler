import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRecommendationCandidates, buildThreatPool, normalizeCurrentBuild,
  validateRecommendationBuild, validateTeamBuilds,
} from "../src/recommendation-builds.js";

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const raw = read("../champions-data.json");
const snapshot = read("../champions-teams.json");
const data = { ...raw, tournamentTeams: snapshot, metaRegulation: "M-C" };
const before = JSON.stringify(snapshot);
const start = performance.now();
const candidates = buildRecommendationCandidates({ data });
const elapsed = performance.now() - start;
assert.ok(candidates.builds.length > 500 && candidates.builds.length <= raw.pokemon.length * 3);
assert.ok(candidates.counts.complete > 100 && candidates.counts.partial > 100);
assert.ok(candidates.builds.every((b) => validateRecommendationBuild(b, data, { allowPartial: b.sourceQuality === "partial" }).valid));
assert.ok(candidates.builds.every((b) => b.source.regulation == null || b.source.regulation === "M-C"));
assert.ok(candidates.builds.every((b) => b.sourceQuality === "estimated" || b.source.teamIds.length));
assert.equal(buildRecommendationCandidates({ data }), candidates, "Identical data and regulation reuse cached candidate construction");

// Every captured combination can be traced back to ONE captured row. It is
// never a join between aggregate spread percentages and overall Nature usage.
for (const b of candidates.builds.filter((b) => b.sourceQuality !== "estimated")) {
  const team = snapshot.teams.find((t) => t.id === b.source.teamIds[0]);
  const row = team.members.find((set) => (set.form || set.pokemon) === b.source.capturedForm
    && JSON.stringify(set.moves.map((name) => Object.entries(raw.moves).find(([, m]) => (m.slug || m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")) === name)?.[0]).map(Number)) === JSON.stringify(b.moves));
  assert.ok(row, `${b.id}: coherent source row exists`);
  assert.equal(b.nature, row.nature?.toLowerCase() || null);
  assert.deepEqual(b.spread, row.statsKnown ? row.stats : null);
  if (!row.statsKnown) {
    assert.equal(b.spreadKnown, false);
    assert.ok(b.source.estimatedFields.some((field) => field.startsWith("spread")));
  }
}
assert.equal(JSON.stringify(snapshot), before, "Build extraction never mutates snapshots");

const partial = candidates.builds.find((b) => b.sourceQuality === "partial" && b.spread == null);
assert.ok(partial && !partial.spreadKnown);
const exact = candidates.builds.find((b) => b.sourceQuality === "observed-complete");
assert.ok(exact.spreadKnown && exact.natureKnown && exact.moves.length === 4);
const transformed = candidates.builds.find((b) => b.source.derivedFields?.length && b.source.capturedForm !== b.slug);
assert.ok(transformed?.mon.isMega, "Named matching Mega stones resolve a unique active battle form with explicit transformation provenance");
assert.ok(transformed.mon.abilities.some((a) => a.slug === transformed.ability));

const threats = buildThreatPool({ data, limit: 28 });
assert.equal(threats.builds.length, 28);
assert.ok(new Set(threats.builds.map((b) => b.slug)).size >= 26, "At most two extra coherent common build variants are retained");
assert.equal(new Set(threats.builds.map((b) => b.id)).size, 28, "Threat variants have distinct build identities");
assert.ok(threats.builds.some((b) => b.mon.isMega));
assert.ok(threats.builds.some((b) => b.role === "Trick Room setter"));
assert.ok(threats.builds.some((b) => b.role === "Tailwind support"));
assert.ok(threats.cores.every((c) => c.members.length >= 2 && c.members.every((b) => b.source.teamIds.includes(c.teamId))));
assert.ok(threats.cores.every((c) => validateTeamBuilds(c.members, { maxMega: 1 }).valid), "Simultaneous opposing cores respect species/items and one active Mega");
assert.deepEqual(buildThreatPool({ data }).builds.map((b) => b.id), threats.builds.map((b) => b.id), "Threat ordering is deterministic");

const mon = raw.pokemon.find((m) => m.slug === "pelipper");
const moves = mon.moves.slice(0, 4);
const zero = Object.fromEntries(["hp", "atk", "def", "spa", "spd", "spe"].map((key) => [key, 0]));
const moveNames = moves.map((id) => raw.moves[id].slug || raw.moves[id].name.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
const set = { form: mon.slug, ability: "drizzle", item: "none", nature: null, statsKnown: false, stats: zero, moves: moveNames };
const fake = { ...raw, metaRegulation: "M-C", tournamentTeams: { teams: [{ id: "one", regulation: "M-C", kind: "tournament", members: [set] }] } };
const missing = buildRecommendationCandidates({ data: fake }).builds.find((b) => b.slug === mon.slug && b.sourceQuality === "partial");
assert.equal(missing.nature, null);
assert.equal(missing.spread, null);
// Even when an overall Nature/aggregate exact spread exists, it cannot fill the
// independent capture's missing fields.
mon.usage = { natures: [["Modest", 90]], spread: { ...zero, spa: 32, spe: 32, hp: 2 } };
assert.equal(missing.nature, null);
assert.equal(missing.spread, null);
delete mon.usage;

const badRows = [
  { ...set, ability: "huge-power" },
  { ...set, item: "type-item" },
  { ...set, item: "leek" },
  { ...set, item: "charizardite-y" },
  { ...set, moves: ["not-a-real-move", ...moveNames.slice(1)] },
  { ...set, statsKnown: true, stats: { ...zero, hp: 33 } },
  { ...set, statsKnown: true, stats: null },
  { ...set, moves: "not-an-array" },
  { ...set, nature: "invented-nature" },
];
const bad = { ...raw, tournamentTeams: { teams: badRows.map((row, i) => ({ id: `bad-${i}`, regulation: "M-C", kind: "tournament", members: [row] })) } };
const rejected = buildRecommendationCandidates({ data: bad });
assert.equal(rejected.counts.rejectedCaptured, badRows.length, "Unconfirmed moves, impossible abilities, comparison items and invalid fields never become captured builds");
assert.equal(rejected.builds.some((b) => b.source.teamIds.some((id) => id.startsWith("bad-"))), false);

const offline = buildRecommendationCandidates({ data: raw, regulation: "M-B" });
assert.ok(offline.builds.length > 300 && offline.builds.every((b) => b.sourceQuality === "estimated"));
assert.ok(offline.builds.every((b) => b.moves.length === 4 && b.spreadKnown === false && b.natureKnown === false));
assert.ok(offline.limitations.some((line) => line.includes("M-B")));
const unverified = raw.pokemon.find((m) => m.learnset?.status !== "verified");
assert.equal(offline.builds.some((b) => b.slug === unverified.slug), false);

const current = normalizeCurrentBuild({ slug: mon.slug, ability: "huge-power", moves: [...moves, 999999], item: "none", spread: null, nature: null }, raw);
assert.equal(current.ability, null);
assert.equal(current.spread, null);
assert.equal(current.nature, null);
assert.deepEqual(current.moves, moves);
assert.equal(validateTeamBuilds([exact, exact]).valid, false, "Species Clause checks forms by species, not typing");
assert.equal(validateTeamBuilds(Array(7).fill(exact)).valid, false, "A seventh member is invalid");
const megas = candidates.builds.filter((b) => b.mon.isMega);
const twoMegas = [megas[0], megas.find((b) => b.mon.dex !== megas[0].mon.dex && b.sourceItem !== megas[0].sourceItem)];
assert.equal(validateTeamBuilds(twoMegas).valid, true, "Six-member rosters may carry alternative Mega stones");
assert.equal(validateTeamBuilds(twoMegas, { maxSize: 4, maxMega: 1 }).valid, false, "Only one modeled Mega activation is evaluated in a simultaneous battle selection");
console.log(`Recommendation build evidence passed: ${candidates.counts.builds} validated builds, ${candidates.counts.complete} complete, ${candidates.counts.partial} partial, 28 threats; construction ${elapsed.toFixed(1)}ms.`);
