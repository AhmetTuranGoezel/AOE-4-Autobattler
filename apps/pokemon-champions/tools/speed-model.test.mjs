import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseStatContext, compareRosterSpeed, rankTeamSpeeds, speedBenchmarks, teamMemberSpeed, unmodifiedSpeed } from "../src/speed-model.js";
import { renderOverviewSpeed, renderTeamSpeed, speedComparisonState } from "../src/speed-view.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const getMon = (slug) => data.pokemon.find((mon) => mon.slug === slug);
const heatran = getMon("heatran");
const spread = { spe: 32 };
assert.deepEqual(speedBenchmarks(heatran).map(({ speed, plusOne, tailwind }) => [speed, plusOne, tailwind]),
  [[141, 211, 282], [129, 193, 258], [97, 145, 194], [87, 130, 174]]);
assert.equal(unmodifiedSpeed(heatran, null, null), 97);
assert.equal(unmodifiedSpeed(heatran, spread, "timid"), 141);
const active = { mon: heatran, spread, nature: "timid", item: "choice-scarf", ability: "flash-fire" };
assert.equal(teamMemberSpeed(active, data), 211);
assert.equal(teamMemberSpeed({ ...active, item: "iron-ball" }, data), 70, "Floor odd item-adjusted values");
assert.equal(teamMemberSpeed({ ...active, ability: "klutz" }, data), 141);
assert.equal(teamMemberSpeed({ ...active, stages: { spe: 6 } }, data), 211, "No inferred battle stage");
assert.equal(teamMemberSpeed({ mon: getMon("heatran-mega"), item: "choice-scarf" }, data), 87, "Mega cannot use Scarf");
assert.equal(teamMemberSpeed({ mon: heatran, spread: null, nature: null, item: null }, data), 97);

const uninvested = { mon: heatran, spread: null, nature: null };
const alsoHeatran = { ...uninvested, mon: { ...heatran, name: "Synthetic tie", slug: "heatran-tie" } };
const team = [alsoHeatran, uninvested, active];
assert.deepEqual(rankTeamSpeeds(team, data).map(({ speed, tied }) => [speed, tied]), [[211, false], [97, true], [97, true]]);
const form = (slug, spe, available = true) => ({ ...heatran, name: slug, slug, stats: { ...heatran.stats, spe }, available });
const rows = [
  heatran, form("other-form", 77), form("lower-far", 40), form("lower-close", 76), form("higher-far", 120),
  form("higher-close", 78), form("unavailable", 77, false), form("missing", null),
];
const cmp = compareRosterSpeed(rows, { slug: heatran.slug, speed: 97 }, "uninvested");
assert.equal(cmp.total, 5);
assert.deepEqual(cmp.ties.map(({ mon }) => mon.slug), ["other-form"]);
assert.deepEqual(cmp.faster.map(({ speed }) => speed), [98, 140]);
assert.deepEqual(cmp.slower.map(({ speed }) => speed), [96, 60]);
assert.equal(compareRosterSpeed(rows, { slug: heatran.slug, speed: 97 }, "max").ties.length, 0);
assert.equal(compareRosterSpeed(rows, { slug: heatran.slug, speed: 97 }, "max").faster.length, 5);
assert.equal(compareRosterSpeed(rows, { slug: heatran.slug, speed: null }).total, 0);

const context = baseStatContext(heatran, rows);
assert.deepEqual(context.find(({ key }) => key === "hp"), { key: "hp", range: [166, 198], median: 91, rank: 1, total: 7 });
assert.deepEqual(context.find(({ key }) => key === "spe"), { key: "spe", range: [87, 141], median: 77, rank: 3, total: 6 });
assert.equal(context.find(({ key }) => key === "bst").range, null, "Don't imply an independent max spread is legal");

const overview = renderOverviewSpeed(heatran, data, spread, "timid");
assert.match(overview, /data-current-speed>141/);
assert.match(overview, /data-speed-compare>/, "The roster comparison starts closed");
assert.doesNotMatch(overview, /data-speed-count/, "Don't calculate comparison rows just to open Overview");
const html = renderTeamSpeed([alsoHeatran, active], data, { ...speedComparisonState(), open: true, member: "removed" });
assert.match(html, /value="heatran" selected/, "Fallback to fastest remaining in-scope member");
assert.match(html, /0 SP assumed · Neutral assumed/);
assert.match(html, /Heatran · 211 Speed/);
assert.match(renderOverviewSpeed(heatran, { pokemon: [heatran] }, null, null, { ...speedComparisonState(), open: true }), /No other roster forms/);
console.log("Speed passed: Heatran benchmarks, item rounding, scope fallback, roster counts/ties/order, base ranges/ranks and empty states.");
