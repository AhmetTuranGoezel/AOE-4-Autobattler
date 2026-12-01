/* Tank workshop. All views use the selected tank, its ranks, shell and kit. */
const publication=read('publication');
const tabs={tree:'Tech Tree',components:'Components',stats:'Tank Stats',compare:'Compare'};
const headline=['MaxHealth','dpm','first','ShellPenetration','reload','burst','gap','MaxSpeed','MaxReverseSpeed','forwardAcceleration','CamoPercentage'];
const statTitles={MaxHealth:'Health',dpm:'Sustained DPM',first:'Shell damage',burst:'Opening magazine',clip:'Sustained magazine',reload:'Full reload',gap:'Intra-clip reload',MaxSpeed:'Forward speed',MaxReverseSpeed:'Reverse speed',forwardAcceleration:'Acceleration',CamoPercentage:'Camouflage',ShellPenetration:'Penetration',ehp:'Effective health',incomingHit:'Damage received per hit',AccelerationTime:'Acceleration time',AbilityCost:'Ability energy cost',DamageBlockedModifier:'Energy from bouncing shots',DamageDealtModifier:'Energy from dealing damage',DamageTakenModifier:'Energy from taking damage',StartingSecondaryShellsCount:'Starting secondary shells',StartingTertiaryShellsCount:'Starting tertiary shells'};
const unit={MaxHealth:'HP',ehp:'HP',reload:'s',gap:'s',cycle:'s',AccelerationTime:'s',AbilityCooldown:'s',SpottedTime:'s',PreciseDispersionTime:'s',MaxSpeed:'km/h',MaxReverseSpeed:'km/h',MaxStrafingSpeed:'km/h',forwardAcceleration:'m/s²',reverseAcceleration:'m/s²',CamoPercentage:'%',ShellPenetration:'mm',ShellVelocity:'m/s'};
const damageStats=new Set(['ShellDamage','dpm','first','alpha','burst','reload','clip','gap','ShellPenetration','HotFactor','ChargerStep','ModuleBonus','OutgoingBonus','ReloadRefund','ReloadProgress','ReloadTime','TechReloadTime','TargetBonus','SiegeBonus']);
const durabilityStats=new Set(['MaxHealth','ehp','FlatDR','ReactiveDR','AdaptiveDR','RepairTime','InstantTrackEngineRepair','incomingHit']);
const mobilityStats=new Set(['MaxSpeed','MaxReverseSpeed','MaxStrafingSpeed','AccelerationTime','forwardAcceleration','HullTraverseSpeed','TurretTraverseSpeed']);
const betterHigh=new Set([...damageStats,...mobilityStats,'MaxHealth','ehp','CamoPercentage','ShellVelocity','VisionRadius','StartingSecondaryShellsCount','StartingTertiaryShellsCount','InitialAbilityResource','MaxAbilityResource','reverseAcceleration','ModuleBonus','FlatDR','AdaptiveDR','ReactiveDR']);
const descriptors={MaxHealth:'Hit points before incoming damage reduction.',first:'Damage of the first penetrating shell in the opening magazine.',ShellPenetration:'Penetration of the selected shell in millimeters.',MaxSpeed:'Top forward speed with the current shell loaded.',MaxReverseSpeed:'Top reverse speed with the current shell loaded.',CamoPercentage:'The tank’s camouflage rating as a percentage.',gap:'Time between consecutive shots in one magazine.',AbilityCost:'Energy spent for one ability activation.'};
const nameOf=k=>statTitles[k] || statName(k);
const control=(action,label,attributes='')=>'<button type="button" data-work="'+action+'" '+attributes+'>'+label+'</button>';
const numberText=(key,n)=>{
  if(!Number.isFinite(n))return '—';
  if(pctStats.has(key))return fmt(n*100)+'%';
  if(permanentOne.has(key))return fmt(n,3)+'×';
  const digits=key==='dpm'?0:['reload','gap','cycle'].includes(key)?2:['MaxSpeed','MaxReverseSpeed','MaxStrafingSpeed'].includes(key)?1:2;
  return n.toLocaleString('en-US',{maximumFractionDigits:digits,minimumFractionDigits:['reload','gap'].includes(key)?2:0});
};
function direction(k) {
  if(lowerBetter.has(k))return -1;
  if(betterHigh.has(k)||/^HealPer|^EnergyPer/.test(k))return 1;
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
    keys.map(k=>'<tr><th scope="row"><button class="stat-tip" data-tip="'+esc(metricTip(k,build,baseline))+'">'+esc(nameOf(k))+(unit[k]?' <small>'+unit[k]+'</small>':'')+'</button></th><td>'+numberText(k,base[k])+'</td><td>'+numberText(k,build[k])+'</td><td>'+gain(k,base[k],build[k],true)+'</td></tr>').join('')+'</tbody></table></div>';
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
function sidebar(t,stock,current) {
  const keys=summaryKeys(t);
  return '<aside class="summary-panel"><details id="live-summary" '+(U.summaryOpen??!matchMedia('(max-width:850px)').matches?'open':'')+'><summary><span>Build stats</span><small>'+numberText('dpm',current.dpm)+(limited(t)?' theoretical DPM':' DPM')+' · '+numberText('MaxHealth',current.MaxHealth)+' HP</small></summary>'+
    '<div class="summary-body"><small>'+esc(A(kit(t).ammo[kit(t).slot]).name)+' shell'+(limited(t)?' · limited supply, DPM is theoretical':'')+'</small>'+statTable(keys,stock,current)+'</div></details></aside>';
}
function ruleFields(rules,a,b) {
  // A rule that introduces an event bonus has a zero contribution before it is present.
  // Do not manufacture a base value for missing vehicle measurements.
  const keys=[...new Set([...headline,'ehp','incomingHit','module','AbilityCost','AbilityCooldown','AccelerationTime',...rules.map(r=>r.stat),...Object.keys(b)])];
  const rows=[];
  for(const k of keys){
    if(['opening','steady','hull','alpha','ShellDamage','ReloadTime','IntraClipReloadTime','dps','clip','cycle','shots','ttk','gapCount'].includes(k))continue;
    if(k==='burst' && b.gapCount===1)continue;
    if(k==='ehp' && a.ehp===a.MaxHealth && b.ehp===b.MaxHealth)continue;
    const rule=rules.find(r=>r.stat===k);
    let old=a[k],next=b[k];
    if(rule?.op==='add' && /^(Heal|EnergyPer|Extra|RamBonus|.*Bonus$|FlatDR$|AdaptiveDR$|ReactiveDR$|ChargerStep$|ReloadRefund$|ReloadProgress$|TechReloadTime$|ReverseBlink$|FlightDisarmed$|InstantTrackEngineRepair$|TertiaryPerMin$)/.test(k)){old??=0;next??=0;}
    if(Number.isFinite(old)&&Number.isFinite(next)&&Math.abs(next-old)>1e-6)rows.push({k,a:old,b:next});
    else if(rule && !Number.isFinite(old) && Number.isFinite(next))rows.push({k,a:null,b:next});
  }
  return rows;
}
function effectLines(rows,exact=false) {
  if(!rows.length)return '<small>No change under these conditions</small>';
  return rows.map(({k,a,b})=>'<span class="effect">'+esc(nameOf(k))+' '+(a===null?numberText(k,b)+' (baseline unknown)':(exact?numberText(k,a)+' → '+numberText(k,b)+' ':'')+gain(k,a,b,exact))+'</span>').join('');
}
function conditionInputs(rules,context) {
  const drivers=new Set(rules.map(r=>r.driver).filter(d=>d!=='always'));
  if(rules.some(r=>r.stat==='ChargerStep'))drivers.add('chargeCap');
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
    if(typeof state.scene[id]==='boolean')inputs.push('<label><input type="checkbox"'+attrs+(state.scene[id]?' checked':'')+'> '+esc(label)+'</label>');
    else if(typeof state.scene[id]==='number') {
      const [min,max,step]=limits[id]||[0,3,1];
      inputs.push('<label>'+esc(label)+' <input type="number"'+attrs+' min="'+min+'" max="'+max+'" step="'+(step||'any')+'" value="'+state.scene[id]+'"></label>');
    }
  }
  return inputs.length?'<div class="triggers">'+[...new Set(inputs)].join('')+'</div>':'';
}
function talentsView(t,current) {
  const ranks=tree(t), points=Object.values(ranks).reduce((a,b)=>a+b,0);
  const sections=[...new Set(t.tree.map(n=>n.tier))].sort((a,b)=>a-b);
  const rows=sections.map(tier=>'<section class="talent-tier"><h3>'+(tier===6?'Keystones':'Tier '+(tier+1))+(tier?' <small>'+tier*5+' points in earlier tiers</small>':'')+'</h3>'+t.tree.filter(n=>n.tier===tier).sort((a,b)=>a.row-b.row).map(n=>{
    const r=ranks[n.id]||0, max=n.ranks.length, next={...ranks,[n.id]:r+1}, prev={...ranks,[n.id]:Math.max(0,r-1)};
    const blocked=rankIssues(t,next)[0], lower=rankIssues(t,prev)[0];
    const preview=r<max?ruleFields(n.rules,current,buildResult(t,next)):[];
    const invested=r?ruleFields(n.rules,buildResult(t,{...ranks,[n.id]:0}),current):[];
    const step=(add,locked)=>control('rank',add?'+':'−','aria-label="'+(add?'Increase ':'Decrease ')+esc(n.name)+'" data-id="'+n.id+'" data-step="'+(add?1:-1)+'" data-focus="'+n.id+(add?'-up':'-down')+'" '+(locked?'disabled':''));
    const reason=n.requires.map(id=>t.tree.find(x=>x.id===id)?.name).filter(Boolean);
    return '<article class="talent"><div class="talent-name"><strong>'+esc(n.name)+'</strong><div class="stepper">'+step(false,!r||lower)+'<b>'+r+' / '+max+'</b>'+step(true,r>=max||blocked)+'</div></div>'+
      '<div class="point-line"><small>'+(r===max?'Invested':blocked?'Next point preview':'Next point')+'</small>'+effectLines((r===max?invested:preview).slice(0,3))+'</div>'+
      (r>0&&r<max?'<div class="point-line"><small>Invested</small>'+effectLines(invested.slice(0,2))+'</div>':'')+
      fold('node-'+n.id,'Point details','<p>'+esc(describeSource(n,Math.min(r+1,max)))+'</p>'+(r<max?'<h4>Next point</h4>'+effectLines(preview,true):'')+'<h4>Current investment · '+r+' points</h4>'+(r?effectLines(invested,true):'<small>No points invested</small>')+
        (r<max&&blocked?'<p>Preview only · '+esc(blocked)+'</p>':'')+(reason.length?'<p>Requires '+esc(reason.join(', '))+'</p>':'')+conditionInputs(n.rules,n.id))+'</article>';
  }).join('')+'</section>').join('');
  return '<div class="view-head"><h2>Tech Tree</h2><span>'+points+' / 31 points</span></div>'+rows;
}


