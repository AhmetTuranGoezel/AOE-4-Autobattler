// These rows use the same adjusted stat objects as the component and build views.
const vehicleSections = [
  ['Mobility',['forwardAcceleration','reverseAcceleration','MaxSpeed','MaxReverseSpeed','AccelerationTime','MaxStrafingSpeed','HullTraverseSpeed','TurretTraverseSpeed']],
  ['Firepower',['alpha','dpm','burst','reload','gapCount','gap','cycle','ShellPenetration','ShellVelocity','GunMaxDepression','GunMaxElevation']],
  ['Survivability',['MaxHealth','Mass','ehp','incomingHit']],
  ['Vision',['VisionRadius','DetectionRadius','CamoPercentage','SpottedTime']],
  ['Ability',['InitialAbilityResource','MaxAbilityResource','AbilityCost','AbilityCooldown']],
  ['Shell supply',['StartingSecondaryShellsCount','StartingTertiaryShellsCount']],
  ['Ratings',['FirepowerRating','DurabilityRating','ScoutingRating','AbilityRating','DifficultyRating']]
];
const vehicleSummary=['MaxHealth','alpha','dpm','reload','MaxSpeed','VisionRadius'];
const comparisonDefaults=['','','',''];
function comparisonIds(){
  return U.compareIds || comparisonDefaults.map(id=>T(id)?id:'');
}
function vehiclePage(){
  const ids=comparisonIds(), setup=U.vehicleSetup&&U.vehicleSetup!=='stock'?'full':'stock', equipped=U.vehicleAmmo==='equipped';
  const cols=ids.filter(Boolean).map(id=>{
    const t=T(id), k=kit(t), slot=equipped?k.slot:0, ammo=A(equipped?k.ammo[k.slot]:'standard');
    const components=setup==='full'?k.ids.filter(Boolean).map(C):[];
    const ranks=setup==='full'?tree(t):{};
    return {t,ammo,stats:calculate(techTank(t),components,ranks,state.scene,ammo,slot)};
  });
  const pickers=ids.map((id,slot)=>{
    const options=[['','Empty slot'],...itemOpts(D.tanks.filter(t=>id===t.id||!ids.includes(t.id)))];
    const t=id?T(id):null;
    return '<div class="vehicleCard">'+(t?pic(t.image):'')+tagged('vehicle'+slot,options,id,'Tank '+(slot+1))+(t?btn('tuneVehicle','Edit loadout','linklike','data-id="'+esc(id)+'"'):'')+'</div>';
  }).join('');
  const rows=keys=>keys.map(key=>{
    const numbers=cols.map(c=>c.stats[key]), finite=numbers.filter(Number.isFinite);
    const canRank=finite.length>1&&Math.max(...finite)-Math.min(...finite)>1e-8&&!['Mass','DifficultyRating'].includes(key);
    const best=lowerBetter.has(key)?Math.min(...finite):Math.max(...finite);
    const formatted=n=>key.endsWith('Acceleration')&&Number.isFinite(n)?n.toFixed(2):value(key,n);
    return '<tr data-vstat="'+key+'"><th scope="row">'+esc(statName(key))+'</th>'+numbers.map(n=>'<td class="num '+(canRank&&Number.isFinite(n)&&Math.abs(n-best)<1e-8?'winner':'')+'">'+formatted(n)+'</td>').join('')+'</tr>';
  }).join('');
  const table=(body,label,summary=false)=>'<div class="tablewrap'+(summary?'':' vehicleScroll')+'"><table class="vehicleTable'+(summary?' summary-table':'')+'" aria-label="'+label+'"><thead><tr><th scope="col">Stat</th>'+cols.map(c=>'<th scope="col">'+esc(c.t.name)+(equipped?'<small class="sub">'+esc(c.ammo.name)+'</small>':'')+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  const controls='<div class="filter compare-controls">'+tagged('vehicleSetup',[['stock','No tech'],['full','With tech']],setup,'Upgrades')+tagged('vehicleAmmo',[['standard','Standard shell for all'],['equipped','Each tank’s firing shell']],equipped?'equipped':'standard','Ammunition')+'</div>';
  const selection='<div class="vehicleSlots">'+pickers+'</div>'+controls;
  if(!cols.length)return selection+'<p class="empty">Choose a tank above to see its stats.</p>';
  const sections=vehicleSections.map(([title,keys])=>'<tr class="band"><th colspan="'+(cols.length+1)+'">'+title+'</th></tr>'+rows(keys)).join('');
  return selection+'<p class="table-note">Bold green values are best in their row. Tanks use the same battle conditions.</p>'+
    table(rows(vehicleSummary),'Key tank stats',true)+
    disclosure('tank-stats','Full tank stats',table(sections,'Full tank stats')+
      '<details class="box"><summary>How acceleration is calculated</summary><p>Tyr HQ uses speed in km/h ÷ (3.8 × acceleration time in seconds). Forward uses adjusted top speed. Reverse uses adjusted reverse speed and the same acceleration time. The result is in m/s². Drift Sparker’s extra acceleration has no published numeric factor in this data. Only its known speed bonus is included.</p></details>');
}

const rankingModes=[['scenario','Same conditions for all'],['mix','Blend two sets of conditions'],['trial','Test each component’s trigger']];
const ruleEvents=new Set(['ChargerStep','ModuleBonus','HealPerBounce','HealPerHit','EnergyPerEmpoweredPen','HealPerPrimedRam','InstantTrackEngineRepair','HealCostFraction','HealPerDamagedModule','EnergyPerRepair']);
function triggerClass(c){
  const conditional=r=>r.driver!=='always'||ruleEvents.has(r.stat);
  const active=c.rules.filter(r=>r.value!==0 || r.op==='set');
  if(!active.length)return 'Conditional';
  if(active.every(conditional))return 'Conditional';
  return active.some(conditional)?'Mixed':'Passive';
}
function inRankings(c){
  const type=triggerClass(c), pool=U.componentPool||'all';
  return !(U.excludedComponents||[]).includes(c.id)&&
    (pool==='all'||(pool==='mixed'?type!=='Conditional':type==='Passive'));
}
function alternateScene(){
  return state.alternateScene||{...baselineScene,motion:'still',visibility:'hidden'};
}
function weightB(){return (state.alternatePercent??25)/100;}
function blendValue(a,b,w){
  if(w===0)return a;
  if(w===1)return b;
  return Number.isFinite(a)&&Number.isFinite(b)?a+(b-a)*w:null;
}
function blendStats(a,b,w){
  const result={};
  for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
    if(Array.isArray(a[k])||Array.isArray(b[k]))continue;
    result[k]=blendValue(a[k]===undefined?0:a[k],b[k]===undefined?0:b[k],w);
  }
  return result;
}
function profileResult(t,components,ranks,s,ammo,slot){
  const a=calculate(t,components,ranks,s,ammo,slot);
  return U.mode==='mix'?blendStats(a,calculate(t,components,ranks,alternateScene(),ammo,slot),weightB()):a;
}
function sceneSummary(s){
  const motion={still:'stationary',moving:'moving',fast:'over 40 km/h'};
  return motion[s.motion]+' · '+(s.visibility==='hidden'?'unspotted':'spotted')+' · '+fmt(s.moduleShare)+'% module hits';
}
function rankingControls(build=false){
  const modes=build?rankingModes.filter(([id])=>id!=='trial'):rankingModes;
  const mode=build&&U.mode==='trial'?'scenario':U.mode;
  const n=D.components.filter(inRankings).length;
  const choosePool=build||U.axis!=='tanks';
  const mix=mode==='mix';
  return '<div class="rankcontrols"><div class="filter">'+tagged('compareMode',modes,mode,'How to test')+
    (choosePool?tagged('componentPool',[['all','All component types'],['mixed','Has a passive bonus'],['passive','Fully passive only']],U.componentPool||'all','Ranking pool')+
    btn('choosePool','Choose components ('+n+'/'+D.components.length+')'):'')+'</div>'+
    (mix?'<div class="profileline"><span class="muted">A · '+esc(sceneSummary(state.scene))+'</span>'+
    btn('sceneB','Edit B · '+esc(sceneSummary(alternateScene())),'profilebtn')+'<label>Time in B <input id="weightB" aria-label="Time in scenario B (%)" type="number" min="0" max="100" value="'+(state.alternatePercent??25)+'" step="1"> %</label></div>':'')+
    (mix?'<p class="footnote">Ranks the weighted mean of the two results. Each scenario uses its own reload cycle. TTK averages two separate fights.</p>':'')+'</div>';
}
function poolDialog(){
  const excl=U.excludedComponents||[];
  const rows=D.components.map(c=>'<label class="poolrow"><input type="checkbox" data-eligible="'+esc(c.id)+'" '+(excl.includes(c.id)?'':'checked')+'><span>'+esc(c.name)+'<small>'+esc(c.category)+' · '+triggerClass(c)+'</small></span></label>').join('');
  show('pool','Components eligible for ranking','<p class="muted">Uncheck any component you would skip. The same pool is used for single-component rankings and three-slot builds. A mixed component has both passive and triggered benefits.</p><div class="buttons">'+btn('checkAllPool','Select all')+btn('clearPool','Clear all')+'</div><div class="poolgrid">'+rows+'</div><div class="buttons">'+btn('applyPool','Apply selection','action')+btn('close','Cancel')+'</div>');
}
function weightedShotMath(t,p){
  const rows=[state.scene,alternateScene()].map((scene,i)=>{
    const v=calculate(techTank(t),p.change.after.map(C),tree(t),scene,p.ammo,p.slot);
    return (i?'B':'A')+' · '+esc(sceneSummary(scene))+' · '+fmt(v.clip)+' damage per '+fmt(v.cycle)+' s → '+value('dpm',v.dpm)+' DPM';
  });
  return '<div class="formula">'+rows.join('<br>')+'<br>'+fmt(100-weightB()*100)+'% A + '+fmt(weightB()*100)+'% B = '+value('dpm',p.both.dpm)+' DPM</div>';
}

