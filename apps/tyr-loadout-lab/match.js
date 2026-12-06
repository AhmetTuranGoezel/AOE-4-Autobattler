// Calculate the same recorded match for each loadout. Inputs are totals per match.
const matchChannels=[
  ['dealt','Damage dealt','DamageDealtModifier'],
  ['blocked','Damage blocked','DamageBlockedModifier'],
  ['taken','Damage taken','DamageTakenModifier'],
  ['spotAssist','Spotting assist score','SpottingAssistModifier'],
  ['trackAssist','Tracking assist score','TrackModuleDamagedAssistModifier']
];
const matchEvents=[
  ['repairs','Completed module repairs','EnergyPerRepair'],
  ['spots','Enemies spotted','SpottingModifier'],
  ['moduleHits','Enemy modules damaged','EnergyPerModuleHit'],
  ['missiles','Missile hits','EnergyPerMissileHit'],
  ['walls','Ability walls destroyed','EnergyPerWall'],
  ['bushExits','Stealth exits inside a bush','EnergyPerBushExit'],
  ['landings','Landings','EnergyPerLanding'],
  ['pings','Snitch pings followed by ally damage','EnergyPerAssistedPing'],
  ['shellBreaks','Armored Shell breaks','EnergyPerShellBreak'],
  ['ramDamage','Ram ability damage within damage dealt','RamEnergyFraction']
];
const matchHeals=[
  ['bounces','Shots bounced','HealPerBounce'],
  ['hits','Damaging hits received','HealPerHit'],
  ['moduleDamage','Own modules damaged','HealPerDamagedModule'],
  ['primedRams','Rams after being hit or bouncing a shot','HealPerPrimedRam'],
  ['landings','Landings','HealOnLanding'],
  ['pickups','Healing pickups','HealPerPickup']
];
const matchEventStats=new Set([...matchEvents,...matchHeals].map(([, ,stat])=>stat));
matchEventStats.add('InstantTrackEngineRepair');
function eventComponent(c){
  return c.rules.some(r=>r.driver==='uses'||matchEventStats.has(r.stat));
}
function matchNumber(profile,key,fallback=0){
  const value=profile[key];
  return Number.isFinite(value)&&value>=0?value:fallback;
}
function matchProjection(t,parts,ranks,scene,ammo,slot,profile,rates){
  const amount=key=>matchNumber(profile,key);
  const share=key=>Math.min(1,amount(key)/100);
  const starts=matchNumber(profile,'starts',1),lives=Math.max(1,starts);
  const stacks={uses:amount('uses')/lives,pastBounces:amount('bounces')/lives,pastHits:amount('hits')/lives,damagedModules:amount('moduleDamage')/lives};
  const calc=conditions=>calculate(t,parts,ranks,{...scene,...stacks,...conditions},ammo,slot);
  const base=calc({cascade:false,ability:false,energy:0});
  const active=calc({cascade:true,ability:true,energy:Math.max(51,scene.energy||0)});
  const cost=base.AbilityCost,uses=amount('uses');
  const start=Math.min(base.InitialAbilityResource,base.MaxAbilityResource)*starts;
  const channels=Object.fromEntries(matchChannels.map(([key,,modifier])=>
    [key,amount(key)*rates[key]*(base[modifier]??1)]));
  channels.bounceAssist=amount('bounceAssistEnergy')*(base.DamageBlockedAssistModifier??1);
  channels.other=amount('otherEnergy');
  let events=amount('gainEvents')*(base.EnergyPerGain||0)+amount('highPens')*(active.EnergyPerPen||0)+
    Math.min(uses,amount('empoweredPens'))*(base.EnergyPerEmpoweredPen||0);
  for(const [key,,stat] of matchEvents){
    const count=key==='ramDamage'?Math.min(amount(key),amount('dealt')):amount(key);
    events+=count*(base[stat]||0);
  }
  const cascade=(base.EnergyGainFactor??1)+share('cascadeShare')*((active.EnergyGainFactor??1)-(base.EnergyGainFactor??1));
  const ability=1+(base.EnergyGainBonus||0)+share('abilityShare')*((active.EnergyGainBonus||0)-(base.EnergyGainBonus||0));
  const earned=(Object.values(channels).reduce((a,b)=>a+b,0)+events)*cascade*ability;
  const available=start+earned,capacity=base.MaxAbilityResource;
  const equivalents=cost>0?(cost<=capacity?available/cost:0):null;
  const seconds=amount('minutes')*60,cooldown=base.AbilityCooldown;
  let ceiling=equivalents===null?null:Math.floor(equivalents+1e-8);
  if(seconds>0&&cooldown>0){
    const opportunities=Math.ceil(seconds/cooldown);
    ceiling=ceiling===null?opportunities:Math.min(ceiling,opportunities);
  }
  const healing=uses*(base.HealPerCast||0)+matchHeals.reduce((sum,[key,,stat])=>sum+amount(key)*(base[stat]||0),0);
  const repairCasts=base.InstantTrackEngineRepair?Math.min(uses,amount('repairCasts')):0;
  return {start,earned,available,cost,spent:uses*cost,capacity,cooldown,equivalents,ceiling,healing,channels,events,
    endHealth:base.MaxHealth,endShot:base.first,repairCasts};
}

