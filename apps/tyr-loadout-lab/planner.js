/* Tank workshop. All views use the selected tank, its ranks, shell and kit. */
const publication=read('publication');
const tabs={tree:'Tech Tree',components:'Components',stats:'Tank Stats',compare:'Compare'};
const headline=['MaxHealth','dpm','first','ShellPenetration','reload','burst','gap','MaxSpeed','MaxReverseSpeed','forwardAcceleration','CamoPercentage'];
const statTitles={MaxHealth:'Health',dpm:'Sustained DPM',first:'Shell damage',burst:'Opening magazine',clip:'Sustained magazine',reload:'Full reload',gap:'Intra-clip reload',MaxSpeed:'Forward speed',MaxReverseSpeed:'Reverse speed',forwardAcceleration:'Acceleration',CamoPercentage:'Camouflage',ShellPenetration:'Penetration',ehp:'Effective health',incomingHit:'Damage received per hit',AccelerationTime:'Acceleration time',AbilityCost:'Ability energy cost',DamageBlockedModifier:'Energy from bouncing shots',DamageDealtModifier:'Energy from dealing damage',DamageTakenModifier:'Energy from taking damage',StartingSecondaryShellsCount:'Starting secondary shells',StartingTertiaryShellsCount:'Starting tertiary shells'};
const unit={MaxHealth:'HP',ehp:'HP',reload:'s',gap:'s',cycle:'s',AccelerationTime:'s',AbilityCooldown:'s',SpottedTime:'s',PreciseDispersionTime:'s',MaxSpeed:'km/h',MaxReverseSpeed:'km/h',MaxStrafingSpeed:'km/h',forwardAcceleration:'m/s²',reverseAcceleration:'m/s²',CamoPercentage:'%',ShellPenetration:'mm',ShellVelocity:'m/s'};
Object.assign(unit,{ShellSwapTime:'s',HullTraverseSpeed:'°/s',TurretTraverseSpeed:'°/s',DispersionReductionSpeed:'°/s',BaseDispersionPenalty:'°',VisionRadius:'m',DetectionRadius:'m',ttk:'s'});
const damageStats=new Set(['ShellDamage','dpm','first','alpha','burst','reload','clip','gap','ShellPenetration','HotFactor','ChargerStep','ModuleBonus','OutgoingBonus','ReloadRefund','ReloadProgress','ReloadTime','TechReloadTime','TargetBonus','SiegeBonus']);
const durabilityStats=new Set(['MaxHealth','ehp','FlatDR','ReactiveDR','AdaptiveDR','RepairTime','InstantTrackEngineRepair','incomingHit']);
const mobilityStats=new Set(['MaxSpeed','MaxReverseSpeed','MaxStrafingSpeed','AccelerationTime','forwardAcceleration','HullTraverseSpeed','TurretTraverseSpeed']);
const betterHigh=new Set([...damageStats,...mobilityStats,'MaxHealth','ehp','CamoPercentage','ShellVelocity','VisionRadius','StartingSecondaryShellsCount','StartingTertiaryShellsCount','InitialAbilityResource','MaxAbilityResource','reverseAcceleration','ModuleBonus','FlatDR','AdaptiveDR','ReactiveDR']);
betterHigh.add('survivalHits');
betterHigh.add('RamBonus');
betterHigh.add('ramDamage');
const descriptors={MaxHealth:'Hit points before incoming damage reduction.',first:'Damage of the first penetrating shell in the opening magazine.',ShellPenetration:'Penetration of the selected shell in millimeters.',MaxSpeed:'Top forward speed with the current shell loaded.',MaxReverseSpeed:'Top reverse speed with the current shell loaded.',CamoPercentage:'The tank’s camouflage rating as a percentage.',gap:'Time between consecutive shots in one magazine.',AbilityCost:'Energy spent for one ability activation.'};
const nameOf=k=>statTitles[k] || statName(k);
const magazineStats=new Set(['burst','gap','gapCount']);
Object.assign(statTitles,{cycle:'Firing cycle',gapCount:'Magazine size'});
function labelOf(k) {
  const name=nameOf(k),suffix=' ('+unit[k]+')';
  return unit[k]&&name.endsWith(suffix)?name.slice(0,-suffix.length):name;
}
const control=(action,label,attributes='')=>'<button type="button" data-work="'+action+'" '+attributes+'>'+label+'</button>';
const numberText=(key,n)=>{
  if(!Number.isFinite(n))return '—';
  if(pctStats.has(key))return fmt(n*100)+'%';
  if(permanentOne.has(key))return fmt(n,3)+'×';
  const digits=key==='dpm'?0:['reload','gap','cycle'].includes(key)?2:['MaxSpeed','MaxReverseSpeed','MaxStrafingSpeed'].includes(key)?1:2;
  return n.toLocaleString('en-US',{maximumFractionDigits:digits,minimumFractionDigits:['reload','gap'].includes(key)?2:0});
};
function direction(k) {
  if(lowerBetter.has(k)||['TechReloadTime','WallPhaseInTime','MovementDispersionPenalty','TurretTraverseDispersionPenalty','FiringDispersionPenalty'].includes(k))return -1;
  if(betterHigh.has(k)||['DispersionReductionSpeed','module','SelfHealShot','SonarHeal','WallExtraHP','DamageBlockedModifier','DamageDealtModifier','DamageTakenModifier','SpottingModifier','SpottingAssistModifier','TrackModuleDamagedAssistModifier','DamageBlockedAssistModifier','RamEnergyFraction','SecondaryShellsGainedMultiplier'].includes(k)||/^Heal|^HPPerHeal|^EnergyPer/.test(k))return 1;
  return 0;
}
function groupOf(k) {
  if(damageStats.has(k))return 'Damage';
  if(durabilityStats.has(k)||/^Heal|^SelfHeal/.test(k))return 'Durability';
  if(mobilityStats.has(k))return 'Mobility';
  return 'Utility';
}
function buildResult(t,ranks=tree(t),parts=kit(t).ids,scene=state.scene,ammo=A(kit(t).ammo[kit(t).slot]),slot=kit(t).slot) {
  return calculate(t,parts.filter(Boolean).map(id=>C(id)).filter(Boolean),ranks,scene,ammo,slot);
}
function stockResult(t) {
  return buildResult(t,{},[],state.scene,A('standard'),0);
}
function summaryKeys(result) {return headline.filter(k=>result.gapCount>1||!magazineStats.has(k));}
function statValue(key,result) {
  return magazineStats.has(key)&&key!=='gapCount'&&result.gapCount===1?null:result[key];
}
function gain(k,a,b,percentages=false) {
  const amount=diff(b,a);
  if(amount===null)return '—';
  if(Math.abs(amount)<1e-8)return '<span class="muted">—</span>';
  const ratio=percent(b,a),good=direction(k)*amount;
  const sign=n=>(n>0?'+':'')+(pctStats.has(k)?fmt(n*100)+' pp':numberText(k,n));
  const suffix=k==='CamoPercentage'?'pp':unit[k];
  return '<span class="'+(good>0?'positive':good<0?'negative':'neutral')+'">'+sign(amount)+(suffix?' '+suffix:'')+'</span>'+
    (percentages && ratio!==null?' <small>('+signed(ratio)+'%)</small>':'');
}
function ramSummary(t,before,after,context,otherTank=t) {
  const left=ramEstimates(t,before),right=ramEstimates(otherTank,after);
  if(!left||!right)return '';
  const line=(label,a,b)=>{
    if(a===undefined&&b===undefined)return '';
    const changed=Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(b-a)>1e-8;
    const values=changed?fmt(a)+' → '+fmt(b)+' <b>'+gain('ramDamage',a,b,true)+'</b>':fmt(b??a);
    const side=a===undefined?' (right)':b===undefined?' (left)':'';
    return '<span>'+label+side+' '+values+'</span>';
  };
  const same=left.normal===right.normal&&left.ability===right.ability;
  return '<span class="ram-estimate"><strong>Estimated ram damage'+(same?'':' · '+esc(context))+'</strong>'+
    line('Normal',left.normal,right.normal)+line('Maul ability',left.ability,right.ability)+
    '<small>Head-on at top speed against a stationary tank of equal mass.'+
    (left.ability!==undefined||right.ability!==undefined?' Maul’s first ability hit adds ~'+fmt(ramModel.maul.bonus*100)+'%.':'')+'</small></span>';
}
function statTip(label,description,extra='') {
  return '<button type="button" class="stat-tip" data-tip="'+esc(description)+'">'+label+
    (extra?'<template>'+extra+'</template>':'')+'</button>';
}
function metricTip(k,s,baseline) {
  let detail=descriptors[k] || nameOf(k)+' for the selected build.';
  if(k==='dpm')detail=numberText('clip',s.clip)+' sustained magazine damage × 60 ÷ '+numberText('cycle',s.cycle)+' seconds per cycle. Assumes repeated penetrating shots and full ammunition supply.';
  if(k==='reload')detail='Full magazine reload is '+numberText(k,s.reload)+' s. A firing cycle also includes '+(s.gapCount-1)+' gaps of '+numberText('gap',s.gap)+' s and '+fmt(state.scene.delay)+' s firing delay.';
  if(k==='burst')detail=s.opening.map(n=>fmt(n)).join(' + ')+' damage across the first magazine.';
  if(k==='forwardAcceleration')detail=fmt(s.MaxSpeed)+' km/h ÷ (3.8 × '+fmt(s.AccelerationTime)+' seconds). Modeled acceleration.';
  if(k==='ehp')detail='Health × '+fmt(state.scene.incoming)+' incoming damage ÷ '+fmt(s.incomingHit)+' damage received under the selected conditions.';
  const preference=direction(k);
  return detail+' '+(preference>0?'Higher is better.':preference<0?'Lower is better.':'Benefit depends on the situation.')+' '+baseline;
}
function statTable(keys,base,build,baseTitle='Stock',buildTitle='Build',baseline='Stock uses standard ammunition, zero ranks and empty slots under the same conditions.',sections=null) {
  const rows=list=>list.map(k=>{
    const stock=statValue(k,base),current=statValue(k,build);
    const label=esc(labelOf(k))+(unit[k]?' <small>'+unit[k]+'</small>':'');
    const ram=k==='MaxSpeed'?ramSummary(T(),base,build,baseTitle+' → '+buildTitle):'';
    return '<tr><th scope="row">'+statTip(label,ram?descriptors[k]:metricTip(k,build,baseline),ram)+
      '</th><td>'+numberText(k,stock)+'</td><td>'+numberText(k,current)+'</td><td>'+gain(k,stock,current,true)+'</td></tr>';
  }).join('');
  const bands=sections?sections.map(([title,list])=>list.length?'<tbody><tr class="stat-band"><th colspan="4" scope="rowgroup">'+esc(title)+'</th></tr>'+rows(list)+'</tbody>':'').join(''):'<tbody>'+rows(keys)+'</tbody>';
  return '<div class="scrollstats"><table class="stats"><thead><tr><th scope="col">Stat</th><th scope="col">'+esc(baseTitle)+'</th><th scope="col">'+esc(buildTitle)+'</th><th scope="col">Change</th></tr></thead>'+bands+'</table></div>';
}
const keepOpen=new Set();
let filterClass='All', showingPicker=false, expert=false;
const fold=(id,title,body)=>'<details data-fold="'+esc(id)+'" '+(keepOpen.has(id)?'open':'')+'><summary>'+title+'</summary>'+body+'</details>';
function picker() {
  const classes=['All','Light','Medium','Heavy'];
  return '<div class="picker-head"><h1>Select a tank</h1><div class="picker-actions">'+control('gameImport','Import game code')+
    (U.selected?control('cancelPicker','Return to '+esc(T().name)):state.savedBuilds.length?control('builds','Saved builds'):'')+
    '</div></div><div class="segments">'+classes.map(x=>control('class',x,'data-id="'+x+'" aria-pressed="'+(x===filterClass)+'"')).join('')+'</div><div class="roster">'+
    D.tanks.filter(t=>filterClass==='All'||t.group===filterClass).map(t=>control('select',pic(t.image)+'<b>'+esc(t.name)+'</b><small>'+esc(t.group)+'</small>','data-id="'+esc(t.id)+'"')).join('')+'</div>';
}
function limited(t) {return kit(t).ammo[kit(t).slot]!=='standard';}
function summaryCaption(t,current) {
  const values=[['MaxHealth','HP'],['dpm',limited(t)?'DPM*':'DPM'],['first','Shot'],['reload','Reload']];
  return values.map(([key,label])=>'<span><small>'+label+'</small><strong>'+numberText(key,current[key])+(key==='reload'?' s':'')+'</strong></span>').join('');
}
function summaryBody(t,stock,current) {
  const keys=summaryKeys(current);
  const table=componentModel?statTable(keys,componentModel.base,current,'No tech','With tech','Both use the same shell and conditions. With tech includes all equipped upgrades.'):statTable(keys,stock,current);
  return '<small>'+esc(A(kit(t).ammo[kit(t).slot]).name)+' shell'+(limited(t)?' · limited supply, DPM is theoretical':'')+'</small>'+table;
}
function sidebar(t,stock,current) {
  return '<aside class="summary-panel"><details id="live-summary" '+(U.summaryOpen??!matchMedia('(max-width:850px)').matches?'open':'')+'><summary><span class="sr-only">Build stats</span><div class="summary-numbers">'+summaryCaption(t,current)+'</div></summary>'+
    '<div class="summary-body">'+summaryBody(t,stock,current)+'</div></details></aside>';
}
function ruleFields(t,rules,a,b) {
  // A rule that introduces an event bonus has a zero contribution before it is present.
  // Do not manufacture a base value for missing vehicle measurements.
  const keys=[...new Set([...headline,'ehp','incomingHit','module','AbilityCost','AbilityCooldown','HealPerCast','HealShot','SonarHeal','WallExtraHP','AccelerationTime',...rules.map(r=>r.stat),...Object.keys(b)])];
  const rows=[];
  for(const k of keys){
    if(['opening','steady','hull','alpha','ShellDamage','ReloadTime','IntraClipReloadTime','dps','clip','cycle','shots','ttk','gapCount'].includes(k))continue;
    if(k==='burst' && b.gapCount===1)continue;
    if(k==='ehp' && a.ehp===a.MaxHealth && b.ehp===b.MaxHealth)continue;
    const rule=rules.find(r=>r.stat===k);
    let old=a[k],next=b[k];
    const additiveEvent=rule?.op==='add' && (matchEventStats.has(k)||/^(Heal|EnergyPer|Extra|RamBonus|.*Bonus$|FlatDR$|AdaptiveDR$|ReactiveDR$|ChargerStep$|ReloadRefund$|ReloadProgress$|TechReloadTime$|ReverseBlink$|FlightDisarmed$|InstantTrackEngineRepair$|TertiaryPerMin$)/.test(k));
    if(additiveEvent){old??=0;next??=0;}
    else if(rule && !Number.isFinite(t.stats[k]) && !permanentOne.has(k) &&
        !['StartingSecondaryShellsCount','StartingTertiaryShellsCount'].includes(k) && (Number.isFinite(old)||Number.isFinite(next))){
      rows.push({k,a:null,b:null});continue;
    }
    if(Number.isFinite(old)&&Number.isFinite(next)&&Math.abs(next-old)>1e-6)rows.push({k,a:old,b:next});
    else if(rule && Number.isFinite(old)!==Number.isFinite(next))rows.push({k,a:null,b:null});
  }
  return rows;
}
function effectLines(rows,exact=false) {
  if(!rows.length)return '<small>No change under these conditions</small>';
  return rows.map(({k,a,b})=>'<span class="effect">'+esc(labelOf(k))+' '+(a===null?'Baseline unknown':(exact?numberText(k,a)+' → '+numberText(k,b)+' ':'')+gain(k,a,b,exact))+'</span>').join('');
}
function indexAlternatives(choices,fields) {
  const index=new Map();
  for(const choice of choices){
    for(const field of fields(choice)){
      const change=diff(field.b,field.a), benefit=direction(field.k)*change;
      if(change===null||benefit<=0)continue;
      if(!index.has(field.k))index.set(field.k,[]);
      index.get(field.k).push({source:choice.source,field,benefit});
    }
  }
  for(const list of index.values())list.sort((a,b)=>b.benefit-a.benefit||a.source.name.localeCompare(b.source.name));
  return index;
}
function alternativesFor(source,field,index) {
  if(!field)return null;
  const delta=diff(field.b,field.a);
  if(delta===null||direction(field.k)*delta<=0)return null;
  const others=(index.get(field.k)||[]).filter(entry=>entry.source.id!==source.id);
  const best=others.filter(entry=>Math.abs(entry.benefit-others[0].benefit)<1e-6);
  return {count:others.length,best,tied:best.length>0&&Math.abs(best[0].benefit-direction(field.k)*delta)<1e-6};
}

