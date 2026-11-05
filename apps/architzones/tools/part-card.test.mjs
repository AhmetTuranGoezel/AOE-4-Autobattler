import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { partCardHtml, percentageChange, compactConsequence } from '../src/part-card.mjs';

const read = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const weapons = read('data/weapons.json'), catalog = read('data/catalog.json');
const arc = read('data/hydra.json'), weapon = weapons.find(w => w.name === 'Anvil');
const part = arc.parts.find(p => p.id === 'Armor_01');
const visibleText = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('Every part card stays below 40 words for every supported damage type', () => {
  let count = 0;
  for (const entry of catalog.arcs) {
    const a = read(entry.data);
    for (const p of a.parts) for (const [type, explosiveFlag] of [['physical', null], ['fire', null], ['electric', null], ['melee', null], ['explosive', null], ['explosive', false], ['explosive', true]]) {
      const text = visibleText(partCardHtml({ part: p, weapon, arc: a, type, explosiveFlag }));
      assert.ok(text.split(' ').length < 40, `${entry.id}/${p.id}: ${text}`);
      count++;
    }
  }
  assert.equal(count, 7063);
});
test('Selected card contains one multiplier and percentage, with no comparison or repeated weapon metadata', () => {
  const html = partCardHtml({ part, weapon, arc });
  assert.equal((html.match(/id="effective-multiplier"/g) || []).length, 1);
  assert.equal((visibleText(html).match(/0.6\u00d7/g) || []).length, 1);
  assert.match(html, /40% less damage/);
  assert.doesNotMatch(html, /comparison|Anvil|Heavy|penetration|Why this|baseline|reference|Break DMG/i);
});
test('Unknown, confirmed zero and normal response have distinct concise labels', () => {
  assert.equal(percentageChange(null), 'Response unknown');
  assert.equal(percentageChange(0), '100% less (verified zero)');
  assert.equal(percentageChange(1), '0% change');
  assert.equal(percentageChange(1.5), '50% more damage');
  const unknown = partCardHtml({ part: { ...part, resistanceGroup: null, partHp: null }, weapon, arc });
  assert.match(unknown, /Response unknown/); assert.match(unknown, /Part HP Unknown/);
  assert.doesNotMatch(unknown, /0\u00d7|immun|NaN|Infinity/);
});
test('Indestructible replaces HP without claiming zero surface or frame damage', () => {
  const fixed = arc.parts.find(p => p.id === 'CenterAxis_01');
  const html = partCardHtml({ part: fixed, weapon, arc });
  assert.match(html, />Indestructible</);
  assert.doesNotMatch(visibleText(html), /Part HP|999|immune|zero|cannot receive/);
  assert.match(html, /does not establish zero surface damage or zero machine-health transfer/);
  assert.match(html, /0.4\u00d7/);
});
test('At most one actual consequence is included, with its threshold or group condition', () => {
  const turret = arc.parts.find(p => p.id === 'Turret_01');
  assert.match(compactConsequence(turret, arc), /^At 1% HP: destroys/);
  const html = partCardHtml({ part: turret, weapon, arc });
  assert.equal((html.match(/class="effect-line"/g) || []).length, 1);
  assert.equal(compactConsequence(part, arc), null);
});
test('Hover card reuses concise content without a second selected-multiplier identifier', () => {
  const html = partCardHtml({ part, weapon, arc, pinned: false });
  assert.doesNotMatch(html, /effective-multiplier/);
  assert.match(html, /0.6\u00d7/);
});
