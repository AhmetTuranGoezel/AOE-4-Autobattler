const baselineScene = {
  motion:'still', visibility:'hidden', energy:60, moduleShare:0, hp:1200, incoming:200,
  startStacks:0, vulnStacks:0, uses:0, pastBounces:0, pastHits:0, damagedModules:0, vent:0,
  spottedSeconds:10, bounceReload:0, moduleReload:0, unspotReload:0, penReload:0, abilityReload:0,
  fastReload:1, delay:0, growth:0, siegeStacks:0, hot:true, marked:false, ability:false, siege:false,
  drift:false, landed:false, throttle:false, coast:false, reloading:false, lateAim:false, broken:false,
  bounced:false, cascade:false, road:false, bush:false, newSpot:false, far:false
};
const trialSettings={
  adaptivehardening:{visibility:'spotted',spottedSeconds:40},agitator:{bounced:true},camoweb:{motion:'still'},
  cascadegate:{cascade:true,energy:60},catalyticreservoir:{energy:60},densifier:{pastBounces:1,pastHits:0},driftsparker:{drift:true},
  energyvent:{vent:1},extendedgearing:{throttle:true},frictioncapacitor:{landed:true},hotchamber:{hot:true,delay:0},
  kineticabsorber:{bounceReload:1},momentumimparter:{motion:'fast'},overflowshunt:{energy:100},
  phasemodule:{motion:'fast',fastReload:1},propagationdrive:{uses:1},quickslot:{testAlt:true},reactivemodules:{broken:true},
  redirectorgear:{reloading:true},relentlessadapter:{damagedModules:1},senseoverdrive:{visibility:'spotted'},
  sensitivesights:{visibility:'hidden'},shellcharger:{startStacks:3,chargeCap:3},shellstabilizer:{motion:'still'},
  shiftcloak:{visibility:'hidden'},sidescrapegear:{coast:true},signatureobscurer:{unspotReload:1},
  stablerangefinder:{lateAim:true},vulnbreaker:{moduleShare:100,vulnStacks:0},weaknessanalyzer:{moduleReload:1}
};
const trialLabels={adaptivehardening:'40 s spotted',agitator:'After a bounce',camoweb:'Stationary',cascadegate:'15 s buff active',catalyticreservoir:'60 energy',densifier:'One prior bounce',driftsparker:'After drift',energyvent:'One stack',extendedgearing:'Throttle >10 s',frictioncapacitor:'After landing',hotchamber:'Immediate fire',kineticabsorber:'1 bounce / reload',momentumimparter:'Over 40 km/h',overflowshunt:'100 energy',phasemodule:'Fast for full reload',propagationdrive:'1 prior ability use',quickslot:'Alternate slot',reactivemodules:'Broken module',redirectorgear:'During reload',relentlessadapter:'1 module damaged',senseoverdrive:'Spotted',sensitivesights:'Unspotted',shellcharger:'3 stacks on entry',shellstabilizer:'Stationary',shiftcloak:'Unspotted',sidescrapegear:'No throttle',signatureobscurer:'1 unspot / reload',stablerangefinder:'>8 s since reload',vulnbreaker:'Module hit · 0 prior stacks',weaknessanalyzer:'1 module proc / reload'};
const permanentOne=new Set(['HotFactor','RepairTime','EnergyGainFactor','EnemyRepairTimeOnSiege','HealTargetSpeed','FlightDurationFactor','MineReachFactor','AllySmokeSpeed','RampTopSpeed','ElevationRate','DamageBlockedModifier','DamageDealtModifier','DamageTakenModifier','SpottingAssistModifier','TrackModuleDamagedAssistModifier','DamageBlockedAssistModifier','DronePlacementRange','SlowZoneAbilitySize','RecallZoneScale','DownforceMultiplier']);
const statLabel={
  dpm:'Damage / min',dps:'Damage / sec',first:'Opening shot',burst:'Opening clip',alpha:'Sustained avg / shot',clip:'Sustained clip',cycle:'Clip cycle (s)',reload:'Full reload (s)',gap:'Intra-clip (s)',gapCount:'Shots / clip',module:'Module hit / shot',hull:'Hull hit / shot',ttk:'Time to kill (s)',shots:'Shots to kill',ehp:'Effective HP',incomingHit:'Damage received / hit',MaxHealth:'Max health',MaxSpeed:'Top speed (km/h)',CamoPercentage:'Camouflage (%)',ModuleBonus:'Module damage bonus',SpottedTime:'Time spotted (s)',PreciseDispersionTime:'Precision aim time (s)',InitialAbilityResource:'Starting energy',MaxAbilityResource:'Max energy',AbilityCost:'Ability energy cost',AbilityCooldown:'Ability cooldown (s)',DispersionReductionSpeed:'Aim speed (°/s)',HullTraverseSpeed:'Hull rotation (°/s)',ShellDamage:'Base shell damage',ReloadTime:'Base full reload (s)',IntraClipReloadTime:'Intra-clip reload (s)',ClipSize:'Magazine size',ShellPenetration:'Penetration (mm)',ShellVelocity:'Shell velocity (m/s)',BaseDispersionPenalty:'Base dispersion (°)',FlatDR:'Flat damage reduction per hit',AdaptiveDR:'Spotted damage reduction',ReactiveDR:'Broken-module damage reduction',HealPerCast:'Heal / ability use',EnergyPerPen:'Extra energy / penetration',EnergyPerEmpoweredPen:'Extra energy / empowered penetration',TertiaryPerMin:'Tertiary shells / minute',ChargerStep:'Damage / prior penetration',HotFactor:'Hot Chamber damage factor',OutgoingBonus:'Outgoing damage bonus',ReloadRefund:'Seconds refunded / full reload',ReloadProgress:'Extra reload progress / second',EnergyPerGain:'Extra energy / gain event',RepairTime:'Module repair time factor',InstantTrackEngineRepair:'Track + engine instant repair on cast',TechReloadTime:'Tech event reload adjustment (s)',SiegeBonus:'Extra Siege damage bonus',TargetBonus:'Marked-target damage bonus',SecondaryShellsGainedMultiplier:'Secondary shell gain factor',StartingSecondaryShellsCount:'Starting secondary shells',StartingTertiaryShellsCount:'Starting tertiary shells',HealShot:'Valor healing shot',SelfHealShot:'Valor self-heal / charge',HealCostFraction:'Healing per energy spent',MaxReverseSpeed:'Reverse speed (km/h)',MaxStrafingSpeed:'Strafe speed (km/h)',TurretTraverseSpeed:'Turret rotation (°/s)',FlightDisarmed:'Airborne firing disabled',SonarHeal:'Sonar heal / cast',WallExtraHP:'Extra wall HP',ModuleShare:'Module-hit share',EnergyGainFactor:'Energy gain factor',RamBonus:'Ram damage bonus',EnergyGainBonus:'Energy gain bonus',ShellSwapTime:'Shell swap time (s)',AccelerationTime:'Acceleration time (s)'};