function alternativeNote(source,field,index,empty) {
  const others=alternativesFor(source,field,index);
  if(!others)return '';
  if(!others.count)return '<small class="alternative">'+empty+'</small>';
  const [best,...ties]=others.best;
  const qualifier=others.tied?'ties ':others.count>1?'best ':'';
  return '<small class="alternative">'+others.count+(others.count===1?' alternative':' alternatives')+' · '+qualifier+
    esc(best.source.name)+(ties.length?' + '+ties.length+' tied':'')+' '+gain(field.k,best.field.a,best.field.b)+'</small>';
}
function talentEffects(fields,source,index) {
  if(!fields.length)return '<small class="no-effect">No change under these conditions</small>';
  return fields.map(field=>{
    const {k,a,b}=field;
    const value=a===null?'<small>Baseline unknown</small>':gain(k,a,b,true);
    const comparison=a!==null&&direction(k)===0?'<small>Value depends on the situation</small>':
      alternativeNote(source,field,index,'No other available talent improves this stat');
    return '<div class="upgrade-effect"><span>'+esc(labelOf(k))+' <b>'+value+'</b></span>'+
      (a!==null?'<small>'+numberText(k,a)+' → '+numberText(k,b)+'</small>':'')+comparison+'</div>';
  }).join('');
}
function combatValues(result,shell,slot,scene) {
  let shots=null,ttk=null,shotsText='—',timeText='—';
  const needed=scene.hp>0&&Number.isFinite(result.shots)&&result.shots>0?result.shots:null;
  const starting=result[slot===1?'StartingSecondaryShellsCount':'StartingTertiaryShellsCount'];
  const supply=shell.id==='standard'?Infinity:Number.isFinite(starting)?Math.max(0,Math.floor(starting)):null;
  if(needed!==null){
    if(supply===null)shotsText=timeText='Supply unknown';
    else if(needed>supply){
      shotsText=needed+' needed / '+supply+' available';timeText='Beyond supply';
    }else{
      shots=result.shots;shotsText=fmt(shots);
      if(Number.isFinite(result.ttk)){ttk=result.ttk;timeText=fmt(ttk)+' s';}
    }
  }
  let hits=null,hitsText='—';
  if(result.MaxHealth>0&&Number.isFinite(result.incomingHit)){
    if(result.incomingHit===0)hitsText='No damage taken';
    else if(result.incomingHit>0){hits=Math.ceil(result.MaxHealth/result.incomingHit);hitsText=fmt(hits);}
  }
  return {shots,ttk,hits,shotsText,timeText,hitsText,needed,supply};
}
function combatOutcomes(t,before,after,heading=true,context='Swap') {
  const scene=state.scene,gear=kit(t),shell=A(gear.ammo[gear.slot]);
  const a=combatValues(before,shell,gear.slot,scene),b=combatValues(after,shell,gear.slot,scene);
  const row=(name,a,b)=>'<tr><th scope="row">'+name+'</th><td>'+esc(a)+'</td><td>'+esc(b)+'</td></tr>';
  const ram=before.MaxSpeed!==after.MaxSpeed||before.RamBonus!==after.RamBonus?ramSummary(t,before,after,context):'';
  return '<div class="outcomes">'+(heading?'<h4>Combat outcomes</h4>':'')+ram+'<p>'+fmt(scene.hp)+' HP target · '+fmt(scene.incoming)+' incoming damage per hit · '+esc(shell.name)+' shell'+(limited(t)?' · starting supply':'')+'</p>'+
    '<table><thead><tr><th>Outcome</th><th>Before</th><th>After</th></tr></thead><tbody>'+
    row('Shots to destroy target',a.shotsText,b.shotsText)+row('Time to destroy target',a.timeText,b.timeText)+
    row('Hits to destroy your tank',a.hitsText,b.hitsText)+'</tbody></table></div>';
}
const sceneValue=k=>state.scene[k]??(k==='chargeCap'?3:baselineScene[k]);
function conditionInputs(rules,context) {
  const drivers=new Set(rules.map(r=>r.driver).filter(d=>d!=='always'));
  if(rules.some(r=>r.stat==='ChargerStep')){drivers.add('chargeCap');drivers.add('startStacks');}
  if(rules.some(r=>r.stat==='ModuleBonus'))drivers.add('moduleShare');
  if(rules.some(r=>['FlatDR','AdaptiveDR','ReactiveDR'].includes(r.stat)))drivers.add('incoming');
  const inputs=[];
  for(const driver of drivers) {
    let id=driver, label=sceneLabels[driver]||driver;
    if(driver==='uses')label='Ability activations';
    if(driver==='energyTens'||driver==='highEnergy'){id='energy';label='Energy held';}
    if(driver==='chargeCap')label='Sustained penetration stacks';
    if(driver==='moduleShare')label='Shots that hit modules (%)';
    const attrs=' data-scene="'+esc(id)+'" aria-label="'+esc(label)+'" data-focus="'+esc(context+'-'+driver)+'"';
    if(driver==='alt'){inputs.push('<small>Active with a secondary or tertiary firing slot.</small>');continue;}
    if(['fast','still','fastReload'].includes(driver)) {
      inputs.push('<label>Movement <select data-scene="motion" data-focus="'+esc(context+'-motion')+'">'+[['moving','Moving'],['still','Stationary'],['fast','Above 40 km/h']].map(([v,l])=>option(v,l,state.scene.motion)).join('')+'</select></label>');
      if(driver!=='fastReload')continue;
    }
    if(['spotted','hidden','spottedSeconds'].includes(driver)){
      inputs.push('<label>Visibility <select data-scene="visibility" data-focus="'+esc(context+'-visibility')+'">'+[['spotted','Spotted'],['hidden','Unspotted']].map(([v,l])=>option(v,l,state.scene.visibility)).join('')+'</select></label>');
      if(driver!=='spottedSeconds')continue;
    }
    const value=sceneValue(id);
    if(typeof value==='boolean')inputs.push('<label><input type="checkbox"'+attrs+(value?' checked':'')+'> '+esc(label)+'</label>');
    else if(typeof value==='number') {
      const [min,limit,step]=limits[id]||[0,3,1],max=id==='startStacks'?sceneValue('chargeCap'):limit;
      inputs.push('<label>'+esc(label)+' <input type="number"'+attrs+' min="'+min+'" max="'+max+'" step="'+(step||'any')+'" value="'+value+'"></label>');
    }
  }
  return inputs.length?'<div class="triggers">'+[...new Set(inputs)].join('')+'</div>':'';
}
function firingControls(t) {
  const {slot,ammo}=kit(t),options=D.ammo.filter(a=>a.id==='standard'||slot===2||(slot===1&&a.secondary));
  return '<div class="firing-controls">'+tagged('work-slot',[['0','Primary'],['1','Secondary'],['2','Tertiary']],slot,'Firing slot')+
    (slot?tagged('work-shell',itemOpts(options),ammo[slot],'Shell'):'<span>Standard shell</span>')+
    (limited(t)?'<small>Special-shell DPM assumes a continuous supply.</small>':'')+'</div>';
}
function ammoView(t) {
  const gear=kit(t),slot=gear.slot,ammo=A(gear.ammo[slot]);
  const stock=buildResult(t,{},[]),built=buildResult(t);
  const countKey=slot===1?'StartingSecondaryShellsCount':'StartingTertiaryShellsCount';
  const ammoParts=gear.ids.filter(Boolean).map(C).filter(c=>c.rules.some(r=>r.driver==='alt'||/Shells|Tertiary/.test(r.stat)));
  const contributions=ammoParts.map(c=>{
    const without=buildResult(t,tree(t),gear.ids.filter(id=>id!==c.id));
    return '<h4>'+esc(c.name)+'</h4>'+effectLines(ruleFields(t,c.rules,without,built),true);
  }).join('');
  return '<section class="ammo"><h3>'+esc(ammo.name)+' shell</h3><p>'+esc(ammo.description)+'</p>'+
    (slot?'<p>Starting shells · '+numberText(countKey,stock[countKey])+' stock → '+numberText(countKey,built[countKey])+' equipped</p>':'')+
    fold('ammo-effects','Shell and component effects','<p>Shell multipliers · damage '+fmt(ammo.mod.damage)+'× · penetration '+fmt(ammo.mod.penetration)+'× · reload '+fmt(ammo.mod.reload)+'×</p>'+
    statTable(['first','ShellPenetration','reload','ShellVelocity','BaseDispersionPenalty','MaxSpeed'],buildResult(t,tree(t),gear.ids,state.scene,A('standard'),slot),built,'Standard',ammo.name,'Both columns use the same ranks, firing slot and components.')+
    (contributions||'<p>No equipped component has a slot-specific ammunition bonus.</p>'))+'</section>';
}
function statsView(t,base,built) {
  const main=summaryKeys(built);
  const sections=[['Key stats',main],...vehicleSections.map(([title,keys])=>[title,keys.filter(k=>!main.includes(k)&&
    (built.gapCount>1||!magazineStats.has(k))&&(Number.isFinite(base[k])||Number.isFinite(built[k])))])];
  return '<div class="view-head"><h2>Tank Stats</h2>'+control('compareFromStats','Compare builds')+'</div>'+firingControls(t)+
    '<p class="view-note">Stock uses the standard shell. Both columns use your battle conditions.</p>'+
    '<div class="tank-stat-table">'+statTable([],base,built,'Stock','Build',undefined,sections)+'</div>'+ammoView(t)+equipment(t);
}
function settingsView() {
  const edited=catalogEdits(original,D).length || state.unresolved?.length;
  return '<div class="view-head"><h2>Advanced</h2></div><div class="settings-actions">'+btn('scene','Battle conditions')+btn('method','Calculation notes & credits')+control('expert','Sandbox & ranking tools')+'</div>'+
    dataPage()+(edited?control('resetOfficial','Reset custom edits to official data'):'')+
    '<p>Game data CL '+original.cl+' · snapshot '+esc(publication.snapshot.slice(0,10))+' · updated '+esc(publication.updated.slice(0,10))+' · <a href="https://github.com/StokeGames/GameData/tree/'+esc(publication.revision)+'">Stoke Games source</a></p>';
}
function savedDialog() {
  const builds=state.savedBuilds.filter(b=>D.tanks.some(t=>t.id===b.tank));
  show('builds','Saved builds',(U.selected?'<div class="buttons"><input id="buildName" aria-label="Build name" placeholder="'+esc(T().name)+' build" maxlength="80">'+control('saveNamed','Save current build')+'</div>':'')+
    (builds.length?'<div class="buttons">'+pick('savedChoice',builds.map(b=>[b.id,b.name+' · '+T(b.tank).name]),U.savedChoice,'Saved build')+control('compareSaved','Compare build')+control('loadNamed','Load build')+control('gameExportSaved','Export saved build')+'</div>':'')+
    '<div class="buttons">'+control('gameImport','Import game code')+(U.selected?control('gameExportDraft','Export draft'):'')+'</div>');
}
const summarySize=new ResizeObserver(entries=>{
  for(const {target} of entries)target.closest('.work-layout')?.style.setProperty('--summary-height',target.offsetHeight+'px');
});
function render({focus,pin=false,reveal=false}={}) {
  const planner=el('planner'), previous=document.activeElement;
  const active=focus||previous?.dataset.focus,activeID=previous?.id;
  const anchorTop=pin?previous.getBoundingClientRect().top:0;
  summarySize.disconnect();
  for(const detail of planner.querySelectorAll('[data-panel]')){
    if(detail.open)openPanels.add(detail.dataset.panel);else openPanels.delete(detail.dataset.panel);
  }
  for(const detail of planner.querySelectorAll('[data-fold]')) {
    if(detail.open)keepOpen.add(detail.dataset.fold);else keepOpen.delete(detail.dataset.fold);
  }
  el('expert').hidden=!expert;
  const status=el('status');
  status.innerHTML='CL '+original.cl+'<span class="snapshot-date"> · '+esc(publication.snapshot.slice(0,10))+'</span>';
  status.title='Last successful catalog update '+publication.updated;
  el('update-warning').textContent=publication.warning||'';
  el('update-warning').hidden=!publication.warning;
  const notices=state.notices||[];
  el('migration').innerHTML=notices.length?fold('migration','Build updates ('+notices.length+')','<ul>'+notices.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+control('ack','Dismiss')):'';
  if(expert){planner.innerHTML=control('exitExpert','← Return to planner');renderAdvanced();return;}
  el('content').replaceChildren();
  if(!U.selected && !showingPicker && U.workspace==='settings'){
    planner.innerHTML=control('cancelPicker','← Select a tank')+settingsView();save();return;
  }
  if(showingPicker||!U.selected){planner.innerHTML=picker();save();return;}
  const t=T(),base=stockResult(t),view=U.workspace||'tree';
  componentModel=view==='components'?compareComponents(t):null;
  const built=componentModel?.equipped??buildResult(t);
  const custom=state.unresolved?.length||catalogEdits(original,D).length;
  const head='<div class="tank-head">'+pic(t.image)+'<div><small>'+esc(t.group)+' tank'+(custom?' · Custom data':'')+'</small><h1>'+esc(t.name)+'</h1></div>'+control('picker','Change tank')+control('builds','Saved builds')+'</div>';
  const nav='<nav aria-label="Build views">'+Object.entries(tabs).map(([id,label])=>control('view',label,'data-id="'+id+'" data-focus="view-'+id+'" '+(view===id?'aria-current="page"':''))).join('')+'</nav>';
  const body=view==='components'?componentsView(componentModel):view==='stats'?statsView(t,base,built):view==='compare'?compareView(t):view==='settings'?settingsView():talentsView(t,built);
  const showSummary=view==='tree'||view==='components';
  planner.innerHTML=head+nav+'<div class="work-layout'+(showSummary?'':' full-width')+'">'+
    (showSummary?sidebar(t,base,built):'')+'<div class="workspace" id="workspace-'+esc(view)+'">'+body+'</div></div>';
  if(view==='components')filterComponents();
  const panel=planner.querySelector('.summary-panel');
  if(panel){
    panel.parentElement.style.setProperty('--summary-height',panel.offsetHeight+'px');
    summarySize.observe(panel);
  }
  let target=active?planner.querySelector('[data-focus="'+CSS.escape(active)+'"]'):activeID?el(activeID):null;
  if(target?.disabled && target.closest('.talent-card'))target=target.closest('.talent-card').querySelector('.talent-select');
  if(target && !target.disabled && planner.contains(target)){
    target.focus({preventScroll:true});
    if(reveal)target.scrollIntoView({block:'center'});
    else if(pin)window.scrollBy(0,target.getBoundingClientRect().top-anchorTop);
  }
  if(storageError)el('storage-warning').hidden=false;
  save();
}
function actions(button) {
  const {work,id}=button.dataset;
  const t=T();
  switch(work) {
    case 'picker': showingPicker=true;break;
    case 'class':filterClass=id;break;
    case 'select':U.tank=id;U.selected=true;U.workspace='tree';showingPicker=false;keepOpen.clear();componentOrder=null;break;
    case 'cancelPicker':showingPicker=false;if(!U.selected)U.workspace='tree';break;
    case 'view':
      if(id==='components'&&U.workspace!==id){componentOrder=null;editingComponent='';}
      U.workspace=id;break;
    case 'compareSwap':{
      const {references}=comparisonPair(t);
      [U.compareLeft,U.compareRight]=[references[1],references[0]];
      break;
    }
    case 'compareFromStats':U.workspace='compare';return render({focus:'compare-left-input',reveal:true});
    case 'settings':showingPicker=false;expert=false;U.workspace='settings';break;
    case 'expert':U.page='data';expert=true;break;
    case 'exitExpert':expert=false;break;
    case 'ack':state.notices=[];break;
    case 'tier':{
      const tier=Number(button.dataset.tier);
      expandedTiers.set(t.id+'-'+tier,button.getAttribute('aria-expanded')!=='true');
      return render({pin:true});
    }
    case 'talent':{
      if(selectedTalents.get(t.id)===id)selectedTalents.delete(t.id);else selectedTalents.set(t.id,id);
      return render({focus:'talent-'+id,pin:button.classList.contains('talent-select')});
    }
    case 'prerequisite':{
      const node=t.tree.find(n=>n.id===id);
      if(!node)return;
      selectedTalents.set(t.id,id);expandedTiers.set(t.id+'-'+node.tier,true);
      return render({focus:'talent-'+id,reveal:true});
    }
    case 'rank':{
      const n=t.tree.find(x=>x.id===id),rs={...tree(t)},next=(rs[id]||0)+Number(button.dataset.step);
      if(next<0||next>n.ranks.length)return;
      rs[id]=next;
      const issue=rankIssues(t,rs)[0];if(issue){toast(issue);return;}
      setRanks(t.id,rs);selectedTalents.set(t.id,id);return render({pin:true});
    }
    case 'resetRanks':{
      const previous={...tree(t)};
      if(!totalRanks(previous))return;
      setRanks(t.id,{});(state.resetUndo??={})[t.id]=previous;
      toast('Reset '+t.name+' tech points.');return render({pin:true});
    }
    case 'undoRanks':{
      const ranks=state.resetUndo?.[t.id];
      if(!ranks||totalRanks(tree(t)))return;
      setRanks(t.id,ranks);toast('Restored '+t.name+' tech points.');return render({pin:true});
    }
    case 'group':U.effectGroup=id;U.sortStat=({Damage:'dpm',Durability:'MaxHealth',Mobility:'MaxSpeed',Utility:'AbilityCost'})[id]||'dpm';break;
    case 'relative':U.relative=!U.relative;break;
    case 'componentSettings':U.componentSettings=!U.componentSettings;break;
    case 'componentExact':U.componentExact=!U.componentExact;break;
    case 'matchTrigger':{
      const input=el('planner').querySelector('[data-match="'+CSS.escape(button.dataset.field)+'"]');
      if(input){
        input.closest('details').open=true;input.focus({preventScroll:true});input.scrollIntoView({block:'center'});
      }
      return;
    }
    case 'sort':U.ascending=!U.ascending;break;
    case 'reorder':{
      componentOrder=null;
      const row=button.dataset.orderFor;
      const inList=row&&componentModel.sorted.includes(row);
      return render({focus:inList?'equip-'+row:'component-settings',pin:!!inList});
    }
    case 'equip':{
      const ids=kit(t).ids,occupied=ids.indexOf(id),free=ids.indexOf('');
      if(occupied<0&&free<0)return replaceDialog(t,C(id));
      if(occupied>=0)ids[occupied]='';else ids[free]=id;
      toast(occupied>=0?'Removed '+C(id).name:'Equipped '+C(id).name);
      const fromChip=button.classList.contains('equipped-chip');
      return render({focus:fromChip?'equipment':'equip-'+id,pin:true});
    }
    case 'confirmReplace':{
      const choice=swapChoice();
      if(!choice)return;
      kit(t).ids=choice.ids;replacement=null;close();
      toast('Replaced '+choice.removed.name+' with '+choice.added.name+'.');
      return render({focus:'equip-'+choice.added.id,pin:true});
    }
    case 'builds':return savedDialog();
    case 'gameImport':return showGameImport();
    case 'gamePaste':return pasteGameCode();
    case 'gamePreview':return previewGameImport();
    case 'gameSave':return saveGameImport(false);
    case 'gameLoad':return saveGameImport(true);
    case 'gameCopy':return copyGameCode();
    case 'gameExportDraft':return showGameExport({tank:t.id,name:el('buildName').value.trim(),kit:clone(kit(t)),ranks:clone(tree(t))});
    case 'gameExportSaved':return showGameExport(state.savedBuilds.find(build=>build.id===el('savedChoice').value));
    case 'compareSaved':
      U.compareLeft=U.selected?'current':'stock:'+state.savedBuilds.find(build=>build.id===el('savedChoice').value).tank;
      U.compareRight='saved:'+el('savedChoice').value;U.selected=true;showingPicker=false;U.workspace='compare';close();
      return render({focus:'compare-right-input'});
    case 'saveNamed':processAction({dataset:{act:'savebuild'}});close();break;
    case 'loadNamed':
      componentOrder=null;U.savedChoice=el('savedChoice').value;
      if(!U.selected){U.selected=true;U.workspace='tree';}
      showingPicker=false;close();return processAction({dataset:{act:'loadbuild'}});
    case 'resetOfficial':
      if(!confirm('Reset custom game-data edits? Saved builds will be checked against official values.'))return;
      {const profile=packPlanner(state,original);profile.overrides=[];profile.sourceCL=null;state=hydratePlanner(profile,original,read('legacy'));D=state.db;U=state.ui;}break;
    default:return;
  }
  render();
}
document.addEventListener('click',e=>{
  const summary=e.target.closest('#live-summary > summary');
  if(summary)setTimeout(()=>{if(summary.isConnected){U.summaryOpen=summary.parentElement.open;save();}},0);
  const b=e.target.closest('[data-work]');if(b)actions(b);
});
el('modal').addEventListener('close',()=>{replacement=null;});
document.addEventListener('toggle',e=>{
  const detail=e.target;
  if(detail.open&&detail.hasAttribute?.('data-match-panel')&&detail.isConnected){
    const body=detail.querySelector('[data-match-content]');
    if(!body.children.length)body.innerHTML=matchForm(T());else refreshMatchReport(T());
  }
},true);
function changeAssumption(input) {
  if(!input.checkValidity()||(input.type==='number'&&!Number.isFinite(input.valueAsNumber)))return;
  const key=input.dataset.scene,value=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(state.scene[key]===value)return;
  const top=input.getBoundingClientRect().top,t=T();
  state.scene[key]=value;
  if(key==='chargeCap')state.scene.startStacks=Math.min(state.scene.startStacks,value);
  if(componentModel)updateComponentGains(t,input);
  const built=componentModel?.equipped??buildResult(t);
  if(!componentModel)updateTalentGains(t,built);
  for(const other of el('planner').querySelectorAll('[data-scene]')){
    if(other.dataset.scene==='startStacks')other.max=sceneValue('chargeCap');
    if(other===input)continue;
    const current=sceneValue(other.dataset.scene);
    if(other.type==='checkbox')other.checked=current;else if(other.value!==String(current))other.value=current;
  }
  const summary=el('live-summary');
  if(summary){
    summary.querySelector('.summary-numbers').innerHTML=summaryCaption(t,built);
    summary.querySelector('.summary-body').innerHTML=summaryBody(t,stockResult(t),built);
  }
  window.scrollBy(0,input.getBoundingClientRect().top-top);
  save();
}
document.addEventListener('input',e=>{
  if(e.target.id==='game-import-code'){
    gameImportPreview = null;
    el('game-import-preview').replaceChildren();
    el('game-code-status').textContent = '';
  }
  else if(e.target.id==='component-search'){U.componentSearch=e.target.value;filterComponents();save();}
  else if(e.target.dataset.match)changeMatchInput(e.target);
  else if(e.target.dataset.scene && e.target.type==='number')changeAssumption(e.target);
});
document.addEventListener('focusout',e=>{
  const input=e.target;
  if(input.dataset.match&&!input.checkValidity())input.value=state.matchProfiles?.[T().id]?.[input.dataset.match]??'';
  if(input.dataset.scene && input.type==='number' && (!input.checkValidity()||!Number.isFinite(input.valueAsNumber)))input.value=sceneValue(input.dataset.scene);
});
document.addEventListener('change',e=>{
  const input=e.target;
  if(input.id==='preview-slot'){
    ((state.matchProfiles??={})[T().id]??={}).replaceSlot=Number(input.value);
    return render();
  }
  if(input.dataset.scene)return changeAssumption(input);
  if(input.name==='replace-slot')return previewSwap();
  if(input.id==='sortStat')U.sortStat=input.value;
  else if(input.id==='sortColumn'){U.gainColumn=input.value;U.ascending=false;}
  else if(input.dataset.compareSide)U[input.dataset.compareSide==='left'?'compareLeft':'compareRight']=input.value;
  else if(input.id==='work-slot')kit(T()).slot=Number(input.value);
  else if(input.id==='work-shell')kit(T()).ammo[kit(T()).slot]=input.value;
  else return;
  render();
});
const tip=el('tip');
let tipOwner=null,tipTop=0;
function hideTip() {
  tipOwner?.removeAttribute('aria-describedby');
  tipOwner=null;
  tip.hidden=true;
}
function showTip(target) {
  if(tipOwner!==target)hideTip();
  tipOwner=target;
  tip.textContent=target.dataset.tip;
  const extra=target.querySelector('template');
  if(extra)tip.append(extra.content.cloneNode(true));
  tip.hidden=false;
  target.setAttribute('aria-describedby','tip');
  const box=target.getBoundingClientRect();
  tipTop=box.top;
  tip.style.left=Math.max(8,Math.min(box.left,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=(box.bottom+tip.offsetHeight+8<innerHeight?box.bottom+4:Math.max(4,box.top-tip.offsetHeight-4))+'px';
}
for(const event of ['pointerover','focusin','click'])document.addEventListener(event,e=>{
  const target=e.target.closest('[data-tip]');
  if(target)showTip(target);
  else if(event!=='pointerover')hideTip();
});
for(const event of ['focusout','pointerout'])document.addEventListener(event,e=>{
  if(tipOwner?.contains(e.target)&&!tipOwner.contains(e.relatedTarget))hideTip();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip();});
// Focusing a stat can deliver a scroll event after the tooltip has already been positioned.
window.addEventListener('scroll',()=>{if(tipOwner&&tipOwner.getBoundingClientRect().top!==tipTop)hideTip();},true);
render();
