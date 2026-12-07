import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DETAIL_TABS } from "../src/detail.js";
import { renderStatRows, statValues, tickStatLab, emptySpread, maxStatPoints, legalStatPoints } from "../src/stat-lab.js";
import { baseStatContext } from "../src/speed-model.js";

assert.deepEqual(DETAIL_TABS, ["overview", "meta", "moves"]);
const nearlyFull = Object.freeze({ ...emptySpread(), hp: 32, spa: 32, spe: 1 });
assert.equal(maxStatPoints(nearlyFull, "spe"), 2, "Max includes the edited stat's existing points");
assert.equal(legalStatPoints(nearlyFull, "spe", 32), 2);
assert.equal(legalStatPoints(nearlyFull, "spe", -1), 0);
assert.equal(legalStatPoints(null, "spe", 44), 32);
assert.equal(legalStatPoints(null, "spe", 17.5), 17);
const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url)));
for (const slug of ["hydreigon", "florges"]) {
  const mon = data.pokemon.find(mon => mon.slug === slug);
  const spread = { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 };
  for (const [points, nature] of [[null, null], [spread, "modest"]]) {
    const html = renderStatRows(mon, points || emptySpread(), nature, baseStatContext(mon, data.pokemon));
    const values = statValues(mon, points, nature);
    assert.equal((html.match(/data-stat-row=/g) || []).length, 6);
    for (const [stat, value] of Object.entries(values)) {
      assert.ok(html.includes(`data-stat-current="${stat}">${value}</b>`), `${slug} ${stat} must stay readable`);
      assert.ok(html.includes(`<td class="ws-base">${mon.stats[stat]}</td>`));
      assert.ok(html.includes(`data-pt-num="${stat}"`));
    }
    assert.equal((html.match(/data-base-median=/g) || []).length, 6);
    assert.match(html, />Base<\/th>/);
    assert.match(html, />Lv50<\/th>/);
  }
}
const hydreigon = data.pokemon.find(mon => mon.slug === "hydreigon");
const current = {}, budget = {};
const liveRoot = {
  querySelectorAll: selector => selector === '[data-stat-current="spa"]' ? [current] : selector === "[data-build-points]" ? [budget] : [],
  querySelector: () => null,
};
const invested = { ...emptySpread(), spa: 32 };
tickStatLab(liveRoot, hydreigon, invested, "modest");
const spa = statValues(hydreigon, invested, "modest").spa;
assert.equal(current.textContent, spa);
assert.equal(budget.textContent, "34 left");
console.log("Detail presentation passed: visible Base stats, medians, point editing and live Lv50 values for neutral and trained builds");
