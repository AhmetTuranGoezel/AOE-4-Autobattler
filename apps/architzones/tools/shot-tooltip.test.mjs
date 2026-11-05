import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shotTooltipHtml, tooltipPosition } from '../src/shot-tooltip.mjs';

const app = new URL('../', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, app), 'utf8'));
const arc = read('data/bastion.json');
const weapons = read('data/weapons.json');
const part = arc.parts.find(p => p.id === 'Weakpoint_02');
const weapon = weapons.find(w => w.name === 'Anvil');
const options = { mode: 'baseline', distance: 5, pellets: 1 };
const preview = extra => shotTooltipHtml({ part, weapon, arc, options, ...extra });

test('hover card separates part HP, shot damage, frame damage and observed Break DMG', () => {
  const html = preview({ observedBreakDamage: 90 });
  assert.match(html, /<strong>60<\/strong><span>Damage to part \/ shot/);
  assert.match(html, /<strong>450<\/strong><span>Configured part HP/);
  assert.match(html, /<strong>Unknown<\/strong><span>Damage reaching frame/);
  assert.match(html, /<strong>Unknown<\/strong><span>Extra part Break DMG/);
  assert.match(html, /90 extra Break DMG \/ unverified/);
  assert.match(html, /Actual shots to break: <strong>Unknown/);
});

test('hover card uses selected distance rather than substituting baseline damage', () => {
  const html = preview({ options: { ...options, mode: 'distance', distance: 5 } });
  assert.match(html, /<strong>72<\/strong><span>Damage to part \/ shot/);
  assert.match(html, /5 m \/ distance falloff applied/);
  assert.match(html, /1.2 falloff/);
  assert.match(preview(), /Baseline reference \/ distance not applied/);
});

test('hover card follows the actual weapon and configured projectile hits', () => {
  const rattler = weapons.find(w => w.name === 'Rattler');
  assert.match(preview({ weapon: rattler }), /<strong>13.5<\/strong><span>Damage to part/);
  const shotgun = weapons.find(w => w.name === 'Il Toro');
  const html = preview({ weapon: shotgun, options: { ...options, pellets: 9 } });
  assert.match(html, /<strong>94.5<\/strong><span>Damage to part/);
  assert.match(html, /9 \/ 9 projectile\(s\)/);
});

test('unavailable damage never renders zero, NaN, or an invented hit count', () => {
  const html = preview({ part: { ...part, resistanceGroup: null, partHp: null } });
  assert.match(html, /<strong>Unknown<\/strong><span>Damage to part/);
  assert.match(html, /Resistance group or required weapon modifier is unavailable/);
  assert.doesNotMatch(html, /NaN|Infinity/);
  const far = preview({ options: { ...options, mode: 'distance', distance: 999 } });
  assert.match(far, /Distance is outside the exported curve/);
});

test('verified zero remains a displayed number', () => {
  const html = preview({ part: { ...part, breakDamage: 0 } });
  assert.match(html, /<strong>0<\/strong><span>Extra part Break DMG/);
});

test('explosive hover shows both setting branches with no confirmed live result', () => {
  const html = preview({ part: { ...part, resistanceGroup: 'Armor' }, weapon: weapons.find(w => w.name === 'Hullcracker') });
  assert.match(html, /setting OFF<\/span><strong>80/);
  assert.match(html, /setting ON<\/span><strong>121.6/);
  assert.match(html, /Neither scenario is confirmed live damage/);
});

test('conditional group destruction is displayed separately from ordinary shot damage', () => {
  const leaper = read('data/leaper.json');
  const html = preview({ arc: leaper, part: leaper.parts.find(p => p.id === 'Core') });
  assert.match(html, /1,000 configured extra damage/);
  assert.match(html, /Conditional group event; not added to this shot/);
  assert.match(html, /<strong>40<\/strong><span>Damage to part/);
});

test('part and weapon names are escaped in the hover card', () => {
  const html = preview({ part: { ...part, name: '<img src=x onerror=alert(1)>' }, weapon: { ...weapon, name: '<script>bad</script>' } });
  assert.doesNotMatch(html, /<img|<script>/);
  assert.match(html, /&lt;img/);
});

test('tooltip flips and clamps at viewport edges', () => {
  for (const point of [{ x: 0, y: 0 }, { x: 1535, y: 1099 }, { x: 800, y: 600 }]) {
    const result = tooltipPosition(point, { width: 370, height: 450 }, { width: 1536, height: 1100 });
    assert.ok(result.x >= 10 && result.x + 370 <= 1526);
    assert.ok(result.y >= 10 && result.y + 450 <= 1090);
  }
  const mobile = tooltipPosition({ x: 380, y: 800 }, { width: 370, height: 500 }, { width: 390, height: 844 });
  assert.equal(mobile.x, 10);
  assert.ok(mobile.y + 500 <= 834);
});
