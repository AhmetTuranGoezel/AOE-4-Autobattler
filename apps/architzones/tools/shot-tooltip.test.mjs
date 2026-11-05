import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shotTooltipHtml, tooltipPosition } from '../src/shot-tooltip.mjs';
const read = path => JSON.parse(readFileSync(new URL(`../data/${path}.json`, import.meta.url)));
const arc = read('bastion'), weapons = read('weapons'), weapon = weapons.find(w => w.name === 'Anvil');
const part = arc.parts.find(p => p.id === 'Weakpoint_02');
const html = overrides => shotTooltipHtml({ arc, weapon, part, ...overrides });

test('Hover contains only concise part information, not repeated toolbar metadata', () => {
  const value = html();
  for (const text of ['Rear canister', '1.5', '50% more damage', 'Part HP 450']) assert.ok(value.includes(text), text);
  assert.ok(value.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).length < 40);
  assert.doesNotMatch(value, /Anvil|Heavy ammo|penetration|Click to pin|baseline|reference|configuration|Break DMG|base &times;|PrecompiledScript/i);
});
test('Hover follows actual weapon and damage type, not range or projectile settings', () => {
  const armor = arc.parts.find(p => p.resistanceGroup === 'Armor');
  assert.match(html({ part: armor, weapon: weapons.find(w => w.name === 'Kettle') }), /0.08/);
  assert.match(html({ part: armor, type: 'fire' }), /0.4/);
  assert.match(html({ part: armor, options: { distance: 999, pellets: 99 } }), /0.6/);
});
test('Unknown damage is not converted into zero', () => {
  const value = html({ part: { ...part, resistanceGroup: null, partHp: null } });
  assert.match(value, /Unknown/); assert.doesNotMatch(value, /0\u00d7|NaN|Infinity/);
});
test('Verified zero remains a number in the hover', () => {
  const changed = structuredClone(arc);
  changed.damageModel.data.groups.WeakPoint.fire.damage_taken_multiplier = 0;
  assert.match(html({ arc: changed, type: 'fire' }), /0\u00d7/);
});
test('Indestructible labeling replaces a misleading huge foreground HP value', () => {
  const leaper = read('leaper'), fixed = leaper.parts.find(p => p.id === 'Thruster_01_C_01');
  const value = html({ arc: leaper, part: fixed });
  assert.match(value, />Indestructible</); assert.doesNotMatch(value, /5,000/);
});
test('Explosive hover shows an unknown state until a scenario is explicitly selected', () => {
  const value = html({ type: 'explosive' });
  assert.match(value, /Live setting unknown/); assert.doesNotMatch(value, /3\u00d7|1.92\u00d7/);
  assert.match(html({ type: 'explosive', explosiveFlag: true }), /1.92\u00d7/);
  assert.match(html({ type: 'explosive', explosiveFlag: true }), /scenario/);
});
test('Known consequence is short; technical and observed break records remain out of hover', () => {
  const value = html();
  assert.match(value, /At 1% HP:/);
  assert.doesNotMatch(value, /90 extra|source|query|Property/i);
});
test('Part and weapon labels are escaped', () => {
  const value = html({ part: { ...part, id: 'test-unmapped-name', name: '<img src=x onerror=1>' }, weapon: { ...weapon, name: '<script>bad</script>' } });
  assert.doesNotMatch(value, /<img|<script>/); assert.match(value, /&lt;img/);
});
test('Tooltip stays inside narrow and wide viewport edges', () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const p = tooltipPosition({ x: viewport.width - 5, y: viewport.height - 5 }, { width: 265, height: 230 }, viewport);
    assert.ok(p.x >= 10 && p.x + 265 <= viewport.width - 10);
    assert.ok(p.y >= 10 && p.y + 230 <= viewport.height - 10);
  }
});