const metrics=['dpm','alpha','first','burst','clip','reload','cycle','module','hull','ttk','shots','MaxHealth','ehp','incomingHit','MaxSpeed','MaxReverseSpeed','HullTraverseSpeed','CamoPercentage','InitialAbilityResource','AbilityCost','AbilityCooldown','DispersionReductionSpeed','PreciseDispersionTime'];
const lowerBetter=new Set(['reload','cycle','gap','ttk','shots','incomingHit','AbilityCost','AbilityCooldown','PreciseDispersionTime','SpottedTime','ReloadTime','IntraClipReloadTime','BaseDispersionPenalty','AccelerationTime','RepairTime','ShellSwapTime']);
const pctStats=new Set(['ModuleBonus','OutgoingBonus','TargetBonus','AdaptiveDR','ReactiveDR','SiegeBonus','RamBonus','EnergyGainBonus','RamEnergyFraction','RamDurationBonus','SonarHealFraction','WallHPFraction','BlinkRangeBonus','SensorAccuracyBonus']);
const statName=k=>statLabel[k]||k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2');
Object.assign(statLabel, {
  alpha:'Avg. damage / shot',
  forwardAcceleration:'Forward acceleration (m/s²)', reverseAcceleration:'Reverse acceleration (m/s²)',
  Mass:'Weight (kg)', DetectionRadius:'Detection radius (m)', VisionRadius:'Vision range (m)',
  GunMaxDepression:'Gun depression (°)', GunMaxElevation:'Gun elevation (°)'
});
metrics.push('forwardAcceleration','reverseAcceleration','AccelerationTime','MaxStrafingSpeed','TurretTraverseSpeed','VisionRadius','DetectionRadius');
lowerBetter.add('GunMaxDepression');
lowerBetter.add('DetectionRadius');
function realAcceleration(speed, seconds){
  if(!Number.isFinite(speed)||speed<0||!Number.isFinite(seconds)||seconds<=0)return null;
  return speed/(3.8*seconds);
}
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

