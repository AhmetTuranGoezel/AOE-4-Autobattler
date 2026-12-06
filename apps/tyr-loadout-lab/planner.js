/* Tank workshop. All views use the selected tank, its ranks, shell and kit. */
const publication=read('publication');
const tabs={tree:'Tech Tree',components:'Components',stats:'Tank Stats',compare:'Compare'};
const headline=['MaxHealth','dpm','first','ShellPenetration','reload','burst','gap','MaxSpeed','MaxReverseSpeed','forwardAcceleration','CamoPercentage'];
const statTitles={MaxHealth:'Health',dpm:'Sustained DPM',first:'Shell damage',burst:'Opening magazine',clip:'Sustained magazine',reload:'Full reload',gap:'Intra-clip reload',MaxSpeed:'Forward speed',MaxReverseSpeed:'Reverse speed',forwardAcceleration:'Acceleration',CamoPercentage:'Camouflage',ShellPenetration:'Penetration',ehp:'Effective health',incomingHit:'Damage received per hit',AccelerationTime:'Acceleration time',AbilityCost:'Ability energy cost',DamageBlockedModifier:'Energy from bouncing shots',DamageDealtModifier:'Energy from dealing damage',DamageTakenModifier:'Energy from taking damage',StartingSecondaryShellsCount:'Starting secondary shells',StartingTertiaryShellsCount:'Starting tertiary shells'};
const unit={MaxHealth:'HP',ehp:'HP',reload:'s',gap:'s',cycle:'s',AccelerationTime:'s',AbilityCooldown:'s',SpottedTime:'s',PreciseDispersionTime:'s',MaxSpeed:'km/h',MaxReverseSpeed:'km/h',MaxStrafingSpeed:'km/h',forwardAcceleration:'m/s²',reverseAcceleration:'m/s²',CamoPercentage:'%',ShellPenetration:'mm',ShellVelocity:'m/s'};
Object.assign(unit,{ShellSwapTime:'s',HullTraverseSpeed:'°/s',TurretTraverseSpeed:'°/s',DispersionReductionSpeed:'°/s',BaseDispersionPenalty:'°',VisionRadius:'m',DetectionRadius:'m'});
const damageStats=new Set(['ShellDamage','dpm','first','alpha','burst','reload','clip','gap','ShellPenetration','HotFactor','ChargerStep','ModuleBonus','OutgoingBonus','ReloadRefund','ReloadProgress','ReloadTime','TechReloadTime','TargetBonus','SiegeBonus']);
const durabilityStats=new Set(['MaxHealth','ehp','FlatDR','ReactiveDR','AdaptiveDR','RepairTime','InstantTrackEngineRepair','incomingHit']);
const mobilityStats=new Set(['MaxSpeed','MaxReverseSpeed','MaxStrafingSpeed','AccelerationTime','forwardAcceleration','HullTraverseSpeed','TurretTraverseSpeed']);
const betterHigh=new Set([...damageStats,...mobilityStats,'MaxHealth','ehp','CamoPercentage','ShellVelocity','VisionRadius','StartingSecondaryShellsCount','StartingTertiaryShellsCount','InitialAbilityResource','MaxAbilityResource','reverseAcceleration','ModuleBonus','FlatDR','AdaptiveDR','ReactiveDR']);
const descriptors={MaxHealth:'Hit points before incoming damage reduction.',first:'Damage of the first penetrating shell in the opening magazine.',ShellPenetration:'Penetration of the selected shell in millimeters.',MaxSpeed:'Top forward speed with the current shell loaded.',MaxReverseSpeed:'Top reverse speed with the current shell loaded.',CamoPercentage:'The tank’s camouflage rating as a percentage.',gap:'Time between consecutive shots in one magazine.',AbilityCost:'Energy spent for one ability activation.'};
const nameOf=k=>statTitles[k] || statName(k);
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
  return calculate(t,[],{},{...baselineScene,motion:'moving',visibility:'spotted',energy:0,hot:false,
    chargeCap:0,spottedSeconds:0,fastReload:0},A('standard'),0);
}
function summaryKeys(t) {return headline.filter(k=>!['burst','gap'].includes(k)||t.stats.ClipSize>1);}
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
function statTable(keys,base,build,baseTitle='Stock',buildTitle='Build',baseline='Stock uses standard ammunition, zero ranks, empty slots and default battle conditions.') {
  return '<div class="scrollstats"><table class="stats"><thead><tr><th>Stat</th><th>'+esc(baseTitle)+'</th><th>'+esc(buildTitle)+'</th><th>Gain</th></tr></thead><tbody>'+
    keys.map(k=>{
      return '<tr><th scope="row"><button class="stat-tip" data-tip="'+esc(metricTip(k,build,baseline))+'">'+esc(labelOf(k))+(unit[k]?' <small>'+unit[k]+'</small>':'')+'</button></th><td>'+numberText(k,base[k])+'</td><td>'+numberText(k,build[k])+'</td><td>'+gain(k,base[k],build[k],true)+'</td></tr>';
    }).join('')+'</tbody></table></div>';
}
const keepOpen=new Set();
let filterClass='All', showingPicker=false, expert=false;
const fold=(id,title,body)=>'<details data-fold="'+esc(id)+'" '+(keepOpen.has(id)?'open':'')+'><summary>'+title+'</summary>'+body+'</details>';
function picker() {
  const classes=['All','Light','Medium','Heavy'];
  return '<div class="picker-head"><h1>Select a tank</h1>'+(U.selected?control('cancelPicker','Return to '+esc(T().name)):'')+'</div><div class="segments">'+classes.map(x=>control('class',x,'data-id="'+x+'" aria-pressed="'+(x===filterClass)+'"')).join('')+'</div><div class="roster">'+
    D.tanks.filter(t=>filterClass==='All'||t.group===filterClass).map(t=>control('select',pic(t.image)+'<b>'+esc(t.name)+'</b><small>'+esc(t.group)+'</small>','data-id="'+esc(t.id)+'"')).join('')+'</div>';
}
function limited(t) {return kit(t).ammo[kit(t).slot]!=='standard';}
function summaryCaption(t,current) {
  return numberText('dpm',current.dpm)+(limited(t)?' theoretical DPM':' DPM')+' · '+numberText('MaxHealth',current.MaxHealth)+' HP';
}
function summaryBody(t,stock,current) {
  return '<small>'+esc(A(kit(t).ammo[kit(t).slot]).name)+' shell'+(limited(t)?' · limited supply, DPM is theoretical':'')+'</small>'+statTable(summaryKeys(t),stock,current);
}
function sidebar(t,stock,current) {
  return '<aside class="summary-panel"><details id="live-summary" '+(U.summaryOpen??!matchMedia('(max-width:850px)').matches?'open':'')+'><summary><span>Build stats</span><small>'+summaryCaption(t,current)+'</small></summary>'+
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
  const delta=diff(field.b,field.a);
  if(delta===null||direction(field.k)*delta<=0)return null;
  const others=(index.get(field.k)||[]).filter(entry=>entry.source.id!==source.id);
  const best=others.filter(entry=>Math.abs(entry.benefit-others[0].benefit)<1e-6);
  return {count:others.length,best,runnersUp:others.slice(best.length),tied:best.length>0&&Math.abs(best[0].benefit-direction(field.k)*delta)<1e-6};
}
function upgradeEffects(fields,source,index,kind,exact=false,relative=false) {
  if(!fields.length)return '<small class="no-effect">No change under these conditions</small>';
  return fields.map(field=>{
    const {k,a,b}=field,others=alternativesFor(source,field,index);
    let comparison='';
    if(others){
      if(!others.count)comparison=kind==='component'?'Only component that improves this stat':'No other available talent improves this stat';
      else {
        const [best,...ties]=others.best;
        const names=exact?others.best.map(item=>esc(item.source.name)).join(', '):esc(best.source.name)+(ties.length?' + '+ties.length+' tied':'');
        const noun=kind==='component'?'component':'talent';
        comparison=others.count+' other '+noun+(others.count===1?'':'s')+' · '+(others.tied?'ties ':others.count>1?'best ':'')+names+' '+gain(k,best.field.a,best.field.b);
        if(exact&&others.runnersUp.length)comparison+='<br>Also · '+others.runnersUp.map(entry=>esc(entry.source.name)+' '+gain(k,entry.field.a,entry.field.b)).join(', ');
      }
    } else if(a!==null && !direction(k))comparison='Value depends on the situation';
    const value=a===null?'<small>Baseline unknown</small>':gain(k,a,b,exact||relative);
    return '<div class="upgrade-effect"><span>'+esc(labelOf(k))+' <b>'+value+'</b></span>'+
      (exact&&a!==null?'<small>'+numberText(k,a)+' → '+numberText(k,b)+'</small>':'')+
      (comparison?'<small class="alternative">'+comparison+'</small>':'')+'</div>';
  }).join('');
}
function combatOutcomes(t,before,after,heading=true) {
  const scene=state.scene,gear=kit(t),shell=A(gear.ammo[gear.slot]);
  function outgoing(s,time){
    if(!(scene.hp>0)||!Number.isFinite(s.shots)||s.shots<1)return '—';
    if(limited(t)){
      const supply=s[gear.slot===1?'StartingSecondaryShellsCount':'StartingTertiaryShellsCount'];
      if(!Number.isFinite(supply))return 'Supply unknown';
      if(s.shots>Math.floor(supply))return time?'Beyond supply':s.shots+' needed / '+Math.floor(supply)+' available';
    }
    return time?(Number.isFinite(s.ttk)?fmt(s.ttk)+' s':'—'):fmt(s.shots);
  }
  function incoming(s){
    if(!(s.MaxHealth>0)||!Number.isFinite(s.incomingHit)||s.incomingHit<0)return '—';
    return s.incomingHit===0?'No damage taken':fmt(Math.ceil(s.MaxHealth/s.incomingHit));
  }
  const row=(name,a,b)=>'<tr><th scope="row">'+name+'</th><td>'+esc(a)+'</td><td>'+esc(b)+'</td></tr>';
  return '<div class="outcomes">'+(heading?'<h4>Combat outcomes</h4>':'')+'<p>'+fmt(scene.hp)+' HP target · '+fmt(scene.incoming)+' incoming damage per hit · '+esc(shell.name)+' shell'+(limited(t)?' · starting supply':'')+'</p>'+
    '<table><thead><tr><th>Outcome</th><th>Before</th><th>After</th></tr></thead><tbody>'+
    row('Shots to destroy target',outgoing(before,false),outgoing(after,false))+row('Time to destroy target',outgoing(before,true),outgoing(after,true))+
    row('Hits to destroy your tank',incoming(before),incoming(after))+'</tbody></table></div>';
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
function ammoView(t) {
  const gear=kit(t),slot=gear.slot,ammo=A(gear.ammo[slot]);
  const stock=buildResult(t,{},[]),tech=buildResult(t,tree(t),[]),built=buildResult(t);
  const countKey=slot===1?'StartingSecondaryShellsCount':'StartingTertiaryShellsCount';
  const options=D.ammo.filter(a=>a.id==='standard'||slot===2||(slot===1&&a.secondary));
  const ammoParts=gear.ids.filter(Boolean).map(C).filter(c=>c.rules.some(r=>r.driver==='alt'||/Shells|Tertiary/.test(r.stat)));
  const contributions=ammoParts.map(c=>{
    const without=buildResult(t,tree(t),gear.ids.filter(id=>id!==c.id));
    return '<h4>'+esc(c.name)+'</h4>'+effectLines(ruleFields(t,c.rules,without,built),true);
  }).join('');
  return '<section class="ammo"><h3>Ammunition</h3><div class="order">'+tagged('work-slot',[['0','Primary'],['1','Secondary'],['2','Tertiary']],slot,'Firing slot')+(slot?tagged('work-shell',itemOpts(options),ammo.id,'Shell'):'<b>Standard shell</b>')+'</div><p>'+esc(ammo.description)+'</p>'+
    (slot?'<p>Starting shells · '+numberText(countKey,stock[countKey])+' stock · '+gain(countKey,stock[countKey],tech[countKey])+' from tech · '+numberText(countKey,built[countKey])+' equipped</p>':'')+
    (ammo.id!=='standard'?'<p>Limited ammunition. DPM assumes a continuous supply of this shell.</p>':'')+
    fold('ammo-effects','Shell and component effects','<p>Shell multipliers · damage '+fmt(ammo.mod.damage)+'× · penetration '+fmt(ammo.mod.penetration)+'× · reload '+fmt(ammo.mod.reload)+'×</p>'+
    statTable(['first','ShellPenetration','reload','ShellVelocity','BaseDispersionPenalty','MaxSpeed'],buildResult(t,tree(t),gear.ids,state.scene,A('standard'),slot),built,'Standard',ammo.name,'Both columns use the same ranks, firing slot and components.')+
    (contributions||'<p>No equipped component has a slot-specific ammunition bonus.</p>'))+'</section>';
}
function statsView(t,base,built) {
  const keys=[...new Set([...vehicleSections.flatMap(([,keys])=>keys),'AbilityCost','AbilityCooldown','StartingSecondaryShellsCount','StartingTertiaryShellsCount'])]
    .filter(k=>built.gapCount>1||!['burst','gap','gapCount'].includes(k));
  return '<div class="view-head"><h2>Tank Stats</h2></div>'+equipment(t)+ammoView(t)+statTable(keys,base,built);
}
function compareView(t,built) {
  const other=D.tanks.find(v=>v.id===U.compareTank && v.id!==t.id);
  return '<div class="view-head"><h2>Compare</h2></div>'+tagged('work-compare',[['','Choose another tank'],...itemOpts(D.tanks.filter(v=>v.id!==t.id))],other?.id||'','Compare your build with a stock tank')+
    (other?statTable(summaryKeys(t),buildResult(other,{},[],state.scene,A('standard'),0),built,other.name+' · stock',t.name+' · build','The comparison tank uses standard ammunition and no upgrades.'):'');
}
function settingsView() {
  const edited=catalogEdits(original,D).length || state.unresolved?.length;
  return '<div class="view-head"><h2>Advanced</h2></div><div class="settings-actions">'+btn('scene','Battle conditions')+btn('method','Calculation notes & credits')+control('expert','Sandbox & ranking tools')+'</div>'+
    dataPage()+(edited?control('resetOfficial','Reset custom edits to official data'):'')+
    '<p>Game data CL '+original.cl+' · snapshot '+esc(publication.snapshot.slice(0,10))+' · updated '+esc(publication.updated.slice(0,10))+' · <a href="https://github.com/StokeGames/GameData/tree/'+esc(publication.revision)+'">Stoke Games source</a></p>';
}
function savedDialog() {
  const builds=state.savedBuilds.filter(b=>D.tanks.some(t=>t.id===b.tank));
  show('builds','Saved builds','<div class="buttons"><input id="buildName" aria-label="Build name" placeholder="'+esc(T().name)+' build" maxlength="80">'+control('saveNamed','Save current build')+'</div>'+
    (builds.length?'<div class="buttons">'+pick('savedChoice',builds.map(b=>[b.id,b.name+' · '+T(b.tank).name]),U.savedChoice,'Saved build')+control('loadNamed','Load build')+'</div>':''));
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
  status.textContent='CL '+original.cl+' · '+publication.snapshot.slice(0,10);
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
  const t=T(),base=stockResult(t),built=buildResult(t),view=U.workspace||'tree';
  const custom=state.unresolved?.length||catalogEdits(original,D).length;
  const head='<div class="tank-head">'+pic(t.image)+'<div><small>'+esc(t.group)+' tank'+(custom?' · Custom data':'')+'</small><h1>'+esc(t.name)+'</h1></div>'+control('picker','Change tank')+control('builds','Saved builds')+'</div>';
  const nav='<nav aria-label="Build views">'+Object.entries(tabs).map(([id,label])=>control('view',label,'data-id="'+id+'" '+(view===id?'aria-current="page"':''))).join('')+'</nav>';
  const body=view==='components'?componentsView(t):view==='stats'?statsView(t,base,built):view==='compare'?compareView(t,built):view==='settings'?settingsView():talentsView(t,built);
  planner.innerHTML=head+nav+'<div class="work-layout">'+sidebar(t,base,built)+'<div class="workspace">'+body+'</div></div>';
  const panel=planner.querySelector('.summary-panel');
  panel.parentElement.style.setProperty('--summary-height',panel.offsetHeight+'px');
  summarySize.observe(panel);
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
    case 'matchTrigger':{
      const input=el('planner').querySelector('[data-match="'+CSS.escape(button.dataset.field)+'"]');
      if(input){
        input.closest('details').open=true;input.focus({preventScroll:true});input.scrollIntoView({block:'center'});
      }
      return;
    }
    case 'sort':U.ascending=componentModel.column===id?!U.ascending:false;U.gainColumn=id;break;
    case 'reorder':{
      componentOrder=null;
      const row=button.dataset.orderFor;
      const inList=row&&componentModel.sorted.includes(row);
      return render({focus:inList?'equip-'+row:'sort-'+componentModel.column,pin:!!inList});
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
    case 'saveNamed':processAction({dataset:{act:'savebuild'}});close();break;
    case 'loadNamed':componentOrder=null;U.savedChoice=el('savedChoice').value;close();return processAction({dataset:{act:'loadbuild'}});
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
  if(detail.open&&detail.dataset?.componentDetail&&detail.isConnected){
    const c=componentModel?.byID.get(detail.dataset.componentDetail);
    if(c)detail.querySelector('[data-analysis]').innerHTML=componentAnalysis(c,componentModel);
  }
},true);
function changeAssumption(input) {
  if(!input.checkValidity()||(input.type==='number'&&!Number.isFinite(input.valueAsNumber)))return;
  const key=input.dataset.scene,value=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(state.scene[key]===value)return;
  const top=input.getBoundingClientRect().top,t=T();
  state.scene[key]=value;
  if(key==='chargeCap')state.scene.startStacks=Math.min(state.scene.startStacks,value);
  const built=buildResult(t);
  if(U.workspace==='components')updateComponentGains(t,input);
  else updateTalentGains(t,built);
  for(const other of el('planner').querySelectorAll('[data-scene]')){
    if(other.dataset.scene==='startStacks')other.max=sceneValue('chargeCap');
    if(other===input)continue;
    const current=sceneValue(other.dataset.scene);
    if(other.type==='checkbox')other.checked=current;else if(other.value!==String(current))other.value=current;
  }
  const summary=el('live-summary');
  summary.querySelector('summary small').textContent=summaryCaption(t,built);
  summary.querySelector('.summary-body').innerHTML=summaryBody(t,stockResult(t),built);
  window.scrollBy(0,input.getBoundingClientRect().top-top);
  save();
}
document.addEventListener('input',e=>{
  if(e.target.dataset.match)changeMatchInput(e.target);
  else if(e.target.dataset.scene && e.target.type==='number')changeAssumption(e.target);
});
document.addEventListener('focusout',e=>{
  const input=e.target;
  if(input.dataset.match&&!input.checkValidity())input.value=state.matchProfiles?.[T().id]?.[input.dataset.match]??'';
  if(input.dataset.scene && input.type==='number' && (!input.checkValidity()||!Number.isFinite(input.valueAsNumber)))input.value=sceneValue(input.dataset.scene);
});
document.addEventListener('change',e=>{
  const input=e.target;
  if(input.hasAttribute('data-match-slot')){
    ((state.matchProfiles??={})[T().id]??={}).replaceSlot=Number(input.value);
    refreshMatchReport(T());save();return;
  }
  if(input.dataset.scene)return changeAssumption(input);
  if(input.name==='replace-slot')return previewSwap();
  if(input.id==='sortStat')U.sortStat=input.value;
  else if(input.id==='work-compare')U.compareTank=input.value;
  else if(input.id==='work-slot')kit(T()).slot=Number(input.value);
  else if(input.id==='work-shell')kit(T()).ammo[kit(T()).slot]=input.value;
  else return;
  render();
});
const tip=el('tip');
function showTip(target) {
  tip.textContent=target.dataset.tip;tip.hidden=false;
  target.setAttribute('aria-describedby','tip');
  const box=target.getBoundingClientRect();
  tip.style.left=Math.max(8,Math.min(box.left,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=(box.bottom+tip.offsetHeight+8<innerHeight?box.bottom+4:Math.max(4,box.top-tip.offsetHeight-4))+'px';
}
for(const event of ['pointerover','focusin','click'])document.addEventListener(event,e=>{
  const target=e.target.closest('[data-tip]');if(target)showTip(target);else tip.hidden=true;
});
for(const event of ['focusout','pointerout'])document.addEventListener(event,e=>{if(e.target.closest('[data-tip]'))tip.hidden=true;});
document.addEventListener('keydown',e=>{if(e.key==='Escape')tip.hidden=true;});
window.addEventListener('scroll',()=>{tip.hidden=true;},true);
render();
