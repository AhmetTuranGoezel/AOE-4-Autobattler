function comparisonOptions(t) {
  const saved=state.savedBuilds.filter(build=>T(build.tank));
  const drafts=D.tanks.filter(tank=>totalRanks(tree(tank))||state.kits[tank.id]?.ids.some(Boolean)||
    state.kits[tank.id]?.slot||[U.compareLeft,U.compareRight].includes('draft:'+tank.id));
  return [
    ['', [['current','Current draft · '+t.name]]],
    ['Saved builds', saved.map(build=>['saved:'+build.id,build.name+' · '+T(build.tank).name])],
    ['Tank drafts', drafts.map(tank=>['draft:'+tank.id,tank.name+' draft'])],
    ['Stock tanks', D.tanks.map(tank=>['stock:'+tank.id,tank.name+' · Stock'])]
  ].filter(([,items])=>items.length);
}
function comparisonBuild(reference,t) {
  const separator=reference.indexOf(':');
  const type=separator<0?reference:reference.slice(0,separator);
  const id=reference.slice(separator+1);
  const saved=type==='saved'?state.savedBuilds.find(build=>build.id===id):null;
  const tank=type==='current'?t:T(saved?.tank||id);
  const loadout=saved?.kit||(type==='stock'?null:state.kits[tank.id]);
  const ranks=saved?.ranks||(type==='stock'?{}:tree(tank));
  const slot=loadout?.slot??0,ammo=A(loadout?.ammo[slot])||A('standard');
  const parts=(loadout?.ids||[]).filter(id=>id&&C(id));
  return {tank,ranks,slot,ammo,parts,title:saved?.name||tank.name,result:buildResult(tank,ranks,parts,state.scene,ammo,slot)};
}
function comparisonPair(t) {
  const options=comparisonOptions(t);
  const available=new Set(options.flatMap(([,items])=>items.map(([id])=>id)));
  const stock='stock:'+(T(U.compareTank)?.id||t.id);
  const references=[available.has(U.compareLeft)?U.compareLeft:'current',available.has(U.compareRight)?U.compareRight:stock];
  return {options,references,builds:references.map(reference=>comparisonBuild(reference,t))};
}
function comparisonCard(side,reference,build,options) {
  const label=side==='left'?'Left build':'Right build';
  const {tank,ranks,slot,ammo,parts,title}=build;
  const select='<select id="compare-'+side+'" data-focus="compare-'+side+'-input" data-compare-side="'+side+'">'+options.map(([group,items])=>{
    const choices=items.map(([value,name])=>option(value,name,reference)).join('');
    return group?'<optgroup label="'+esc(group)+'">'+choices+'</optgroup>':choices;
  }).join('')+'</select>';
  const names=parts.map(id=>'<li>'+esc(C(id).name)+'</li>').join('');
  const points=totalRanks(ranks);
  return '<section class="compare-card"><label for="compare-'+side+'">'+label+'</label>'+select+
    '<div class="compare-tank">'+pic(tank.image)+'<div><h3>'+esc(title)+'</h3><span>'+esc(tank.name===title?tank.group+' tank':tank.name+' · '+tank.group)+'</span></div></div>'+
    '<p>'+points+(points===1?' tech point':' tech points')+' · '+esc(ammo.name)+' · '+['Primary','Secondary','Tertiary'][slot]+'</p>'+
    (names?'<ul class="compare-kit" aria-label="Equipped components">'+names+'</ul>':'<p class="compare-empty">Empty component slots</p>')+'</section>';
}
function comparisonResults(builds) {
  const [left,right]=builds.map(build=>build.result);
  const magazine=left.gapCount>1||right.gapCount>1;
  const name=k=>esc(labelOf(k))+(unit[k]?' <small>'+esc(unit[k])+'</small>':'');
  const row=(k,label,a,b,showA=numberText(k,a),showB=numberText(k,b))=>{
    const advantage=direction(k)*(diff(b,a)??0);
    return '<tr data-compare-stat="'+esc(k)+'"><th scope="row">'+label+'</th><td'+(advantage< -1e-8?' class="stat-edge"':'')+'>'+showA+'</td><td'+
      (advantage>1e-8?' class="stat-edge"':'')+'>'+showB+'</td><td>'+gain(k,a,b)+'</td></tr>';
  };
  const group=(title,rows)=>rows?'<tbody><tr class="stat-band"><th colspan="4" scope="rowgroup">'+title+'</th></tr>'+rows+'</tbody>':'';
  const stat=k=>{
    const ram=k==='MaxSpeed'?ramSummary(builds[0].tank,left,right,'Left → Right',builds[1].tank):'';
    return row(k,ram?statTip(name(k),descriptors[k],ram):name(k),statValue(k,left),statValue(k,right));
  };
  const values=builds.map(({result,ammo,slot})=>combatValues(result,ammo,slot,state.scene));
  const [a,b]=values;
  const combat=group('Combat estimates',
    row('shots','Shots to destroy target',a.shots,b.shots,esc(a.shotsText),esc(b.shotsText))+
    row('ttk','Time to destroy target',a.ttk,b.ttk,esc(a.timeText),esc(b.timeText))+
    row('survivalHits','Hits to destroy your tank',a.hits,b.hits,esc(a.hitsText),esc(b.hitsText)));
  const sections=vehicleSections.filter(([title])=>title!=='Ratings').map(([title,keys])=>[title,keys.filter(k=>!headline.includes(k))]);
  const other=sections.map(([title,keys])=>group(title,keys.filter(k=>
    (magazine||!magazineStats.has(k))&&(Number.isFinite(left[k])||Number.isFinite(right[k]))).map(stat).join(''))).join('');
  return '<div class="compare-table"><table aria-label="Build stats side by side"><thead><tr><th scope="col">Stat</th><th scope="col">Left</th><th scope="col">Right</th><th scope="col">Right − left</th></tr></thead>'+
    group('Key stats',headline.filter(k=>magazine||!['burst','gap'].includes(k)).map(stat).join(''))+combat+other+'</table></div>'+
    '<p class="view-note compare-note">Damage estimates assume penetrating shots. Special-shell DPM assumes a continuous supply.</p>';
}
function compareView(t) {
  const {options,references,builds}=comparisonPair(t);
  return '<div class="view-head"><h2>Compare builds</h2>'+control('compareSwap','Swap sides','data-focus="compare-swap"')+'</div>'+
    '<div class="compare-picks">'+comparisonCard('left',references[0],builds[0],options)+comparisonCard('right',references[1],builds[1],options)+'</div>'+
    '<div class="compare-conditions"><p class="view-note">Shared conditions · '+fmt(state.scene.hp)+' HP target · '+
    fmt(state.scene.incoming)+' damage per hit</p>'+btn('scene','Battle conditions')+'</div>'+comparisonResults(builds);
}
