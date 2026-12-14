let componentOrder=null,componentModel=null,editingComponent='',replacement=null;
const componentGroups=['All','Damage','Durability','Mobility','Utility'];

function equipment(t) {
  const ids=kit(t).ids.filter(Boolean);
  return '<div class="equipment"><strong tabindex="-1" data-focus="equipment">Equipped <span>'+ids.length+' / 3</span></strong>'+ids.map(id=>control('equip',esc(C(id).name)+' ×',
    'class="equipped-chip" data-id="'+esc(id)+'" data-focus="chip-'+esc(id)+'" aria-label="Remove '+esc(C(id).name)+' from loadout"')).join('')+'</div>';
}
function compareComponents(t) {
  const hasTech=totalRanks(tree(t))>0,columns=hasTech?['off','on']:['off'];
  const base={off:buildResult(t,{},[])};
  if(hasTech)base.on=buildResult(t,tree(t),[]);
  const choices=D.components.map(source=>{
    const choice={source};
    for(const column of columns){
      const result=buildResult(t,column==='on'?tree(t):{},[source.id]);
      choice[column]={result,fields:ruleFields(t,source.rules,base[column],result)};
    }
    return choice;
  });
  const group=componentGroups.includes(U.effectGroup)?U.effectGroup:'All';
  const sortStats=new Set(['dpm','MaxHealth','MaxSpeed','reload']);
  const indexes={};
  for(const column of columns){
    indexes[column]=indexAlternatives(choices,c=>c[column].fields);
    for(const c of choices)for(const f of c[column].fields)if(f.a!==null&&direction(f.k))sortStats.add(f.k);
  }
  const sortKey=direction(U.sortStat)?U.sortStat:'dpm';
  sortStats.add(sortKey);
  const column=hasTech&&U.gainColumn!=='off'?'on':'off';
  const byID=new Map(choices.map(c=>[c.source.id,c]));
  const visible=choices.filter(c=>group==='All'||c.source.rules.some(r=>groupOf(r.stat)===group)||
    columns.some(col=>c[col].fields.some(f=>groupOf(f.k)===group)));
  function score(choice){
    const field=choice[column].fields.find(f=>f.k===sortKey);
    if(!field)return 0;
    const delta=U.relative?percent(field.b,field.a):diff(field.b,field.a);
    return delta===null?null:direction(sortKey)*delta;
  }
  const scores=new Map(visible.map(c=>[c,score(c)]));
  const sorted=visible.sort((a,b)=>{
    const x=scores.get(a),y=scores.get(b);
    if((x===null)!==(y===null))return x===null?1:-1;
    return (U.ascending?x-y:y-x)||a.source.name.localeCompare(b.source.name);
  }).map(c=>c.source.id);
  const key=JSON.stringify([t.id,group,column,hasTech,sortKey,!!U.relative,!!U.ascending]);
  if(componentOrder?.key!==key)componentOrder={key,ids:sorted};
  const stale=sorted.length!==componentOrder.ids.length||sorted.some((id,i)=>componentOrder.ids[i]!==id);
  return {t,base,columns,group,sortStats:[...sortStats],sortKey,column,indexes,byID,sorted,stale};
}

