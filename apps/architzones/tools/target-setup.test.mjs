import test from 'node:test';
import assert from 'node:assert/strict';
import { removablePlate, memoizedAnalysis } from '../src/target-setup.mjs';
import { visiblePart } from '../src/combat.mjs';
import { sampleBlast } from '../src/spatial-combat.mjs';

const part = { id:'Plate', geometry:true, resistanceGroup:'Armor', tags:['Part.Decorator.ID.Armor.Heavy'] };
test('only mapped destructible-tag-compatible armor is removable', () => {
  assert.ok(removablePlate(part));
  assert.equal(removablePlate({...part,id:'Body',tags:[...part.tags,'Part.Decorator.ID.Frame']}),false);
  assert.equal(removablePlate({...part,id:'ThrusterBase',tags:[]}),false);
  for (const changes of [{geometry:false},{indestructibleTag:true},{resistanceGroup:'Normal'},{proxyDefinition:'Proxy'}]) {
    assert.equal(removablePlate({...part,...changes}),false);
  }
});
test('a manually hidden plate stays hidden even in isolated inspection', () => {
  assert.equal(visiblePart(part,{removed:new Set([part.id]),isolated:true,selected:part.id}),false);
});
test('optional analysis runs only on demand, caches inputs and discards disabled results', () => {
  let calls=0;
  const solve=memoizedAnalysis(()=>++calls);
  assert.equal(solve(false,['a']),null);
  assert.equal(calls,0);
  assert.equal(solve(true,['a']),1);
  assert.equal(solve(true,['a']),1);
  assert.equal(solve(true,['b']),2);
  assert.equal(solve(false,['b']),null);
  assert.equal(solve(true,['b']),3);
});
test('a sampled contact with missing radial falloff is unknown, not a miss', () => {
  const [row] = sampleBlast([{id:part.id,exposed:true,distance:0.2}], [{...part,frameTransfer:{factor:null}}],
    {channel:'explosive',projectiles:1,blast:{curve:[]}}, {groups:{}}, {radius:1});
  assert.equal(row.exposedFraction,1);
  assert.equal(row.exposure,null);
  assert.equal(row.damage,null);
});