function componentData(t,c,base,tech) {
  const alone=buildResult(t,{},[c.id]),both=buildResult(t,tree(t),[c.id]);
  return {c,off:ruleFields(c.rules,base,alone),on:ruleFields(c.rules,tech,both)};
}
function equipment(t) {
  const ids=kit(t).ids.filter(Boolean);
  return '<div class="equipment"><strong>Equipped · '+ids.length+' / 3</strong>'+ids.map(id=>control('equip',esc(C(id).name)+' ×','data-id="'+esc(id)+'" aria-label="Remove '+esc(C(id).name)+'"')).join('')+'</div>';
}
function componentsView(t) {
  const base=buildResult(t,{},[]),tech=buildResult(t,tree(t),[]);
  const groups=['All','Damage','Durability','Mobility','Utility'];
  const group=U.effectGroup||'All';
  const rows=D.components.map(c=>componentData(t,c,base,tech)).filter(({c,off,on})=>{
    const membership=new Set([...c.rules.map(r=>groupOf(r.stat)),...off.map(x=>groupOf(x.k)),...on.map(x=>groupOf(x.k))]);
    return group==='All'||membership.has(group);
  });
  const sortKey=U.sortStat||'dpm',column=U.gainColumn||'on';
  function score(row) {
    const item=row[column].find(x=>x.k===sortKey);
    if(!item)return 0;
    if(item.a===null)return null;
    const raw=U.relative?percent(item.b,item.a):item.b-item.a;
    return raw===null?null:raw*(direction(sortKey)||1);
  }
  rows.sort((a,b)=>{
    const x=score(a),y=score(b);
    if(x===null || y===null)return Number(x===null)-Number(y===null);
    return (U.ascending?x-y:y-x)||a.c.name.localeCompare(b.c.name);
  });
  const sortHeader=(col,label)=>'<th aria-sort="'+(col===column?(U.ascending?'ascending':'descending'):'none')+'">'+control('sort',label+(col===column?(U.ascending?' ↑':' ↓'):''),'data-id="'+col+'" data-tip="Gain from equipping this component alone '+(col==='off'?'on a tank with zero ranks.':'on a tank with your selected ranks.')+' Both sides use the same shell and conditions. Select to sort."')+'</th>';
  const sortStats=[...new Set(['dpm','MaxHealth','MaxSpeed','reload',...rows.flatMap(r=>[...r.off,...r.on].map(x=>x.k))])];
  if(!sortStats.includes(sortKey))sortStats.push(sortKey);
  return '<div class="view-head"><h2>Components</h2></div>'+equipment(t)+'<div class="segments">'+groups.map(g=>control('group',g,'data-id="'+g+'" aria-pressed="'+(g===group)+'"')).join('')+'</div><div class="order"><label>Rank by '+pick('sortStat',sortStats.map(k=>[k,nameOf(k)]),sortKey,'Rank by stat')+'</label>'+control('relative',U.relative?'Percentage':'Amount','aria-label="Toggle amount or percentage sorting" aria-pressed="'+!!U.relative+'"')+'</div>'+
    '<table class="components"><thead><tr><th>Component</th>'+sortHeader('off','Without tech')+sortHeader('on','With your tech')+'</tr></thead><tbody>'+rows.map(({c,off,on})=>{
      const equipped=kit(t).ids.includes(c.id),full=!kit(t).ids.includes('');
      const inputs=conditionInputs(c.rules,c.id);
      const shown=list=>list.filter(x=>group==='All'||groupOf(x.k)===group).sort((a,b)=>Number(b.k===sortKey)-Number(a.k===sortKey));
      const short=list=>list.length?effectLines(shown(list).slice(0,2)):'<small>—</small>';
      return '<tr><th scope="row"><div class="part">'+pic(c.id+'-c')+'<span>'+esc(c.name)+'<small>'+(inputs?(c.rules.some(r=>r.driver==='always')?'Conditional effects':'Conditional'):'Passive / per event')+'</small></span></div></th><td>'+short(off)+'</td><td>'+short(on)+'</td></tr>'+
        '<tr class="part-actions"><td colspan="3"><div>'+control('equip',equipped?'Remove':full?'Slots full':'Equip','data-id="'+esc(c.id)+'" aria-label="'+(equipped?'Remove ':'Equip ')+esc(c.name)+'" '+(!equipped&&full?'disabled':''))+
        (inputs && c.id!=='propagationdrive'?fold('condition-'+c.id,'Trigger conditions',inputs):inputs)+'</div>'+
        fold('part-'+c.id,'Effect details','<p>'+esc(componentDescription(c))+'</p><h4>Without tech</h4>'+effectLines(off,true)+'<h4>With your tech</h4>'+effectLines(on,true)+'<p>Each gain compares this component alone against empty slots on the same tank, with the same shell and conditions.</p>')+'</td></tr>';
    }).join('')+'</tbody></table>';
}
function ammoView(t) {
  const gear=kit(t),slot=gear.slot,ammo=A(gear.ammo[slot]);
  const stock=buildResult(t,{},[]),tech=buildResult(t,tree(t),[]),built=buildResult(t);
  const countKey=slot===1?'StartingSecondaryShellsCount':'StartingTertiaryShellsCount';
  const options=D.ammo.filter(a=>a.id==='standard'||slot===2||(slot===1&&a.secondary));
  const ammoParts=gear.ids.filter(Boolean).map(C).filter(c=>c.rules.some(r=>r.driver==='alt'||/Shells|Tertiary/.test(r.stat)));
  const contributions=ammoParts.map(c=>{
    const without=buildResult(t,tree(t),gear.ids.filter(id=>id!==c.id));
    return '<h4>'+esc(c.name)+'</h4>'+effectLines(ruleFields(c.rules,without,built),true);
  }).join('');
  return '<section class="ammo"><h3>Ammunition</h3><div class="order">'+tagged('work-slot',[['0','Primary'],['1','Secondary'],['2','Tertiary']],slot,'Firing slot')+(slot?tagged('work-shell',itemOpts(options),ammo.id,'Shell'):'<b>Standard shell</b>')+'</div><p>'+esc(ammo.description)+'</p>'+
    (slot?'<p>Starting shells · '+numberText(countKey,stock[countKey])+' stock · '+gain(countKey,stock[countKey],tech[countKey])+' from tech · '+numberText(countKey,built[countKey])+' equipped</p>':'')+
    (ammo.id!=='standard'?'<p>Limited ammunition. DPM assumes a continuous supply of this shell.</p>':'')+
    fold('ammo-effects','Shell and component effects','<p>Shell multipliers · damage '+fmt(ammo.mod.damage)+'× · penetration '+fmt(ammo.mod.penetration)+'× · reload '+fmt(ammo.mod.reload)+'×</p>'+
    statTable(['first','ShellPenetration','reload','ShellVelocity','BaseDispersionPenalty','MaxSpeed'],buildResult(t,tree(t),gear.ids,state.scene,A('standard'),slot),built,'Standard',ammo.name,'Both columns use the same ranks, firing slot and components.')+
    (contributions||'<p>No equipped component has a slot-specific ammunition bonus.</p>'))+'</section>';
}
function statsView(t,base,built) {
  const keys=[...new Set([...vehicleSections.flatMap(([,keys])=>keys),'AbilityCost','AbilityCooldown','StartingSecondaryShellsCount','StartingTertiaryShellsCount'])];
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
function render() {
  const planner=el('planner'), active=document.activeElement?.dataset.focus;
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
  if(active)planner.querySelector('[data-focus="'+CSS.escape(active)+'"]')?.focus({preventScroll:true});
  if(storageError)el('storage-warning').hidden=false;
  save();
}
function actions(button) {
  const {work,id}=button.dataset;
  switch(work) {
    case 'picker': showingPicker=true;break;
    case 'class':filterClass=id;break;
    case 'select':U.tank=id;U.selected=true;U.workspace='tree';showingPicker=false;keepOpen.clear();break;
    case 'cancelPicker':showingPicker=false;if(!U.selected)U.workspace='tree';break;
    case 'view':U.workspace=id;break;
    case 'settings':showingPicker=false;expert=false;U.workspace='settings';break;
    case 'expert':U.page='data';expert=true;break;
    case 'exitExpert':expert=false;break;
    case 'ack':state.notices=[];break;
    case 'rank':{
      const t=T(),n=t.tree.find(x=>x.id===id),rs={...tree(t)},next=(rs[id]||0)+Number(button.dataset.step);
      if(next<0||next>n.ranks.length)return;
      rs[id]=next;
      const issue=rankIssues(t,rs)[0];if(issue){toast(issue);return;}
      state.ranks[t.id]=rs;break;
    }
    case 'group':U.effectGroup=id;U.sortStat=({Damage:'dpm',Durability:'MaxHealth',Mobility:'MaxSpeed',Utility:'AbilityCost'})[id]||'dpm';break;
    case 'relative':U.relative=!U.relative;break;
    case 'sort':U.ascending=U.gainColumn===id?!U.ascending:false;U.gainColumn=id;break;
    case 'equip':{
      const ids=kit(T()).ids, occupied=ids.indexOf(id),free=ids.indexOf('');
      if(occupied>=0)ids[occupied]='';else if(free>=0)ids[free]=id;
      toast(occupied>=0?'Removed '+C(id).name:'Equipped '+C(id).name);break;
    }
    case 'builds':return savedDialog();
    case 'saveNamed':processAction({dataset:{act:'savebuild'}});close();break;
    case 'loadNamed':U.savedChoice=el('savedChoice').value;close();processAction({dataset:{act:'loadbuild'}});break;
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
document.addEventListener('change',e=>{
  const input=e.target;
  if(input.dataset.scene){
    const k=input.dataset.scene;
    if(!input.checkValidity()||(input.type==='number'&&!Number.isFinite(input.valueAsNumber))){input.reportValidity();return;}
    state.scene[k]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
    if(k==='chargeCap')state.scene.startStacks=Math.min(state.scene.startStacks,state.scene.chargeCap);
  } else if(input.id==='sortStat')U.sortStat=input.value;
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
