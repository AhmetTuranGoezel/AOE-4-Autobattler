import { GROUP_COLORS, calculateDamage, visiblePart } from './combat.mjs';
import { analyzeMultiplier, DAMAGE_TYPES, MULTIPLIER_COLORS, formatMultiplier, destructionPreview, groupParts, displayPartName } from './damage-guide.mjs';
import { guideSteps } from './machine-guides.mjs';
import { percentageChange } from './part-card.mjs';
import { createDashboard } from './dashboard.mjs';
import { technicalPart } from './spatial-combat.mjs';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const number = value => value === null || value === undefined || !Number.isFinite(value) ? 'Unknown' : value.toLocaleString('en', { maximumFractionDigits: 3 });
const json = value => escape(JSON.stringify(value, null, 2));
const badge = (label, type = '') => `<span class="badge ${type}">${escape(label)}</span>`;
const stat = (value, label) => `<div class="stat"><strong>${escape(value)}</strong><small>${escape(label)}</small></div>`;
const fact = (label, value) => `<div class="fact"><span>${escape(label)}</span>${value}</div>`;
let catalog, data, observations, review, weapons, weaponEvidence, viewer, dashboard, loadSequence = 0, modelReady = false;
const defaults = () => ({ selected: null, mode: 'damage', damageType: 'physical', explosiveFlag: null, highlighted: new Set(), affected: new Set(), hidden: new Set(), removed: new Set(), previewHidden: new Set(), isolated: false, reveal: false, cutaway: false, cutPosition: 0, explode: 0 });
let state = defaults();
let hovered = null, tooltipTarget = null;
const cameraViews = new Map(), disclosure = new Map();
const selectedWeapon = () => weapons?.find(w => w.id === $('configuration').value);

function shotOptions() {
  return { mode: $('damage-mode').value, distance: $('distance').value === '' ? NaN : Number($('distance').value), pellets: Number($('pellets').value) };
}

function hideShotTooltip() {
  if ($('hover-preview')) $('hover-preview').hidden = true;
  if (state.hovered) { state.hovered = null; viewer?.update(state, selectedWeapon()); }
  hovered = null;
  $('shot-tooltip').hidden = true;
  tooltipTarget?.removeAttribute('aria-describedby');
  tooltipTarget = null;
}

function showShotTooltip(id, point, target = $('model-canvas'), refresh = false) {
  const part = modelReady && data?.parts.find(p => p.id === id);
  const weapon = selectedWeapon();
  if (!part || !weapon || !point || state.removed.has(id) || id === state.selected) { hideShotTooltip(); return; }
  const box = $('hover-preview');
  if (refresh || hovered?.id !== id) {
    const result = calculateDamage(part, weapon, data.damageModel.data, { ...shotOptions(), explosiveFlag: state.explosiveFlag });
    box.innerHTML = `<strong>Hover: ${escape(displayPartName(part, data.id))}</strong><br>${number(result.damage)} part damage &middot; ${part.indestructibleTag ? 'Indestructible' : `${number(part.partHp)} HP`} &middot; ${escape(part.resistanceGroup || 'Unassigned')}`;
    box.dataset.part = id;
    state.hovered = id; viewer?.update(state, weapon);
  }
  if (tooltipTarget !== target) tooltipTarget?.removeAttribute('aria-describedby');
  tooltipTarget = target;
  target?.setAttribute('aria-describedby', 'hover-preview');
  hovered = { id, point, target };
  box.hidden = false;
}

async function fetchJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

function sourceLink(source, label) {
  if (!source) return '';
  const path = source.file || source;
  return `<a href="https://github.com/Teralix42/ArcRaidersAssets/blob/${catalog.commit}/${path.split('/').map(encodeURIComponent).join('/')}" target="_blank" rel="noopener">${escape(label || path)}</a>`;
}

function selectPart(id, fromModel = false, hit = null) {
  if (!data?.parts.some(p => p.id === id)) return;
  state.selected = id;
  if (!fromModel) dashboard?.clearAim();
  if (hit) dashboard?.setAim(hit);
  state.previewHidden.clear();
  history.replaceState(null, '', `#${data.id}/${encodeURIComponent(id)}`);
  const panel = document.querySelector('.details-panel');
  panel.scrollTop = 0;
  renderParts(); renderDetails(); renderDamage(); dashboard?.render(); updateView();
  if (fromModel) {
    $('part-search').value = '';
    const filter = $('part-filter').value;
    if (!['all', 'visible', data.parts.find(p => p.id === id).resistanceGroup].includes(filter)) $('part-filter').value = 'visible';
    renderParts();
    const list = $('part-list'), button = list.querySelector('[aria-pressed="true"]');
    if (button) {
      const bounds = list.getBoundingClientRect(), item = button.getBoundingClientRect();
      const delta = item.top < bounds.top ? item.top - bounds.top : item.bottom > bounds.bottom ? item.bottom - bounds.bottom : 0;
      if (delta) list.scrollBy({ top: delta, behavior: 'instant' });
    }
  }
}

