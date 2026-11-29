import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateDamage } from '../src/combat.mjs';
import { orderedRecipients, shotIntersections, technicalPart, burnTimeline, fireApplications, cumulative, sampleBlast } from '../src/spatial-combat.mjs';
import { weaponMetrics, rankWeapons } from '../src/weapon-performance.mjs';
const read = name => JSON.parse(readFileSync(new URL('../data/'+name+'.json', import.meta.url), 'utf8'));
const arc = read('bastion'), weapons = read('weapons');
const weapon = (name, config) => weapons.find(w => w.name === name && (config ? w.configId === config : !w.id.includes(':')));
const model = arc.damageModel.data;
const p = (id, group='Armor', pool={kind:'unknown'}) => ({id, geometry:{}, kind:'game part',tags:[], resistanceGroup:group, healthPool:pool, frameTransfer:{factor:null},partHp:180,breakDamage:null});

test('Anvil and Jupiter match the independent priority source examples', () => {
  for (const [name, values] of [['Anvil',[24,16,60]],['Jupiter',[60,24,117]]]) for (const [i, group] of ['Armor','Sturdy','WeakPoint'].entries()) {
    assert.ok(Math.abs(calculateDamage(p('x',group),weapon(name),model).damage-values[i]) < 1e-8);
  }
  assert.equal(weapon('Anvil').performance.rpm,40);
  assert.equal(weapons.find(w=>w.name==='Anvil'&&w.configId==='level-4').performance.rpm,70);
});
test('all configuration identities are unique, levels and Amplified are not ammo switches', () => {
  assert.equal(new Set(weapons.map(w=>w.id)).size,weapons.length);
  assert.equal(new Set(weapons.map(w=>w.weaponId)).size,26);
  assert.equal(weapon('Hullcracker').baseDamage,100);
  assert.equal(weapon('Rascal').baseDamage,75);
  for (const [name, magnitude] of [['Hullcracker',60],['Rascal',45]]) {
    const w=weapon(name,'IncendiaryRounds');
    assert.ok(w.configuration.startsWith('Amplified'));
    assert.equal(w.baseDamage,magnitude);assert.equal(w.burn.lifetime,4);assert.equal(w.burn.applicationInterval,.5);
    assert.equal(w.blast.radiusMeters,1);
  }
});
test('permutation pellet overrides preserve Anvil splitter and Il Toro slug', () => {
  assert.equal(weapon('Anvil','ProjectileSplitter').projectiles,4);
  assert.equal(weapon('Il Toro','SlugRounds').projectiles,1);
});
test('zero armor propagation does not cancel the explosion', () => {
  const w=weapon('Hullcracker');assert.equal(w.armorPropagationMultiplier,0);
  assert.equal(calculateDamage(p('x'),w,model,{explosiveFlag:false}).damage,80);
});
test('penetration deduplicates triangles, material primitives, exits and known shared pools', () => {
  const parts=[p('a'),p('b'),p('v1','Normal',{kind:'shared-frame',combatPart:'Frame'}),p('v2','Normal',{kind:'shared-frame',combatPart:'Frame'})];
  const hits=[{id:'a',distance:2},{id:'a',distance:1},{id:'b',distance:3},{id:'a',distance:4},{id:'v1',distance:5},{id:'v2',distance:6}];
  assert.deepEqual(orderedRecipients(hits,parts).map(h=>h.id),['a','b','v1']);
  const w=weapon('Jupiter');assert.equal(w.penetration.perHitMultiplier,.75);assert.equal(w.armorPropagationMultiplier,.4);
  const unresolved=shotIntersections(hits,parts,w,model);
  assert.equal(unresolved[1].damage,null);
  const scenario=shotIntersections(hits,parts,w,model,{assumePenetration:true});
  assert.equal(scenario[0].damage,60);assert.equal(scenario[1].damage,45);assert.equal(scenario[2].damage,33.75);
});
test('helpers are optional without excluding high-HP real armor or body surfaces', () => {
  assert.equal(technicalPart({...p('plate'),partHp:1e9}),false);
  assert.equal(technicalPart({...p('Body'),indestructibleTag:true}),false);
  assert.equal(technicalPart({...p('real'),geometry:null}),true);
  assert.equal(technicalPart({...p('Socket_01')}),true);
});
test('burn application timers and periodic damage timers are distinct, with no immediate tick', () => {
  const burn=weapon('Hullcracker','IncendiaryRounds').burn;
  assert.deepEqual(fireApplications(burn),[0,.5,1,1.5,2,2.5,3,3.5]);
  const events=burnTimeline(burn,fireApplications(burn));
  assert.equal(events[0].time,.1);assert.equal(events.at(-1).time,4.9);
  assert.equal(cumulative(events,0).burn,0);assert.equal(cumulative(events,.5).burn,5.625);
  assert.equal(cumulative(events).burn,55.125);
});
test('duplicate particles/shots never multiply a full burn per mesh or application', () => {
  const burn=weapon('Rascal','IncendiaryRounds').burn;
  const single=burnTimeline(burn,fireApplications(burn));
  assert.deepEqual(single,burnTimeline(burn,fireApplications(burn,[0,0,0])));
  const overlap=burnTimeline(burn,fireApplications(burn,[0,1]));
  assert.ok(cumulative(overlap).burn < cumulative(single).burn*2);
  assert.ok(cumulative(burnTimeline(burn,fireApplications(burn),{refresh:false})).burn < cumulative(single).burn);
});
test('small bullet burn keeps its own duration and ignore-hit setting', () => {
  const w=weapons.find(w=>w.burn?.duration===2);
  assert.ok(w);assert.equal(w.burn.damagePerTick,.5);assert.equal(w.burn.ignoreHitMultipliers,true);assert.equal(w.burn.lifetime,null);
  assert.equal(burnTimeline(w.burn,[0])[0].time,.1);
});
test('blast uses exposed surface samples and deduplicates known pools', () => {
  const parts=[p('a'),p('b'),p('c','Normal',{kind:'shared-frame',combatPart:'f'}),p('d','Normal',{kind:'shared-frame',combatPart:'f'})];
  const samples=[{id:'a',distance:.1,exposed:true},{id:'a',distance:.1,exposed:false},{id:'b',distance:.1,exposed:false},{id:'c',distance:.1,exposed:true},{id:'d',distance:.1,exposed:true}];
  const rows=sampleBlast(samples,parts,weapon('Hullcracker'),model,{radius:1,explosiveFlag:false});
  assert.equal(rows.length,2);assert.equal(rows[0].damage,40);assert.equal(rows[0].exposedFraction,.5);assert.equal(rows[1].damage,200);
  assert.ok(!rows.some(row=>row.part.id==='b'));
});
test('sustained output includes reloads and uses the selected component damage', () => {
  for (const name of ['Jupiter','Aphelion','Hullcracker','Ferro']) {
    const m=weaponMetrics(p('x'),weapon(name),model,{explosiveFlag:false});
    assert.ok(m.sustainedDps > 0);
    assert.ok(m.sustainedDps < m.shot*weapon(name).performance.rpm/60);
  }
  const m=weaponMetrics(p('x'),weapon('Anvil'),model);
  assert.ok(Math.abs(m.firingDps-16)<1e-8);assert.ok(Math.abs(m.magazineDamage-144)<1e-8);assert.equal(m.frameDamage,null);
  assert.ok(Math.abs(m.sustainedDps-144/(5*1.5+5.55))<1e-8);
  assert.ok(Math.abs(weaponMetrics(p('w','WeakPoint'),weapon('Anvil'),model).sustainedDps/m.sustainedDps-60/24)<1e-8);
  assert.equal(weaponMetrics(p('x'),weapon('Dolabra'),model).shot,null);
});
test('ranked zeros remain numeric and unknowns sort last in either direction', () => {
  const rows=[{weapon:{name:'a'},metrics:{shot:null}},{weapon:{name:'b'},metrics:{shot:0}},{weapon:{name:'c'},metrics:{shot:5}}];
  assert.deepEqual(rankWeapons(rows,'shot','asc').map(r=>r.weapon.name),['b','c','a']);
  assert.deepEqual(rankWeapons(rows,'shot','desc').map(r=>r.weapon.name),['c','b','a']);
});
test('unknown components remain unknown in the timeline and saved totals', () => {
  const value=cumulative([{time:0,component:'blast',damage:null},{time:.1,component:'burn',damage:1}],1);
  assert.equal(value.blast,null);assert.equal(value.burn,1);assert.equal(value.total,null);
});
test('inactive cached modifiers cannot turn Mag Reload into a 352 RPM weapon', () => {
  const mag=weapon('Hullcracker','MagReload');
  assert.equal(mag.performance.rpm,52);
  assert.equal(weapon('Jupiter','BiggerMag').performance.magazine,10);
  assert.equal(weapon('Anvil','XRounds').baseDamage,45);
  assert.ok(weapon('Anvil','XRounds').evidence.baseDamage.status.includes('maintainer'));
});
test('unverified mixed modifier order keeps both source candidates, not a chosen RPM', () => {
  for (const [name, candidates] of [['Bettina',[252,258]],['Hairpin',[159,172.5]]]) {
    const w=weapon(name,'SemiAuto');
    assert.equal(w.performance.rpm,null);assert.deepEqual(w.performance.evidence.rpm.candidates,candidates);
    assert.equal(weaponMetrics(p('x'),w,model).firingDps,null);
  }
});
test('reference columns report configured HP arithmetic and sort ammo names with unknowns last', () => {
  const part = {...p('plate'),partHp:96};
  const m = weaponMetrics(part,weapon('Anvil'),model);
  assert.equal(m.referenceHits,4);
  assert.equal(m.ammoType,weapon('Anvil').ammoType);
  assert.equal(weaponMetrics({...part,indestructibleTag:true},weapon('Anvil'),model).referenceHits,null);
  const rows = ['Medium',null,'Heavy','Light'].map((ammoType,i)=>({weapon:{name:String(i)},metrics:{ammoType}}));
  assert.deepEqual(rankWeapons(rows,'ammoType','asc').map(r=>r.metrics.ammoType),['Heavy','Light','Medium',null]);
  assert.deepEqual(rankWeapons(rows,'ammoType','desc').map(r=>r.metrics.ammoType),['Medium','Light','Heavy',null]);
});