function matchPanel(t){
  const key='match-'+t.id;
  return '<details class="match-panel" data-match-panel data-fold="'+esc(key)+'"'+(keepOpen.has(key)?' open':'')+'><summary><strong>Match estimate</strong><small>Energy, ability uses &amp; healing</small></summary>'+
    '<div data-match-content>'+(keepOpen.has(key)?matchForm(t):'')+'</div></details>';
}
function matchForm(t){
  const profile=state.matchProfiles?.[t.id]||{},gear=kit(t);
  function field(key,label,max=1e8){
    const initial=Number.isFinite(profile[key])?profile[key]:key==='starts'?1:'';
    return '<label>'+esc(label)+'<input type="number" step="any" min="0" max="'+max+'" placeholder="'+(key==='starts'?1:0)+'" value="'+initial+'" data-match="'+esc(key)+'" data-focus="match-'+esc(key)+'"></label>';
  }
  const stats=new Set([...t.tree.filter(n=>tree(t)[n.id]).flatMap(n=>n.rules),...D.components.filter(c=>gear.ids.includes(c.id)||eventComponent(c)).flatMap(c=>c.rules)].map(r=>r.stat));
  const eventFields=new Map([...matchEvents,...matchHeals].filter(([,,k])=>stats.has(k)).map(([key,label])=>[key,label]));
  const grid=html=>'<div class="match-inputs">'+html+'</div>';
  const common=matchChannels.map(([key,label])=>field(key,label)).join('')+field('uses','Ability uses');
  const triggers=field('gainEvents','Energy-gain events')+field('highPens','Penetrations above 50 energy')+
    field('empoweredPens','Empowered penetrations after a cast')+field('cascadeShare','Energy earned during Cascade Gate (%)',100)+
    (stats.has('EnergyGainBonus')?field('abilityShare','Energy earned during the ability buff (%)',100):'');
  const extras=field('minutes','Time active (minutes)')+field('starts','Fresh starting energy bars')+
    field('bounceAssistEnergy','Base energy from bounce assists')+field('otherEnergy','Other base energy (pickups, special shells)')+
    [...eventFields].map(([key,label])=>field(key,label)).join('')+(stats.has('InstantTrackEngineRepair')?field('repairCasts','Casts with a damaged track or engine'):'');
  const replacement=gear.ids.every(Boolean)?'<label class="match-slot">For unequipped components, replace <select data-match-slot aria-label="Match estimate replacement slot">'+
    gear.ids.map((id,i)=>option(i,'Slot '+(i+1)+' · '+C(id).name,profile.replaceSlot??0)).join('')+'</select></label>':'';
  return '<p>Enter your averages for one match on '+esc(t.name)+'. These totals are shared by its builds.</p>'+grid(common)+
    fold('match-triggers-'+t.id,'Ability triggers',grid(triggers)+'<p>Count each individual energy gain for Core Booster. Core Amp can trigger once per ability use. Cascade Gate uses the share of gains inside its active windows.</p>')+
    fold('match-events-'+t.id,'Other energy, time &amp; tank events',grid(extras)+'<p>Enter bounce-assist energy before bonuses. Damage blocked above is the potential damage of shots you bounced.</p>')+
    replacement+'<div data-match-output>'+matchReport(t,profile)+'</div>';
}
function matchReport(t,profile){
  const gear=kit(t),ids=gear.ids.filter(Boolean),cache=new Map();
  function project(parts){
    const key=JSON.stringify(parts);
    if(!cache.has(key))cache.set(key,matchProjection(t,parts.map(C),tree(t),state.scene,A(gear.ammo[gear.slot]),gear.slot,profile,D.energyRates));
    return cache.get(key);
  }
  const built=project(ids),bare=project([]);
  const value=n=>Number.isFinite(n)?fmt(n):'—';
  function change(n){return Math.abs(n)>1e-7?signed(n):'0';}
  const metric=(label,k)=>'<div><dt>'+label+'</dt><dd>'+value(built[k])+'</dd>'+
    (ids.length&&built[k]!==null&&bare[k]!==null?'<small>'+change(built[k]-bare[k])+' from equipment</small>':'')+'</div>';
  const choices=D.components.filter(c=>c.category==='Ability'||ids.includes(c.id)||eventComponent(c));
  const full=ids.length===gear.ids.length,slot=Number.isInteger(profile.replaceSlot)&&profile.replaceSlot>=0&&profile.replaceSlot<ids.length?profile.replaceSlot:0;
  function row(c){
    const equipped=ids.includes(c.id);
    const before=equipped?project(ids.filter(id=>id!==c.id)):built;
    const after=equipped?built:project(full?ids.map((id,i)=>i===slot?c.id:id):[...ids,c.id]);
    const differences=[];
    function add(label,n,good=1){
      if(!Number.isFinite(n)||Math.abs(n)<1e-7)return;
      differences.push('<span class="'+(n*good>0?'positive':'negative')+'">'+change(n)+'</span> '+label);
    }
    add('starting energy',after.start-before.start);add('energy earned',after.earned-before.earned);
    add('energy saved over '+fmt(matchNumber(profile,'uses'))+' uses',before.spent-after.spent);
    if(!matchNumber(profile,'uses'))add('energy cost per use',after.cost-before.cost,-1);
    if(after.equivalents!==null&&before.equivalents!==null)add('cast equivalents',after.equivalents-before.equivalents);
    add('HP of potential healing',after.healing-before.healing);
    add('maximum energy',after.capacity-before.capacity);add('s cooldown per use',after.cooldown-before.cooldown,-1);
    add('HP at life end',after.endHealth-before.endHealth);add('opening-shot damage at life end',after.endShot-before.endShot);
    add('casts repairing tracks or engine',after.repairCasts-before.repairCasts);
    const prompts={EnergyPerGain:['gainEvents','Set energy-gain events'],EnergyPerEmpoweredPen:matchNumber(profile,'uses')?['empoweredPens','Set empowered penetrations']:['uses','Set ability uses'],
      EnergyPerPen:['highPens','Set penetrations above 50 energy'],EnergyGainFactor:matchNumber(profile,'cascadeShare')?['dealt','Set damage and energy gains']:['cascadeShare','Set the share earned during Cascade Gate']};
    const prompt=c.rules.map(r=>prompts[r.stat]).find(Boolean);
    const empty=prompt?control('matchTrigger',prompt[1],'class="match-trigger" data-field="'+prompt[0]+'"'):'<small>No modeled match change at these totals</small>';
    return '<tr data-match-component="'+esc(c.id)+'"><th scope="row">'+esc(c.name)+(equipped?' <small>Equipped</small>':'')+'</th><td>'+
      (differences.length?differences.join(' · '):empty)+'</td></tr>';
  }
  const table=list=>'<table class="match-table"><thead><tr><th>Component</th><th>Change over this match</th></tr></thead><tbody>'+list.map(row).join('')+'</tbody></table>';
  const primary=choices.filter(c=>c.category==='Ability'||ids.includes(c.id)),other=choices.filter(c=>!primary.includes(c));
  const rates=matchChannels.map(([key,label])=>esc(label)+' '+fmt(D.energyRates[key]*100)+'% → '+fmt(built.channels[key])+' energy').join(' · ');
  const budget=fmt(built.start)+' starting + '+fmt(built.earned)+' earned. '+fmt(matchNumber(profile,'uses'))+' reported uses cost '+fmt(built.spent)+' energy.';
  return '<h3>Equipped build · '+esc(t.ability)+'</h3><dl class="match-totals">'+metric('Energy available','available')+metric('Cast equivalents','equivalents')+metric('Potential healing (HP)','healing')+'</dl>'+
    '<p>'+budget+(built.ceiling!==null?' Up to '+fmt(built.ceiling)+' whole casts'+(matchNumber(profile,'minutes')?' in '+fmt(profile.minutes)+' active minutes':' on this budget')+'.':'')+'</p>'+
    (built.spent>built.available+1e-6?'<p class="lock-reason">The reported uses need '+fmt(built.spent-built.available)+' more energy than these inputs supply.</p>':'')+
    '<p class="match-baseline">Equipped rows show the contribution of that item in your kit. Other rows preview '+(full?'replacing '+esc(C(ids[slot]).name):'adding one item')+' with your current tech.</p>'+
    table(primary)+(other.length?fold('match-other-'+t.id,'Other event-driven components',table(other)):'')+
    fold('match-method-'+t.id,'How the estimate works','<p>'+rates+'.</p><p>Cast equivalents divide available energy by the ability cost. The ceiling assumes timely spending, with energy overflow and downtime excluded. Potential healing counts the modeled component and event heals at missing HP. Life-end stats use the average number of triggers per fresh starting bar. Damage and event totals stay fixed across builds.'+
    (matchNumber(profile,'abilityShare')&&matchNumber(profile,'cascadeShare')?' Overlap between the two energy buffs is estimated from independent shares.':'')+
    '</p><p><a href="https://github.com/StokeGames/GameData/blob/'+esc(publication.revision)+'/generated/runtime.json">Stoke Games data · CL '+original.cl+'</a></p>');
}
function refreshMatchReport(t){
  const output=el('planner').querySelector('[data-match-output]');
  if(!output)return;
  for(const detail of output.querySelectorAll('[data-fold]')){
    if(detail.open)keepOpen.add(detail.dataset.fold);else keepOpen.delete(detail.dataset.fold);
  }
  output.innerHTML=matchReport(t,state.matchProfiles?.[t.id]||{});
}
function changeMatchInput(input){
  if(!input.checkValidity() || (input.value!==''&&!Number.isFinite(input.valueAsNumber)))return;
  const t=T(),profile=((state.matchProfiles??={})[t.id]??={}),key=input.dataset.match;
  if(input.value==='')delete profile[key];else profile[key]=input.valueAsNumber;
  refreshMatchReport(t);save();
}