function renderParts() {
  if (!data) return;
  const search = $('part-search').value.toLowerCase().trim(), filter = $('part-filter').value;
  const parts = data.parts.filter(p => `${displayPartName(p, data.id)} ${p.name} ${p.id} ${p.resistanceGroup || ''} ${p.tags.join(' ')}`.toLowerCase().includes(search) &&
    ($('include-technical').checked || !technicalPart(p)) &&
    (filter === 'visible' || filter === 'all' || filter === 'unknown' && !p.resistanceGroup || p.resistanceGroup === filter));
  $('part-count').textContent = `${parts.length} parts`;
  const activeId = document.activeElement?.dataset?.part;
  $('part-list').querySelectorAll('details[data-group]').forEach(d => disclosure.set(d.dataset.group, d.open));
  const partButton = p => {
    const shown = visiblePart(p, state), status = state.removed.has(p.id) ? 'Removed' : !p.geometry ? 'Technical record' : shown ? '' : 'Hidden';
    const analysis = analyzeMultiplier(p, selectedWeapon(), data, state.damageType, state.explosiveFlag);
    const color = state.mode === 'hitzones' ? GROUP_COLORS[p.resistanceGroup] || GROUP_COLORS.Unknown : analysis.color;
    return `<button class="part-button${!shown ? ' is-hidden' : ''}" data-part="${escape(p.id)}" aria-pressed="${p.id === state.selected}"><i class="dot" style="background:${color}" aria-hidden="true"></i><span class="part-label">${escape(displayPartName(p, data.id))}${p.indestructibleTag || status ? `<small>${p.indestructibleTag ? 'Indestructible' : escape(status)}</small>` : ''}</span></button>`;
  };
  $('part-list').innerHTML = groupParts(parts).map(region => {
    const regionKey = `${data.id}/region/${region.name}`;
    const regionOpen = disclosure.get(regionKey) !== false || region.families.some(f => f.parts.some(p => p.id === state.selected));
    return `<details class="part-region" data-group="${escape(regionKey)}" ${regionOpen ? 'open' : ''}><summary>${escape(region.name)}</summary>${region.families.map(family => {
      if (family.parts.length === 1) return partButton(family.parts[0]);
      const key = `${data.id}/${family.key}`;
      const open = search || family.parts.some(p => p.id === state.selected) || disclosure.get(key);
      return `<details class="part-family" data-group="${escape(key)}" ${open ? 'open' : ''}><summary>${escape(family.name)} <small>${family.parts.length} similar</small></summary>${family.parts.map(partButton).join('')}</details>`;
    }).join('')}</details>`;
  }).join('') || '<p class="muted">No matching parts. Clear search or choose All parts.</p>';
  if (activeId) [...$('part-list').querySelectorAll('button')].find(b => b.dataset.part === activeId)?.focus({ preventScroll: true });
}

function selectedPart() { return data?.parts.find(p => p.id === state.selected); }

