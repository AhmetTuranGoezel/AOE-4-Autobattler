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
function componentGains(c,col,model) {
  const fields=c[col].fields.filter(f=>model.group==='All'||groupOf(f.k)===model.group);
  const primary=fields.find(f=>f.k===model.sortKey);
  const visible=primary?[primary,...fields.filter(f=>f!==primary)]:fields;
  return upgradeEffects(visible.slice(0,2),c.source,model.indexes[col],'component',false,U.relative);
}
function componentAnalysis(c,model) {
  const t=model.t,ids=kit(t).ids.filter(Boolean),equipped=ids.includes(c.source.id);
  let combined='';
  if(ids.length&&(equipped||ids.length<3)){
    const others=ids.filter(id=>id!==c.source.id),before=buildResult(t,tree(t),others),after=buildResult(t,tree(t),[...others,c.source.id]);
    combined='<h4>'+(equipped?'Contribution in your equipped kit':'Adding to your equipped kit')+'</h4>'+effectLines(ruleFields(t,c.source.rules,before,after),true);
  }
  return '<p>'+esc(componentDescription(c.source))+'</p>'+combined+model.columns.map(col=>
    '<section class="effect-breakdown"><h4>'+(model.columns.length===1?'Gain from one slot':col==='off'?'Without tech':'With your tech')+'</h4>'+
    upgradeEffects(c[col].fields,c.source,model.indexes[col],'component',true)+combatOutcomes(model.t,model.base[col],c[col].result)+'</section>').join('');
}
function orderButton(model,id='') {
  return control('reorder','Update order','class="update-order" data-order-for="'+esc(id)+'" data-focus="order-'+esc(id)+'"'+(model.stale&&(!id||editingComponent===id)?'':' hidden'));
}
function componentRow(c,model) {
  const {id,name,rules}=c.source,gear=kit(model.t);
  const equipped=gear.ids.includes(id),full=!gear.ids.includes('');
  const action=equipped?'Remove':full?'Replace…':'Equip';
  const equip=control('equip',action,'data-id="'+esc(id)+'" data-focus="equip-'+esc(id)+'" aria-label="'+
    (equipped?'Remove '+esc(name):full?'Replace a component with '+esc(name):'Equip '+esc(name))+'"');
  const inputs=conditionInputs(rules,'part-'+id);
  const settings=(inputs.match(/<label>/g)||[]).length>1?fold('condition-'+id,'Assumptions',inputs):inputs;
  const detailID='part-'+id;
  return '<tbody data-component="'+esc(id)+'"><tr><th scope="row"><div class="part">'+pic(id+'-c')+'<span>'+esc(name)+'</span></div></th>'+
    model.columns.map(col=>'<td data-gains="'+col+'">'+componentGains(c,col,model)+'</td>').join('')+'</tr>'+
    '<tr class="part-actions"><td colspan="'+(model.columns.length+1)+'"><div class="part-tools">'+equip+settings+orderButton(model,id)+'</div>'+
    '<details data-fold="'+esc(detailID)+'" data-component-detail="'+esc(id)+'"'+(keepOpen.has(detailID)?' open':'')+'><summary>Effects &amp; combat outcomes</summary><div data-analysis>'+
    (keepOpen.has(detailID)?componentAnalysis(c,model):'')+'</div></details></td></tr></tbody>';
}
function componentsView(t) {
  const model=componentModel=compareComponents(t);
  function heading(col){
    const label=model.columns.length===1?'Gain · no tech allocated':col==='off'?'Without tech':'With your tech';
    const current=col===model.column;
    return '<th scope="col" aria-sort="'+(current?(U.ascending?'ascending':'descending'):'none')+'">'+
      control('sort',label+(current?(U.ascending?' ↑':' ↓'):''),'data-id="'+col+'" data-focus="sort-'+col+'" aria-label="Sort '+esc(label)+' by '+esc(nameOf(model.sortKey))+'"')+'</th>';
  }
  return '<div class="view-head"><h2>Components</h2></div>'+equipment(t)+matchPanel(t)+
    '<p class="view-note">Each gain compares one component with empty slots. All rows share the same shell and assumptions.'+(limited(t)?' DPM assumes a continuous supply of this shell.':'')+'</p>'+
    '<div class="segments" aria-label="Filter by effect">'+componentGroups.map(g=>control('group',g,'data-id="'+g+'" data-focus="group-'+g+'" aria-pressed="'+(g===model.group)+'"')).join('')+'</div>'+
    '<div class="order"><label>Rank by '+pick('sortStat',model.sortStats.map(k=>[k,nameOf(k)]),model.sortKey,'Rank by stat')+'</label>'+
    control('relative',U.relative?'Percentage':'Amount','aria-label="Toggle amount or percentage sorting" aria-pressed="'+!!U.relative+'" data-focus="sort-mode"')+orderButton(model)+'</div>'+
    '<div class="sr-only" id="gain-announcement" role="status"></div><table class="components '+(model.columns.length===1?'one-gain':'two-gains')+'"><thead><tr><th scope="col">Component</th>'+model.columns.map(heading).join('')+'</tr></thead>'+
    componentOrder.ids.filter(id=>model.byID.has(id)).map(id=>componentRow(model.byID.get(id),model)).join('')+'</table>';
}
function updateComponentGains(t,input) {
  const row=input.closest('[data-component]');
  editingComponent=row?.dataset.component||'';
  const model=componentModel=compareComponents(t);
  for(const body of el('planner').querySelectorAll('[data-component]')){
    const c=model.byID.get(body.dataset.component);
    for(const cell of body.querySelectorAll('[data-gains]'))cell.innerHTML=componentGains(c,cell.dataset.gains,model);
    const detail=body.querySelector('[data-component-detail]');
    if(detail.open)detail.querySelector('[data-analysis]').innerHTML=componentAnalysis(c,model);
  }
  const metric=el('sortStat');
  if(model.sortStats.join('|')!==Array.from(metric.options,o=>o.value).join('|')){
    metric.innerHTML=model.sortStats.map(k=>option(k,nameOf(k),model.sortKey)).join('');
  }
  for(const btn of el('planner').querySelectorAll('[data-order-for]')){
    btn.hidden=!model.stale||!!btn.dataset.orderFor&&btn.dataset.orderFor!==editingComponent;
  }
  const activeCell=row?.querySelector('[data-gains="'+model.columns.at(-1)+'"]');
  if(activeCell){
    const gains=[...activeCell.querySelectorAll('.upgrade-effect>span,.no-effect')].map(e=>e.textContent);
    el('gain-announcement').textContent=model.byID.get(editingComponent).source.name+' · '+gains.join(', ');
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
