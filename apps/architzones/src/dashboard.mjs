import { calculateDamage, damageFactor, hitsToConfiguredHp } from './combat.mjs';
import { analyzeMultiplier, displayPartName, formatMultiplier } from './damage-guide.mjs';
import { burnTimeline, fireApplications, cumulative, shotIntersections, sampleBlast, recipientKey } from './spatial-combat.mjs';
import { rankWeapons, weaponMetrics } from './weapon-performance.mjs';
import { reloadSeconds, reloadBasis } from './weapon-timing.mjs';

import { compactConsequence } from './part-card.mjs';
import { memoizedAnalysis, removablePlate } from './target-setup.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => Number.isFinite(n) ? (n > 0 && n < 0.01 ? '<0.01' : n.toLocaleString('en', { maximumFractionDigits: 2 })) : 'Unknown';
const unresolved = reason => `<span class="unknown-value" tabindex="0" title="${esc(reason)}" aria-label="Unresolved: ${esc(reason)}">Unknown</span>`;
const metric = (n, reason) => Number.isFinite(n) ? num(n) : unresolved(reason);

export function createDashboard({ context, equip, select, refresh, switchArc }) {
  const groups = { hits:['shot','referenceHits','ammoType'], cadence:['firingDps','sustainedDps','reloadSeconds','effectiveRpm','magazineDamage'], modifiers:['armorMultiplier','weakpointMultiplier','armorPropagationMultiplier','frameDamage'] };
  let metricView = 'hits';
  const preferredOrder = key => ['referenceHits','ammoType','reloadSeconds'].includes(key) ? 'asc' : 'desc';
  const storeKey = 'owl.arc.target-setups.v1';
  let placement = null, history = [], saved = [], expanded = false, order = 'desc', spatial = [], events = [], overlayKey = '';
  try {
    const stored = JSON.parse(localStorage.getItem(storeKey));
    if (Array.isArray(stored)) saved = stored.filter(s => s?.version === 1 && Array.isArray(s.history) && s.settings && s.weapon && s.part).slice(0, 4);
  } catch { /* Storage is optional. */ }
  const persist = () => { try { localStorage.setItem(storeKey, JSON.stringify(saved)); } catch { /* Keep session saves. */ } };
  const options = () => ({ mode: $('damage-mode').value, distance: $('distance').value === '' ? NaN : Number($('distance').value), explosiveFlag: context().state.explosiveFlag });
  const partName = p => displayPartName(p, context().data.id);
  const enabled = () => {
    const { weapon } = context();
    return { path: weapon.channel !== 'explosive' && $('analysis-path').checked, blast: weapon.channel === 'explosive' && $('analysis-blast').checked, burn: !!weapon.burn && $('analysis-burn').checked };
  };

  function renderCard() {
    const { part, weapon, data, state, ready } = context();
    const removed = state.removed;
    $('armor-changes').hidden = !removed.size;
    $('armor-count').textContent = removed.size + (removed.size === 1 ? ' plate hidden' : ' plates hidden');
    $('remove-plate').hidden = removed.has(part.id) || !removablePlate(part) || !ready;
    const o = { ...options(), pellets: Number($('pellets').value) };
    if (weapon.channel === 'explosive') o.mode = 'baseline';
    const flags = enabled();
    const placed = placement && flags.blast;
    const blast = placed && spatial.find(row => row.ids.includes(part.id));
    const path = placement && flags.path;
    const hit = path && spatial.find(row => row.recipient === recipientKey(part));
    const response = analyzeMultiplier(part, weapon, data, weapon.channel, state.explosiveFlag);
    const direct = flag => calculateDamage(part, weapon, data.damageModel.data, { ...o, explosiveFlag: flag, exposure: placed ? blast?.exposure ?? null : 1 }).damage;
    const value = flag => placed && !(weapon.blast?.radiusMeters * Number($('spatial-scale').value) > 0) ? null : placed && !blast ? 0 : path ? hit?.damage ?? null : direct(flag);
    const split = weapon.channel === 'explosive' && state.explosiveFlag === null;
    const amount = split ? num(value(false)) + ' / ' + num(value(true)) : num(value(state.explosiveFlag));
    const basis = weapon.channel === 'explosive' ? (placed ? 'Placed blast estimate' : 'Full-exposure blast') + (split ? ' · OFF / ON' : ' · ' + (state.explosiveFlag ? 'ON' : 'OFF')) : path ? 'Placed shot estimate' : 'Direct hit';
    const effect = compactConsequence(part, data);
    const hp = esc(num(part.partHp ?? part.healthPool.configuredHp)) + (part.healthPool.kind === 'shared-frame' ? ' shared HP' : ' part HP') + (part.indestructibleTag ? ' &middot; <strong title="Destruction tag only; not damage immunity.">Indestructible</strong>' : '');
    const inspected = state.damageType !== weapon.channel ? analyzeMultiplier(part,weapon,data,state.damageType,state.explosiveFlag) : null;
    const inspectedFactor = inspected?.scenarios.length && state.explosiveFlag === null ? inspected.scenarios.map(s=>formatMultiplier(s.factor)).join(' / ') + ' OFF / ON' : formatMultiplier(inspected?.factor);
    const factor = split ? response.scenarios.map(s => formatMultiplier(s.factor)).join(' / ') : formatMultiplier(response.factor);
    const base = split ? factor : formatMultiplier(response.base);
    const specific = response.modifierApplies ? formatMultiplier(response.modifier) : 'Not applied';
    const hits = flag => num(hitsToConfiguredHp(part,value(flag)));
    const reference = part.indestructibleTag ? 'Not applicable' : split ? hits(false)+' / '+hits(true) : hits(state.explosiveFlag);
    const fact = (key,val) => '<div><dt>'+esc(key)+'</dt><dd>'+esc(val)+'</dd></div>';
    $('part-details').innerHTML = `<h2>${esc(partName(part))}</h2><p class="target-meta">${esc(part.resistanceGroup || 'Unassigned')} &middot; ${hp}${removed.has(part.id) ? ' &middot; Hidden for inspection' : ''}</p>
      <div class="shot-readout"><strong>${esc(amount)}</strong><span>Part damage / shot<small>${esc(weapon.name)} &middot; ${esc(basis)}</small></span></div>
      <dl class="combat-facts">${fact('Base resistance',base)}${fact(part.resistanceGroup==='Armor'?'Weapon armor modifier':['Critical','WeakPoint'].includes(part.resistanceGroup)?'Weapon weak-point modifier':'Weapon modifier',specific)}${fact('Effective multiplier',factor)}</dl>
      <p class="reference-line"><strong>${esc(reference)}</strong> reference hits to configured HP <small>Not verified shots-to-break.</small></p>
      ${inspected ? '<small>Model: '+esc(state.damageType)+' response '+esc(inspectedFactor)+'</small>' : ''}
      ${effect ? '<p class="consequence">'+esc(effect)+'</p>' : ''}`;
  }
  function renderReload() {
    const {weapon} = context();
    if (!weapon) return;
    const p = weapon.performance, input = $('missing-rounds'), out = $('reload-preview');
    if (input.dataset.weapon !== weapon.id && input.valueAsNumber > p.magazine) input.value = '';
    input.dataset.weapon = weapon.id;
    input.max = p.magazine;
    input.placeholder = String(p.magazine);
    const missing = input.validity.badInput ? NaN : input.value === '' ? p.magazine : input.valueAsNumber;
    const duration = reloadSeconds(p, missing);
    out.textContent = weapon.name + ' ' + weapon.configuration + ': ' + (duration === null ? 'Enter 0 to ' + p.magazine : (missing ? '~' : '') + num(duration) + ' s');
    out.title = reloadBasis(p);
  }
  const timingHelp = {
    firingDps: 'Calculated part damage per second during repeated loaded fire, excluding reload.',
    sustainedDps: 'Estimated direct damage per magazine divided by first-shot to next-magazine first-shot time.',
    magazineDamage: 'Calculated direct part damage for one magazine; same surface throughout, no burn or break bonus.',
    effectiveRpm: 'Estimated rounds per minute including reloads; pellets are not extra rounds.',
    reloadSeconds: 'Estimated fresh empty-to-full reload; excludes automatic start delay.'
  };
  function timingCell(key, m, w) {
    if (key === 'firingDps' && w.performance.magazine === 1) return '<span title="One round per load. See sustained DPS for repeated fire.">N/A</span>';
    const special = w.performance.sequence.kind !== 'ordinary';
    const estimate = ['sustainedDps','effectiveRpm','reloadSeconds'].includes(key) || key === 'firingDps' && special;
    const hint = [timingHelp[key], key !== 'reloadSeconds' && key !== 'magazineDamage' && m.timingHint,
      key === 'reloadSeconds' && m.reloadHint, ['sustainedDps','effectiveRpm'].includes(key) &&
      ($('automatic-reload').checked ? 'Automatic start delay: '+num(w.performance.autoReloadDelay)+' s.' : 'Immediate manual reload.')].filter(Boolean).join(' ');
    return Number.isFinite(m[key]) ? '<span title="'+esc(hint)+'">'+(estimate?'~':'')+num(m[key])+'</span>' : unresolved([hint,...m.reasons].join(' '));
  }
  function renderRankings() {
    const { data, part, weapons, weapon } = context();
    if (!part || !weapon) return;
    $('timing-controls').hidden = !['cadence','all'].includes(metricView);
    renderReload();
    const more = $('more-metrics').open;
    $('ranking-context').textContent = partName(part) + ' / All projectiles hit';
    const search = more ? $('comparison-search').value.toLowerCase() : '';
    const candidates = weapons.filter(w => (more && $('all-configurations').checked || !w.id.includes(':') || w.id === weapon.id) && (w.name+' '+w.configuration).toLowerCase().includes(search));
    const rank = $('ranking-metric').value;
    const by = rank;
    const rows = rankWeapons(candidates.map(w => ({ weapon: w, metrics: weaponMetrics(part, w, data.damageModel.data, {
      ...options(), mode: w.channel === 'explosive' ? 'baseline' : options().mode,
      pellets: w.projectiles, automaticReload: $('automatic-reload').checked
    }) })), by, order);
    const shown = !expanded && !search ? rows.slice(0,3) : rows.slice();
    const equipped = rows.find(r => r.weapon.id === weapon.id);
    if (equipped && !shown.includes(equipped)) shown.push(equipped);
    const columns = [['shot','Damage / shot'],['referenceHits','Ref. hits'],['firingDps','Firing DPS'],['ammoType','Ammo'],['sustainedDps','Sustained DPS'],['reloadSeconds','Empty reload (s)'],['effectiveRpm','Sustained RPM'],['magazineDamage','Damage / mag'],['armorMultiplier','Armor mod.'],['weakpointMultiplier','Weak-point mod.'],['armorPropagationMultiplier','Armor propagation'],['frameDamage','ARC health']].filter(([key])=>metricView==='all' || groups[metricView].includes(key));
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===metricView));
    const maximum = Math.max(1,...rows.map(r=>r.metrics.shot || 0));
    $('weapon-table').innerHTML = '<table><thead><tr><th>Weapon</th>' + columns.map(([key,label])=>`<th aria-sort="${key === by ? order === 'desc' ? 'descending' : 'ascending' : 'none'}"><button data-sort="${key}" title="${esc(timingHelp[key] || label)}">${label}${key===by ? order==='asc' ? ' &#8593;' : ' &#8595;' : ''}</button></th>`).join('') + '</tr></thead><tbody>' + shown.map(({weapon:w,metrics:m})=>
      `<tr class="${w.id === weapon.id ? 'equipped-row' : ''}" data-weapon-row="${esc(w.id)}"><td><button data-equip="${esc(w.id)}" aria-label="Equip ${esc(w.name)} ${esc(w.configuration)}">${esc(w.name)}</button> <small>${esc(w.configuration)}${w.id === weapon.id ? ' · Equipped' : ''}</small></td>${columns.map(([key])=>`<td>${timingHelp[key] ? timingCell(key,m,w) : key==='ammoType' ? esc(m.ammoType || 'Unknown') : key==='referenceHits' && part.indestructibleTag ? 'N/A' : metric(m[key],key==='frameDamage' ? part.frameTransfer.reason : m.reasons.join(' '))}${key==='shot' && Number.isFinite(m.shot) ? '<i class="weapon-bar"><i style="width:'+100*m.shot/maximum+'%"></i></i>' : ''}</td>`).join('')}</tr>`
    ).join('') + '</tbody></table>';
    $('expand-weapons').textContent = expanded ? 'Show top 3' : 'Show all ' + rows.length;
    $('expand-weapons').setAttribute('aria-expanded',expanded);
    $('ranking-direction').textContent = order === 'desc' ? 'High to low' : 'Low to high';
  }
  const trace = memoizedAnalysis((viewer, aim) => viewer.traceShot(aim.point, aim.direction));
  const samples = memoizedAnalysis((viewer, aim, radius) => viewer.blastSamples(aim.point, radius));
  const ticks = memoizedAnalysis((burn, factor) => burnTimeline(burn, burn.lifetime === null ? [0] : fireApplications(burn), { refresh: $('burn-refresh').checked, factor }));
  function renderSpatial() {
    const { weapon, data, viewer, state, ready } = context();
    const flags = enabled(), target = ready;
    const usePath = !!(target && placement && flags.path), useBlast = !!(target && placement && flags.blast);
    const radius = weapon.blast?.radiusMeters * Number($('spatial-scale').value);
    const validRadius = Number.isFinite(radius) && radius > 0;
    const geometryKey = [data.id];
    const blastAim = placement && {...placement, point:placement.blastPoint ?? placement.point};
    const hits = trace(usePath, [...geometryKey,placement?.point,placement?.direction],viewer,placement);
    const surfaceSamples = samples(useBlast && validRadius, [...geometryKey,blastAim?.point,radius],viewer,blastAim,radius);
    spatial = hits ? shotIntersections(hits, data.parts, weapon, data.damageModel.data, {...options(), pellets:Number($('pellets').value), assumePenetration:$('assume-penetration').checked}) :
      surfaceSamples ? sampleBlast(surfaceSamples,data.parts,weapon,data.damageModel.data,{radius,explosiveFlag:state.explosiveFlag}) : [];
    state.affected = new Set(useBlast ? spatial.flatMap(row=>row.ids) : []);
    const overlay = JSON.stringify([data.id,usePath||useBlast ? placement : null,useBlast && validRadius ? radius : null]);
    if (viewer && overlay !== overlayKey) { viewer.drawPlacement(useBlast ? blastAim : usePath ? placement : null,useBlast && validRadius ? radius : null); overlayKey = overlay; }
    $('path-option').hidden = weapon.channel === 'explosive';
    $('blast-option').hidden = weapon.channel !== 'explosive';
    $('burn-option').hidden = !weapon.burn;
    $('analysis-count').textContent = Object.values(flags).filter(Boolean).length || '';
    $('direction-controls').hidden = !usePath;
    $('penetration-control').hidden = !usePath || !weapon.penetration?.perHitMultiplier;
    $('blast-controls').hidden = !useBlast;
    $('timeline-panel').hidden = !flags.burn || !target;
    $('save-placement').disabled = !target || saved.length >= 4;
    $('reset-placement').disabled = !placement;
    $('clear-comparisons').disabled = !saved.length;
    $('placement-status').textContent = placement ? 'Aim placed' : 'Pick a surface to place a shot.';
    $('spatial-results').innerHTML = useBlast && !validRadius ? 'Invalid blast scale' : usePath || useBlast ?
      '<ol>'+ (spatial.map(row=>'<li>'+esc(partName(row.part))+'<span>'+ (usePath && row.damage === null ? 'Intersection only' : num(row.damage))+(useBlast?' · '+num(row.exposedFraction*100)+'% exposed':'')+'</span></li>').join('') || '<li>No sampled contact</li>')+'</ol>' : '';
    renderTimeline();
  }

  function renderTimeline() {
    const { weapon, part, data } = context();
    if ($('timeline-panel').hidden) { events=[]; ticks(false); $('damage-chart').replaceChildren(); $('timeline-totals').replaceChildren(); return; }
    const placed = enabled().blast && placement;
    const row = placed && spatial.find(r=>r.ids.includes(part.id));
    const validRadius = weapon.blast?.radiusMeters * Number($('spatial-scale').value) > 0;
    const missed = placed && validRadius && !row;
    const damage = placed ? (missed ? 0 : row?.damage ?? null) : calculateDamage(part,weapon,data.damageModel.data,{...options(),mode:'baseline'}).damage;
    const burn = weapon.burn, locked = typeof burn.ignoreHitMultipliers === 'boolean';
    $('burn-ignore').disabled = locked;
    if (locked) $('burn-ignore').checked = burn.ignoreHitMultipliers;
    const factor = $('burn-ignore').checked ? 1 : damageFactor(part.resistanceGroup,{channel:'fire'},data.damageModel.data.groups);
    const assumeContact = $('burn-contact').checked && !missed;
    const series = ticks(assumeContact && Number.isFinite(factor),[weapon.id,factor,$('burn-refresh').checked],burn,factor);
    events = [{time:0,component:weapon.channel === 'explosive'?'blast':'impact',damage},...(series || [])];
    const time = Number($('damage-time').value), total = cumulative(events,time);
    $('time-value').textContent = time+' s';
    const hasBurn = !!series || missed;
    $('timeline-totals').innerHTML = ['impact','blast','burn'].map(k=>'<span>'+k+'<strong>'+(k==='burn'&&!hasBurn ? assumeContact?'Unknown':'Not evaluated' : num(total[k]))+'</strong></span>').join('');
    const end = cumulative(events), colors = {impact:'#8ed9ff',blast:'#ffac5e',burn:'#64e8c1'};
    const max = Math.max(1,...Object.keys(colors).map(k=>end[k]||0));
    $('damage-chart').innerHTML = '<svg class="chart" viewBox="0 0 400 85" role="img" aria-label="Cumulative damage over six seconds"><path d="M20 5V65H390" fill="none" stroke="#526477"/>'+Object.entries(colors).filter(([k])=>Number.isFinite(end[k]) && (k!=='burn'||hasBurn)).map(([k,c])=>'<polyline fill="none" stroke="'+c+'" stroke-width="2" points="'+Array.from({length:61},(_,i)=>(20+i*6)+','+(65-cumulative(events,i/10)[k]/max*55)).join(' ')+'"/>').join('')+'<path d="M'+(20+time*60)+' 5V65" stroke="white"/><text x="20" y="82">0 s</text><text x="365" y="82">6 s</text></svg>';
  }
  function setAim(hit) {
    placement = structuredClone(hit);
    const [x,y,z] = placement.direction;
    $('shot-azimuth').value = Math.atan2(x,z) * 180 / Math.PI;
    $('shot-elevation').value = Math.asin(y) * 180 / Math.PI;
    ['x','y','z'].forEach((axis,i) => { $('blast-'+axis).value = Number((placement.blastPoint ?? placement.point)[i].toFixed(3)); });
  }
  function place(hit) { setAim(hit); render(); refresh(false); }

  function renderSaved() {
    $('saved-comparisons').hidden = !saved.length;
    $('saved-comparisons').innerHTML = saved.map((s,i)=>`<article class="saved-card panel"><strong>${esc(s.name)} · ${esc(s.configuration)}</strong><p>${esc(s.arc)} / ${esc(s.target)} · ${s.history.length} plates hidden</p><button data-load-placement="${i}">Load setup</button></article>`).join('');
  }

  function render() {
    if (!context().part) return;
    renderSpatial(); renderCard(); renderRankings();
    $('azimuth-value').textContent = `${$('shot-azimuth').value}\u00b0`; $('elevation-value').textContent = `${$('shot-elevation').value}\u00b0`;
  }

  $('metric-views').addEventListener('click', e=>{
    const view=e.target.closest('[data-view]')?.dataset.view;
    if (!view) return;
    metricView=view;
    if (view!=='all' && !groups[view].includes($('ranking-metric').value)) { $('ranking-metric').value=groups[view][0]; order=preferredOrder(groups[view][0]); }
    $('weapon-table').scrollLeft=0; renderRankings();
  });
  $('more-metrics').addEventListener('toggle', renderRankings);
  $('configuration').addEventListener('change', () => equip($('configuration').value));
  $('comparison-search').addEventListener('input', renderRankings);
  $('automatic-reload').addEventListener('change', renderRankings);
  $('missing-rounds').addEventListener('input', renderReload);
  $('ranking-metric').addEventListener('change', () => {
    const key=$('ranking-metric').value;
    if (metricView!=='all') metricView=Object.keys(groups).find(v=>groups[v].includes(key));
    order=preferredOrder(key); renderRankings();
  });
  $('all-configurations').addEventListener('change', renderRankings);
  $('ranking-direction').addEventListener('click', () => { order = order === 'desc' ? 'asc' : 'desc'; renderRankings(); });
  $('expand-weapons').addEventListener('click', () => { expanded = !expanded; renderRankings(); });
  $('weapon-table').addEventListener('click', event => {
    const button = event.target.closest('[data-equip]'), sort = event.target.closest('[data-sort]');
    const row = event.target.closest('[data-weapon-row]');
    if (button || row) equip(button?.dataset.equip || row.dataset.weaponRow);
    if (sort) { order = $('ranking-metric').value === sort.dataset.sort ? (order === 'desc' ? 'asc' : 'desc') : preferredOrder(sort.dataset.sort); $('ranking-metric').value = sort.dataset.sort; renderRankings(); }
  });
  for (const id of ['shot-azimuth','shot-elevation']) $(id).addEventListener('input', () => {
    if (!placement) return;
    const az = Number($('shot-azimuth').value) * Math.PI / 180, el = Number($('shot-elevation').value) * Math.PI / 180;
    placement.direction = [Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)]; render(); refresh(false);
  });
  for (const axis of ['x','y','z']) $('blast-'+axis).addEventListener('change', () => {
    if (!placement) return;
    const values = ['x','y','z'].map(a => Number($('blast-'+a).value));
    if (!values.every(Number.isFinite)) return;
    placement.blastPoint = values; render(); refresh(false);
  });
  for (const id of ['analysis-path','analysis-blast','analysis-burn','burn-contact','assume-penetration','spatial-scale','burn-refresh','burn-ignore']) $(id).addEventListener('change', () => { render(); refresh(false); });
  $('damage-time').addEventListener('input', renderTimeline);
  $('reset-placement').addEventListener('click', () => { reset(); refresh(); });
  $('clear-comparisons').addEventListener('click', () => { saved = []; persist(); renderSaved(); render(); });
  const settingIds = ['analysis-path','analysis-blast','analysis-burn','assume-penetration','burn-refresh','burn-ignore','burn-contact','damage-mode','distance','spatial-scale','pellets','damage-time','explosive-setting'];
  $('save-placement').addEventListener('click', () => {
    const { data, weapon, part } = context();
    if (saved.length >= 4 ) return;
    const settings = Object.fromEntries(settingIds.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
    saved.push({ version:1, arc:data.id, build:data.version.stats, weapon:weapon.id, part:part.id, name:weapon.name, configuration:weapon.configuration, target:partName(part), settings, placement:structuredClone(placement), history:structuredClone(history) });
    persist(); renderSaved(); render();
  });
  $('saved-comparisons').addEventListener('click', async event => {
    const button = event.target.closest('[data-load-placement]');
    if (!button) return;
    const s = saved[Number(button.dataset.loadPlacement)];
    if (context().data.id !== s.arc || !context().ready) await switchArc(s.arc);
    const { data, weapons, state, ready } = context();
    if (!ready || data.id !== s.arc || data.version.stats !== s.build || !weapons.some(w=>w.id===s.weapon) || !data.parts.some(p=>p.id===s.part) || !s.history.every(h=>data.parts.some(p=>p.id===h.id && removablePlate(p)))) {
      button.textContent = 'Setup unavailable for this version'; return;
    }
    equip(s.weapon);
    for (const id of settingIds) { if ($(id).type==='checkbox') $(id).checked=s.settings[id]; else $(id).value=s.settings[id]; }
    state.explosiveFlag = s.settings['explosive-setting']==='unknown'?null:s.settings['explosive-setting']==='on';
    history=structuredClone(s.history); state.removed=new Set(history.map(h=>h.id));
    clearAim(); if (s.placement) setAim(s.placement);
    select(s.part,true);
  });

  function clearAim() { placement=null; }
  function reset(arcSwitch=false) {
    clearAim();
    if (arcSwitch) { history=[]; overlayKey=''; for (const id of ['analysis-path','analysis-blast','analysis-burn','burn-contact','assume-penetration']) $(id).checked=false; $('analysis-options').open=false; }
    renderSaved(); render();
  }
  $('remove-plate').addEventListener('click', () => {
    const {part,state,ready} = context();
    if (!ready || state.removed.has(part.id) || !removablePlate(part)) return;
    history.push({id:part.id});
    state.removed.add(part.id);
    refresh();
    ($('remove-plate').hidden ? $('undo-plate') : $('remove-plate')).focus({preventScroll:true});
  });
  function restorePlate(all) {
    if (!history.length) return;
    history = all ? [] : history.slice(0,-1);
    context().state.removed = new Set(history.map(h=>h.id));
    refresh();
  }
  $('undo-plate').addEventListener('click',()=>restorePlate(false));
  $('restore-armor').addEventListener('click',()=>restorePlate(true));
  return { render, renderRankings, place, setAim, clearAim, reset, get placement(){return placement;}, get spatial(){return spatial;}, get events(){return events;}, get saved(){return saved;} };
}