function renderDetails() {
  const part = selectedPart();
  if (!part || !$('more-details').open) return;
  const active = $('part-evidence').contains(document.activeElement) || $('type-comparison').contains(document.activeElement) ? document.activeElement : null;
  const focusedType = active?.dataset.compareType, focusedPreview = active?.id === 'preview-break';
  const weapon = selectedWeapon(), result = analyzeMultiplier(part, weapon, data, state.damageType, state.explosiveFlag);
  const opened = new Set([...$('part-evidence').querySelectorAll('details[open]')].map(d => d.dataset.detail));
  const keep = name => opened.has(name) ? 'open' : '';
  const names = ids => ids.map(id => data.parts.find(p => p.id === id)?.name || id).join(', ');
  const events = part.chainDestruction.map(event => `<p>${event.trigger.bHealthThresholdTrigger ? `At ${number(event.trigger.HealthThreshold * 100)}% remaining HP` : 'Conditional trigger'}: destroys <strong>${escape(names(event.destinations))}</strong>. ${sourceLink(event.source, 'Rule')}</p>`).join('');
  const stuns = part.stunPropagation.map(rule => `<p>Stun propagation to ${escape(names(rule.destinations)) || 'an unresolved target'}. This does not change electric damage resistance.</p>`).join('');
  const groupEvents = part.otherConsequences.events.map(event => `<p>Health-group destruction: <strong>${number(event.destructionDamage)} extra damage</strong>. The group must be destroyed; this is not added to ordinary shots. Parent destination unresolved. ${sourceLink(event.source, 'Group rule')}</p>`).join('');
  const observedRear = data.id === 'bastion' && part.id === 'Weakpoint_02' ? observations.arcs.Bastion?.hitzones.find(row => /can+ister/i.test(row.name)) : null;
  const comparison = Object.entries(DAMAGE_TYPES).filter(([type]) => type !== state.damageType).map(([type, label]) => {
    const a = analyzeMultiplier(part, weapon, data, type, type === 'explosive' ? state.explosiveFlag : null);
    const value = type === 'explosive' && state.explosiveFlag === null ? a.scenarios.map(s => formatMultiplier(s.factor)).join(' / ') : formatMultiplier(a.factor);
    return `<tr style="--factor-color:${a.color}"><td><button data-compare-type="${type}">${label}</button></td><td><strong>${value}</strong>${type === 'explosive' ? `<small>${state.explosiveFlag === null ? 'OFF / ON scenarios' : `${state.explosiveFlag ? 'ON' : 'OFF'} scenario`}</small>` : ''}</td><td>${type === 'explosive' && state.explosiveFlag === null ? 'Setting unknown' : percentageChange(a.factor)}</td></tr>`;
  }).join('');
  const hp = part.indestructibleTag ? 'Indestructible-tagged. This does not establish zero surface damage or zero machine-health transfer.'
    : part.healthPool.kind === 'shared-frame' ? `${number(part.healthPool.configuredHp)} shared Frame HP; no independent limb HP`
    : `<span>Part HP:</span> <strong>${number(part.partHp)}</strong>${part.partHp >= data.frameHp ? '<small>Local setting, not an additional machine-health pool.</small>' : ''}`;
  const breakdown = `<p>Part ${escape(part.resistanceGroup || 'unknown')} response: <strong>${formatMultiplier(result.base)}</strong>.</p>${result.modifierApplies ? `<p>${escape(result.modifierLabel)}: <strong>${formatMultiplier(result.modifier)}</strong>.</p><p>${formatMultiplier(result.base)} &times; ${formatMultiplier(result.modifier)} = <strong>${formatMultiplier(result.factor)}</strong>${result.capped ? ' (capped at 1\u00d7)' : ''}.</p>` : '<p>No weapon bullet modifier applies to this response.</p>'}
    <p>Armor-only modifiers do not apply to Sturdy. ARC weak-point modifiers are not Raider headshot multipliers. Ammo type and the displayed penetration rating are not calculation factors.</p>`;
  $('type-comparison').innerHTML = `<table class="comparison-table"><thead><tr><th>Other types</th><th>Multiplier</th><th>Change</th></tr></thead><tbody>${comparison}</tbody></table>`;
  $('part-evidence').innerHTML = `<p>${hp}</p>
    <details data-detail="breakdown" ${keep('breakdown')}><summary>Why this multiplier?</summary><div class="breakdown">${breakdown}</div></details>
    <details data-detail="effects" ${keep('effects')}><summary>Destruction, exposure &amp; extra damage</summary><div class="breakdown">${events}${stuns}${groupEvents}${!events && !groupEvents ? '<p>Destruction effect not established.</p>' : ''}
      <button id="preview-break" ${!destructionPreview(part).length || !modelReady ? 'disabled' : ''} aria-pressed="${state.previewHidden.size > 0}">Preview explicit rule targets</button>
      <p>Gameplay preview hides only named game-rule targets at the stated trigger. Attached meshes and shared armor breaks are not inferred from model hierarchy.${data.id === 'rocketeer' ? ' Rocketeer plate removal and thruster destruction are separate; its takedown conditions are unresolved.' : ''}</p>
      ${observedRear ? `<p>${badge('Observed / unverified', 'observed')} Rear canister: ${number(observedRear.breakDamage)} extra Break DMG. Measurement version and conditions unknown.</p>` : ''}
      <p>Extra part Break DMG: ${number(part.breakDamage)}. Part HP, the hit's normal damage and conditional group-event damage are separate.</p>
      <p>${escape(part.obstructionStatus)}</p></div></details>
    <details data-detail="technical" ${keep('technical')}><summary>Technical details &amp; evidence</summary><p><code>${escape(part.id)}</code></p>${fact('Configured local part HP', number(part.partHp))}${fact('Machine HP', number(data.frameHp))}${fact('Health pool', escape(part.healthPool.reason))}${fact('Damage reaching machine health', escape(part.frameTransfer.reason))}
      ${part.unknowns.map(s => `<p class="notice">${escape(s)}</p>`).join('')}<div class="technical-links">${sourceLink(part.tagSource, 'Part tags / assembly')}${sourceLink(part.resistanceSource, 'Resistance assignment')}${sourceLink(part.hpRules[0]?.source, 'Health assignment')}${sourceLink(weapon.displayEvidence?.arcPenetration, 'In-game ARC penetration label')}${sourceLink(weapon.displayEvidence?.ammoType, 'In-game ammo category')}${sourceLink(`Stats/ARC/${data.name}.md`, 'Maintainer interpretation')}</div>
      <p>Classification and HP are ${escape(part.evidence)}. Multipliers use the recovered script interpretation; unpublished defaults remain labeled. Model hierarchy and visualization layer settings are not destruction rules. ProbabilityOfBreakingOff is not damage, an HP threshold or a per-bullet chance.</p><pre>${json({ version: data.version, part, weapon })}</pre></details>`;
  $('preview-break')?.addEventListener('click', () => {
    if (state.previewHidden.size) state.previewHidden.clear();
    else { state.isolated = false; destructionPreview(part).forEach(id => state.previewHidden.add(id)); }
    renderParts(); renderDetails(); updateView();
  });
  if (focusedType) document.querySelector(`[data-damage-type="${state.damageType}"]`)?.focus({ preventScroll: true });
  if (focusedPreview) $('preview-break')?.focus({ preventScroll: true });
}

function renderDamage() {
  const part = selectedPart(), weapon = selectedWeapon();
  if (!part || !weapon) return;
  const mode = $('damage-mode').value;
  $('distance').disabled = mode !== 'distance' || weapon.channel === 'explosive';
  if (!$('more-details').open) return;
  const options = shotOptions();
  const result = calculateDamage(part, weapon, data.damageModel.data, options);
  if (weapon.channel === 'explosive') {
    const off = calculateDamage(part, weapon, data.damageModel.data, { ...options, explosiveFlag: false });
    const on = calculateDamage(part, weapon, data.damageModel.data, { ...options, explosiveFlag: true });
    $('damage-results').innerHTML = `<div class="scenario"><strong>Explosive setting OFF scenario:</strong> ${number(off.damage)} damage to this part.</div><div class="scenario"><strong>Explosive setting ON scenario:</strong> ${number(on.damage)} damage to this part.</div><p class="notice">Live setting unknown. These scenarios assume full blast exposure, not verified final shot damage. Shooter distance is not blast distance.</p>`;
  } else {
    $('damage-results').innerHTML = `<p>${escape(weapon.name)} fires bullets. Elemental inspection does not alter its damage type.</p><div class="damage-results">${stat(number(result.damage), `Part damage / shot${mode === 'distance' ? ` at ${number(options.distance)} m` : ' / range ignored'}`)}${stat(number(result.frameDamage), 'Damage reaching machine health')}</div>
      <p class="muted">${number(weapon.baseDamage)} weapon damage &times; ${formatMultiplier(result.factor)} part response &times; ${number(result.falloff)} range factor &times; ${number(options.pellets)} projectile(s).</p>
      <p class="muted">Frame transfer and actual shots to break or kill are not established. Pellet hits assume the same surface before destruction changes the target.</p>${result.reasons.map(s => `<p class="muted">${escape(s)}</p>`).join('')}`;
  }
  $('damage-results').insertAdjacentHTML('beforeend', `<details><summary>Calculation evidence &amp; limits</summary><p>${sourceLink('Stats/ARC/Damage_Model.md', 'Recovered damage rules')}. The underlying script cache is not published; absent native defaults are labeled in the weapon record. Conditional arithmetic hit counts in raw records are not verified shots-to-break.</p><pre>${json({ weapon, model: data.damageModel, result })}</pre></details>`);
  if (hovered) showShotTooltip(hovered.id, hovered.point, hovered.target, true);
}