'use strict';
const el=id=>document.getElementById(id),read=id=>JSON.parse(el(id).textContent),clone=x=>JSON.parse(JSON.stringify(x));
const original=read('catalog'),pictures=read('pictures'),embedded=read('saved');
const uid=()=>Math.random().toString(36).slice(2,11)+Date.now().toString(36);
const storeKey='tyr-loadout-lab.4.'+(embedded.key||'owltools');
function defaults(){return {version:3,db:clone(original),ranks:{},scene:{...baselineScene,motion:'moving',visibility:'spotted',energy:0,chargeCap:0,spottedSeconds:0,fastReload:0,hot:false},kits:{},savedBuilds:[],ui:{tank:original.tanks[0].id,mod:original.components[0].id,axis:'mods',metric:'dpm',sort:'offPct',mode:'scenario',category:'All',page:'data',term:'',editTab:'tank',techFilter:'all',treeMode:'legal'}};}
let storageError=false;
let state=restorePlanner(defaults(),original,read('legacy'),embedded,storeKey);
function upgradeRankingDefaults(s){
  if(!s.ui.rankingRevision){
    if(s.ui.mode==='trial')s.ui.mode='scenario';
    s.ui.rankingRevision=1;
  }
}
upgradeRankingDefaults(state);
let U=state.ui,D=state.db;
let modalKind='',pairContext=null,toastTimer,searchResults=null;
const openPanels=new Set();
let fullComponentTable=false;
const T=(id=U.tank)=>D.tanks.find(t=>t.id===id),C=(id=U.mod)=>D.components.find(c=>c.id===id),A=id=>D.ammo.find(x=>x.id===id);
const kit=t=>state.kits[t.id]??=( {ids:['','',''],ammo:['standard','standard','standard'],slot:0} );
const tree=t=>state.ranks[t.id]||{},esc=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
function setRanks(tankID,ranks){
  if(state.resetUndo)delete state.resetUndo[tankID];
  state.ranks[tankID]=ranks;
}
const fmt=(n,d=2)=>n===null||!Number.isFinite(n)?'—':n.toLocaleString('en-US',{maximumFractionDigits:d});
const signed=(n,d=2)=>n===null||!Number.isFinite(n)?'—':(n>1e-8?'+':'')+fmt(Math.abs(n)<1e-8?0:n,d);
const value=(k,n)=>n===null||!Number.isFinite(n)?'—':pctStats.has(k)?fmt(n*100)+'%':fmt(n,k==='dpm'||k==='ehp'?1:3);
const delta=(k,n)=>!Number.isFinite(n)?'—':pctStats.has(k)?signed(n*100)+' pp':signed(n,k==='dpm'||k==='ehp'?1:3);
const diff=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
const percent=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b!==0?(a-b)*100/Math.abs(b):null;
const tone=(v,k)=>v===null||Math.abs(v)<.00001?'nochange':(lowerBetter.has(k)?v<0:v>0)?'positive':'negative';
const btn=(act,label,cls='',extra='')=>'<button class="'+cls+'" data-act="'+act+'" '+extra+'>'+label+'</button>';
const disclosure=(id,label,body)=>'<details class="box" data-panel="'+id+'"'+(openPanels.has(id)?' open':'')+'><summary>'+label+'</summary>'+body+'</details>';
const option=(v,label,selected)=>'<option value="'+esc(v)+'" '+(String(v)===String(selected)?'selected':'')+'>'+esc(label)+'</option>';
const pick=(id,items,current,label)=>'<select id="'+id+'" aria-label="'+esc(label)+'">'+items.map(([v,n])=>option(v,n,current)).join('')+'</select>';
const itemOpts=xs=>xs.map(x=>[x.id,x.name]);
const tagged=(k,items,v,label)=>'<label class="field">'+esc(label)+pick(k,items,v,label)+'</label>';
const num=(id,v,label,min=0,max=100000,step='any')=>'<label class="field">'+esc(label)+'<input id="'+id+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'"></label>';
const textField=(id,v,label)=>'<label class="field">'+esc(label)+'<input id="'+id+'" value="'+esc(v)+'"></label>';
const pic=(id,cls='')=>pictures[id]?'<img class="'+cls+'" src="'+pictures[id]+'" alt="">':'';
function save(){try{localStorage.setItem(storeKey,JSON.stringify(packPlanner(state,original)));}catch{storageError=true;}}
function toast(msg){el('toast').textContent=msg;el('toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>el('toast').style.display='none',3000);}
function show(kind,title,html){modalKind=kind;el('mtitle').textContent=title;el('mbody').innerHTML=html;if(!el('modal').open)el('modal').showModal();el('modal').scrollTop=0;}
function blank(){return '<span class="nochange">—</span>';}
const techGroups={damage:'Shell damage',reload:'Reload & intra-clip',module:'Module damage',other:'Other talents'};
function techGroup(k){if(['ShellDamage','TargetBonus','SiegeBonus','OutgoingBonus','ChargerStep','HotFactor'].includes(k))return 'damage';if(['IntraClipReloadTime','ReloadTime','TechReloadTime','ReloadRefund','ReloadProgress'].includes(k))return 'reload';if(k==='ModuleBonus')return 'module';return 'other';}
function techTank(t){
 const mask=U.techMask||{};if(!Object.values(mask).includes(false))return t;
 return {...t,tree:t.tree.map(n=>({...n,rules:n.rules.filter(r=>mask[techGroup(r.stat)]!==false)}))};
}
function treeFilters(){return '<div class="treefilters"><span class="coltitle">Talent effects included</span>'+Object.entries(techGroups).map(([k,l])=>'<label><input type="checkbox" data-mask="'+k+'" '+(U.techMask?.[k]===false?'':'checked')+'>'+l+'</label>').join('')+'</div>';}
function conditionLabel(c){if(U.mode==='mix')return 'A/B weighted';return U.mode==='trial'?(trialLabels[c.id]||(c.id.startsWith('custom-')?'Shared scenario':'Passive / per event')):'Shared scenario';}
function componentDescription(c){
 const orig=original.components.find(x=>x.id===c.id);
 if(orig&&JSON.stringify(orig.rules)===JSON.stringify(c.rules))return c.description;
 return c.description+' · Edited rules: '+c.rules.map(r=>statName(r.stat)+' '+(r.op==='add'?signed(r.value):r.op+' '+fmt(r.value))+' ('+driverNames[r.driver]+')').join(', ');
}
function getPair(t,c){
  const gear=kit(t),slot=gear.slot,ammo=A(gear.ammo[slot]),s=U.mode==='trial'?{...state.scene,externalBoost:true,...(trialSettings[c.id]||{})}:state.scene;
  const target=techTank(t),calc=(rs,cs)=>profileResult(target,cs,rs,s,ammo,slot),rs=tree(t);
  const change=componentChange(componentContext(t),c.id);
  return {base:calc({},[]),only:calc({},[c]),tech:calc(rs,change.before.map(C)),both:calc(rs,change.after.map(C)),s,ammo,slot,change};
}
function extraStats(p,c){
  const all=new Set([...c.rules.map(r=>r.stat),'HealPerCast','HealShot','SonarHeal','WallExtraHP','ehp','incomingHit']);
 const skip=new Set(['ChargerStep','HotFactor','HealCostFraction','TechReloadTime','ReloadProgress','FlatDR','AdaptiveDR','ReactiveDR','incomingHit','ShellDamage','ReloadTime','ehp']);
 const extra=[...all].filter(k=>!skip.has(k)&&Math.abs((p.both[k]??0)-(p.tech[k]??0))>.00001);
 if(!extra.length&&Math.abs(p.both.ehp-p.tech.ehp)>.0001)extra.push('ehp');
 return extra.slice(0,2).map(k=>statName(k)+' '+delta(k,(p.both[k]??0)-(p.tech[k]??0)));

}
function describeSource(n,rank){
  const arr=n.ranks,idx=Math.max(0,rank-1);
  return n.description.replace(/\{([^}]+)\}/g,(_,k)=>{
    let v=k.startsWith('Point')?arr[0]:arr[idx];
    if(k.includes('MultiplyDecrease'))v=(1-v)*100;else if(k.includes('MultiplyIncrease'))v=(v-1)*100;else if(k.includes('Percent'))v*=100;
    if(k.includes('Abs'))v=Math.abs(v);return fmt(v,3)+(k.includes('Percent')?'%':'');});
}
function keyStats(t,c){
 const field=U.metric,p=getPair(t,c),[x,y,z,w]=['base','only','tech','both'].map(key=>p[key][field]===undefined?0:p[key][field]);
 return {t,c,p,x,y,z,w,off:diff(y,x),on:diff(w,z),offPct:percent(y,x),onPct:percent(w,z)};
}
function bestSort(a,b){
 const s=U.sort;if(s==='name')return (U.axis==='tanks'?a.t.name:a.c.name).localeCompare(U.axis==='tanks'?b.t.name:b.c.name);
 const dir=lowerBetter.has(U.metric)?-1:1;
 const val=x=>Number.isFinite(x[s])?dir*x[s]:-Infinity;
 return val(b)-val(a)||(U.axis==='tanks'?a.t.name:a.c.name).localeCompare(U.axis==='tanks'?b.t.name:b.c.name);
}
function issueText(t){const bad=rankIssues(t,tree(t));return bad.length?'Sandbox allocation · '+bad[0]:'Legal allocation';}
function focus(t,c,axis){
 if(axis==='tanks')return '<div class="focus">'+pic(c.id+'-c','icon')+'<div><div class="kicker">'+esc(c.category)+' component</div><h2>'+esc(c.name)+'</h2><p>'+esc(componentDescription(c))+'</p></div><div class="right">'+D.tanks.length+' tanks compared</div></div>';
 return '<div class="focus">'+pic(t.image,'tank')+'<div><div class="kicker">'+esc(t.group)+' tank</div><h2>'+esc(t.name)+'</h2><p>'+fmt(t.stats.ShellDamage)+' base damage · '+t.stats.ClipSize+' shot'+(t.stats.ClipSize===1?'':'s')+' per clip · '+fmt(t.stats.ReloadTime)+' s reload</p></div><div class="right">'+esc(t.ability)+'</div></div>';
}
function comparisonModes(){
  return '<div class="switch">'+[
    ['mods','axisMods','For one tank'],['tanks','axisTanks','Across tanks'],['overview','axisOverview','Best per tank']
  ].map(([id,act,label])=>btn(act,label,U.axis===id?'on':'','aria-pressed="'+(U.axis===id)+'"')).join('')+'</div>';
}
function comparisonConditions(){
  if(U.mode==='mix')return 'Results blend two sets of battle conditions.';
  if(U.mode==='trial')return 'Each component uses its own trigger conditions.';
  return 'All rows use the same battle conditions.';
}
function tableView(){
 if(U.axis==='overview')return overviewPage();
 const t=T(),c=C(),all=U.axis==='tanks'?D.tanks.map(v=>keyStats(v,c)):D.components.filter(x=>inRankings(x)&&(U.category==='All'||x.category===U.category)).map(v=>keyStats(t,v));
 const rows=all.filter(r=>(U.axis==='tanks'?r.t.name:r.c.name+' '+r.c.description).toLowerCase().includes((U.term||'').toLowerCase())).sort(bestSort);
 const k=U.metric,isTank=U.axis==='tanks';
 const useTech=['on','onPct','w'].includes(U.sort);
 const percentChange=['offPct','onPct'].includes(U.sort);
 const showCondition=fullComponentTable||U.mode==='trial';
 const showUtility=fullComponentTable&&!isTank;
 const cols=fullComponentTable?
   ['Stock','Component only','Change','Change %','Build before','Build after','Change','Change %']:
   ['Before','After',percentChange?'Change %':'Change'];
 const rankDelta=(v,pc)=>v===null?blank():'<span class="'+tone(v,k)+(pc&&tone(v,k)==='positive'?' pct':'')+'">'+(pc?signed(v)+'%':delta(k,v))+'</span>';
 const lines=rows.map(r=>{
  const item=isTank?r.t:r.c,native=r.c.native?.find(x=>x.vehicleId===r.t.id);
  const values=fullComponentTable?
    [value(k,r.x),value(k,r.y),rankDelta(r.off,false),rankDelta(r.offPct,true),value(k,r.z),value(k,r.w),rankDelta(r.on,false),rankDelta(r.onPct,true)]:
    [value(k,useTech?r.z:r.x),value(k,useTech?r.w:r.y),rankDelta(r[useTech?(percentChange?'onPct':'on'):(percentChange?'offPct':'off')],percentChange)];
  return '<tr class="clickrow" data-act="pair" data-t="'+esc(r.t.id)+'" data-c="'+esc(r.c.id)+'"><td><span class="rowhead">'+pic(isTank?r.t.image:r.c.id+'-c',isTank?'':'cpic')+'<span><button class="linklike">'+esc(item.name)+'</button><small class="sub">'+esc(isTank?r.t.group:r.c.category)+((useTech||fullComponentTable)&&r.p.change.removed?' · Replaces '+esc(C(r.p.change.removed).name):'')+(fullComponentTable&&!isTank?' · '+esc(triggerClass(r.c)):'')+(fullComponentTable&&native?' · Native L'+native.level:'')+'</small></span></span></td>'+
    (showCondition?'<td class="left"><small>'+esc(conditionLabel(r.c))+'</small></td>':'')+
    values.map(x=>'<td class="num">'+x+'</td>').join('')+
    (showUtility?'<td class="left"><small>'+esc(extraStats(r.p,r.c).join(' · ')||'—')+'</small></td>':'')+'</tr>';
 }).join('');
 return '<div class="toolbar">'+comparisonModes()+tagged('focusSelect',itemOpts(isTank?D.components:D.tanks),isTank?U.mod:U.tank,isTank?'Component':'Tank')+'</div>'+(isTank?focus(t,c,U.axis):'')+
 '<div class="toolbar compare-controls"><div class="filter comparison-filters">'+tagged('metric',[...new Set([...metrics,...D.components.flatMap(c=>c.rules.map(r=>r.stat))])].map(k=>[k,statName(k)]),U.metric,'Stat to compare')+tagged('sort',[['offPct','% change · no tech'],['off','Change · no tech'],['onPct','% change · with tech'],['on','Change · with tech'],['w','Final value · with tech'],['name','Name A–Z']],U.sort,'Sort by')+'</div><input id="term" aria-label="Filter names" type="search" value="'+esc(U.term)+'" placeholder="Filter '+(isTank?'tanks':'components')+'…"></div>'+
 disclosure('component-settings','Advanced comparison settings',rankingControls()+(!isTank?tagged('category',['All',...new Set(D.components.map(x=>x.category))].map(x=>[x,x==='All'?'All categories':x]),U.category,'Component category'):'')+treeFilters())+
 (!isTank&&(fullComponentTable||useTech)?replacementSelect(componentContext(t)):'')+
 '<div class="sectiontitle"><div><h2>Results</h2><p class="muted">'+esc(statName(k))+' · '+(fullComponentTable?'No tech and with tech':useTech?'With tech':'No tech')+'</p></div>'+
 btn('toggleComponentTable',fullComponentTable?'Show fewer columns':'Show all columns','','id="component-columns" aria-controls="component-results"')+'</div>'+
 '<p class="table-note">'+comparisonConditions()+' Select a row for the full effect breakdown.</p>'+
 '<div class="tablewrap" id="component-results"><table class="matrix'+(fullComponentTable?'':' compact-matrix'+(showCondition?' with-conditions':''))+'"><thead><tr><th scope="col">'+(isTank?'Tank':'Component')+'</th>'+
 (showCondition?'<th scope="col" class="left">Test condition</th>':'')+cols.map(n=>'<th scope="col">'+n+'</th>').join('')+(showUtility?'<th scope="col" class="left">Other effects with tech</th>':'')+'</tr></thead><tbody>'+
 (lines||'<tr><td colspan="'+(1+cols.length+Number(showCondition)+Number(showUtility))+'" class="empty">No matching rows.</td></tr>')+'</tbody></table></div>';
}
function overviewPage(){
 const k=U.metric,dir=lowerBetter.has(k)?-1:1,allMetrics=[...new Set([...metrics,...D.components.flatMap(c=>c.rules.map(r=>r.stat))])];
 const subset=D.components.filter(c=>inRankings(c)&&(U.category==='All'||c.category===U.category));
 function best(rows,field){
   const entries=rows.filter(r=>Number.isFinite(r[field])&&dir*r[field]>0.00001).sort((a,b)=>dir*(b[field]-a[field])||a.c.name.localeCompare(b.c.name));
   if(!entries.length)return {ties:[],next:[]};
   const group=entries.filter(r=>Math.abs(r[field]-entries[0][field])<.00001),remaining=entries.filter(r=>!group.includes(r));
   return {ties:group,next:remaining.length?remaining.filter(r=>Math.abs(r[field]-remaining[0][field])<.00001):[]};
 }
 function winners(rows){
   return rows.length?'<span title="'+esc(rows.map(r=>r.c.name).join(', '))+'">'+btn('pair',esc(rows[0].c.name),'linklike','data-t="'+esc(rows[0].t.id)+'" data-c="'+esc(rows[0].c.id)+'"')+(rows.length>1?' <small>+'+(rows.length-1)+' tied</small>':'')+'</span>':'<small>No improvement</small>';
 }
 const trs=D.tanks.filter(t=>t.name.toLowerCase().includes((U.term||'').toLowerCase())).map(t=>{
   const rows=subset.map(c=>keyStats(t,c)),off=best(rows,'off'),on=best(rows,'on');
   const cell=(group,field)=>group.ties.length?'<td class="num positive">'+delta(k,group.ties[0][field])+'</td>':'<td>—</td>';
   return '<tr><td><span class="rowhead">'+pic(t.image)+btn('forTank',esc(t.name),'linklike','data-id="'+esc(t.id)+'"')+'</span></td><td class="left">'+winners(off.ties)+'</td>'+cell(off,'off')+'<td class="left">'+winners(on.ties)+'</td>'+cell(on,'on')+'<td class="left">'+winners(on.next)+'</td></tr>';
 });
 return '<div class="toolbar">'+comparisonModes()+'</div><div class="toolbar compare-controls"><div class="filter">'+tagged('metric',allMetrics.map(k=>[k,statName(k)]),U.metric,'Stat to compare')+tagged('category',['All',...new Set(D.components.map(x=>x.category))].map(x=>[x,x==='All'?'All categories':x]),U.category,'Component category')+'</div><input type="search" id="term" aria-label="Filter tanks" placeholder="Filter tanks…" value="'+esc(U.term)+'"></div>'+
 disclosure('component-settings','Advanced comparison settings',rankingControls()+treeFilters())+
 '<p class="table-note">'+comparisonConditions()+' Select a tank to see its full component list.</p>'+
 '<div class="tablewrap"><table class="matrix"><thead><tr><th>Tank</th><th class="left">Best · no tech</th><th>Gain</th><th class="left">Best · with tech</th><th>Gain</th><th class="left">Runner-up · with tech</th></tr></thead><tbody>'+trs.join('')+'</tbody></table></div>';
}
function inspect(t,c){
 pairContext={t:t.id,c:c.id};const p=getPair(t,c),k=U.metric,rs=tree(t),native=c.native.find(x=>x.vehicleId===t.id);
 const primary=['forwardAcceleration','reverseAcceleration','MaxSpeed','MaxReverseSpeed','AccelerationTime','first','burst','alpha','clip','hull','module','dpm','dps','reload','gap','cycle','shots','ttk','MaxHealth','ehp','incomingHit'];
 const rest=[...new Set([...c.rules.map(r=>r.stat),...Object.keys(p.both).filter(k=>typeof p.both[k]==='number'&&Math.abs((p.tech[k]||0)-p.both[k])>.00001)])].filter(x=>!primary.includes(x));
 const keys=[...new Set([k,...primary,...rest])];
 const data=keys.map(key=>{const vals=['base','only','tech','both'].map(n=>p[n][key]===undefined?0:p[n][key]);const d=diff(vals[3],vals[2]);
 return '<tr><td>'+esc(statName(key))+'</td>'+vals.map(x=>'<td class="num">'+value(key,x)+'</td>').join('')+'<td class="num '+tone(d,key)+'">'+(d===null?'—':delta(key,d))+'</td></tr>';}).join('');
 const shots=arr=>arr.length>8?arr.slice(0,8).map(n=>fmt(n)).join(' + ')+' …':arr.map(n=>fmt(n)).join(' + ');
 const used=t.tree.filter(n=>rs[n.id]&&fireNames.includes(n.name)).map(n=>n.name+' '+rs[n.id]+'/'+n.ranks.length).join(' · ')||'No firepower ranks selected';
 show('pair',t.name+' × '+c.name,'<div class="group"><span class="pill">'+esc(c.category)+'</span> '+(native?'<span class="pill">Native · level '+native.level+'</span>':'<span class="pill">Cross-tank component</span>')+'<p class="desc" style="margin-top:8px">'+esc(componentDescription(c))+'</p></div><div class="note">'+esc(conditionLabel(c))+' · '+esc(p.ammo.name)+' · '+(U.mode==='mix'?fmt(state.scene.moduleShare)+'% A / '+fmt(alternateScene().moduleShare)+'% B':fmt(p.s.moduleShare)+'%')+' module hits · '+esc(issueText(t))+'<br>'+esc(used)+'</div><div class="buttons">'+btn('usepair','Try in a loadout','action')+btn('pairtree','Edit this tech tree')+btn('paircomponent','Edit component values')+'</div><div class="sectiontitle"><h3>Component comparison</h3>'+(p.change.removed?'<small>Replaces '+esc(C(p.change.removed).name)+'</small>':'')+'</div><div class="inspector"><table><thead><tr><th>Stat</th><th>Stock</th><th>Component only</th><th>Build before</th><th>Build after</th><th>Δ with tech</th></tr></thead><tbody>'+data+'</tbody></table></div><details class="box"><summary>Shot math</summary>'+(U.mode==='mix'?weightedShotMath(t,p):'<div class="formula">Opening clip = '+shots(p.both.opening)+' = '+fmt(p.both.burst)+'<br>Sustained clip = '+shots(p.both.steady)+' = '+fmt(p.both.clip)+'<br>Cycle = '+fmt(p.both.reload)+' s reload + '+(p.both.gapCount-1)+' × '+fmt(p.both.gap)+' s gaps + '+fmt(p.s.delay)+' s delay = '+fmt(p.both.cycle)+' s<br>DPM = 60 × '+fmt(p.both.clip)+' / '+fmt(p.both.cycle)+' = '+fmt(p.both.dpm)+'</div>')+'</details>');
}
function currentBuild(t=T(),ids=kit(t).ids,rs=tree(t)){
 const k=kit(t);return profileResult(techTank(t),ids.filter(Boolean).map(id=>C(id)),rs,state.scene,A(k.ammo[k.slot]),k.slot);
}
function compareBuildTable(t){
 const zero=currentBuild(t,[],{}),full=currentBuild(t);
 const keys=[...new Set([...metrics,'gap','dps','shots','gapCount','ShellPenetration','ShellVelocity','SpottedTime',...Object.keys(full).filter(k=>Number.isFinite(full[k])&&Math.abs(full[k]-(zero[k]??0))>1e-7)])];
 return '<div class="inspector"><table><thead><tr><th>Stat</th><th>No tech</th><th>With tech</th><th>Δ vs stock</th></tr></thead><tbody>'+keys.map(k=>{const v=[zero,full].map(x=>x[k]===undefined?0:x[k]),d=diff(v[1],v[0]);return '<tr><td>'+esc(statName(k))+'</td>'+v.map(n=>'<td class="num">'+value(k,n)+'</td>').join('')+'<td class="num '+tone(d,k)+'">'+delta(k,d)+'</td></tr>';}).join('')+'</tbody></table></div>';
}
function tankPicker(){return '<div class="toolbar">'+tagged('tank',itemOpts(D.tanks),U.tank,'Tank')+'</div>';}
function buildPage(){
 const t=T(),gear=kit(t),full=currentBuild(t),stock=currentBuild(t,[],{}),names=['Primary','Secondary','Tertiary'];
 const invalidRanks=rankIssues(t,tree(t)).length>0;
 const shell=A(gear.ammo[gear.slot]);
 const slots=gear.ids.map((id,i)=>'<div class="slotBox">'+tagged('slot'+i,[['','Empty slot'],...itemOpts(D.components.filter(v=>v.id===id||!gear.ids.includes(v.id)))],id,'Slot '+(i+1))+(id?'<small>'+esc(componentDescription(C(id)))+'</small>':'')+'</div>').join('');
 const ammo='<div class="buttons">'+tagged('preview',names.map((n,i)=>[i,n]),gear.slot,'Firing slot')+'</div><div class="slotgrid">'+gear.ammo.map((id,i)=>'<div>'+tagged('ammo'+i,itemOpts(D.ammo.filter(a=>i===2||a.id==='standard'||(i===1&&a.secondary))),id,names[i])+'<small>'+esc(A(id).description)+'</small></div>').join('')+'</div>';
 const cards=['alpha','dpm','reload','ttk','MaxHealth'].map(k=>'<div class="statcard"><span class="coltitle">'+esc(statName(k))+'</span><b>'+value(k,full[k])+'</b><small class="'+tone(diff(full[k],stock[k]),k)+'">'+delta(k,diff(full[k],stock[k]),k)+' vs stock</small></div>').join('');
 const saved='<section class="panel"><h3>Saved builds</h3><div class="buttons"><input id="buildName" aria-label="Build name" placeholder="'+esc(t.name)+' build" maxlength="80">'+btn('savebuild','Save build','action')+'</div>'+(state.savedBuilds.length?'<div class="buttons">'+pick('savedChoice',state.savedBuilds.map(b=>[b.id,b.name+' · '+(T(b.tank)?.name||b.tank)]),U.savedChoice,'Saved build')+btn('loadbuild','Load')+'</div>':'')+'</section>';
 const optimizer='<p class="muted">Ranks combinations of three components for this tank, shell and tech tree.</p><div class="buttons">'+tagged('optMetric',[...new Set([...metrics,...D.components.flatMap(c=>c.rules.map(r=>r.stat))])].map(k=>[k,statName(k)]),U.optMetric||'dpm','Rank by')+btn('optimize','Find top builds','action')+'</div><div id="optout">'+(searchResults||'')+'</div>';
 return tankPicker()+focus(t,null,'mods')+(invalidRanks?'<p class="warning">'+esc(issueText(t))+'</p>':'')+
 '<section class="panel loadout-panel"><div class="sectiontitle" style="margin-top:0"><h2>Components</h2>'+btn('editTree','Edit tech tree')+'</div><div class="slotgrid">'+slots+'</div></section>'+
 disclosure('build-ammo','Shell loadout · '+esc(shell.name),ammo)+
 '<section class="build-review"><div class="sectiontitle"><div><h2>Build stats</h2><p class="muted">Stock uses the same shell and conditions with no tech ranks or components.'+(U.mode==='mix'?' Results blend A and B.':'')+'</p></div></div><div class="cards">'+cards+'</div>'+
 disclosure('build-stats','Full build breakdown','<div class="tablewrap">'+compareBuildTable(t)+'</div>')+
 saved+'</section>'+
 disclosure('build-optimizer','Build optimizer',optimizer)+
 disclosure('build-settings','Advanced build settings',rankingControls(true)+treeFilters());
}
const driverNames={always:'Always',still:'Stationary',fast:'Above 40 km/h',fastReload:'Fast time during reload',spotted:'Spotted',hidden:'Unspotted',spottedSeconds:'Spotted seconds (cap 40)',energyTens:'Energy held ÷ 10',highEnergy:'Above 50 energy',alt:'Alternate shell slot',pastBounces:'Prior incoming bounces',pastHits:'Prior incoming hits',uses:'Prior ability uses',damagedModules:'Own-module damage events',vulnStacks:'Prior Vuln Breaker stacks',vent:'Energy Vent stacks',hot:'Within Hot Chamber window',ability:'Tank ability condition',marked:'Drone/snitch mark',siegeStacks:'Prior Siege penetrations',growth:'Prior unspotted penetrations',bounceReload:'Bounces during full reload',moduleReload:'Module procs during full reload',unspotReload:'Unspots during full reload',penReload:'Pens during full reload',abilityReload:'Ability events during full reload',coast:'No throttle',drift:'Powerslide / hoverdrift window',throttle:'Throttle >10 s',landed:'Just landed',bounced:'Agitator bounce buff',broken:'Broken module and no shot fired',lateAim:'>8 s since reload',reloading:'Currently reloading',cascade:'Cascade Gate buff active',newSpot:'Just spotted',road:'Hard surface',bush:'Inside bush'};
function treePage(){
 const t=T(),rs=tree(t),issues=rankIssues(t,rs),count=Object.values(rs).reduce((a,b)=>a+b,0),filter=U.techFilter;
 const nodes=t.tree.filter(n=>filter==='all'||(filter==='weapon'?fireNames.includes(n.name):rs[n.id]>0));
 return tankPicker()+'<section class="panel"><div class="sectiontitle" style="margin:0"><div><h2>'+esc(t.name)+' tech tree</h2><p class="muted">'+count+' / 31 points · '+esc(issueText(t))+'</p></div><div class="buttons">'+btn('example','Use example allocation')+btn('clearRanks','Clear ranks')+'</div></div><p class="muted">The example prioritizes gun damage, reload and module damage, then spends remaining points on available nodes. Each comparison also calculates the same tank with zero ranks.</p><div class="buttons">'+pick('treeMode',[['legal','Game-legal ranks'],['sandbox','Unrestricted what-if ranks']],U.treeMode,'Allocation rules')+pick('techFilter',[['all','All nodes'],['weapon','Firepower nodes'],['allocated','Allocated nodes']],filter,'Filter talents')+btn('editnodes','Edit node values')+'</div>'+(issues.length?'<div class="warning">'+issues.map(esc).join(' · ')+'</div>':'')+'</section>'+
 [...new Set(nodes.map(n=>n.tier))].sort((a,b)=>a-b).map(tier=>'<section class="tier"><div class="tierhead"><h3>'+(tier===6?'Keystones':'Tier '+(tier+1))+'</h3><small>'+tier*5+' points in earlier tiers</small></div><div class="nodes">'+nodes.filter(n=>n.tier===tier).sort((a,b)=>a.row-b.row).map(n=>{const r=rs[n.id]||0;return '<div class="node '+(r?'active':'')+'"><div class="slotbar"><strong>'+esc(n.name)+'</strong><label><input type="number" min="0" max="'+n.ranks.length+'" step="1" data-rank="'+esc(n.id)+'" aria-label="'+esc(n.name)+' rank" value="'+r+'"> / '+n.ranks.length+'</label></div><p>'+esc(describeSource(n,r||1))+(r?'':' · rank 1 preview')+'</p>'+(n.requires.length?'<small>Requires '+n.requires.map(id=>esc(t.tree.find(x=>x.id===id)?.name||id)).join(', ')+'</small>':'')+'</div>';}).join('')+'</div></section>').join('');
}
const limits={
 energy:[0,10000],moduleShare:[0,100],hp:[1,1e7],incoming:[1,1e7],startStacks:[0,3,1],vulnStacks:[0,14,1],uses:[0,999,1],pastBounces:[0,100,1],pastHits:[0,100,1],damagedModules:[0,15,1],vent:[0,5,1],spottedSeconds:[0,10000],bounceReload:[0,100],moduleReload:[0,100],unspotReload:[0,100],penReload:[0,100],abilityReload:[0,100],fastReload:[0,1],delay:[0,600],growth:[0,999,1],siegeStacks:[0,999,1]
};
const sceneLabels={energy:'Energy held',moduleShare:'Module hits (%)',hp:'Target health',incoming:'Incoming damage / hit',startStacks:'Shell Charger stacks on entry',vulnStacks:'Vuln Breaker prior stacks',uses:'Prior ability uses',pastBounces:'Prior incoming bounces',pastHits:'Prior incoming hits',damagedModules:'Own-module damage events',vent:'Energy Vent stacks',spottedSeconds:'Seconds continuously spotted',bounceReload:'Incoming bounces / full reload',moduleReload:'Module procs / full reload',unspotReload:'Unspot events / full reload',penReload:'Penetration procs / full reload',abilityReload:'Ability procs / full reload',fastReload:'Fast fraction of full reload (0–1)',delay:'Delay after each full reload (s)',growth:'Prior unspotted pens (Ark)',siegeStacks:'Prior Siege penetrations',hot:'Hot Chamber window enabled',marked:'Target marked by drone / snitch',ability:'Tank-specific ability condition active',siege:'Fire a Siege shot (Arbalest)',far:'Momentum shell travels at least 200 m',...driverNames};
Object.assign(sceneLabels,{hot:'Hot Chamber window enabled',growth:'Prior unspotted penetrations (Ark)',energy:'Energy held',ability:'Tank-specific ability condition active',uses:'Prior ability uses',marked:'Drone / snitch mark active',fastReload:'Fraction of reload spent fast (0–1)',vulnStacks:'Prior Vuln Breaker stacks'});
let editingAlternate=false;
function scenario(alternate=false){
 editingAlternate=alternate;
 const s=editingAlternate?alternateScene():state.scene;
 const nums=ks=>'<div class="formgrid">'+ks.map(k=>num('sc_'+k,s[k],sceneLabels[k]||k,...limits[k])).join('')+'</div>';
 const flags=ks=>'<div class="formgrid">'+ks.map(k=>'<label class="inline"><input type="checkbox" id="sc_'+k+'" '+(s[k]?'checked':'')+'>'+esc(sceneLabels[k]||k)+'</label>').join('')+'</div>';
 const title=alternate?'Battle conditions B':U.mode==='mix'?'Battle conditions A':'Battle conditions';
 show('scenario',title,
   '<p class="muted group">Movement and visibility affect conditional bonuses. Target health affects the time to kill.</p>'+
   '<div class="formgrid">'+tagged('sc_motion',[['still','Stationary'],['moving','Moving, up to 40 km/h'],['fast','Traveling over 40 km/h']],s.motion,'Movement at firing')+tagged('sc_visibility',[['hidden','Unspotted'],['spotted','Spotted']],s.visibility,'Visibility')+'</div>'+
   nums(['hp','incoming','energy','moduleShare'])+
   '<details class="box"><summary>Component triggers</summary><p class="muted">Travel over 40 km/h requires enough top speed or an external boost.</p><label class="inline"><input type="checkbox" id="sc_externalBoost" '+(s.externalBoost?'checked':'')+'>Allow external speed boost (e.g. a ramp)</label>'+flags(['hot','far','marked','ability','siege','drift','landed','throttle','coast','reloading','lateAim','broken','bounced','cascade','road','bush','newSpot'])+'</details>'+
   '<details class="box"><summary>Stacks and prior events</summary>'+num('sc_chargeCap',s.chargeCap??3,'Shell Charger stack ceiling (0–3)',0,3,1)+nums(['startStacks','vulnStacks','uses','growth','siegeStacks','pastBounces','pastHits','damagedModules','vent','spottedSeconds'])+'</details>'+
   '<details class="box"><summary>Reload timing and events</summary><p class="muted">Count events that happen during the full reload. Fractions represent an average across several reloads.</p>'+nums(['delay','moduleReload','bounceReload','unspotReload','penReload','abilityReload','fastReload'])+'</details>'+
   '<div class="buttons">'+btn('applyscene','Apply settings','action')+btn('close','Cancel')+'</div>');
}
function optimize(){
 const t=techTank(T()),goal=U.optMetric||'dpm',k=kit(t),s=state.scene,a=A(k.ammo[k.slot]),rs=tree(t),list=D.components.filter(inRankings),top=[];
 if(list.length<3){el('optout').textContent='Select at least three eligible components.';return;}
 const sign=lowerBetter.has(goal)?-1:1;
 let tested=0,atBest=0,best=-Infinity;
 for(let i=0;i<list.length-2;i++)for(let j=i+1;j<list.length-1;j++)for(let h=j+1;h<list.length;h++){
  const cs=[list[i],list[j],list[h]],out=calculate(t,cs,rs,s,a,k.slot);
  let v=out[goal]===undefined?0:out[goal];
  if(U.mode==='mix'){
    const b=calculate(t,cs,rs,alternateScene(),a,k.slot);
    v=blendValue(v,b[goal]===undefined?0:b[goal],weightB());
  }
  tested++;
  if(!Number.isFinite(v))continue;
  const q=sign*v;if(q>best+1e-8){best=q;atBest=1;}else if(Math.abs(q-best)<1e-8)atBest++;
  if(top.length===5&&q<=top[4].q+1e-9)continue;
  top.push({cs,q,v});top.sort((x,y)=>y.q-x.q);top.splice(5);
 }
 searchResults='<p class="footnote">'+fmt(tested,0)+(tested===1?' trio · ':' trios · ')+fmt(atBest,0)+' tied for best · '+esc(statName(goal))+'</p>'+top.map((r,i)=>'<div class="slotbar" style="margin:6px 0"><b>'+value(goal,r.v)+'</b> <span class="sub">'+esc(r.cs.map(c=>c.name).join(' + '))+'</span>'+btn('equipTrio','Equip','linklike','data-ids="'+esc(r.cs.map(c=>c.id).join(','))+'"')+'</div>').join('');
 const o=el('optout');if(o)o.innerHTML=searchResults;
}
function allStatKeys(){return [...new Set([...Object.keys(statLabel),...D.tanks.flatMap(t=>Object.keys(t.stats)),...D.components.flatMap(c=>c.rules.map(r=>r.stat)),...T().tree.flatMap(n=>n.rules.map(r=>r.stat))])].filter(k=>!['dpm','dps','first','burst','alpha','clip','cycle','reload','gap','gapCount','module','hull','ttk','shots','ehp','incomingHit'].includes(k)).sort();}
function editRules(rules,isNode){
 return '<div class="sheet"><table><thead><tr><th>Stat</th><th>Operation</th><th>Value</th><th>Condition / count</th><th></th></tr></thead><tbody id="rulesbody">'+rules.map(r=>ruleRow(r,isNode)).join('')+'</tbody></table></div><datalist id="keylist">'+allStatKeys().map(k=>'<option value="'+esc(k)+'">'+esc(statName(k))+'</option>').join('')+'</datalist><div class="buttons">'+btn('newrule','+ Effect')+'</div><p class="footnote">Add uses the stat’s own units. A factor of 0.85 reduces a stat by 15%. A module bonus of 0.15 adds 15 percentage points.'+(isNode?' Leave a rule value empty to use the selected rank’s value.':'')+'</p>';
}
function ruleRow(r,isNode){return '<tr class="rule"><td><input data-key list="keylist" aria-label="Effect stat" value="'+esc(r.stat)+'"></td><td><select data-op aria-label="Operation">'+[['add','Add'],['factor','Factor (pooled)'],['compound','Multiply separately'],['divide','Divide'],['set','Set']].map(([k,n])=>option(k,n,r.op)).join('')+'</select></td><td><input class="small" type="number" step="any" aria-label="Effect value" data-val value="'+esc(r.value??'')+'" placeholder="'+(isNode?'rank value':'0')+'"></td><td><select data-driver aria-label="Effect condition">'+Object.entries(driverNames).map(([k,n])=>option(k,n,r.driver)).join('')+'</select></td><td>'+btn('removerule','×','','aria-label="Remove effect"')+'</td></tr>';}
function readRules(isNode){
 return [...document.querySelectorAll('#rulesbody tr')].map(tr=>{
  const key=tr.querySelector('[data-key]').value.trim(),raw=tr.querySelector('[data-val]').value,op=tr.querySelector('[data-op]').value;
  if(!safeKey(key))throw Error('Use a stat key containing letters, numbers or underscores.');
  if(!raw&&!isNode)throw Error('Enter a number for each effect.');
  const v=raw===''?null:Number(raw);if(v!==null&&!Number.isFinite(v))throw Error('Invalid effect number.');
  if(op==='divide'&&v!==null&&v<=0)throw Error('A divisor must be positive.');
  return {stat:key,op,value:v,driver:tr.querySelector('[data-driver]').value};
 });
}
const supportedDrivers=new Set(Object.keys(driverNames)),ops=new Set(['add','factor','compound','divide','set']);
function safeKey(k){return typeof k==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,70}$/.test(k)&&!['constructor','prototype','__proto__'].includes(k);}
function safeId(k){return typeof k==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(k)&&!['constructor','prototype','__proto__','toString','valueOf','hasOwnProperty'].includes(k);}
function assertInt(r,min,max){return Number.isInteger(r)&&r>=min&&r<=max;}
function componentEditor(){
 const c=C();show('component','Edit component','<div class="formgrid">'+textField('ceName',c.name,'Name')+textField('ceCategory',c.category,'Category')+'</div><label class="field">Effect description<textarea id="ceDesc" rows="2">'+esc(c.description)+'</textarea></label><div class="sectiontitle"><h3>Numeric effects</h3></div>'+editRules(c.rules,false)+'<div class="buttons">'+btn('applycomponent','Save component','action')+btn('close','Cancel')+'</div>');
}
function nodeEditor(id){
 const t=T(),n=t.tree.find(x=>x.id===id),newNode=!n;
 const node=n||{id:'node-'+uid(),name:'Custom damage node',description:'Adds {LevelValue} base shell damage.',tier:0,row:0,ranks:[2,4,6],requires:[],rules:[{stat:'ShellDamage',op:'add',value:null,driver:'always'}]};
 show('node','Edit '+t.name+' node','<div id="nodeForm" data-id="'+esc(node.id)+'"><div class="formgrid">'+textField('neName',node.name,'Name')+num('neTier',node.tier,'Tier index (0–6)',0,6,1)+textField('neRanks',node.ranks.join(', '),'Cumulative value at each rank')+'</div><label class="field">Effect description<textarea id="neDesc" rows="2">'+esc(node.description)+'</textarea></label><label class="field group">Prerequisites (Ctrl / Cmd to select several)<select id="neRequires" multiple size="4">'+t.tree.filter(x=>x.id!==node.id).map(x=>'<option value="'+esc(x.id)+'" '+(node.requires.includes(x.id)?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>'+editRules(node.rules,true)+'<div class="buttons">'+btn('applynode',newNode?'Add node':'Save node','action')+btn('close','Cancel')+'</div></div>');
}
const mainStats=['ShellDamage','ReloadTime','ClipSize','IntraClipReloadTime','MaxHealth','MaxSpeed','ShellPenetration','AbilityCost','AbilityCooldown','InitialAbilityResource','MaxAbilityResource','CamoPercentage'];
function dataPage(){
 const t=T(),c=C(),selected=U.editTab||'tank';
 let pane='';
 if(selected==='tank'){
 const frontStats=[...mainStats,'MaxReverseSpeed','AccelerationTime'];
 const field=k=>'<label class="field">'+esc(statName(k))+'<input type="number" data-stat="'+esc(k)+'" step="'+(k==='ClipSize'?1:'any')+'" value="'+esc(t.stats[k])+'"></label>';
 pane='<div class="sectiontitle"><h3>Tank base stats</h3>'+btn('cloneTank','+ Hypothetical tank')+'</div>'+pick('tank',itemOpts(D.tanks),t.id,'Tank to edit')+'<div class="formgrid">'+textField('tankName',t.name,'Tank name')+tagged('tankClass',['Light','Medium','Heavy','Custom'].map(n=>[n,n]),t.group,'Class')+'</div><div class="formgrid">'+frontStats.filter(k=>k in t.stats).map(field).join('')+'</div><details class="box"><summary>All other exported base stats</summary><div class="formgrid">'+Object.keys(t.stats).filter(k=>!frontStats.includes(k)).sort().map(field).join('')+'</div></details><div class="buttons">'+btn('applytank','Save base stats','action')+'</div>';
 }else if(selected==='components'){
 pane='<div class="sectiontitle"><h3>Component catalog</h3>'+btn('cloneComponent','+ Hypothetical component')+'</div>'+pick('focusComp',itemOpts(D.components),c.id,'Component to edit')+'<p class="group">'+esc(c.description)+'</p><div class="rulelist">'+c.rules.map(r=>esc(statName(r.stat)+' · '+r.op+' '+r.value+' · '+driverNames[r.driver])).join('<br>')+'</div><div class="buttons">'+btn('editcomp','Edit numbers and conditions','action')+'</div>';
 }else if(selected==='nodes'){
 pane='<div class="sectiontitle"><h3>Tech tree definitions</h3>'+btn('newnode','+ Hypothetical node')+'</div>'+pick('tank',itemOpts(D.tanks),t.id,'Tank tech tree')+'<p class="footnote">Rank values are cumulative. Edit any row to change values, effects, tier or prerequisites.</p><div class="sheet"><table><thead><tr><th>Node</th><th>Tier</th><th>Values by rank</th><th></th></tr></thead><tbody>'+t.tree.map(n=>'<tr><td>'+esc(n.name)+'</td><td>'+(n.tier+1)+'</td><td class="num">'+esc(n.ranks.join(' / '))+'</td><td>'+btn('node','Edit','linklike','data-id="'+esc(n.id)+'"')+'</td></tr>').join('')+'</tbody></table></div>';
 }else if(selected==='ammo'){
 const am=A(U.editAmmo||'standard');pane='<div class="sectiontitle"><h3>Shell values</h3></div>'+pick('editAmmo',itemOpts(D.ammo),am.id,'Shell to edit')+'<p class="group">'+esc(am.description)+'</p><div class="formgrid">'+Object.entries(am.mod).map(([k,v])=>num('am_'+k,v,k+' multiplier',0,1000)).join('')+'</div>'+btn('applyammo','Save shell values','action');
 }
 return '<section class="panel"><h2>Export and import</h2><p class="muted">Download a self-contained copy of the lab, back up your data as JSON, or export comparison results as CSV.</p><div class="buttons">'+btn('portable','Download offline lab','action')+btn('json','Export JSON backup')+btn('import','Import JSON backup')+btn('csv','Export comparison CSV')+'</div></section>'+
 disclosure('data-editor','Edit game data','<p class="table-note">Changes apply to this copy of the lab.</p><div class="switch" style="max-width:100%;overflow:auto">'+[['tank','Tank stats'],['components','Components'],['nodes','Tech nodes'],['ammo','Shells']].map(([id,n])=>btn('editTab',n,selected===id?'on':'','data-id="'+id+'"')).join('')+'</div>'+pane);
}
function help(){
 show('help','How to use the lab','<ol class="help-steps">'+
   '<li>'+btn('page','Compare tanks','linklike','data-id="vehicles"')+' to see basic stats side by side. Open Full tank stats for the complete list.</li>'+
   '<li>'+btn('page','Compare components','linklike','data-id="compare"')+' to see what one component changes. Select its name to inspect all affected stats.</li>'+
   '<li>'+btn('page','Build a loadout','linklike','data-id="build"')+' to try up to three components together and save the result in this browser.</li>'+
   '</ol><details class="box"><summary>Common terms</summary><div class="help">'+
   '<p><strong>No tech</strong> starts with an empty tank. <strong>With tech</strong> uses your current talent points and equipped components.</p>'+
   '<p><strong>Damage per minute</strong> estimates sustained firing with reloads included. <strong>Time to kill</strong> starts at the first shot and uses the target health in Battle conditions.</p>'+
   '<p><strong>Battle conditions</strong> are shared assumptions such as whether the tank is moving or spotted. They affect which bonuses apply.</p>'+
   '</div></details>'+btn('method','Sources & calculation notes','linklike'));
}
function method(){
 show('method','Sources & calculation notes','<div class="help"><h3>Game data</h3><p>Stoke Games snapshot CL '+original.cl+', generated '+esc(publication.snapshot.slice(0,10))+'. This release includes '+original.tanks.length+' tanks, '+original.components.length+' components and '+original.ammo.length+' shell types. A native component label identifies its unlock tank.</p>'+
  '<p><a target="_blank" rel="noopener" href="https://github.com/StokeGames/GameData/tree/'+esc(publication.revision)+'">Pinned Stoke Games export</a> · <a target="_blank" rel="noopener" href="https://www.playtyr.com/dev-blog/678515671123886389">November 19 patch</a> · <a target="_blank" rel="noopener" href="https://www.playtyr.com/dev-blog/678515671123886856">November 20 hotfix</a> · <a target="_blank" rel="noopener" href="https://www.tyrhq.com/articles/how-damage-is-calculated">Damage calculation</a> · <a target="_blank" rel="noopener" href="https://www.tyrhq.com/guides/armor-and-modules">Armor and modules</a> · <a target="_blank" rel="noopener" href="https://github.com/wackoisgod/tyrhq/blob/main/src/lib/game-engine/firepower.ts">Clip timing reference</a> · <a target="_blank" rel="noopener" href="https://github.com/wackoisgod/tyrhq/blob/main/src/lib/game-engine/build.ts">Talent gates</a></p>'+
 '<h3>Mobility</h3><p>Forward acceleration uses <a target="_blank" rel="noopener" href="https://github.com/wackoisgod/tyrhq/blob/46f1e55758e0b36fef634b87a6f1364de1df3c15/src/lib/data/vehicle-real-acceleration.ts">Tyr HQ’s formula</a>. Reverse acceleration substitutes reverse speed and shares the forward acceleration time. Both use the adjusted speeds and acceleration time after ammo, components and selected tech.</p><h3>Comparisons and builds</h3><p>No tech tests a single component on an empty tank. With tech uses your allocated points and equipped components. Equipped rows compare the build without and with that part. Other rows add the part or swap it into the preview slot when all slots are full. The shell and conditions stay fixed. The four talent checkboxes let you isolate shell damage, reload and module bonuses while preserving spent points and prerequisites. The same filter applies in the loadout builder and CSV exports. The builder combines up to three distinct components. Named builds save the settings and reference the current editable catalog. The optimizer ranks eligible trios under one scenario or a weighted average of two. The same component pool filters both ranking pages. Vehicle comparisons always show Scenario A. Trigger tests apply one component’s indicated condition to both reference and upgraded results. This can include a requested speed above a tank’s stock top speed.</p>'+
 '<h3>Firepower and modules</h3><p>Flat damage adds to the base before pooled stat percentages and ammo multipliers. Overflow Shunt uses its exported outgoing-damage attribute (0.1% per energy). Module Damage and Vuln Breaker add to a separate module-hit bonus. The selected module-hit share blends ordinary and module penetrations. A 0% share leaves hull DPM unchanged by module-only bonuses. The module-hit column always shows the module case. Target-specific critical weakpoint multipliers, armor angles and penetration chances are outside these averages.</p>'+
 '<p>Assumptions are repeated penetrating hits, continuous ammo supply, average damage rolls and full magazines. An opening clip starts at the chosen Shell Charger stack count. Each successful penetration adds one stack for the following shot, up to the scenario’s stack ceiling (0–3). Sustained DPM uses that ceiling after the opening ramp. Other historical stack counts are held at the scenario snapshot. Hot Chamber uses the first two seconds after a full reload, with the exact two-second boundary treated as expired. Its timer does not restart on intra-clip gaps in this model. Delayed firing shifts the window. Finite-ammo depletion, travel time, ability animation time and a fluctuating combat state are excluded.</p>'+
 '<div class="formula">Cycle = full reload + (clip size − 1) × gap + post-reload delay<br>DPM = 60 × sustained clip damage / cycle<br>Module hit = hull hit × (1 + module bonus)<br>TTK starts at the first shot, with a full magazine.</div>'+
 '<p>Reload time factors share an additive percentage pool. Event refunds reduce the remaining full reload in the scenario. A refund is useful only while reload time remains. Phase Gear approximates discrete ticks by dividing remaining time by 1 + bonus progress per second × fast fraction. A zero-time cycle displays an undefined rate. In mixed module-share scenarios, TTK uses the weighted mean shot. Actual damage rolls and hit sequences can move breakpoints.</p>'+
 '<h3>Health and other effects</h3><p>Incoming damage per hit applies Adaptive Hardening and Reactive Modules in sequence, then subtracts Micro Plating. Effective HP = max health × incoming hit / mitigated hit. Healing and energy triggers appear as per-event amounts. A component with zero gun DPM can still change health, movement, repair time, ammo or energy. Build detail shows affected numerical stats. Unquantified secondary effects, such as Drift Sparker’s acceleration boost, stay in the component description. Ability tooltips and tank-specific effects describe distinct events; ability use frequency and ability damage are not added to gun DPM. The ability toggle models the relevant condition on the selected tank; Arbalest has a separate Siege-shot switch.</p>'+
 '<p>Percent gains are undefined against a zero baseline. A dash marks an undefined quantity. Utility factors use 1.0 as their unmodified reference. Tool edits are your own what-if assumptions. Source descriptions are editable separately from numeric rules.</p><details class="box"><summary>Credits and licenses</summary><pre>'+esc(el('notices').textContent)+'</pre></details></div>');
}
function download(filename,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function portable(){
 const doc=document.documentElement.cloneNode(true);doc.querySelector('#saved').textContent=JSON.stringify({key:uid(),state:packPlanner(state,original)}).replace(/</g,'\\u003c');
 for(const id of ['nav','content','mtitle','mbody','toast','planner'])doc.querySelector('#'+id).replaceChildren();
 doc.querySelector('#modal').removeAttribute('open');doc.querySelector('#toast').removeAttribute('style');
 download('Tyr-Loadout-Lab.html','<!doctype html>\n'+doc.outerHTML,'text/html');toast('Exported the analyzer with your edits and builds.');
}
function csv(){
 const categories=['forwardAcceleration','reverseAcceleration','AccelerationTime','MaxReverseSpeed','first','burst','alpha','clip','cycle','reload','gap','gapCount','dpm','dps','hull','module','shots','ttk','MaxHealth','ehp','incomingHit','MaxSpeed','CamoPercentage','InitialAbilityResource','AbilityCost','AbilityCooldown'];
 const head=['source_changelist','tech_effect_mask','tank','class','component','category','native_level','mode','component_test','eligible_in_ranking_pool','scenario_B_json','percent_time_in_B','shell','firing_slot','tech_allocation','tech_legal','components_before','components_after','scenario_json','component_effects','all_effect_values_json',...categories.flatMap(k=>['stock','mod_only','build_before','build_after','delta_no_tech','gain_pct_no_tech','delta_with_tech','gain_pct_with_tech'].map(v=>k+'_'+v))];
 const rows=[head],round=x=>Number.isFinite(x)?Number(x.toFixed(6)):'';
 for(const t of D.tanks)for(const c of D.components){
  const p=getPair(t,c),rs=tree(t),effectKeys=[...new Set([...c.rules.map(r=>r.stat),...Object.keys(p.both).filter(k=>!['opening','steady'].includes(k)&&Number.isFinite(p.both[k])&&Math.abs(p.both[k]-(p.tech[k]??0))>1e-7)])];
  const extra=Object.fromEntries(effectKeys.map(k=>[k,['base','only','tech','both'].map(n=>round(p[n][k]===undefined?0:p[n][k]))]));
  rows.push([D.cl,JSON.stringify(Object.fromEntries(Object.keys(techGroups).map(k=>[k,U.techMask?.[k]!==false]))),t.name,t.group,c.name,c.category,c.native.find(n=>n.vehicleId===t.id)?.level??'',U.mode,conditionLabel(c),inRankings(c),U.mode==='mix'?JSON.stringify(alternateScene()):'',U.mode==='mix'?(state.alternatePercent??25):'',p.ammo.name,p.slot+1,JSON.stringify(rs),!rankIssues(t,rs).length,JSON.stringify(p.change.before),JSON.stringify(p.change.after),JSON.stringify(p.s),c.description,JSON.stringify(extra),...categories.flatMap(k=>{const [x,y,z,w]=['base','only','tech','both'].map(n=>p[n][k]);return [x,y,z,w,diff(y,x),percent(y,x),diff(w,z),percent(w,z)].map(round);})]);
 }
 const cell=v=>{let s=String(v);if(typeof v==='string'&&/^[=+@\t\r-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 download('Tyr-Component-Matrix.csv','\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');toast('Exported '+(rows.length-1)+' tank–component comparisons.');
}
function validate(s){
 const fail=()=>{throw Error('This file contains invalid analyzer data. Your current settings were kept.');};
 const req=(b)=>{if(!b)fail();},finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e9,txt=x=>typeof x==='string'&&x.length<20000;
 const unique=xs=>xs.length===new Set(xs.map(x=>x.id)).size&&xs.every(x=>safeId(x.id));
 req(s&&s.version===3&&s.db&&s.scene&&s.ui&&s.ranks&&s.kits&&Array.isArray(s.savedBuilds));const d=s.db;
 for(const key of ['tanks','components','ammo'])req(Array.isArray(d[key])&&d[key].length>0&&d[key].length<=500&&unique(d[key]));
 const ts=new Map(d.tanks.map(t=>[t.id,t])),cs=new Map(d.components.map(t=>[t.id,t])),as=new Map(d.ammo.map(a=>[a.id,a]));
 const rules=(rr,node)=>req(Array.isArray(rr)&&rr.length<=100&&rr.every(r=>r&&safeKey(r.stat)&&ops.has(r.op)&&supportedDrivers.has(r.driver)&&(finite(r.value)||(node&&r.value===null))));
 for(const t of d.tanks){
  req(txt(t.name)&&txt(t.group)&&txt(t.ability)&&txt(t.about)&&safeId(t.image)&&Array.isArray(t.tree)&&t.tree.length<=200&&unique(t.tree)&&t.stats&&Object.entries(t.stats).every(([k,v])=>safeKey(k)&&finite(v)));
  for(const k of mainStats)req(finite(t.stats[k]));
  req(t.stats.ShellDamage>=0&&t.stats.MaxHealth>0&&t.stats.ReloadTime>0&&t.stats.IntraClipReloadTime>=0&&assertInt(t.stats.ClipSize,1,100));
  for(const n of t.tree){req(txt(n.name)&&txt(n.description)&&assertInt(n.tier,0,6)&&Number.isFinite(n.row)&&Array.isArray(n.ranks)&&n.ranks.length>0&&n.ranks.length<=100&&n.ranks.every(finite)&&Array.isArray(n.requires)&&n.requires.every(id=>id!==n.id&&t.tree.some(p=>p.id===id)));rules(n.rules,true);}
 }
 for(const c of d.components){req(txt(c.name)&&txt(c.description)&&txt(c.category)&&Array.isArray(c.native)&&c.native.every(n=>safeId(n.vehicleId)&&Number.isFinite(n.level)));rules(c.rules,false);}
 req(as.has('standard'));for(const a of d.ammo){req(txt(a.name)&&txt(a.description)&&typeof a.secondary==='boolean'&&a.mod&&['damage','velocity','penetration','reload','dispersion','detection'].every(k=>finite(a.mod[k])&&a.mod[k]>=0)&&Object.entries(a.mod).every(([k,v])=>safeKey(k)&&finite(v)&&v>=0));}
 const validateRanks=(t,rs)=>req(rs&&Object.entries(rs).every(([k,v])=>{const n=t.tree.find(n=>n.id===k);return n&&assertInt(v,0,n.ranks.length);}));
 const validateKit=k=>req(k&&Array.isArray(k.ids)&&k.ids.length===3&&k.ids.every(id=>id===''||cs.has(id))&&new Set(k.ids.filter(Boolean)).size===k.ids.filter(Boolean).length&&Array.isArray(k.ammo)&&k.ammo.length===3&&k.ammo[0]==='standard'&&k.ammo.every(id=>as.has(id))&&(k.ammo[1]==='standard'||as.get(k.ammo[1]).secondary)&&assertInt(k.slot,0,2));
 const validateScene=sc=>{if(sc?.externalBoost!==undefined)req(typeof sc.externalBoost==='boolean');if(sc?.chargeCap!==undefined)req(assertInt(sc.chargeCap,0,3));req(sc&&['still','moving','fast'].includes(sc.motion)&&['hidden','spotted'].includes(sc.visibility));for(const [k,v] of Object.entries(baselineScene)){if(typeof v==='number'){const [min,max,step]=limits[k];req(finite(sc[k])&&sc[k]>=min&&sc[k]<=max&&(step!==1||Number.isInteger(sc[k])));}else if(typeof v==='boolean')req(typeof sc[k]==='boolean');}};
 const validateOptions=o=>{
   if(o.alternateScene)validateScene(o.alternateScene);
   if(o.alternatePercent!==undefined)req(assertInt(o.alternatePercent,0,100));
 };
 validateOptions(s);
 if(s.ui.compareIds!==undefined){const ids=s.ui.compareIds;req(Array.isArray(ids)&&ids.length===4&&ids.every(id=>id===''||ts.has(id))&&new Set(ids.filter(Boolean)).size===ids.filter(Boolean).length);}
 if(s.ui.excludedComponents!==undefined)req(Array.isArray(s.ui.excludedComponents)&&s.ui.excludedComponents.every(id=>cs.has(id)));
 if(s.ui.componentPool!==undefined)req(['all','mixed','passive'].includes(s.ui.componentPool));
 if(s.ui.vehicleSetup!==undefined)req(['stock','tech','components','full'].includes(s.ui.vehicleSetup));
 if(s.ui.vehicleAmmo!==undefined)req(['standard','equipped'].includes(s.ui.vehicleAmmo));
 validateScene(s.scene);for(const [id,rs] of Object.entries(s.ranks)){req(ts.has(id));validateRanks(ts.get(id),rs);}
 for(const [id,k]of Object.entries(s.kits)){req(ts.has(id));validateKit(k);}
 for(const b of s.savedBuilds){req(safeId(b.id)&&txt(b.name)&&ts.has(b.tank));validateRanks(ts.get(b.tank),b.ranks);validateKit(b.kit);validateScene(b.scene);validateOptions(b);if(b.rankingMode!==undefined)req(['mix','scenario'].includes(b.rankingMode));}
 req(ts.has(s.ui.tank)&&cs.has(s.ui.mod)&&['tanks','mods','overview'].includes(s.ui.axis)&&['vehicles','compare','build','tree','data'].includes(s.ui.page)&&['trial','scenario','mix'].includes(s.ui.mode)&&txt(s.ui.metric)&&safeKey(s.ui.metric)&&txt(s.ui.term)&&txt(s.ui.category));
 return s;
}
const views={
 vehicles:['Compare tanks','Pick up to four tanks to compare side by side.'],
 compare:['Compare components','Pick a tank and a stat to see what one component changes.'],
 build:['Build a loadout','Equip up to three components and see how they work together.'],
 tree:['Tech tree','Assign points to tank upgrades. Rank 0 leaves an upgrade off.'],
 data:['Data & export','Download builds or edit the values this copy uses.']
};
function renderAdvanced(){
 const content=el('content'), nav=el('nav');
 const focused=document.activeElement;
 for(const panel of content.querySelectorAll('details[data-panel]')){
   if(panel.open)openPanels.add(panel.dataset.panel);
   else openPanels.delete(panel.dataset.panel);
 }
 if(!Object.hasOwn(views,U.page))U.page='data';
 const [title,hint]=views[U.page];
 el('view-title').textContent=title;
 el('view-hint').textContent=U.page==='compare'&&U.axis==='tanks'?'Pick a component to see how it performs on different tanks.':
   U.page==='compare'&&U.axis==='overview'?'Find the component that improves your chosen stat most for each tank.':hint;
 el('scenario-button').hidden=U.page==='tree'||U.page==='data';
 nav.innerHTML=Object.entries(views).map(([id,[label]])=>btn('page',label,id===U.page?'on':'','id="nav-'+id+'" data-id="'+id+'"'+(id===U.page?' aria-current="page"':''))).join('');
 const body=U.page==='vehicles'?vehiclePage():U.page==='compare'?tableView():U.page==='build'?buildPage():U.page==='tree'?treePage():dataPage();
 content.innerHTML=body+'<div class="buttons">'+btn('method','Sources & calculation notes','linklike')+'<small>Game data · CL '+original.cl+'</small></div>'+(storageError?'<p class="warning">Browser storage is unavailable. Download the offline lab to keep your edits.</p>':'');
 if(focused.id&&!focused.isConnected)el(focused.id)?.focus({preventScroll:true});
 save();
}
function close(){el('modal').close();modalKind='';}
function loadSavedBuild(item){
 U.tank=item.tank;U.techMask=clone(item.techMask||{});U.savedChoice=item.id;
 state.kits[item.tank]=clone(item.kit);setRanks(item.tank,clone(item.ranks));state.scene=clone(item.scene);
 U.mode=item.rankingMode||'scenario';
 if(item.alternateScene)state.alternateScene=clone(item.alternateScene);
 if(item.alternatePercent!=null)state.alternatePercent=item.alternatePercent;
}
function redraw(){searchResults=null;render();}
function inp(id){
 const n=el(id);
 if(!n||!n.checkValidity()||n.value.trim()===''){
   const panel=n?.closest('details');
   if(panel)panel.open=true;
   throw Error('Check the value for '+(n?.parentElement?.textContent||id)+'.');
 }
 return Number(n.value);
}
function setPage(p){U.page=p;searchResults=null;render();window.scrollTo(0,0);}
function processAction(b){
 const a=b.dataset.act;
 switch(a){
 case 'page':if(el('modal').open)close();return setPage(b.dataset.id);
 case 'help':return help();
 case 'toggleComponentTable':fullComponentTable=!fullComponentTable;return redraw();
 case 'forTank':U.tank=b.dataset.id;U.axis='mods';U.term='';return redraw();
 case 'axisTanks':case 'axisMods':case 'axisOverview':U.axis=a==='axisTanks'?'tanks':a==='axisMods'?'mods':'overview';U.term='';return redraw();
 case 'pair':return inspect(T(b.dataset.t),C(b.dataset.c));
 case 'usepair':case 'pairtree':case 'paircomponent':{
  const {t,c}=pairContext;U.tank=t;U.mod=c;close();
  if(a==='pairtree')return setPage('tree');
  if(a==='paircomponent')return componentEditor();
  const k=kit(T());if(!k.ids.includes(c)){const free=k.ids.indexOf('');if(free<0){setPage('build');toast('All slots are occupied. Choose a slot to replace.');return;}k.ids[free]=c;}
  return setPage('build');
 }
 case 'scene':return scenario();
 case 'sceneB':return scenario(true);
 case 'tuneVehicle':U.tank=b.dataset.id;return setPage('build');
 case 'choosePool':return poolDialog();
 case 'checkAllPool':case 'clearPool':for(const input of el('mbody').querySelectorAll('[data-eligible]'))input.checked=a==='checkAllPool';return;
 case 'applyPool':U.excludedComponents=Array.from(el('mbody').querySelectorAll('[data-eligible]:not(:checked)'),n=>n.dataset.eligible);close();return redraw();
 case 'applyscene':{
 const sc={...baselineScene};for(const [k,v]of Object.entries(sc)){const field=el('sc_'+k);if(field)sc[k]=typeof v==='boolean'?field.checked:typeof v==='number'?inp('sc_'+k):field.value;}
 sc.chargeCap=inp('sc_chargeCap');sc.externalBoost=el('sc_externalBoost').checked;if(editingAlternate)state.alternateScene=sc;else state.scene=sc;close();redraw();return toast(U.page==='compare'&&U.mode==='trial'?'Scenario saved. Trigger tests still apply their listed overrides.':'Scenario applied.');
 }
 case 'close':return close();
 case 'editTree':return setPage('tree');
 case 'clearRanks':setRanks(T().id,{});return redraw();
 case 'example':setRanks(T().id,exampleRanks(T()));return redraw();
 case 'editnodes':U.editTab='nodes';openPanels.add('data-editor');return setPage('data');
 case 'csv':return csv();
 case 'portable':return portable();
 case 'json':download('Tyr-Loadout-Data.json',JSON.stringify({...packPlanner(state,original),reference:{source:'https://github.com/StokeGames/GameData',changelist:D.cl,notices:el('notices').textContent}},null,2),'application/json');return toast('Exported data, scenario and saved builds.');
 case 'import':el('importfile').value='';return el('importfile').click();
 case 'method':return method();
 case 'optimize':{el('optout').textContent='Calculating combinations…';requestAnimationFrame(()=>setTimeout(()=>{try{optimize();}catch(e){toast(e.message);}},15));return;}
 case 'equipTrio':kit(T()).ids=b.dataset.ids.split(',');return redraw();
 case 'savebuild':{
 const name=el('buildName').value.trim()||T().name+' build';const item={id:uid(),name,tank:U.tank,techMask:clone(U.techMask||{}),rankingMode:U.mode==='mix'?'mix':'scenario',alternateScene:clone(alternateScene()),alternatePercent:state.alternatePercent??25,kit:clone(kit(T())),ranks:clone(tree(T())),scene:clone(state.scene)};
 state.savedBuilds.push(item);U.savedChoice=item.id;redraw();return toast('Saved '+name+'.');
 }
 case 'loadbuild':{const item=state.savedBuilds.find(x=>x.id===el('savedChoice').value);if(!item)return;if(!T(item.tank))return toast('This saved build uses a retired tank.');
 loadSavedBuild(item);return redraw();}
 case 'editTab':U.editTab=b.dataset.id;return redraw();
 case 'cloneTank':{
 const t=clone(T());t.id='custom-'+uid();t.name+=' (custom)';D.tanks.push(t);state.ranks[t.id]={};U.tank=t.id;redraw();el('tankName').focus();el('tankName').select();return toast('Created an independent tank with its own base stats and tree.');
 }
 case 'cloneComponent':{const c=clone(C());c.id='custom-'+uid();c.name+=' (custom)';c.native=[];D.components.push(c);U.mod=c.id;redraw();return componentEditor();}
 case 'applytank':{
 const t=T(),vals={...t.stats},name=el('tankName').value.trim();if(!name)throw Error('Enter a tank name.');
 for(const n of document.querySelectorAll('[data-stat]')){if(!n.value||!n.checkValidity()||!Number.isFinite(n.valueAsNumber))throw Error('Check '+statName(n.dataset.stat));vals[n.dataset.stat]=n.valueAsNumber;}
 if(vals.AccelerationTime!==undefined&&vals.AccelerationTime<=0)throw Error('Acceleration time must be greater than zero.');
 if(vals.ShellDamage<0||vals.ReloadTime<=0||vals.IntraClipReloadTime<0||!assertInt(vals.ClipSize,1,100)||vals.MaxHealth<=0)throw Error('Enter positive health and reload, 1–100 shots, and nonnegative damage and shot gap.');
 t.stats=vals;t.name=name;t.group=el('tankClass').value;redraw();return toast('Saved tank stats.');
 }
 case 'editcomp':return componentEditor();
 case 'applycomponent':{const c=C(),name=el('ceName').value.trim(),cat=el('ceCategory').value.trim();if(!name||!cat)throw Error('Enter a component name and category.');const rules=readRules(false);
 Object.assign(c,{name,category:cat,description:el('ceDesc').value,rules});close();redraw();return toast('Saved component effects.');}
 case 'node':return nodeEditor(b.dataset.id);case 'newnode':return nodeEditor(null);
 case 'newrule':el('rulesbody').insertAdjacentHTML('beforeend',ruleRow({stat:'ShellDamage',op:'add',value:modalKind==='node'?null:1,driver:'always'},modalKind==='node'));return;
 case 'removerule':return b.closest('tr').remove();
 case 'applynode':{
 const t=T(),id=el('nodeForm').dataset.id,name=el('neName').value.trim(),items=el('neRanks').value.split(','),ranks=items.map(s=>Number(s.trim())),tier=inp('neTier'),requires=[...el('neRequires').selectedOptions].map(o=>o.value);
 if(!name||items.some(x=>!x.trim())||ranks.length>100||ranks.some(x=>!Number.isFinite(x)))throw Error('Enter a name and valid comma-separated rank values.');
 const rules=readRules(true),prev=t.tree.find(x=>x.id===id),n={id,name,ranks,tier,requires,description:el('neDesc').value,row:prev?.row??t.tree.length,rules};
 const proposed=t.tree.map(p=>p.id===id?n:p);if(!prev)proposed.push(n);
 function cyclic(key,path){if(path.has(key))return true;const next=proposed.find(p=>p.id===key);return next?.requires.some(dep=>cyclic(dep,new Set([...path,key])));}
 if(cyclic(id,new Set()))throw Error('Prerequisites cannot form a cycle.');
 t.tree=proposed;const rs=tree(t);if(rs[id]>ranks.length)setRanks(t.id,{...rs,[id]:ranks.length});for(const s of state.savedBuilds)if(s.tank===t.id&&s.ranks[id]>ranks.length)s.ranks[id]=ranks.length;
 if(state.resetUndo?.[t.id])state.resetUndo[t.id]=repairAllocation(t,state.resetUndo[t.id]);
 close();redraw();return toast('Saved tech node.');
 }
 case 'applyammo':{const am=A(U.editAmmo||'standard'),m={...am.mod};for(const k of Object.keys(m))m[k]=inp('am_'+k);am.mod=m;redraw();return toast('Saved shell multipliers.');}
 }
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b){try{processAction(b);}catch(err){toast(err.message);if(el('modal').open){let notice=el('inputerror');if(!notice){notice=document.createElement('p');notice.id='inputerror';notice.className='warning';el('mbody').append(notice);}notice.textContent=err.message;notice.scrollIntoView({block:'nearest'});}}}});
document.addEventListener('change',async e=>{
 const n=e.target,id=n.id;try{
 if(id==='importfile'){
   if(!n.files[0])return;if(n.files[0].size>25000000)throw Error('Choose an analyzer JSON smaller than 25 MB.');
   const incoming=validateBackup(JSON.parse(await n.files[0].text()));
   if(!confirm('Replace this copy’s edits, scenario and saved builds with the imported data?'))return;
   state=hydratePlanner(incoming,original,read('legacy'));delete state.reference;upgradeRankingDefaults(state);U=state.ui;D=state.db;redraw();return toast('Imported all analyzer data.');
 }
 if(n.dataset.mask){(U.techMask??={})[n.dataset.mask]=n.checked;return redraw();}
 if(n.dataset.rank){
  const t=T(),node=t.tree.find(x=>x.id===n.dataset.rank),r=n.valueAsNumber;if(!assertInt(r,0,node.ranks.length))throw Error('Rank must be an integer from 0 to '+node.ranks.length+'.');
  const rs={...tree(t),[node.id]:r},issues=rankIssues(t,rs);if(U.treeMode==='legal'&&issues.length)throw Error(issues[0]+'.');
  setRanks(t.id,rs);return redraw();
 }
 if(id==='focusSelect'){if(U.axis==='tanks')U.mod=n.value;else U.tank=n.value;}
 else if(id==='focusComp')U.mod=n.value;else if(id==='tank')U.tank=n.value;
 else if(id==='compareMode')U.mode=n.value;
 else if(id==='weightB')state.alternatePercent=inp('weightB');
 else if(/^vehicle[0-3]$/.test(id)){const ids=[...comparisonIds()];ids[Number(id.slice(-1))]=n.value;U.compareIds=ids;}
 else if(['componentPool','vehicleSetup','vehicleAmmo'].includes(id))U[id]=n.value;
 else if(['metric','sort','category','techFilter','treeMode','editAmmo','optMetric','savedChoice'].includes(id))U[id]=n.value;
 else if(/^slot[012]$/.test(id))kit(T()).ids[Number(id.slice(-1))]=n.value;
 else if(/^ammo[012]$/.test(id))kit(T()).ammo[Number(id.slice(-1))]=n.value;
 else if(id==='preview')kit(T()).slot=Number(n.value);
 else return;
 redraw();
 }catch(err){toast(err.message);if(n.dataset.rank)redraw();}
});
document.addEventListener('input',e=>{if(e.target.id==='term'){const pos=e.target.selectionStart;U.term=e.target.value;render();el('term').focus();el('term').setSelectionRange(pos,pos);}});
el('modal').addEventListener('click',e=>{if(e.target===el('modal')){const b=el('modal').getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();}});
