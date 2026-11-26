import { calculateDamage, damageFactor } from './combat.mjs';
import { analyzeMultiplier, displayPartName, formatMultiplier } from './damage-guide.mjs';
import { burnTimeline, fireApplications, cumulative, shotIntersections, sampleBlast, recipientKey } from './spatial-combat.mjs';
import { rankWeapons, weaponMetrics } from './weapon-performance.mjs';

import { compactConsequence, percentageChange } from './part-card.mjs';
import { memoizedAnalysis, removablePlate } from './target-setup.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => Number.isFinite(n) ? (n > 0 && n < 0.01 ? '<0.01' : n.toLocaleString('en', { maximumFractionDigits: 2 })) : 'Unknown';
const unresolved = reason => `<span class="unknown-value" tabindex="0" title="${esc(reason)}" aria-label="Unresolved: ${esc(reason)}">Unknown</span>`;
const metric = (n, reason) => Number.isFinite(n) ? num(n) : unresolved(reason);

export function createDashboard({ context, equip, select, refresh, switchArc }) {
  const storeKey = 'owl.arc.target-setups.v1';
  let placement = null, history = [], noTarget = false, saved = [], expanded = false, order = 'desc', spatial = [], events = [], overlayKey = '';
  try {
    const stored = JSON.parse(localStorage.getItem(storeKey));
    if (Array.isArray(stored)) saved = stored.filter(s => s?.version === 1 && Array.isArray(s.history) && s.settings && s.weapon && s.part).slice(0, 4);
  } catch { /* Storage is optional. */ }
  const persist = () => { try { localStorage.setItem(storeKey, JSON.stringify(saved)); } catch { /* Keep session saves. */ } };
  const options = () => ({ mode: $('damage-mode').value, distance: $('distance').value === '' ? NaN : Number($('distance').value), explosiveFlag: context().state.explosiveFlag });
  const partName = p => displayPartName(p, context().data.id);
  const unavailable = () => noTarget || context().state.removed.has(context().part.id);
  const enabled = () => {
    const { weapon } = context();
    return { path: weapon.channel !== 'explosive' && $('analysis-path').checked, blast: weapon.channel === 'explosive' && $('analysis-blast').checked, burn: !!weapon.burn && $('analysis-burn').checked };
  };

  function renderCard() {
    const { part, weapon, data, state, ready } = context();
    const removed = state.removed;
    $('armor-changes').hidden = !removed.size;
    $('armor-count').textContent = removed.size + (removed.size === 1 ? ' plate removed' : ' plates removed');
    $('remove-plate').hidden = unavailable() || !removablePlate(part) || !ready;
    if (unavailable()) {
      $('part-details').innerHTML = '<h2>' + (noTarget ? 'No target behind plate' : esc(partName(part)) + ' · Removed') + '</h2><p>Choose another surface or undo removal.</p>';
      return;
    }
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
    const hp = part.indestructibleTag ? '<strong title="Destruction tag only; damage and machine-health transfer are separate.">Indestructible</strong>' : esc(num(part.partHp ?? part.healthPool.configuredHp)) + (part.healthPool.kind === 'shared-frame' ? ' shared HP' : ' part HP');
    const inspected = state.damageType !== weapon.channel ? analyzeMultiplier(part,weapon,data,state.damageType,state.explosiveFlag) : null;
    const inspectedFactor = inspected?.scenarios.length && state.explosiveFlag === null ? inspected.scenarios.map(s=>formatMultiplier(s.factor)).join(' / ') + ' OFF / ON' : formatMultiplier(inspected?.factor);
    const factor = split ? response.scenarios.map(s => formatMultiplier(s.factor)).join(' / ') : formatMultiplier(response.factor);
    $('part-details').innerHTML = `<h2>${esc(partName(part))}</h2><p class="target-meta">${esc(part.resistanceGroup || 'Unassigned')} &middot; ${hp}</p>
      <div class="shot-readout"><strong>${esc(amount)}</strong><span>Part damage / shot<small>${esc(weapon.name)} &middot; ${esc(basis)}</small></span></div>
      <div class="response-readout"><strong>${esc(factor)}</strong> ${split ? 'OFF / ON response' : esc(percentageChange(response.factor))}</div>
      ${inspected ? '<small>Model: '+esc(state.damageType)+' response '+esc(inspectedFactor)+'</small>' : ''}
      ${effect ? '<p class="consequence">'+esc(effect)+'</p>' : ''}`;
  }
  function renderRankings() {
    const { data, part, weapons, weapon } = context();
    if (!part || !weapon) return;
    const more = $('more-metrics').open;
    $('ranking-context').textContent = unavailable() ? 'No active target' : 'Direct hit on ' + partName(part);
    if (unavailable()) { $('weapon-table').replaceChildren(); return; }
    const search = more ? $('comparison-search').value.toLowerCase() : '';
    const candidates = weapons.filter(w => (more && $('all-configurations').checked || !w.id.includes(':') || w.id === weapon.id) && (w.name+' '+w.configuration).toLowerCase().includes(search));
    const rank = $('ranking-metric').value;
    const by = more || ['shot','firingDps'].includes(rank) ? rank : 'shot';
    const rows = rankWeapons(candidates.map(w => ({ weapon: w, metrics: weaponMetrics(part, w, data.damageModel.data, {
      ...options(), mode: w.channel === 'explosive' ? 'baseline' : options().mode,
      pellets: w.id === weapon.id ? Number($('pellets').value) : w.projectiles
    }) })), by, order);
    const shown = !expanded && !search ? rows.slice(0,3) : rows.slice();
    const equipped = rows.find(r => r.weapon.id === weapon.id);
    if (equipped && !shown.includes(equipped)) shown.push(equipped);
    const columns = [['shot','Damage / shot'],['firingDps','Firing DPS'], ...(more ? [['sustainedDps','Sustained DPS'],['magazineDamage','Damage / mag'],['frameDamage','ARC health'],['armorMultiplier','Armor'],['weakpointMultiplier','Weak point'],['armorPropagationMultiplier','Propagation']] : [])];
    const maximum = Math.max(1,...rows.map(r=>r.metrics.shot || 0));
    $('weapon-table').innerHTML = '<table><thead><tr><th>Weapon</th>' + columns.map(([key,label])=>`<th aria-sort="${key === by ? order === 'desc' ? 'descending' : 'ascending' : 'none'}"><button data-sort="${key}">${label}</button></th>`).join('') + '</tr></thead><tbody>' + shown.map(({weapon:w,metrics:m})=>
      `<tr class="${w.id === weapon.id ? 'equipped-row' : ''}" data-weapon-row="${esc(w.id)}"><td><button data-equip="${esc(w.id)}" aria-label="Equip ${esc(w.name)} ${esc(w.configuration)}">${esc(w.name)}</button> <small>${esc(w.configuration)}${w.id === weapon.id ? ' · Equipped' : ''}</small></td>${columns.map(([key])=>`<td>${metric(m[key],key==='frameDamage' ? part.frameTransfer.reason : m.reasons.join(' '))}${key==='shot' && Number.isFinite(m.shot) ? '<i class="weapon-bar"><i style="width:'+100*m.shot/maximum+'%"></i></i>' : ''}</td>`).join('')}</tr>`
    ).join('') + '</tbody></table>';
    $('expand-weapons').textContent = expanded ? 'Show top 3' : 'Show all ' + rows.length;
    $('expand-weapons').setAttribute('aria-expanded',expanded);
    $('ranking-direction').textContent = order === 'desc' ? 'High to low' : 'Low to high';
  }
  const trace = memoizedAnalysis((viewer, aim, removed) => viewer.traceShot(aim.point, aim.direction, removed));
  const samples = memoizedAnalysis((viewer, aim, radius, removed) => viewer.blastSamples(aim.point, radius, removed));
  const ticks = memoizedAnalysis((burn, factor) => burnTimeline(burn, burn.lifetime === null ? [0] : fireApplications(burn), { refresh: $('burn-refresh').checked, factor }));
  function renderSpatial() {
    const { weapon, data, viewer, state, ready } = context();
    const flags = enabled(), target = ready && !unavailable();
    const usePath = !!(target && placement && flags.path), useBlast = !!(target && placement && flags.blast);
    const radius = weapon.blast?.radiusMeters * Number($('spatial-scale').value);
    const validRadius = Number.isFinite(radius) && radius > 0;
    const geometryKey = [data.id, [...state.removed]];
    const blastAim = placement && {...placement, point:placement.blastPoint ?? placement.point};
    const hits = trace(usePath, [...geometryKey,placement?.point,placement?.direction],viewer,placement,state.removed);
    const surfaceSamples = samples(useBlast && validRadius, [...geometryKey,blastAim?.point,radius],viewer,blastAim,radius,state.removed);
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
    noTarget=false;
    placement = structuredClone(hit);
    const [x,y,z] = placement.direction;
    $('shot-azimuth').value = Math.atan2(x,z) * 180 / Math.PI;
    $('shot-elevation').value = Math.asin(y) * 180 / Math.PI;
    ['x','y','z'].forEach((axis,i) => { $('blast-'+axis).value = Number((placement.blastPoint ?? placement.point)[i].toFixed(3)); });
  }
  function place(hit) { setAim(hit); render(); refresh(false); }

  function renderSaved() {
    $('saved-comparisons').hidden = !saved.length;
    $('saved-comparisons').innerHTML = saved.map((s,i)=>`<article class="saved-card panel"><strong>${esc(s.name)} · ${esc(s.configuration)}</strong><p>${esc(s.arc)} / ${esc(s.target)} · ${s.history.length} plates removed</p><button data-load-placement="${i}">Load setup</button></article>`).join('');
  }

  function render() {
    if (!context().part) return;
    renderSpatial(); renderCard(); renderRankings();
    $('azimuth-value').textContent = `${$('shot-azimuth').value}\u00b0`; $('elevation-value').textContent = `${$('shot-elevation').value}\u00b0`;
  }

  $('more-metrics').addEventListener('toggle', renderRankings);
  $('configuration').addEventListener('change', () => equip($('configuration').value));
  $('comparison-search').addEventListener('input', renderRankings);
  $('ranking-metric').addEventListener('change', renderRankings);
  $('all-configurations').addEventListener('change', renderRankings);
  $('ranking-direction').addEventListener('click', () => { order = order === 'desc' ? 'asc' : 'desc'; renderRankings(); });
  $('expand-weapons').addEventListener('click', () => { expanded = !expanded; renderRankings(); });
  $('weapon-table').addEventListener('click', event => {
    const button = event.target.closest('[data-equip]'), sort = event.target.closest('[data-sort]');
    const row = event.target.closest('[data-weapon-row]');
    if (button || row) equip(button?.dataset.equip || row.dataset.weaponRow);
    if (sort) { if ($('ranking-metric').value === sort.dataset.sort) order = order === 'desc' ? 'asc' : 'desc'; $('ranking-metric').value = sort.dataset.sort; renderRankings(); }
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
    if (saved.length >= 4 || unavailable()) return;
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

  function clearAim() { placement=null; noTarget=false; }
  function reset(arcSwitch=false) {
    clearAim();
    if (arcSwitch) { history=[]; overlayKey=''; for (const id of ['analysis-path','analysis-blast','analysis-burn','burn-contact','assume-penetration']) $(id).checked=false; $('analysis-options').open=false; }
    renderSaved(); render();
  }
  $('remove-plate').addEventListener('click', () => {
    const {part,state,viewer,ready} = context();
    if (!ready || unavailable() || !removablePlate(part)) return;
    history.push({id:part.id, aim:structuredClone(placement)});
    state.removed.add(part.id);
    const next = placement && viewer.surfaceBehind(placement,state.removed);
    noTarget=!!placement && !next;
    if (next) setAim({...placement,point:next.point,blastPoint:null});
    select(next?.id ?? part.id,true);
    ($('remove-plate').hidden ? $('undo-plate') : $('remove-plate')).focus({preventScroll:true});
  });
  function restorePlate(all) {
    if (!history.length) return;
    const first = all ? history[0] : history.at(-1);
    history = all ? [] : history.slice(0,-1);
    context().state.removed = new Set(history.map(h=>h.id));
    clearAim(); if (first.aim) setAim(first.aim);
    select(first.id,true); $('remove-plate').focus({preventScroll:true});
  }
  $('undo-plate').addEventListener('click',()=>restorePlate(false));
  $('restore-armor').addEventListener('click',()=>restorePlate(true));
  return { render, renderRankings, place, setAim, clearAim, reset, get placement(){return placement;}, get spatial(){return spatial;}, get events(){return events;}, get saved(){return saved;} };
}