function updateView() {
  hideShotTooltip();
  const part = selectedPart();
  viewer?.update(state, selectedWeapon());
  $('display-mode').value = state.mode;
  document.querySelectorAll('[data-damage-type]').forEach(b => b.setAttribute('aria-pressed', b.dataset.damageType === state.damageType));
  $('explosive-control').hidden = state.damageType !== 'explosive' && selectedWeapon()?.channel !== 'explosive';
  $('explosive-setting').value = state.explosiveFlag === null ? 'unknown' : state.explosiveFlag ? 'on' : 'off';
  $('channel-note').textContent = state.damageType === 'physical' ? 'Part damage after this weapon\'s ARC modifiers. Range does not change this resistance multiplier.'
    : state.damageType === 'explosive' ? 'Explosive response / the live setting is unknown. Choose a labeled scenario to color the model.'
    : `${DAMAGE_TYPES[state.damageType]} response only / weapon bullet modifiers do not apply. This does not give your weapon elemental damage.`;
  const weapon = selectedWeapon();
  $('weapon-info').innerHTML = `<strong>${escape(weapon.ammoType || 'Unknown')} ammo</strong> &middot; ${escape(weapon.arcPenetration || 'Unknown')} ARC penetration`;
  $('damage-types').title = $('channel-note').textContent;
  const weakIds = data.parts.filter(p => p.geometry && ['WeakPoint', 'Critical'].includes(p.resistanceGroup)).map(p => p.id);
  $('show-weak-points').disabled = !modelReady || !weakIds.length;
  $('show-weak-points').setAttribute('aria-pressed', weakIds.length > 0 && weakIds.every(id => state.highlighted.has(id)));
  const labels = { increased: 'Increased >1\u00d7', normal: 'Normal 1\u00d7', reduced: 'Reduced \u22640.5\u00d7', zero: 'Verified zero', unknown: 'Unknown' };
  $('legend').innerHTML = state.mode === 'original' ? '<span>Original materials / compare damage in the part panel</span>'
    : Object.entries(state.mode === 'hitzones' ? GROUP_COLORS : MULTIPLIER_COLORS).map(([name, color]) => `<span><i class="dot" style="background:${color}"></i>${escape(state.mode === 'hitzones' ? name : labels[name])}</span>`).join('');
  if (state.mode === 'damage') $('legend').innerHTML = '<span><i class="dot" style="background:#ef8337"></i>\u22640.5\u00d7</span><span><i class="dot" style="background:#5596d6"></i>0.5\u20131\u00d7</span><span><i class="dot" style="background:#b6c7da"></i>1\u00d7</span><span><i class="dot" style="background:#48dfb7"></i>1\u20131.5\u00d7</span><span><i class="dot" style="background:#ed68a8"></i>>1.5\u00d7</span><span><i class="dot" style="background:#777e8c"></i>Unknown</span>';
  for (const name of ['isolate', 'reveal', 'cutaway']) $(name).setAttribute('aria-pressed', name === 'isolate' ? state.isolated : state[name]);
  for (const name of ['isolate', 'hide-part', 'focus-part']) $(name).disabled = !part?.geometry || !modelReady;
  $('hide-part').textContent = state.hidden.has(state.selected) ? 'Show part' : 'Hide part';
  $('cutaway-control').hidden = !state.cutaway;
  $('explode-value').textContent = `${Math.round(state.explode * 100)}%`;
  $('selection-label').textContent = part ? `${displayPartName(part, data.id)}${!part.geometry ? ' / no visible geometry' : !visiblePart(part, state) ? ' / hidden' : ''}` : 'Choose a part';
  const statuses = [state.reveal ? 'Armor hidden for inspection only; underlying parts are not destroyed.' : '',
    state.isolated ? 'Part isolated.' : '', state.hidden.size ? `${state.hidden.size} manually hidden.` : '', state.previewHidden.size ? `Rule preview: ${state.previewHidden.size} targets hidden at the stated trigger.` : '', state.cutaway ? 'Visual cutaway.' : '', state.explode ? 'Illustrative offsets.' : '', state.highlighted.size ? `${state.highlighted.size} guide targets outlined through covers.` : ''];
  $('view-status').textContent = statuses.filter(Boolean).join(' ') || 'No inspection changes.';
}

function restore() {
  const { selected, mode, damageType, explosiveFlag } = state;
  state = { ...defaults(), selected, mode, damageType, explosiveFlag, removed: state.removed };
  $('explode').value = 0; $('cut-position').value = 0;
  renderParts(); renderDetails(); renderGuide(); updateView(); dashboard?.render(); viewer?.update(state, selectedWeapon());
}

