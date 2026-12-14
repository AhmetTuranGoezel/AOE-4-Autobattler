// Run against either the published catalog or an unpublished update candidate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const app = path.resolve(__dirname,'..');
const read = filename => fs.readFileSync(filename,'utf8');
const catalog = JSON.parse(read(process.argv[2] || path.join(app,'data/catalog.json')));
const legacy = JSON.parse(read(path.join(app,'data/legacy-40062.json')));
const context = vm.createContext({console, catalog, legacy, assert});
vm.runInContext(['engine.js','storage.js','match.js'].map(file=>read(path.join(app,file))).join('\n'),context);
vm.runInContext(`
const near=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-5*Math.max(1,Math.abs(expected)),actual+' vs '+expected);
const standard=catalog.ammo.find(x=>x.id==='standard');
const scene={...baselineScene,motion:'moving',visibility:'spotted',energy:0,chargeCap:0,hot:false,spottedSeconds:0};
const stock=(tank)=>calculate(tank,[],{},scene,standard,0);
// The combined pool gates damage. Once over the threshold only the attacker's mass scales it.
near(estimateRamDamage(45000,45000,20,.125),0);
near(estimateRamDamage(45000,50000,20),25);
near(estimateRamDamage(45000,45000,-40),100);
near(estimateRamDamage(45000,45000,41),105.0625);
near(estimateRamDamage(45000,45000,91),82**2/16);
near(estimateRamDamage(45000,45000,0,0,true),41.4**2/16*1.15);
assert.equal(estimateRamDamage(null,45000,40),null);
assert.equal(ramEstimates({id:'ram'},{Mass:45000,MaxSpeed:null}),null);
const fromRest=ramEstimates({id:'ram'},{Mass:45000,MaxSpeed:0});
near(fromRest.abilitySpeed,95);
near(fromRest.ability,488.014);
near(ramEstimates({id:'ram'},{Mass:45000,MaxSpeed:0,RamBonus:.125}).ability,541.059);
const fromSpeed=ramEstimates({id:'ram'},{Mass:45000,MaxSpeed:48});
near(fromSpeed.abilitySpeed,138);
near(fromSpeed.ability,540.27646875);
for(const tank of catalog.tanks){
  const s=stock(tank), v=tank.stats;
  near(s.cycle,v.ReloadTime+(v.ClipSize-1)*v.IntraClipReloadTime);
  near(s.burst,v.ShellDamage*v.ClipSize);
  near(s.dpm,60*v.ShellDamage*v.ClipSize/s.cycle);
  near(s.ehp,v.MaxHealth);
  near(s.forwardAcceleration,v.MaxSpeed/(3.8*v.AccelerationTime));
  const impact=ramEstimates(tank,s);
  near(impact.normal,estimateRamDamage(v.Mass,v.Mass,v.MaxSpeed));
  assert.equal(Number.isFinite(impact.ability),tank.id==='ram');
  for(const node of tank.tree){
    const result=calculate(tank,[],{[node.id]:node.ranks.length},scene,standard,0);
    assert.ok(result.dpm===null || Number.isFinite(result.dpm),node.id);
  }
  for(const comp of catalog.components)assert.ok(Number.isFinite(calculate(tank,[comp],{},scene,standard,0).MaxHealth),comp.id);
}
// Fixed numerical anchors for the reviewed revision only. Future balance values
// are checked independently against the equations above.
if(catalog.cl===40062){
  const maul=catalog.tanks.find(t=>t.id==='ram');
  const maulHit=(ranks,parts=[],ammo=standard)=>ramEstimates(maul,calculate(maul,parts,ranks,scene,ammo,0));
  for(let rank=0;rank<=5;rank++){
    const hit=maulHit({'ram-talent023':rank});
    near(hit.normal,100*(1+.025*rank));
    near(hit.ability,maulHit({}).ability/1.15*(1.15+.025*rank));
  }
  assert.deepEqual(maulHit({'ram-talent027':1}),maulHit({}));
  const mixed=maulHit({'ram-talent006':5,'ram-talent023':5},[catalog.components.find(c=>c.id==='frictioncapacitor')],catalog.ammo.find(a=>a.id==='mobility'));
  near(mixed.normal,((40+3.5+2)*1.1)**2/16*1.125);
  near(mixed.abilitySpeed,(40+3.5+2)*1.1+90);
  for(const [id,clip,cycle] of [['blink',110,2.5],['vtol',340,8.45],['recall',625,24]]){
    const tank=catalog.tanks.find(x=>x.id===id),s=stock(tank);
    near(s.burst,clip);near(s.cycle,cycle);near(s.dpm,60*clip/cycle);
  }
  const tank=catalog.tanks.find(x=>x.id==='blink'), r='blink-talent022';
  const reload=(rank)=>calculate(tank,[],{[r]:rank},scene,standard,0);
  near(reload(1).reload,2.43);near(reload(1).dpm,6600/2.43);
  assert.ok(reload(2).dpm-reload(1).dpm>reload(1).dpm-reload(0).dpm);
  const bulk=catalog.components.find(x=>x.id==='bulkheads'),drive=catalog.components.find(x=>x.id==='propagationdrive');
  for(const rank of [0,1]){
    const ranks={'blink-talent001':rank,[r]:rank};
    const reference=calculate(tank,[],ranks,scene,standard,0);
    near(calculate(tank,[bulk],ranks,scene,standard,0).MaxHealth-reference.MaxHealth,(1050+37.5*rank)*.085);
    near(calculate(tank,[drive],ranks,scene,standard,0).dpm,reference.dpm);
    const used=calculate(tank,[drive],ranks,{...scene,uses:2},standard,0);
    near(used.MaxHealth-reference.MaxHealth,40);near(used.dpm-reference.dpm,4*60/reference.reload);
  }
  const armor=catalog.components.find(x=>x.id==='microplating');
  near(calculate(tank,[armor],{},scene,standard,0).ehp,1050*200/185);
  const active={...scene,uses:5},bare=calculate(tank,[],{},active,standard,0),withDrive=calculate(tank,[drive],{},active,standard,0);
  near(withDrive.dpm-bare.dpm,240);near(withDrive.MaxHealth-bare.MaxHealth,100);
  assert.deepEqual([bare.shots,withDrive.shots,bare.ttk,withDrive.ttk],[11,10,25,22.5]);
  assert.deepEqual([bare,withDrive].map(s=>Math.ceil(s.MaxHealth/s.incomingHit)),[6,6]);
  const he=catalog.ammo.find(x=>x.id==='highexplosive');
  near(calculate(tank,[],{},scene,he,1).ShellPenetration,45);
  const averages={dealt:2000,taken:1000,blocked:1000,spotAssist:500,trackAssist:500,uses:4,highPens:6,empoweredPens:3,gainEvents:20,cascadeShare:50};
  const match=(ids=[],edits={},ranks={})=>matchProjection(tank,ids.map(id=>catalog.components.find(c=>c.id===id)),ranks,scene,standard,0,{...averages,...edits},catalog.energyRates);
  const plain=match();
  near(plain.earned,105);near(plain.available,138);near(plain.equivalents,138/22);
  near(match(['synchronizer']).available-plain.available,20);
  near(match(['coreamp']).earned-plain.earned,24);
  near(match(['catalyticreservoir']).earned-plain.earned,18);
  near(match(['corebooster']).earned-plain.earned,10);
  near(match(['cascadegate']).earned-plain.earned,105*.35*.5);
  near(match(['energyexpander']).capacity,130);
  near(match(['coreamp'],{empoweredPens:20}).earned-plain.earned,32);
  near(match(['powerconverter']).healing,88);near(match(['powerconverter','coreinjector']).healing,79.2);
  near(match(['powerconverter','coreinjector']).spent,79.2);
  near(match(['coreamp','corebooster','cascadegate']).earned,(105+24+10)*(1+.35*.5));
  near(match(['propagationdrive'],{uses:5}).endShot,120);
  near(match(['propagationdrive'],{uses:10,starts:2}).endHealth,1150);
  near(match(['densifier'],{bounces:3,hits:2}).healing,64);
  near(match(['synchronizer'],{bounceAssistEnergy:10}).channels.bounceAssist,15);
  const spotTalent=tank.tree.find(n=>n.rules.some(r=>r.stat==='SpottingAssistModifier'));
  near(match(['synchronizer'],{}, {[spotTalent.id]:1}).channels.spotAssist,15*(spotTalent.ranks[0]+.5));
  near(match([],{minutes:.01}).ceiling,1);
}
// Stable-ID migration: an old full catalog must not mask a newer official field.
const source=copyData(legacy);
source.tanks[0].stats.MaxSpeed+=10;
const prior={version:3,db:source,scene,ui:{tank:'blink'},ranks:{blink:{'blink-talent001':60,'retired-node':2}},kits:{},savedBuilds:[{id:'example',name:'Saved',tank:'blink',ranks:{'blink-talent022':1},kit:{ids:['','',''],ammo:['standard','standard','standard'],slot:0}}]};
const now=copyData(catalog);
now.tanks[0].stats.MaxHealth+=100;
const migrated=hydratePlanner(prior,now,legacy);
assert.equal(migrated.db.tanks[0].stats.MaxHealth,now.tanks[0].stats.MaxHealth);
assert.equal(migrated.db.tanks[0].stats.MaxSpeed,source.tanks[0].stats.MaxSpeed);
assert.equal(migrated.savedBuilds.length,1);assert.ok(migrated.notices.length);
assert.equal(migrated.savedBuilds[0].ranks['blink-talent022'],undefined);
const packed=packPlanner(migrated,now);
assert.equal(packed.version,4);assert.equal(packed.db,undefined);assert.equal(packed.overrides.length,1);
assert.equal(hydratePlanner(packed,now,legacy).db.tanks[0].stats.MaxSpeed,source.tanks[0].stats.MaxSpeed);
const cleared=copyData(packed);
cleared.ranks.blink={};
cleared.resetUndo={blink:{'blink-talent001':99}};
cleared.sourceCL=null;
const restored=hydratePlanner(cleared,legacy,legacy);
assert.deepEqual(restored.ranks.blink,{});
assert.equal(restored.resetUndo.blink['blink-talent001'],legacy.tanks.find(t=>t.id==='blink').tree.find(n=>n.id==='blink-talent001').ranks.length);
`,context);
console.log('Passed firing cycles, ram estimates, component interactions, match projections, survivability, ammo and migration checks for CL '+catalog.cl);

