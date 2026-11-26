import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateDamage, curveValue, damageFactor, shouldSelectPointer, visiblePart } from '../src/combat.mjs';

const app = new URL('../', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, app), 'utf8'));
const catalog = read('data/catalog.json');
const bastion = read('data/bastion.json');
const weapons = read('data/weapons.json');
const anvil = weapons.find(w => w.name === 'Anvil');
const groups = bastion.damageModel.data.groups;
const part = group => ({ resistanceGroup: group, partHp: 180, frameTransfer: { factor: null }, breakDamage: null, indestructibleTag: false });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('all GLB nodes/primitives resolve exactly to normalized records and source ownership', () => {
  for (const entry of catalog.arcs) {
    const arc = read(entry.data), mapping = read(arc.mapping);
    const bytes = readFileSync(new URL(arc.model, app));
    assert.equal(bytes.subarray(0,4).toString(), 'glTF');
    const gltf = JSON.parse(bytes.subarray(20,20 + bytes.readUInt32LE(12)).toString());
    let surfaces = 0;
    const seen = new Set();
    for (const node of gltf.nodes.filter(n => n.mesh !== undefined)) {
      assert.equal(node.extras.partId, node.name);
      const record = arc.parts.find(p => p.id === node.extras.partId);
      assert.ok(record?.geometry, `${entry.id}: ${node.name}`);
      assert.ok(!seen.has(record.id)); seen.add(record.id);
      assert.equal(record.geometry.sourceVertexGroup, record.id);
      const primitives = gltf.meshes[node.mesh].primitives;
      assert.equal(primitives.length, record.geometry.materialPrimitives);
      for (const primitive of primitives) {
        assert.ok(primitive.material !== undefined);
        surfaces += gltf.accessors[primitive.indices].count / 3;
      }
    }
    assert.equal(seen.size, mapping.parts.length);
    assert.equal(surfaces, mapping.sourceFaces);
    assert.ok(gltf.images.length > 0, 'original material textures must be present');
    assert.equal(arc.coverage.unmappedGameParts.length, 0);
    assert.equal(arc.coverage.unmappedSurfaces.length, 0);
  }
});

test('standard projectile weapons agree with independently maintained Markdown examples', () => {
  for (const weapon of weapons.filter(w=>w.channel === 'physical' && !w.id.includes(':') && w.damagePath !== 'hit-normalized-unresolved')) {
  const document = readFileSync(new URL(`data/evidence/Stats/Weapons/${weapon.name}.md`, app), 'utf8');
  const section = document.split('### Direct physical damage to ARC')[1].split('###')[0];
  for (const group of ['Normal','Armor','Sturdy','WeakPoint','Critical','Fragile']) {
    const match = section.match(new RegExp(`\\| ${group} \\| ([0-9.]+)`));
    assert.ok(match, group);
    near(calculateDamage(part(group),weapon,bastion.damageModel.data).damage, Number(match[1]));
  }
  }
});

test('Armor weapon penetration is capped; Sturdy ignores the Armor-specific bonus', () => {
  near(damageFactor('Armor',{...anvil,armorMultiplier:10},groups),1);
  near(damageFactor('Sturdy',{...anvil,armorMultiplier:10},groups),0.4);
  near(damageFactor('Critical',anvil,groups),1.5);
});

test('distance is separate from baseline; exported falloff can exceed 1', () => {
  const baseline=calculateDamage(part('Armor'),anvil,bastion.damageModel.data);
  const actual=calculateDamage(part('Armor'),anvil,bastion.damageModel.data,{mode:'distance',distance:5});
  near(baseline.damage,24); near(actual.damage,28.8);
  near(curveValue(anvil.curve,1000),1.1005);
  assert.equal(curveValue(anvil.curve,-1),null);
  assert.equal(curveValue(anvil.curve,999999),null);
  assert.equal(calculateDamage(part('Armor'),anvil,bastion.damageModel.data,{mode:'distance',distance:NaN}).damage,null);
});

test('pellet count is per actual weapon and not inferred from penetration tier', () => {
  const shotgun=weapons.find(w=>w.name==='Il Toro');
  assert.equal(shotgun.projectiles,9);
  near(calculateDamage(part('Normal'),shotgun,bastion.damageModel.data,{pellets:9}).damage,63);
  assert.equal(calculateDamage(part('Normal'),shotgun,bastion.damageModel.data,{pellets:10}).damage,null);
  assert.equal(calculateDamage(part('Normal'),shotgun,bastion.damageModel.data,{pellets:1.5}).damage,null);
});

test('unknown differs from confirmed zero, including direct frame damage', () => {
  assert.equal(calculateDamage(part(null),anvil,bastion.damageModel.data).damage,null);
  assert.equal(calculateDamage(part('Normal'),anvil,bastion.damageModel.data).frameDamage,null);
  const zero={groups:{Zero:{physical:{damage_taken_multiplier:0}}}};
  const result=calculateDamage({...part('Zero'),frameTransfer:{factor:1}},anvil,zero);
  assert.equal(result.damage,0); assert.equal(result.frameDamage,0); assert.equal(result.referenceHits,null);
});

test('HP, extra Break DMG and ordinary shot damage never substitute for each other', () => {
  const rear=bastion.parts.find(p=>p.id==='Weakpoint_02');
  const result=calculateDamage(rear,anvil,bastion.damageModel.data);
  assert.equal(rear.partHp,450); assert.equal(result.damage,60);
  assert.equal(result.referenceHits,8); assert.equal(result.breakDamage,null); assert.equal(result.shotsToBreak,null);
  const observed=read('arc_hitzones.json').arcs.Bastion.hitzones.find(r=>r.name==='Cannister');
  assert.equal(observed.breakDamage,90);
});

test('explosive squish is an unresolved live setting; both scenarios remain distinct', () => {
  const hull=weapons.find(w=>w.name==='Hullcracker');
  assert.equal(calculateDamage(part('Armor'),hull,bastion.damageModel.data).damage,null);
  near(calculateDamage(part('Armor'),hull,bastion.damageModel.data,{explosiveFlag:false}).damage,80);
  near(calculateDamage(part('Armor'),hull,bastion.damageModel.data,{explosiveFlag:true}).damage,121.6);
  assert.equal(calculateDamage(part('Armor'),hull,bastion.damageModel.data,{mode:'distance',explosiveFlag:true}).damage,null);
});

test('query-only sockets remain records; hidden geometry restores and isolation reveals it', () => {
  const sample={id:'a',geometry:{},resistanceGroup:'Armor'};
  const state={selected:'a',hidden:new Set(['a']),previewHidden:new Set(),reveal:false,isolated:false};
  assert.equal(visiblePart(sample,state),false);
  assert.equal(visiblePart(sample,{...state,isolated:true}),true);
  assert.equal(visiblePart(sample,{...state,hidden:new Set()}),true);
  assert.equal(visiblePart({...sample,geometry:null},state),false);
});

test('pointer selection rejects drags, multi-touch, cancellation and secondary buttons', () => {
  const start={x:10,y:10,pointerId:1,button:0,multi:false};
  assert.equal(shouldSelectPointer(start,{x:12,y:12,pointerId:1}),true);
  assert.equal(shouldSelectPointer(start,{x:18,y:12,pointerId:1}),false);
  assert.equal(shouldSelectPointer({...start,multi:true},{x:10,y:10,pointerId:1}),false);
  assert.equal(shouldSelectPointer({...start,button:2},{x:10,y:10,pointerId:1}),false);
  assert.equal(shouldSelectPointer(start,{x:10,y:10,pointerId:1,cancelled:true}),false);
});