function renderGuide() {
  const focusedStep = document.activeElement?.dataset.guideStep;
  const steps = guideSteps(data);
  $('arc-hint').textContent = steps[0]?.title || '';
  $('guide-targets').innerHTML = steps.slice(0, 2).map((s, i) => `<button data-guide-short="${i}" title="${escape(s.title)}" ${s.parts.length ? '' : 'disabled'}>Target ${i+1}</button>`).join('');
  $('machine-guide').innerHTML = steps.map((s, i) => `<div class="guide-step"><span class="step-number">${i + 1}</span><div><strong>${escape(s.title)}</strong><p>${escape(s.text)}</p><button data-guide-step="${i}" aria-pressed="${s.parts.length > 0 && s.parts.every(id => state.highlighted.has(id))}" ${!s.parts.length ? 'disabled' : ''}>Highlight targets${s.evidence === 'inspection' ? ' / inspection' : ''}</button></div></div>`).join('');
  $('guide-evidence').innerHTML = steps.map((s, i) => {
    const sources = new Map();
    for (const id of s.parts) {
      const p = data.parts.find(p => p.id === id);
      for (const source of [p.tagSource, p.resistanceSource, ...p.hpRules.map(r => r.source), ...p.chainDestruction.map(r => r.source), ...p.stunPropagation.map(r => r.source), ...p.otherConsequences.events.map(r => r.source)].filter(Boolean)) sources.set(`${source.file}/${source.property}`, source);
    }
    return `<details><summary>${i + 1}. ${escape(s.title)} / ${s.evidence === 'inspection' ? 'visual inspection + extracted assignments' : 'extracted assignments / rules'}</summary><p>Target order is editorial advice; multipliers use recovered rules, not a verified kill simulation. No model-parent relationship is treated as exposure, health sharing or destruction.</p>${[...sources.values()].map(source => `<p>${sourceLink(source, source.property)}</p>`).join('')}</details>`;
  }).join('');
  if (focusedStep !== undefined) $('machine-guide').querySelector(`[data-guide-step="${focusedStep}"]`)?.focus({ preventScroll: true });
}

function refreshAnalysis() {
  renderParts(); renderDetails(); renderDamage(); dashboard?.render(); updateView();
  renderWeaponEvidence();
}

function renderWeaponEvidence() {
  const element = $('weapon-extraction-evidence');
  if (element && weaponEvidence) element.innerHTML = `<pre>${json(weaponEvidence.profiles[selectedWeapon().id])}</pre>`;
}

function equipWeapon(id) {
  const weapon = weapons.find(w => w.id === id);
  if (!weapon) return;
  $('weapon').value = weapon.name;
  $('configuration').innerHTML = weapons.filter(w => (w.weaponId || w.id) === (weapon.weaponId || weapon.id)).map(w => `<option value="${escape(w.id)}">${escape(w.configuration)}</option>`).join('');
  $('configuration').value = id;
  $('pellets').max = weapon.projectiles; $('pellets').value = weapon.projectiles;
  state.damageType = weapon.channel;
  refreshAnalysis();
}

function setDamageType(type) {
  if (!DAMAGE_TYPES[type]) return;
  state.damageType = type;
  state.mode = 'damage';
  refreshAnalysis();
}

function renderEvidence() {
  const coverage = data.coverage;
  $('coverage-summary').textContent = `${coverage.gameParts} game records / ${coverage.partsWithGeometry} visible parts / ${number(coverage.exportFaces)} faces mapped`;
  $('evidence-content').innerHTML = `<p>${badge('extracted configuration', 'extracted')} Tags, health rules and resistance groups come from exported game definitions. ${badge('calculated', 'calculated')} Numeric resistance factors and formulas are the maintainer's recovered script interpretation. ${badge('observed', 'observed')} Your findings remain a separate comparison dataset.</p>
    <p>Stats: <strong>${escape(data.version.stats)}</strong>. Model: <strong>${escape(data.version.model)}</strong>. Embedded inspector: <strong>${escape(data.version.embeddedInspector)}</strong>. ${escape(data.version.caveat)}</p>
    <p>Upstream commit: <code>${escape(catalog.commit)}</code> ${sourceLink('README.md', 'archive and version statement')}.</p>
    <div class="table-scroll"><table class="coverage-table"><thead><tr><th>ARC</th><th>Game records</th><th>Visible parts</th><th>Mapped faces</th><th>Known HP / records</th><th>Unmapped parts / surfaces</th></tr></thead><tbody>${catalog.arcs.map(a => `<tr><td>${escape(a.name)}</td><td>${a.coverage.gameParts}</td><td>${a.coverage.partsWithGeometry}</td><td>${number(a.coverage.exportFaces)} / ${number(a.coverage.sourceFaces)}</td><td>${a.coverage.partHpKnown} / ${a.coverage.records}</td><td>${a.coverage.unmappedGameParts.length} / ${a.coverage.unmappedSurfaces.length}</td></tr>`).join('')}</tbody></table></div>
    <p><a href="data/coverage/${data.id}.json" download>Current ARC coverage report</a> &middot; <a href="${data.mapping}" download>Geometry mapping</a> &middot; <a href="data/upstream-lock.json" download>Source snapshot lock</a> &middot; <a href="data/evidence/index.json">Local evidence index</a></p>
    ${coverage.warnings.map(w => `<p class="notice">Source warning: ${escape(w.warning)} <code>${escape(w.source_path)}</code></p>`).join('')}
    ${data.gaps.map(g => `<p class="muted">${escape(g)}</p>`).join('')}
    <details><summary>Nonvisual records, exclusions &amp; rule details</summary><pre>${json({ coverage, healthRules: data.healthRules, components: data.components, damageModelEvidence: data.damageModel.status })}</pre></details>`;
  $('combat-evidence').innerHTML = '<p><a href="data/weapon-coverage.json">Weapon configuration coverage</a> &middot; <a href="data/transfer-audit.json">Health transfer / missing base-asset audit</a> &middot; <a href="data/spatial-calibration.json">Blender unit audit</a></p><p>Shot lines intersect rendered geometry, not exact game collision. Jupiter attenuation is optional and applies once per distinct recipient only in the labeled eligibility scenario. Blast uses 24 area-weighted triangle samples per material primitive, render-mesh occlusion, estimated 1 unit/m calibration and constant inner-curve extrapolation. Samples are not exact collision tests. Hide, cutaway, isolation and separated views do not alter the combat assembly.</p><p>Burn charts assume continuous contact, one ARC recipient, first application at 0 s and an exclusive expiry boundary. Duration refresh can be toggled. Launcher fire lasts 4 s; applications occur every 0.5 s; burning ticks every 0.1 s. Native target identity, omitted duration-refresh defaults and ground-fire overlap are unavailable. Hit effects with bIgnoreHitDamageMultipliers=true bypass class multipliers. No burn is multiplied by magazine size. Firing DPS is provided only for an established ordinary single-projectile cadence; exact reload-cycle consumers, charge and burst scheduling remain unavailable.</p>';
}

