const selectedTalents=new Map();
const expandedTiers=new Map();
const totalRanks=ranks=>Object.values(ranks).reduce((sum,rank)=>sum+rank,0);

function talentChoices(t,current) {
  const ranks=tree(t);
  return t.tree.map(source=>{
    const rank=ranks[source.id]||0,max=source.ranks.length;
    const next={...ranks,[source.id]:rank+1},prev={...ranks,[source.id]:rank-1};
    const after=rank<max?buildResult(t,next):null;
    const before=rank?buildResult(t,{...ranks,[source.id]:0}):null;
    return {source,rank,max,after,before,addIssue:rank<max?rankIssues(t,next)[0]:'Maximum rank',
      removeIssue:rank?rankIssues(t,prev)[0]:'No points invested',
      next:after?ruleFields(t,source.rules,current,after):[],invested:before?ruleFields(t,source.rules,before,current):[]};
  });
}
function pointPreview(choice){
  const {source:n,rank,max,addIssue}=choice;
  const fields=rank===max?choice.invested:choice.next;
  const directKey={ShellDamage:'first',ReloadTime:'reload',IntraClipReloadTime:'gap',AccelerationTime:'forwardAcceleration'}[n.rules[0]?.stat]||n.rules[0]?.stat;
  const first=fields.find(f=>f.k===directKey)||fields[0];
  let preview='No change under these conditions';
  if(first)preview=first.a===null?'Baseline unknown':gain(first.k,first.a,first.b)+(unit[first.k]?'':first.k==='first'?' damage':' '+esc(labelOf(first.k).toLowerCase()));
  return '<small>'+(rank===max?'Invested':addIssue?'Preview':'Next point')+'</small> '+preview;
}
function talentCard(choice,selected,required) {
  const {source:n,rank,max,addIssue,removeIssue}=choice;
  const step=(delta,reason)=>control('rank',delta>0?'+':'−','aria-label="'+(delta>0?'Increase ':'Decrease ')+esc(n.name)+'" data-id="'+esc(n.id)+'" data-step="'+delta+'" data-focus="'+esc(n.id)+(delta>0?'-up':'-down')+'"'+(reason?' disabled title="'+esc(reason)+'"':''));
  const classes=['talent-card',rank?'invested':'',selected?'selected':'',required?'prerequisite':'',addIssue&&!rank?'locked':''].filter(Boolean).join(' ');
  const lane=Number.isInteger(n.row)&&n.row>=0&&n.row<4?' style="--lane:'+(n.row+1)+'"':'';
  return '<article class="'+classes+'"'+lane+'>'+
    control('talent','<strong>'+esc(n.name)+'</strong><span class="card-gain">'+pointPreview(choice)+'</span>',
      'class="talent-select" data-id="'+esc(n.id)+'" data-focus="talent-'+esc(n.id)+'" aria-label="Inspect '+esc(n.name)+'" aria-expanded="'+selected+'"'+(selected?' aria-controls="talent-inspector"':''))+
    '<div class="stepper">'+step(-1,removeIssue)+'<b>'+rank+' / '+max+'</b>'+step(1,addIssue)+'</div>'+
    (required?'<small class="prerequisite-label">Prerequisite</small>':'')+'</article>';
}
function pointBreakdown(choice,index){
  const {source,rank,max,addIssue}=choice;
  const next=rank===max?'':'<h4>'+(addIssue?'Locked · next point preview':'Next point')+'</h4>'+talentEffects(choice.next,source,index);
  const invested=rank?'<h4>Invested · '+rank+(rank===1?' point':' points')+(rank===max?' · maximum rank':'')+'</h4>'+effectLines(choice.invested,true):'';
  return next+invested;
}
function pointOutcomes(t,choice,current){
  return choice.after?combatOutcomes(t,current,choice.after,false,'Next point'):combatOutcomes(t,choice.before,current,false,'All invested points');
}
function outcomeLabel(choice){
  const fields=choice.after?choice.next:choice.invested;
  return fields.some(f=>f.a!==null&&(f.k==='MaxSpeed'||f.k==='RamBonus'))?'Combat outcomes · ram damage':'Combat outcomes';
}
function talentInspector(t,choice,current,index,deficit) {
  const {source:n,rank,max,addIssue,removeIssue}=choice;
  const reach=n.rules.some(r=>r.stat==='RamDurationBonus')?' Longer thrust extends the charge distance. Impact damage is assumed unchanged.':'';
  const prerequisites=n.requires.map(id=>t.tree.find(node=>node.id===id)).filter(Boolean);
  const needs=prerequisites.filter(p=>(tree(t)[p.id]||0)<p.ranks.length);
  const reasons=[];
  if(rank<max&&deficit)reasons.push(deficit+' more '+(deficit===1?'point':'points')+' in earlier tiers');
  if(rank<max&&needs.length)reasons.push('Full rank in '+needs.map(p=>p.name).join(', '));
  if(rank<max&&totalRanks(tree(t))>=31)reasons.push('All 31 points allocated');
  if(rank<max&&addIssue&&!reasons.length)reasons.push(addIssue);
  return '<section class="talent-inspector" id="talent-inspector" aria-label="'+esc(n.name)+' details"><div class="inspector-head"><h3>'+esc(n.name)+'</h3>'+
    control('talent','Close','data-id="'+esc(n.id)+'" aria-label="Close talent details"')+'</div>'+
    (reasons.length?'<p class="lock-reason">'+esc(reasons.join(' · '))+'</p>':'')+
    (prerequisites.length?'<div class="prereq-links"><small>Requires</small> '+prerequisites.map(p=>control('prerequisite',esc(p.name)+' '+(tree(t)[p.id]||0)+'/'+p.ranks.length,'data-id="'+esc(p.id)+'"')).join(' ')+'</div>':'')+
    '<p>'+esc(describeSource(n,Math.min(rank+1,max)))+reach+'</p>'+conditionInputs(n.rules,'tech-'+n.id)+
    '<div class="point-results">'+pointBreakdown(choice,index)+'</div>'+
    (rank&&removeIssue?'<p>Removing a point · '+esc(removeIssue)+'</p>':'')+
    fold('talent-outcomes-'+n.id,outcomeLabel(choice),pointOutcomes(t,choice,current))+'</section>';
}
function updateTalentGains(t,current) {
  const choices=talentChoices(t,current);
  for(const choice of choices){
    const card=el('planner').querySelector('[data-work="talent"][data-id="'+CSS.escape(choice.source.id)+'"]');
    if(card)card.querySelector('.card-gain').innerHTML=pointPreview(choice);
  }
  const inspector=el('talent-inspector'),selected=choices.find(c=>c.source.id===selectedTalents.get(t.id));
  if(inspector&&selected){
    const alternatives=indexAlternatives(choices.filter(c=>!c.addIssue),c=>c.next);
    inspector.querySelector('.point-results').innerHTML=pointBreakdown(selected,alternatives);
    inspector.querySelector('summary').textContent=outcomeLabel(selected);
    inspector.querySelector('.outcomes').outerHTML=pointOutcomes(t,selected,current);
  }
}
function talentsView(t,current) {
  const choices=talentChoices(t,current),points=totalRanks(tree(t));
  const selected=choices.find(c=>c.source.id===selectedTalents.get(t.id));
  const alternatives=indexAlternatives(choices.filter(c=>!c.addIssue),c=>c.next);
  const tiers=[...new Set(choices.map(c=>c.source.tier))].sort((a,b)=>a-b);
  const compact=matchMedia('(max-width:650px)').matches;
  const bands=tiers.map(tier=>{
    const inTier=choices.filter(c=>c.source.tier===tier).sort((a,b)=>a.source.row-b.source.row);
    const below=choices.reduce((sum,c)=>sum+(c.source.tier<tier?c.rank:0),0);
    const deficit=Math.max(0,tier*5-below),spent=inTier.reduce((sum,c)=>sum+c.rank,0);
    const isSelected=selected?.source.tier===tier;
    const open=expandedTiers.get(t.id+'-'+tier)??(!compact||!deficit||!!spent||isSelected);
    const gate=deficit?deficit+' more '+(deficit===1?'point':'points')+' in earlier tiers':spent?spent+(spent===1?' point':' points')+' invested':'Available';
    const heading=control('tier','<span>'+(tier===6?'Keystones':'Tier '+(tier+1))+'</span><small>'+gate+'</small><i aria-hidden="true"></i>',
      'data-tier="'+tier+'" data-focus="tier-'+tier+'" aria-expanded="'+open+'" aria-controls="tier-'+tier+'"');
    return '<section class="talent-tier"><h3>'+heading+'</h3><div id="tier-'+tier+'"'+(open?'':' hidden')+'><div class="talent-grid">'+
      inTier.map(c=>talentCard(c,c===selected,!!selected?.source.requires.includes(c.source.id))).join('')+'</div>'+
      (isSelected?talentInspector(t,selected,current,alternatives,deficit):'')+'</div></section>';
  }).join('');
  const canUndo=!points&&totalRanks(state.resetUndo?.[t.id]||{})>0;
  return '<div class="view-head tree-head"><h2>Tech Tree</h2><div class="budget"><span><strong>'+points+'</strong> / 31 points</span><progress max="31" value="'+points+'" aria-label="Allocated tech points"></progress>'+
    (canUndo?control('undoRanks','Undo reset','data-focus="budget-action"'):control('resetRanks','Reset points','data-focus="budget-action" '+(points?'':'disabled')))+'</div></div>'+
    '<p class="view-note">Select a talent to inspect its gains and alternatives.</p>'+bands;
}
