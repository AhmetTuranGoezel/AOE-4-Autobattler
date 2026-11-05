import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeMultiplier, multiplierCategory, multiplierExplanation, groupParts, destructionPreview } from '../src/damage-guide.mjs';
import { MACHINE_GUIDES, guideSteps } from '../src/machine-guides.mjs';

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)));
const weapons = read('data/weapons.json'), catalog = read('data/catalog.json');
const arc = read('data/bastion.json'), rocketeer = read('data/rocketeer.json');
const weapon = name => weapons.find(w => w.name === name);
const armor = arc.parts.find(p => p.resistanceGroup === 'Armor');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('Anvil and Kettle Armor examples are 0.60 and 0.08, with correct percentages', () => {
  const anvil = analyzeMultiplier(armor, weapon('Anvil'), arc);
  close(anvil.base, .4); close(anvil.modifier, 1.5); close(anvil.factor, .6);
  close(analyzeMultiplier(armor, weapon('Kettle'), arc).factor, .08);
  assert.notEqual(anvil.color, analyzeMultiplier(armor, weapon('Kettle'), arc).color);
  assert.match(anvil.explanation, /60% gets through \/ 40% less/);
  assert.match(multiplierExplanation(1.5), /50% more/);
});
test('Ammo and penetration labels never act as universal numeric modifiers', () => {
  const w = { ...weapon('Kettle'), ammoType: 'Heavy', arcPenetration: 'Very Strong' };
  close(analyzeMultiplier(armor, w, arc).factor, .08);
  assert.equal(weapon('Anvil').ammoType, 'Heavy');
  assert.equal(weapon('Kettle').arcPenetration, 'Very Weak');
});
test('Armor-only modifiers never affect Sturdy, and headshot properties are irrelevant', () => {
  const sturdy = arc.parts.find(p => p.resistanceGroup === 'Sturdy');
  const w = { ...weapon('Anvil'), armorMultiplier: 100, headshotMultiplier: 100 };
  close(analyzeMultiplier(sturdy, w, arc).factor, .4);
  const weak = arc.parts.find(p => p.resistanceGroup === 'WeakPoint');
  close(analyzeMultiplier(weak, w, arc).factor, 1.5);
  close(analyzeMultiplier(armor, w, arc).factor, 1);
});
test('Fire, electric and melee use their own response with no bullet modifier', () => {
  for (const type of ['fire', 'electric', 'melee']) {
    const a = analyzeMultiplier(armor, weapon('Anvil'), arc, type);
    const k = analyzeMultiplier(armor, weapon('Kettle'), arc, type);
    close(a.factor, .4); close(k.factor, .4);
    assert.equal(a.modifierApplies, false);
  }
});
test('Unknown, verified zero and low nonzero effectiveness are distinct', () => {
  assert.equal(multiplierCategory(null), 'unknown');
  assert.equal(multiplierCategory(0), 'zero');
  assert.equal(multiplierCategory(.08), 'reduced');
  assert.doesNotMatch(multiplierExplanation(.08), /immun|zero|heavy/i);
  const unknown = { ...armor, resistanceGroup: null };
  assert.equal(analyzeMultiplier(unknown, weapon('Anvil'), arc).factor, null);
  const changed = structuredClone(arc);
  changed.damageModel.data.groups.Armor.fire.damage_taken_multiplier = 0;
  assert.equal(analyzeMultiplier(armor, weapon('Anvil'), changed, 'fire').category, 'zero');
});
test('Missing required weapon modifiers remain unknown, never neutral', () => {
  const a = analyzeMultiplier(armor, { ...weapon('Anvil'), armorMultiplier: null }, arc);
  assert.equal(a.factor, null); assert.equal(a.modifierApplies, true);
});
test('Explosives have explicit alternative scenarios, never a confirmed live default', () => {
  const a = analyzeMultiplier(armor, weapon('Hullcracker'), arc, 'explosive');
  assert.equal(a.factor, null);
  close(a.scenarios[0].factor, .8); close(a.scenarios[1].factor, 1.216);
  close(analyzeMultiplier(armor, weapon('Hullcracker'), arc, 'explosive', true).factor, 1.216);
  assert.equal(analyzeMultiplier(armor, weapon('Hullcracker'), arc, 'physical').factor, null);
});
test('Every supported ARC has distinct, grounded, geometry-resolved guide steps', () => {
  assert.equal(Object.keys(MACHINE_GUIDES).length, catalog.arcs.length);
  const text = new Set();
  for (const entry of catalog.arcs) {
    const a = read(entry.data), steps = guideSteps(a);
    assert.ok(steps.length >= 2, entry.id);
    assert.ok(!text.has(steps.map(s => s.text).join('')), entry.id);
    text.add(steps.map(s => s.text).join(''));
    for (const step of steps) assert.ok(step.parts.length, `${entry.id}: ${step.title}`);
  }
});
test('Region and equivalent-component grouping retains every record exactly once', () => {
  for (const entry of catalog.arcs) {
    const a = read(entry.data), grouped = groupParts(a.parts).flatMap(r => r.families);
    const ids = grouped.flatMap(f => f.parts.map(p => p.id));
    assert.deepEqual(ids.sort(), a.parts.map(p => p.id).sort(), entry.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const f of grouped) assert.equal(new Set(f.parts.map(p => `${p.partHp}/${p.resistanceGroup}/${p.indestructibleTag}/${p.healthPool.kind}`)).size, 1);
  }
});
test('Rocketeer armor inspection leaves every thruster present', async () => {
  const { visiblePart } = await import('../src/combat.mjs');
  const state = { reveal: true, hidden: new Set(), previewHidden: new Set() };
  const plates = rocketeer.parts.filter(p => /^ThrusterArmor/.test(p.id));
  const thrusters = rocketeer.parts.filter(p => /^Thruster_[LR]_\d+$/.test(p.id));
  assert.equal(plates.length, 16); assert.equal(thrusters.length, 4);
  assert.ok(plates.every(p => p.partHp === 24 && !visiblePart(p, state)));
  assert.ok(thrusters.every(p => p.partHp === 345 && visiblePart(p, state)));
  for (const part of [...plates, ...thrusters]) assert.deepEqual(destructionPreview(part), []);
  assert.ok(rocketeer.healthGroups.every(g => g.sharedPool === null));
});
test('Destruction previews use explicit threshold rules, never hierarchy or break-off probabilities', () => {
  const joint = arc.parts.find(p => p.id === 'Weakpoint_01_L_01');
  assert.deepEqual(destructionPreview(joint), ['LowerLeg_01_L_01']);
  const plate = rocketeer.parts.find(p => p.id === 'ThrusterArmor_01');
  assert.deepEqual(destructionPreview({ ...plate, dismemberment: { ProbabilityOfBreakingOff: 1 } }), []);
  assert.deepEqual(destructionPreview({ ...joint, chainDestruction: joint.chainDestruction.map(r => ({ ...r, trigger: { ...r.trigger, bHealthThresholdTrigger: false } })) }), []);
});
test('Indestructible tags and large local HP remain separate concepts', () => {
  const leaper = read('data/leaper.json');
  assert.equal(leaper.parts.find(p => p.id === 'Thruster_01_C_01').indestructibleTag, true);
  assert.equal(arc.parts.find(p => p.id === 'HeadPivot').indestructibleTag, false);
  assert.ok(arc.parts.find(p => p.id === 'HeadPivot').partHp > 1e6);
});