function renderObservations() {
  const arc = $('observation-arc').value;
  const rows = observations.arcs[arc]?.hitzones || [];
  $('observation-table').innerHTML = `<table class="observation-table"><thead><tr><th>Observed hitzone</th><th>Extra Break DMG</th>${observations.weapons.map(w => `<th>${escape(w)}<br>Damage / multiplier</th>`).join('')}</tr></thead><tbody>${rows.map((row, rowIndex) => `<tr><td>${escape(row.name)}${row.notes ? `<br><small>${escape(row.notes)}</small>` : ''}</td><td>${number(row.breakDamage)}</td>${row.weapons.map((cell, weaponIndex) => {
    const issue = review.find(r => r.arc === arc && r.rowIndex === rowIndex && r.weaponIndex === weaponIndex);
    return `<td class="${issue ? 'unverified-cell' : ''} ${cell.damage < 0 ? 'negative-cell' : ''}">${number(cell.damage)} / ${cell.multiplier === null ? 'Unknown' : `${number(cell.multiplier)}x`}${issue ? `<details><summary>Unverified entry</summary>${issue.reasons.map(escape).join(' ')}</details>` : ''}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table>`;
}

async function switchArc(id, desiredPart = null) {
  const entry = catalog.arcs.find(arc => arc.id === id);
  if (!entry) return;
  const previousView = modelReady ? viewer?.cameraView() : null;
  if (previousView && data) cameraViews.set(data.id, previousView);
  const { mode, damageType, explosiveFlag } = state;
  const sequence = ++loadSequence;
  closePicker();
  $('picker-name').textContent = entry.name;
  hideShotTooltip();
  modelReady = false;
  viewer?.disposeModel();
  $('loading').hidden = false;
  $('loading').classList.remove('error');
  $('loading').textContent = `Loading ${entry.name}...`;
  $('app-status').textContent = `Loading ${entry.name} part data and model...`;
  document.querySelectorAll('[data-arc]').forEach(b => b.setAttribute('aria-pressed', b.dataset.arc === id));
  try {
    const next = await fetchJSON(entry.data);
    if (sequence !== loadSequence) return;
    data = next; state = { ...defaults(), mode, damageType, explosiveFlag };
    $('part-details').replaceChildren();
    $('part-evidence').replaceChildren();
    $('include-technical').checked = false;
    $('part-search').value = ''; $('part-filter').value = 'visible'; $('explode').value = 0; $('cut-position').value = 0;
    $('machine-name').textContent = data.name; $('frame-hp').textContent = number(data.frameHp);
    if (observations.arcs[data.name]) { $('observation-arc').value = data.name; renderObservations(); }
    const first = data.parts.find(p => p.id === desiredPart) || data.parts.find(p => p.geometry && p.resistanceGroup === 'WeakPoint') || data.parts.find(p => p.geometry) || data.parts[0];
    selectPart(first.id); renderEvidence(); renderGuide();
    if (!viewer) {
      const { ArcViewer } = await import('./viewer.mjs');
      if (sequence !== loadSequence) return;
      viewer = new ArcViewer($('stage'), (id, hit) => selectPart(id, true, hit), (id, point) => showShotTooltip(id, point));
    }
    const loaded = await viewer.load(data, percent => { if (sequence === loadSequence) $('loading').textContent = `Loading ${entry.name}${percent === null ? '...' : ` / ${percent}%`}`; });
    if (sequence !== loadSequence || !loaded) return;
    if (cameraViews.has(id)) viewer.restoreCameraView(cameraViews.get(id));
    modelReady = true; $('loading').hidden = true;
    $('app-status').textContent = `${data.name} / ${data.coverage.partsWithGeometry} model parts / click a surface to pin analysis`;
    dashboard?.reset(true); renderParts(); renderDetails(); renderDamage(); updateView(); dashboard?.render();
  } catch (error) {
    if (sequence !== loadSequence) return;
    $('loading').textContent = `Model unavailable: ${error.message}. The part list and field notes remain usable. Reload to retry.`;
    $('loading').classList.add('error');
    $('app-status').textContent = 'Model loading failed. Data and observations are available below.';
  }
}

function closePicker(returnFocus = false) {
  $('arc-picker-menu').hidden = true;
  $('arc-picker-button').setAttribute('aria-expanded', 'false');
  if (returnFocus) $('arc-picker-button').focus({ preventScroll: true });
}

function openPicker() {
  document.querySelectorAll('.overlay-menu[open]').forEach(menu => { menu.open = false; });
  $('arc-picker-menu').hidden = false;
  $('arc-picker-button').setAttribute('aria-expanded', 'true');
  $('arc-search').value = '';
  document.querySelectorAll('[data-arc]').forEach(b => { b.hidden = false; });
  $('arc-search').focus({ preventScroll: true });
}

function wireControls() {
  document.querySelector('.mobile-comparisons').addEventListener('click', event => { event.preventDefault(); $('weapon-comparison').scrollIntoView(); $('expand-weapons').focus({preventScroll:true}); });
  $('arc-picker-button').addEventListener('click', () => $('arc-picker-menu').hidden ? openPicker() : closePicker(true));
  $('arc-selector').addEventListener('click', e => { const b = e.target.closest('[data-arc]'); if (b) { closePicker(true); switchArc(b.dataset.arc); } });
  $('arc-picker').addEventListener('keydown', event => {
    const buttons = [...document.querySelectorAll('[data-arc]:not([hidden])')];
    if (event.key === 'Escape') { closePicker(true); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && !$('arc-picker-menu').hidden) {
      event.preventDefault();
      if (!buttons.length) return;
      const i = buttons.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : i < 0 ? event.key === 'ArrowUp' ? buttons.length - 1 : 0
        : (i + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus({ preventScroll: true });
      if (buttons[next]) {
        const list = $('arc-selector'), rect = buttons[next].getBoundingClientRect(), bounds = list.getBoundingClientRect();
        list.scrollBy({ top: rect.top < bounds.top ? rect.top - bounds.top : rect.bottom > bounds.bottom ? rect.bottom - bounds.bottom : 0, behavior: 'instant' });
      }
    }
  });
  $('arc-picker').addEventListener('focusout', event => { if (!$('arc-picker').contains(event.relatedTarget)) closePicker(); });
  document.addEventListener('pointerdown', e => { if (!$('arc-picker').contains(e.target)) closePicker(); });
  $('part-list').addEventListener('click', e => { const b = e.target.closest('[data-part]'); if (b) { selectPart(b.dataset.part); $('parts-drawer').open = false; $('parts-drawer').querySelector('summary').focus(); } });
  $('type-comparison').addEventListener('click', e => { const b = e.target.closest('[data-compare-type]'); if (b) setDamageType(b.dataset.compareType); });
  $('show-weak-points').addEventListener('click', () => {
    const ids = data.parts.filter(p => p.geometry && ['WeakPoint', 'Critical'].includes(p.resistanceGroup)).map(p => p.id);
    state.highlighted = ids.every(id => state.highlighted.has(id)) ? new Set() : new Set(ids);
    state.isolated = false; state.previewHidden.clear();
    ids.forEach(id => state.hidden.delete(id));
    renderGuide(); renderParts(); updateView();
  });
  const positionMenu = menu => {
    const bounds = menu.querySelector('summary').getBoundingClientRect();
    menu.style.setProperty('--popup-top', `${Math.max(8, Math.min(bounds.bottom + 8, innerHeight - 280))}px`);
  };
  document.querySelectorAll('.overlay-menu').forEach(menu => menu.addEventListener('toggle', () => {
    if (!menu.open) return;
    closePicker(); hideShotTooltip(); positionMenu(menu);
    document.querySelectorAll('.overlay-menu[open]').forEach(other => { if (other !== menu) other.open = false; });
  }));
  document.addEventListener('pointerdown', event => {
    document.querySelectorAll('.overlay-menu[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.overlay-menu[open]').forEach(menu => { menu.open = false; menu.querySelector('summary').focus({ preventScroll: true }); });
  });
  window.addEventListener('resize', () => document.querySelectorAll('.overlay-menu[open]').forEach(positionMenu));
  $('machine-guide').addEventListener('click', e => {
    const b = e.target.closest('[data-guide-step]');
    if (!b) return;
    const ids = guideSteps(data)[Number(b.dataset.guideStep)].parts;
    state.highlighted = ids.every(id => state.highlighted.has(id)) ? new Set() : new Set(ids);
    state.isolated = false;
    state.previewHidden.clear();
    if (ids.some(id => data.parts.find(p => p.id === id).resistanceGroup === 'Armor')) state.reveal = false;
    ids.forEach(id => state.hidden.delete(id));
    renderGuide(); updateView();
  });
  $('part-search').addEventListener('input', renderParts); $('part-filter').addEventListener('change', renderParts);
  $('include-technical').addEventListener('change', () => { state.technical = $('include-technical').checked; renderParts(); updateView(); dashboard?.render(); });
  $('guide-targets').addEventListener('click', e => { const b = e.target.closest('[data-guide-short]'); if (!b) return; const step = guideSteps(data)[Number(b.dataset.guideShort)]; state.highlighted = new Set(step.parts); if (step.parts[0]) selectPart(step.parts[0]); });
  const chooseWeapon = () => {
    const typed = $('weapon').value.trim().toLowerCase();
    const weapon = weapons.find(w => !w.id.includes(':') && w.name.toLowerCase() === typed);
    if (weapon && selectedWeapon()?.weaponId !== weapon.id) equipWeapon(weapon.id);
  };
  $('weapon').addEventListener('focus', () => $('weapon').select());
  $('weapon').addEventListener('input', chooseWeapon);
  $('weapon').addEventListener('change', chooseWeapon);
  $('weapon').addEventListener('blur', () => { $('weapon').value = selectedWeapon().name; });
  $('arc-search').addEventListener('input', () => {
    const search = $('arc-search').value.trim().toLowerCase();
    document.querySelectorAll('[data-arc]').forEach(button => { button.hidden = !button.textContent.toLowerCase().includes(search); });
    $('arc-selector').scrollTop = 0;
  });
  $('part-list').addEventListener('pointermove', event => {
    const button = event.target.closest('[data-part]');
    if (!event.buttons && event.pointerType !== 'touch' && button) showShotTooltip(button.dataset.part, { x: event.clientX, y: event.clientY }, button);
  });
  $('part-list').addEventListener('pointerleave', hideShotTooltip);
  $('part-list').addEventListener('focusin', event => {
    const button = event.target.closest('[data-part]');
    if (button) { const rect = button.getBoundingClientRect(); showShotTooltip(button.dataset.part, { x: rect.right, y: rect.top }, button); }
  });
  $('part-list').addEventListener('focusout', hideShotTooltip);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { viewer?.clearHover(); hideShotTooltip(); } });
  window.addEventListener('resize', hideShotTooltip);
  window.addEventListener('scroll', hideShotTooltip, true);
  $('display-mode').addEventListener('change', () => { state.mode = $('display-mode').value; renderParts(); updateView(); });
  $('damage-types').addEventListener('click', e => { const b = e.target.closest('[data-damage-type]'); if (b) setDamageType(b.dataset.damageType); });
  $('explosive-setting').addEventListener('change', () => { state.explosiveFlag = $('explosive-setting').value === 'unknown' ? null : $('explosive-setting').value === 'on'; refreshAnalysis(); });
  $('isolate').addEventListener('click', () => { state.isolated = !state.isolated; renderParts(); updateView(); });
  $('hide-part').addEventListener('click', () => { state.isolated = false; state.hidden.has(state.selected) ? state.hidden.delete(state.selected) : state.hidden.add(state.selected); renderParts(); updateView(); });
  $('focus-part').addEventListener('click', () => viewer?.focusPart(state.selected));
  $('restore').addEventListener('click', restore);
  $('reveal').addEventListener('click', () => { state.reveal = !state.reveal; state.isolated = false; renderParts(); updateView(); });
  $('cutaway').addEventListener('click', () => { state.cutaway = !state.cutaway; updateView(); });
  $('cut-position').addEventListener('input', () => { state.cutPosition = Number($('cut-position').value); updateView(); });
  $('explode').addEventListener('input', () => { state.explode = Number($('explode').value); updateView(); });
  $('reset-camera').addEventListener('click', () => viewer?.resetCamera());
  $('zoom-in').addEventListener('click', () => viewer?.zoom(0.8)); $('zoom-out').addEventListener('click', () => viewer?.zoom(1.25));
  for (const id of ['damage-mode', 'distance', 'pellets']) $(id).addEventListener(id === 'distance' || id === 'pellets' ? 'input' : 'change', () => {
    renderDamage(); dashboard?.render();
  });
  $('observation-arc').addEventListener('change', renderObservations);
  $('more-details').addEventListener('toggle', async () => {
    if (!$('more-details').open) return;
    renderDetails(); renderDamage();
    if (weaponEvidence) { renderWeaponEvidence(); return; }
    try { weaponEvidence = await fetchJSON('data/weapon-evidence.json'); renderWeaponEvidence(); }
    catch (error) { $('weapon-extraction-evidence').textContent = `Extraction evidence could not load: ${error.message}`; }
  });
  $('stage').addEventListener('viewererror', e => { $('loading').textContent = e.detail; $('loading').hidden = false; $('loading').classList.add('error'); });
}

async function init() {
  [catalog, observations, review, weapons] = await Promise.all(['data/catalog.json', 'arc_hitzones.json', 'data/observations/review.json', 'data/weapons.json'].map(fetchJSON));
  catalog.arcs.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  $('arc-selector').innerHTML = catalog.arcs.map(a => `<button class="arc-choice" data-arc="${a.id}" aria-pressed="false"><strong>${escape(a.name)}</strong><small>${a.coverage.partsWithGeometry} parts</small></button>`).join('');
  $('catalog-summary').textContent = `${catalog.arcs.length} models / ${catalog.withoutModels?.map(a => `${a.name}: no supplied model`).join(', ') || 'pinned source snapshot'}`;
  $('weapon-list').innerHTML = weapons.filter(w => !w.id.includes(':')).map(w => `<option value="${escape(w.name)}">${escape(w.ammoType)}</option>`).join('');
  const initial = weapons[0];
  $('weapon').value = initial.name;
  $('configuration').innerHTML = weapons.filter(w => w.weaponId === initial.weaponId).map(w => `<option value="${w.id}">${escape(w.configuration)}</option>`).join('');
  dashboard = createDashboard({ context: () => ({ data, part: selectedPart(), weapon: selectedWeapon(), weapons, state, viewer, ready: modelReady }), equip: equipWeapon, select: selectPart, switchArc,
    refresh: full => { if (full !== false) refreshAnalysis(); else { viewer?.update(state, selectedWeapon()); } } });
  $('observation-arc').innerHTML = Object.keys(observations.arcs).map(name => `<option>${escape(name)}</option>`).join('');
  renderObservations(); wireControls();
  const [arc, part] = location.hash.slice(1).split('/');
  await switchArc(catalog.arcs.some(a => a.id === arc) ? arc : catalog.arcs[0].id, part ? decodeURIComponent(part) : null);
}

if (new URLSearchParams(location.search).has('test')) {
  window.arcTest = { get viewer() { return viewer; }, get dashboard() { return dashboard; }, get state() { return state; }, get data() { return data; }, get weapon() { return selectedWeapon(); }, get ready() { return modelReady; }, switchArc, selectPart, setDamageType, equipWeapon };
}
init().catch(error => { $('app-status').textContent = `Unable to load field guide: ${error.message}. Serve this folder through HTTP and reload.`; $('loading').textContent = 'Field guide data unavailable.'; });