const componentRawStats={
  ChargerStep:['dpm','first'],
  HotFactor:['dpm','first'],
  OutgoingBonus:['dpm','first'],
  ReloadRefund:['reload'],
  ReloadProgress:['reload'],
  HealCostFraction:['HealPerCast'],
  FlatDR:['incomingHit'],
  ReactiveDR:['incomingHit'],
  AdaptiveDR:['incomingHit']
};
function componentEffectRows(choice,model) {
  const available=new Map();
  for(const column of model.columns){
    for(const field of choice[column].fields){
      if(!available.has(field.k))available.set(field.k,{});
      available.get(field.k)[column]=field;
    }
  }
  return [...available.entries()].filter(([key])=>{
    if(model.group!=='All'&&groupOf(key)!==model.group)return false;
    if(U.componentExact||key===model.sortKey)return true;
    if(key==='ehp'&&available.has('MaxHealth')&&!available.has('incomingHit'))return false;
    if(key==='module'&&!available.has('ModuleBonus')&&available.has('first'))return false;
    return !componentRawStats[key]?.some(other=>other!==key&&available.has(other));
  }).sort(([a],[b])=>Number(b===model.sortKey)-Number(a===model.sortKey));
}
function componentOutcomeLine(t,before,after) {
  const {slot,ammo}=kit(t),shell=A(ammo[slot]),scene=state.scene;
  const a=combatValues(before,shell,slot,scene),b=combatValues(after,shell,slot,scene);
  const target=[];
  if(a.shotsText!==b.shotsText&&a.supply===b.supply&&Number.isFinite(a.supply)&&a.needed!==null&&b.needed!==null&&Math.max(a.needed,b.needed)>a.supply){
    target.push(a.needed+' → '+b.needed+' shots needed',a.supply+' available');
  }else if(a.shotsText!==b.shotsText)target.push(a.shotsText+' → '+b.shotsText+(a.shots!==null&&b.shots!==null?' shots':''));
  if(a.timeText!==b.timeText&&a.ttk!==null&&b.ttk!==null)target.push(a.timeText+' → '+b.timeText);
  const lines=target.length?[fmt(scene.hp)+' HP target · '+target.join(' · ')]:[];
  if(a.hitsText!==b.hitsText)lines.push(fmt(scene.incoming)+' damage per hit · '+a.hitsText+' → '+b.hitsText+(b.hits!==null?' hits to destroy':''));
  return lines.map(line=>'<p class="component-outcome">'+esc(line)+'</p>').join('');
}
function componentAnalysis(choice,model) {
  const fields=componentEffectRows(choice,model),column=model.columns.at(-1),exact=!!U.componentExact;
  const header=model.columns.length===1?['Gain']:['No tech','With tech'];
  const options=model.indexes[column];
  const primary=fields.find(([,values])=>values[column]&&alternativesFor(choice.source,values[column],options))?.[0];
  const values=(key,field)=>{
    if(!field)return '—';
    if(field.a===null)return '<small>Baseline unknown</small>';
    return '<strong>'+gain(key,field.a,field.b,exact||U.relative)+'</strong>'+
      (exact?'<small>'+numberText(key,field.a)+' → '+numberText(key,field.b)+'</small>':'');
  };
  const label=key=>{
    const text=esc(labelOf(key));
    if(key!=='MaxSpeed')return text;
    const context=column==='on'?'With tech':'No tech';
    const ram=ramSummary(model.t,model.base[column],choice[column].result,context);
    return ram?statTip(text,'Before → after adding '+choice.source.name+'.',ram):text;
  };
  const rows=fields.map(([key,byColumn])=>'<tr data-component-stat="'+esc(key)+'"><th scope="row">'+label(key)+
    (exact||key===primary?alternativeNote(choice.source,byColumn[column],options,'Only component that improves this stat'):'')+'</th>'+
    model.columns.map(col=>'<td data-gains="'+col+'">'+values(key,byColumn[col])+'</td>').join('')+'</tr>').join('');
  const table=rows?'<table class="component-stats" aria-label="'+esc(choice.source.name)+' effects"><thead><tr><th scope="col">Stat</th>'+
    header.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>':
    '<p class="no-effect">No '+(model.group==='All'?'stat':model.group.toLowerCase())+' change under these conditions</p>';
  const outcomes=componentOutcomeLine(model.t,model.base[column],choice[column].result);
  if(!exact)return table+outcomes;
  const t=model.t,ids=kit(t).ids.filter(Boolean),equipped=ids.includes(choice.source.id);
  if(!ids.length||!equipped&&ids.length===3)return table+outcomes;
  const others=ids.filter(id=>id!==choice.source.id);
  const before=buildResult(t,tree(t),others),after=buildResult(t,tree(t),equipped?ids:[...ids,choice.source.id]);
  const solo=new Map(choice[column].fields.map(field=>[field.k,diff(field.b,field.a)]));
  const combined=ruleFields(t,choice.source.rules,before,after).filter(field=>fields.some(([key])=>key===field.k)&&
    Math.abs((diff(field.b,field.a)||0)-(solo.get(field.k)||0))>1e-6);
  return table+outcomes+(combined.length?'<p class="component-outcome"><b>In your kit</b> '+effectLines(combined)+'</p>':'');
}
function orderButton(model,id='') {
  return control('reorder','Update order','class="update-order" data-order-for="'+esc(id)+'" data-focus="order-'+esc(id)+'"'+(model.stale&&(!id||editingComponent===id)?'':' hidden'));
}
function componentCard(choice,model) {
  const {id,name,rules}=choice.source,gear=kit(model.t);
  const equipped=gear.ids.includes(id),full=!gear.ids.includes('');
  const action=equipped?'Remove':full?'Replace…':'Equip';
  const equip=control('equip',action,'class="equip-button" data-id="'+esc(id)+'" data-focus="equip-'+esc(id)+'" aria-label="'+
    (equipped?'Remove '+esc(name):full?'Replace a component with '+esc(name):'Equip '+esc(name))+'"');
  const description=componentDescription(choice.source);
  const search=[name,description,...rules.map(rule=>labelOf(rule.stat))].join(' ').toLowerCase();
  return '<article class="component-card'+(equipped?' equipped':'')+'" data-component="'+esc(id)+'" data-component-search="'+esc(search)+'">'+
    '<div class="component-info"><div class="part">'+pic(id+'-c')+'<h3>'+esc(name)+'</h3>'+equip+'</div>'+
    '<p class="part-description">'+esc(description)+'</p>'+conditionInputs(rules,'part-'+id)+orderButton(model,id)+'</div>'+
    '<div class="component-analysis" data-analysis>'+componentAnalysis(choice,model)+'</div></article>';
}
function filterComponents() {
  const list=el('component-list'),query=(U.componentSearch||'').trim().toLowerCase().split(/\s+/);
  let count=0;
  for(const card of list.children){
    card.hidden=!query.every(word=>card.dataset.componentSearch.includes(word));
    if(!card.hidden)count++;
  }
  el('component-empty').hidden=!!count;
}
function componentsView(t) {
  const model=componentModel=compareComponents(t);
  const basis=model.columns.length===2?'<label>Sort using '+pick('sortColumn',[['on','With tech'],['off','No tech']],model.column,'Sort using')+'</label>':'';
  const shell=A(kit(t).ammo[kit(t).slot]);
  return '<div class="view-head"><h2>Components</h2>'+btn('scene','Battle conditions')+'</div>'+equipment(t)+matchPanel(t)+
    '<div class="component-controls"><div class="component-searchbar"><label class="sr-only" for="component-search">Find a component</label>'+
    '<input type="search" id="component-search" placeholder="Search components" value="'+esc(U.componentSearch||'')+'">'+
    control('componentSettings','Sort &amp; display','aria-controls="component-settings" aria-expanded="'+!!U.componentSettings+'" data-focus="component-settings"')+'</div>'+
    '<div class="order" id="component-settings"'+(U.componentSettings?'':' hidden')+'><label>Rank by '+pick('sortStat',model.sortStats.map(k=>[k,labelOf(k)]),model.sortKey,'Rank by stat')+'</label>'+basis+
    control('sort',U.ascending?'Lowest first ↑':'Highest first ↓','data-focus="sort-direction"')+
    control('relative','% gain','aria-label="Sort by percentage" aria-pressed="'+!!U.relative+'" data-focus="sort-mode"')+
    control('componentExact','Exact values','aria-pressed="'+!!U.componentExact+'" data-focus="component-exact"')+'</div>'+
    '<div class="segments" aria-label="Filter by effect">'+componentGroups.map(g=>control('group',g,'data-id="'+g+'" data-focus="group-'+g+'" aria-pressed="'+(g===model.group)+'"')).join('')+'</div>'+
    '<div class="component-caption"><p class="view-note">Single-component gains · '+esc(shell.name)+' shell'+(limited(t)?' · Theoretical DPM':'')+'</p>'+orderButton(model)+'</div></div>'+
    '<div class="sr-only" id="gain-announcement" role="status"></div><div class="component-list" id="component-list">'+
    componentOrder.ids.filter(id=>model.byID.has(id)).map(id=>componentCard(model.byID.get(id),model)).join('')+'</div>'+
    '<p class="view-note" id="component-empty" role="status" hidden>No components match these filters.</p>';
}
function updateComponentGains(t,input) {
  const card=input.closest('[data-component]');
  editingComponent=card?.dataset.component||'';
  const model=componentModel=compareComponents(t);
  for(const entry of el('component-list').children){
    const choice=model.byID.get(entry.dataset.component);
    entry.querySelector('[data-analysis]').innerHTML=componentAnalysis(choice,model);
  }
  const metric=el('sortStat');
  if(model.sortStats.join('|')!==Array.from(metric.options,o=>o.value).join('|')){
    metric.innerHTML=model.sortStats.map(k=>option(k,labelOf(k),model.sortKey)).join('');
  }
  for(const btn of el('planner').querySelectorAll('[data-order-for]')){
    btn.hidden=!model.stale||!!btn.dataset.orderFor&&btn.dataset.orderFor!==editingComponent;
  }
  if(card){
    const actual=model.columns.at(-1);
    const rows=[...card.querySelectorAll('[data-component-stat]')].slice(0,3);
    const gains=rows.map(row=>labelOf(row.dataset.componentStat)+' '+row.querySelector('[data-gains="'+actual+'"]').textContent);
    el('gain-announcement').textContent=model.byID.get(editingComponent).source.name+' · '+(gains.join(', ')||'No change');
  }
  if(el('planner').querySelector('[data-match-panel]')?.open)refreshMatchReport(t);
}
function replaceDialog(t,c) {
  const ids=kit(t).ids;
  replacement={tank:t.id,candidate:c.id,ids:[...ids]};
  show('replace','Equip '+c.name,'<fieldset class="replacement"><legend>Choose a component to replace</legend>'+ids.map((id,i)=>
    '<label><input type="radio" name="replace-slot" value="'+i+'"><span><small>Slot '+(i+1)+'</small>'+esc(C(id).name)+'</span></label>').join('')+
    '</fieldset><div id="swap-preview" aria-live="polite"></div><div class="buttons">'+control('confirmReplace','Replace component','disabled')+btn('close','Cancel')+'</div>');
}
function swapChoice() {
  const slot=el('mbody').querySelector('[name="replace-slot"]:checked');
  if(!replacement||!slot||replacement.tank!==T().id)return null;
  const ids=kit(T()).ids,index=Number(slot.value);
  if(!ids[index]||ids.some((id,i)=>id!==replacement.ids[i])||ids.includes(replacement.candidate))return null;
  return {index,removed:C(ids[index]),added:C(replacement.candidate),ids:ids.map((id,i)=>i===index?replacement.candidate:id)};
}
function previewSwap() {
  const choice=swapChoice(),confirm=el('mbody').querySelector('[data-work="confirmReplace"]');
  if(!choice){confirm.disabled=true;return;}
  const before=buildResult(T()),after=buildResult(T(),tree(T()),choice.ids);
  const fields=ruleFields(T(),[...choice.removed.rules,...choice.added.rules],before,after);
  const changes=fields.length?'<table class="swap-stats"><thead><tr><th>Stat</th><th>Current</th><th>After swap</th><th>Change</th></tr></thead><tbody>'+
    fields.map(({k,a,b})=>'<tr><th scope="row">'+esc(labelOf(k))+'</th><td>'+numberText(k,a)+'</td><td>'+numberText(k,b)+'</td><td>'+(a===null?'Baseline unknown':gain(k,a,b))+'</td></tr>').join('')+'</tbody></table>':'<p>No change under these conditions</p>';
  el('swap-preview').innerHTML='<h3>Change to your equipped build</h3>'+changes+combatOutcomes(T(),before,after);
  confirm.disabled=false;
}
