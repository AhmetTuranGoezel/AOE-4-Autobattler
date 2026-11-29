import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reloadSeconds, firingSequence} from '../src/weapon-timing.mjs';
import {weaponMetrics} from '../src/weapon-performance.mjs';
const read = file => JSON.parse(readFileSync(new URL('../data/'+file+'.json',import.meta.url),'utf8'));
const weapons = read('weapons'), arc = read('bastion');
const profile = (name, config) => weapons.find(w=>w.name===name && (config ? w.configId===config : !w.id.includes(':')));
const p = (...args) => profile(...args).performance;
const near = (v, expected) => assert.ok(Math.abs(v-expected)<1e-6, v+' != '+expected);

test('empty loops reproduce six independent candidate totals; partial loops round up', () => {
  for(const [name,id,seconds] of [['Anvil',null,5.55],['Rattler',null,4],['Rattler','level-4',7],['Il Toro',null,5],['Renegade',null,5.2],['Hullcracker',null,8.1]])
    near(reloadSeconds(p(name,id)),seconds);
  const r=p('Rattler');
  for(const [missing,t] of [[0,0],[1,1.5],[2,1.5],[3,2]]) near(reloadSeconds(r,missing),t);
  for(const n of [-1,.5,13,NaN]) assert.equal(reloadSeconds(r,n),null);
});
test('actual applied upgrades compose once even in combined permutations', () => {
  for(const id of ['MoreReload','MoreReload_IncendiaryRounds']) near(reloadSeconds(p('Rattler',id)),4);
  for(const id of ['MoreReload_DrumMag','MoreReload_DrumMag_IncendiaryRounds']){
    const r=p('Rattler',id); assert.equal(r.magazine,64); assert.equal(r.reloadModel.rounds,4); near(reloadSeconds(r),9);
  }
  for(const id of ['MagReload','IncendiaryRounds_MagReload']){
    const h=p('Hullcracker',id); assert.equal(h.reloadStyle,'staged magazine'); near(reloadSeconds(h,1),5); near(reloadSeconds(h),5);
  }
  assert.equal(p('Il Toro','MoreReload_SlugRounds').reloadModel.rounds,2);
  assert.equal(p('Renegade','MoreReload_Scoped').reloadModel.rounds,2);
  assert.equal(p('Bantam').rpm,300); assert.equal(p('Vulcano').magazine,6);
});
test('staged magazine uses the effective level stat, not animation duration or missing percentage', () => {
  const unstaged={magazine:10,reloadModel:{style:'magazine'},reloadCycleSeconds:2};
  near(reloadSeconds(unstaged,1),2); near(reloadSeconds(unstaged,10),2);
  assert.equal(reloadSeconds({...unstaged,reloadCycleSeconds:null},1),null);
  const base=p('Ferro'); near(reloadSeconds(base),2.875); near(reloadSeconds(p('Ferro','level-4')),1.75);
  const a=p('Arpeggio'); near(a.reloadConfig.PartialReloadDuration,2.5); near(a.reloadConfig.PartialReloadAnimationScale,.9);
  near(reloadSeconds(a,1),4); near(reloadSeconds(a,20),4);
  assert.equal(firingSequence(base).firingRate,null); near(firingSequence(base,true).cycle,2.875);
  near(firingSequence(p('Rascal'),true).cycle,4.15);
});
test('burst cooldown replaces the inter-shot gap; last burst may be short', () => {
  const burletta=p('Burletta','Burst_IncreasedBurst');
  assert.equal(burletta.burstSize,5); near(burletta.cooldown,.25);
  const a={...p('Arpeggio'),magazine:5}, i=60/1100;
  near(firingSequence(a).lastShot, 3*i+.5);
  near(firingSequence(a).cycle,3*i+.5+4);
  near(firingSequence(a).firingRate,3/(2*i+.5));
  const c=p('Aphelion','BiggerMag_ChargedBurst_IncreasedBurst');
  assert.equal(c.magazine,18); assert.equal(c.burstSize,6);
  near(firingSequence({...c,magazine:7}).lastShot,5*60/700+.7+.4);
  near(firingSequence({...c,magazine:7}).cycle,5*60/700+.7+.4+3.5+.4+5*.4);
});
test('one Venator cartridge carries two projectiles, not two firing intervals', () => {
  const w=profile('Venator'), part=arc.parts.find(p=>p.resistanceGroup==='Normal');
  const both=weaponMetrics(part,w,arc.damageModel.data), one=weaponMetrics(part,w,arc.damageModel.data,{pellets:1});
  near(both.shot,16); near(both.magazineDamage,160); near(both.sustainedDps,2*one.sustainedDps);
  near(both.effectiveRpm,one.effectiveRpm);
});
test('gate selection, ADS windup and beam spin-up have distinct consumers', () => {
  near(firingSequence(p('Osprey','level-4')).firingRate,1/1.2);
  near(firingSequence(p('Osprey','StraightBolt')).firingRate,45/60);
  near(firingSequence(p('Jupiter')).firingRate,1/2.75);
  near(firingSequence(p('Jupiter','StraightBolt')).firingRate,1/(60/45+.75));
  near(firingSequence(p('Equalizer')).cycle,49*.12+3+1);
  near(firingSequence(p('Bantam')).firingRate,1/(.25+.2));
  near(firingSequence({...p('Rattler'),rpm:6}).cycle,120); // Final gate outlasts reload.
});
test('all imported levels and permutations: monotonic reload, numeric zero, bounded cycles', () => {
  const part = arc.parts.find(p=>p.resistanceGroup==='Normal');
  for(const w of weapons){
    const t=w.performance; near(reloadSeconds(t,0),0);
    let last=0;
    for(let n=1;n<=t.magazine;n++){const value=reloadSeconds(t,n); assert.ok(value>0 && value>=last,w.id); last=value;}
    near(last,t.reloadCycleSeconds);
    const manual=firingSequence(t), auto=firingSequence(t,true);
    const m=weaponMetrics(part,w,arc.damageModel.data,{explosiveFlag:false});
    if(!t.rpm){assert.equal(m.effectiveRpm,null); assert.equal(m.sustainedDps,null);continue;}
    assert.ok(auto.cycle>=manual.cycle && manual.cycle>manual.lastShot,w.id);
    near(m.effectiveRpm,60*t.magazine/manual.cycle);
    if(m.shot===null || t.sequence.variableDamage) assert.equal(m.sustainedDps,null);
    else near(m.sustainedDps,m.shot*m.effectiveRpm/60);
  }
});