// Impact speeds in km/h, vehicle masses in kg. Maul's boost and bonus are estimates.
const ramModel={
  scale:0.000036,threshold:50,softCap:81,excessFactor:0.1,
  maul:{firstMinimum:41.4,bonus:0.15,boostAtRest:95,boostAtSpeed:90,referenceSpeed:48}
};
function estimateRamDamage(ownMass,enemyMass,relativeImpactSpeed,ramBonus=0,firstMaulAbilityCollision=false){
  if(![ownMass,enemyMass,relativeImpactSpeed,ramBonus].every(Number.isFinite)||ownMass<=0||enemyMass<=0)return null;
  const {scale,threshold,softCap,excessFactor,maul}=ramModel;
  let speed=Math.abs(relativeImpactSpeed);
  if(speed>softCap)speed=softCap+(speed-softCap)*excessFactor;
  if(firstMaulAbilityCollision)speed=Math.max(speed,maul.firstMinimum);
  const perKg=0.5*(speed/3.6)**2*scale;
  const base=(ownMass+enemyMass)*perKg>threshold?ownMass*perKg:0;
  return base*(1+ramBonus+(firstMaulAbilityCollision?maul.bonus:0));
}
function ramEstimates(t,stats,enemyMass=stats.Mass){
  const {Mass,MaxSpeed,RamBonus=0}=stats;
  if(!Number.isFinite(MaxSpeed)||MaxSpeed<0)return null;
  const normal=estimateRamDamage(Mass,enemyMass,MaxSpeed,RamBonus);
  if(normal===null)return null;
  if(t.id!=='ram')return {normal};
  // Interpolate the observed boost between standstill and 48 km/h. Thrust duration only affects reach.
  const {boostAtRest,boostAtSpeed,referenceSpeed}=ramModel.maul;
  const boost=boostAtRest+(boostAtSpeed-boostAtRest)*clamp(MaxSpeed/referenceSpeed,0,1);
  const abilitySpeed=MaxSpeed+boost;
  return {normal,abilitySpeed,ability:estimateRamDamage(Mass,enemyMass,abilitySpeed,RamBonus,true)};
}
function gate(g,s,slot){
  switch(g){
    case 'always':return 1;
    case 'still':return +(s.motion==='still');
    case 'fast':return +(s.motion==='fast');
    case 'fastReload':return s.motion==='fast'?s.fastReload:0;
    case 'spotted':return +(s.visibility==='spotted');
    case 'hidden':return +(s.visibility==='hidden');
    case 'spottedSeconds':return s.visibility==='spotted'?Math.min(40,s.spottedSeconds):0;
    case 'energyTens':return s.energy/10;
    case 'highEnergy':return +(s.energy>50);
    case 'cascade':return +s.cascade;
    case 'alt':return +(slot>0||s.testAlt===true);
    case 'pastBounces':return Math.min(s.pastBounces,100);
    case 'pastHits':return Math.min(s.pastHits,100);
    case 'siegeStacks':return s.siege?s.siegeStacks:0;
    default:return Number(s[g]||0);
  }
}
const fireNames=['Shell Damage','Reload Time','Intraclip Reload','Penetration Reload Reduction','Module Damage','Shelled Reload','Bold Elevation','Drone Damage Amplification','Marked Target','Elusive Growth','Siege Amplification','Siege Load','Fast Recall Reload'];
function rankIssues(t,r){
  const issues=[], total=Object.values(r).reduce((n,x)=>n+x,0);
  if(total>31)issues.push('Budget exceeds 31 by '+(total-31));
  for(const n of t.tree){
    if(!r[n.id])continue;
    const below=t.tree.reduce((a,b)=>a+(b.tier<n.tier?(r[b.id]||0):0),0);
    if(below<n.tier*5)issues.push(n.name+' needs '+(n.tier*5)+' points in earlier tiers');
    for(const id of n.requires){const pre=t.tree.find(v=>v.id===id);if(pre&&(r[id]||0)<pre.ranks.length)issues.push(n.name+' requires full '+pre.name);}
  }return issues;
}
function exampleRanks(t){
  const ranks={},prior=new Map(t.tree.map(n=>[n.id,fireNames.includes(n.name)?120-fireNames.indexOf(n.name):n.name==='Max Health'?20:10]));
  for(const n of t.tree)if(prior.get(n.id)>50)for(const id of n.requires)prior.set(id,Math.max(prior.get(id)||0,90));
  for(let i=0;i<31;i++){
    const sorted=t.tree.filter(n=>(ranks[n.id]||0)<n.ranks.length && !rankIssues(t,{...ranks,[n.id]:(ranks[n.id]||0)+1}).length);
    sorted.sort((a,b)=>prior.get(b.id)-prior.get(a.id)||b.tier-a.tier||a.row-b.row);
    if(!sorted.length)break;
    const id=sorted[0].id;ranks[id]=(ranks[id]||0)+1;
  }return ranks;
}
function calculate(t,comps,ranks,s,ammo,slot){
  const base={...t.stats,StartingSecondaryShellsCount:t.stats.StartingSecondaryShellsCount??t.stats.AltAmmoCountOne??0,StartingTertiaryShellsCount:t.stats.StartingTertiaryShellsCount??t.stats.AltAmmoCountTwo??0};
  for(const key of permanentOne)base[key]??=1;
  const add={},pct={},factor={},set={},keys=new Set();
  function apply(rule,rank){
    const q=gate(rule.driver,s,slot),v=rule.value??rank,k=rule.stat;
    if(!q||!Number.isFinite(v))return;
    keys.add(k);
    if(rule.op==='add')add[k]=(add[k]||0)+v*q;
    else if(rule.op==='factor')pct[k]=(pct[k]||0)+(v-1)*q;
    else if(rule.op==='compound'||rule.op==='divide')factor[k]=(factor[k]??1)*Math.pow(rule.op==='divide'?1/Math.max(v,.00001):v,q);
    else if(rule.op==='set')set[k]=v;
  }
  for(const n of t.tree){const r=ranks[n.id]||0;if(r)for(const rule of n.rules)apply(rule,n.ranks[r-1]);}
  for(const c of comps)for(const rule of c.rules)apply(rule,0);
  const v={...base};for(const k of keys)v[k]=set[k]??(((base[k]??0)+(add[k]||0))*(1+(pct[k]||0))*(factor[k]??1));
  const am=ammo.mod;
  if(s.motion==='fast'&&!s.externalBoost&&v.MaxSpeed*(am.maxSpeed??1)<=40){
    return calculate(t,comps,ranks,{...s,motion:'moving'},ammo,slot);
  }
  const clipSize=clamp(Math.round(v.ClipSize),1,100),gap=clipSize===1?0:Math.max(0,v.IntraClipReloadTime*am.reload);
  const nominal=Math.max(0,v.ReloadTime*am.reload),evt=(v.TechReloadTime||0)-(v.ReloadRefund||0);
  const reload=Math.max(0,nominal+evt)/(1+(v.ReloadProgress||0));
  const cycle=(clipSize-1)*gap+reload+s.delay;
  const siege=t.mechanics?.siegeFactor && s.siege;
  const taken=(1+(v.OutgoingBonus||0))*(1+(v.TargetBonus||0))*(siege?t.mechanics.siegeFactor+(v.SiegeBonus||0):1);
  const damageAmmo=ammo.id==='momentum'&&!s.far?1:am.damage;
  const moduleMult=1+(v.ModuleBonus||0),share=s.moduleShare/100;
  function shot(j,previous,mode){
    if(v.FlightDisarmed)return 0;
    const hot=(s.hot&&s.delay+j*gap<2)?(v.HotFactor??1):1;
    const charge=(v.ChargerStep||0)*Math.min(s.chargeCap??3,previous);
    const baseDamage = set.ShellDamage ?? ((base.ShellDamage+(add.ShellDamage||0)+charge)*(1+(pct.ShellDamage||0)+(hot-1))*(factor.ShellDamage??1));
    const raw=baseDamage*damageAmmo*taken;
    return Math.max(0,raw*(mode==='module'?moduleMult:mode==='mixed'?1+share*(moduleMult-1):1));
  }
  const seq=(mode,start)=>Array.from({length:clipSize},(_,j)=>shot(j,start+j,mode));
  const sum=xs=>xs.reduce((a,b)=>a+b,0);
  const opening=seq('mixed',s.startStacks),steady=seq('mixed',3),clip=sum(steady);
  const dpm=cycle>0?clip*60/cycle:null;
  let shots=null,ttk=null;
  if(clip>0&&cycle>0){
    let remaining=s.hp,count=0;
    while(remaining>1e-8&&count<Math.ceil(3/clipSize)*clipSize){remaining-=shot(count%clipSize,s.startStacks+count,'mixed');count++;}
    if(remaining>1e-8){
      const cycles=Math.max(0,Math.ceil((remaining-1e-8)/clip)-1);
      count+=cycles*clipSize;remaining-=cycles*clip;
      for(const hit of steady){if(remaining<=1e-8)break;remaining-=hit;count++;}
    }
    shots=count;ttk=Math.floor((count-1)/clipSize)*cycle+((count-1)%clipSize)*gap;
  }
  const incomingHit=Math.max(0,s.incoming*(1-clamp(v.AdaptiveDR||0,0,1))*(1-clamp(v.ReactiveDR||0,0,1))-(v.FlatDR||0));
  v.ShellVelocity=am.fixedVelocity??v.ShellVelocity*am.velocity;
  v.ShellPenetration=(am.fixedPenetration??v.ShellPenetration*am.penetration)*(siege?t.mechanics.siegeFactor:1);
  v.BaseDispersionPenalty*=am.dispersion;
  v.MaxSpeed*=am.maxSpeed??1;v.MaxReverseSpeed*=am.reverseSpeed??1;v.MaxStrafingSpeed*=am.strafeSpeed??1;
  v.forwardAcceleration=realAcceleration(v.MaxSpeed,v.AccelerationTime);
  v.reverseAcceleration=realAcceleration(v.MaxReverseSpeed,v.AccelerationTime);
  if(Number.isFinite(v.DetectionRadius))v.DetectionRadius*=am.detection;
  v.HealPerCast=Math.max(0,v.AbilityCost)*(v.HealCostFraction||0);
  if(t.mechanics?.healFactor){v.HealShot=v.ShellDamage*t.mechanics.healFactor;v.SelfHealShot=v.ShellDamage*t.mechanics.selfHealFactor;}
  if(v.SonarHealFraction)v.SonarHeal=v.MaxHealth*v.SonarHealFraction;
  if(v.WallHPFraction)v.WallExtraHP=v.MaxHealth*v.WallHPFraction;
  return {...v,first:opening[0],opening,steady,burst:sum(opening),clip,alpha:clip/clipSize,hull:sum(seq('hull',3))/clipSize,module:sum(seq('module',3))/clipSize,cycle,reload,gap,gapCount:clipSize,dpm,dps:dpm===null?null:dpm/60,ttk,shots,incomingHit,ehp:incomingHit>0?v.MaxHealth*s.incoming/incomingHit:null};
}

