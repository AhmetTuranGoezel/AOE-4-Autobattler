import { GROUP_COLORS, calculateDamage, visiblePart } from './combat.mjs';
import { shotTooltipHtml, tooltipPosition } from './shot-tooltip.mjs';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const number = value => value === null || value === undefined || !Number.isFinite(value) ? 'Unknown' : value.toLocaleString('en', { maximumFractionDigits: 3 });
const json = value => escape(JSON.stringify(value, null, 2));
const badge = (label, type = '') => `<span class="badge ${type}">${escape(label)}</span>`;
const stat = (value, label) => `<div class="stat"><strong>${escape(value)}</strong><small>${escape(label)}</small></div>`;
const fact = (label, value) => `<div class="fact"><span>${escape(label)}</span>${value}</div>`;
let catalog, data, observations, review, weapons, viewer, loadSequence = 0, modelReady = false;
const defaults = () => ({ selected: null, mode: 'hitzones', hidden: new Set(), previewHidden: new Set(), isolated: false, reveal: false, cutaway: false, cutPosition: 0, explode: 0 });
let state = defaults();
let hovered = null, tooltipTarget = null;

function shotOptions() {
  return { mode: $('damage-mode').value, distance: $('distance').value === '' ? NaN : Number($('distance').value), pellets: Number($('pellets').value) };
}

function hideShotTooltip() {
  hovered = null;
  $('shot-tooltip').hidden = true;
  tooltipTarget?.removeAttribute('aria-describedby');
  tooltipTarget = null;
}

function showShotTooltip(id, point, target = $('model-canvas'), refresh = false) {
  const part = modelReady && data?.parts.find(p => p.id === id);
  const weapon = weapons?.find(w => w.id === $('weapon').value);
  if (!part || !weapon || !point) { hideShotTooltip(); return; }
  const box = $('shot-tooltip');
  if (refresh || hovered?.id !== id) {
    const observed = data.id === 'bastion' && id === 'Weakpoint_02' ? observations.arcs.Bastion?.hitzones.find(row => /can+ister/i.test(row.name))?.breakDamage ?? null : null;
    box.innerHTML = shotTooltipHtml({ part, weapon, arc: data, options: shotOptions(), observedBreakDamage: observed });
    box.dataset.part = id;
  }
  if (tooltipTarget !== target) tooltipTarget?.removeAttribute('aria-describedby');
  tooltipTarget = target;
  target?.setAttribute('aria-describedby', 'shot-tooltip');
  hovered = { id, point, target };
  box.hidden = false;
  const position = tooltipPosition(point, box.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
  box.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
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

function selectPart(id, fromModel = false) {
  if (!data?.parts.some(p => p.id === id)) return;
  state.selected = id;
  state.previewHidden.clear();
  history.replaceState(null, '', `#${data.id}/${encodeURIComponent(id)}`);
  renderParts(); renderDetails(); renderDamage(); updateView();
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
  const parts = data.parts.filter(p => `${p.name} ${p.id} ${p.resistanceGroup || ''} ${p.tags.join(' ')}`.toLowerCase().includes(search) &&
    (filter === 'all' || filter === 'visible' && p.geometry || filter === 'unknown' && !p.resistanceGroup || p.resistanceGroup === filter));
  $('part-count').textContent = `${parts.length} / ${data.parts.length}`;
  const activeId = document.activeElement?.dataset?.part;
  $('part-list').innerHTML = parts.length ? parts.map(p => {
    const shown = visiblePart(p, state), status = !p.geometry ? 'No visible geometry' : shown ? `${number(p.partHp)} HP` : 'Hidden in this view';
    return `<button class="part-button${!shown ? ' is-hidden' : ''}" data-part="${escape(p.id)}" aria-pressed="${p.id === state.selected}"><i class="dot" style="background:${GROUP_COLORS[p.resistanceGroup] || GROUP_COLORS.Unknown}" aria-hidden="true"></i><span class="part-label">${escape(p.name)}<small>${escape(p.resistanceGroup || 'Unknown class')} &middot; ${escape(status)}</small></span></button>`;
  }).join('') : '<p class="muted">No parts match. Clear the search or choose All parts.</p>';
  if (activeId) [...$('part-list').querySelectorAll('button')].find(b => b.dataset.part === activeId)?.focus({ preventScroll: true });
}

function selectedPart() { return data?.parts.find(p => p.id === state.selected); }

function renderDetails() {
  const part = selectedPart();
  if (!part) return;
  const channels = data.damageModel.data.groups[part.resistanceGroup];
  const resistanceRows = channels ? ['physical', 'fire', 'electric', 'melee'].map(channel => `<tr><td>${escape(channel)}</td><td>${number(channels[channel].resistance * 100)}%</td><td>${number(channels[channel].damage_taken_multiplier)}x</td></tr>`).join('') : '<tr><td colspan="3">No resistance assignment available</td></tr>';
  const names = ids => ids.map(id => data.parts.find(p => p.id === id)?.name || id).join(', ');
  const events = part.chainDestruction.map(event => `<p>${escape(event.trigger.Comment || 'Chain destruction')}: <strong>${escape(names(event.destinations))}</strong>. ${event.trigger.bHealthThresholdTrigger ? `Threshold: ${number(event.trigger.HealthThreshold * 100)}% remaining HP.` : 'See trigger conditions in technical details.'}</p>`).join('');
  const stuns = part.stunPropagation.map(rule => `<p>Stun propagation to ${escape(names(rule.destinations))}.</p>`).join('');
  const groupEvents = part.otherConsequences.events.map(event => `<p class="notice"><strong>${number(event.destructionDamage)} configured destruction damage</strong> ${badge('extracted group event', 'extracted')}<br>Condition: destruction of health group ${escape(event.id)} (${escape(names(event.members))}). This is extra group-event damage, separate from the hit. A member's break does not by itself establish that this event fires. Its parent destination and final damage transfer remain unresolved. ${sourceLink(event.source, 'Source rule')}</p>`).join('');
  const observedRear = data.id === 'bastion' && part.id === 'Weakpoint_02' ? observations.arcs.Bastion?.hitzones.find(row => /can+ister/i.test(row.name)) : null;
  $('part-details').innerHTML = `
    <div class="part-title"><div class="badges">${badge(part.resistanceGroup || 'Unknown class')}${badge(part.evidence, part.evidence === 'extracted' ? 'extracted' : '')}</div><h3>${escape(part.name)}</h3><p class="muted">${escape(part.kind)}${!part.geometry ? ' / no visible surface in this model' : ''}</p></div>
    <div class="stat-grid">${stat(number(part.partHp), 'Configured part HP')}${stat(number(part.breakDamage), 'Extra Break DMG')}</div>
    <div>${fact('Health pool', part.healthPool.kind === 'shared-frame' ? `Shared Frame configuration: ${number(part.healthPool.configuredHp)} HP; no independent limb HP` : part.healthPool.kind === 'frame' ? 'Frame-tagged surface; pool behavior unresolved' : 'Independent or shared: unresolved')}${fact('Damage reaching the frame', part.frameTransfer.factor === 1 ? 'Verified direct frame transfer' : 'Unknown transfer / propagation')}${fact('Damage / break / target behavior', part.indestructibleTag ? 'Explicit indestructible tag present' : 'Configured values available below; runtime damageability and break rules unresolved')}${fact('Covering parts / parts exposed on break', 'Exact gameplay relationships unknown. Use armor removal and cutaway to inspect visual overlap.')}</div>
    <div class="part-consequences"><h3>Break Consequences</h3>${events || '<p class="muted">No resolved chain-destruction rule for this part. This does not establish that breaking it has no effect.</p>'}${stuns}${groupEvents}
      ${observedRear ? `<p class="notice">Your rear-canister observation: <strong>${number(observedRear.breakDamage)} extra Break DMG</strong> ${badge('observed / unverified', 'observed')}. This is separate from the extracted ${number(part.partHp)} part HP. Exact measurement conditions and version are unknown.</p>` : ''}
      <button id="preview-break" ${!part.chainDestruction.some(r => r.destinations.length) || !modelReady ? 'disabled' : ''} aria-pressed="${state.previewHidden.size > 0}">Preview chain consequences</button>
      <p class="muted">Preview hides the rule's destination geometry. Trigger conditions still apply; detachment and extra frame damage are not simulated.</p>
    </div>
    <details><summary>Resistance by damage channel</summary><p class="muted">Calculated from the maintainer's recovered script rules. Physical Armor and WeakPoint factors also depend on the selected weapon.</p><table class="resistance-table"><thead><tr><th>Channel</th><th>Resistance</th><th>Base factor</th></tr></thead><tbody>${resistanceRows}</tbody></table>${channels ? `<p class="muted">Explosive factor: ${number(channels.explosive.damage_squish_disabled.damage_taken_multiplier)}x (setting off) / ${number(channels.explosive.damage_squish_enabled.damage_taken_multiplier)}x (setting on). Live state unknown.</p>` : ''}</details>
    <details><summary>Technical details &amp; evidence</summary><p><code>${escape(part.id)}</code></p><p class="muted">${escape(part.healthPool.reason)} ${escape(part.frameTransfer.reason)}</p>${part.unknowns.map(s => `<p class="notice">${escape(s)}</p>`).join('')}
      <div class="technical-links">${sourceLink(part.tagSource, 'Part tags / assembly')}${sourceLink(part.resistanceSource, 'Resistance assignment')}${sourceLink(part.hpRules[0]?.source, 'Health assignment')}${sourceLink(`Stats/ARC/${data.name}.md`, 'Maintainer interpretation')}</div>
      <pre>${json({ identifier: part.id, version: data.version, healthRules: part.hpRules, resistanceSource: part.resistanceSource, rawTags: part.tags,
        healthGroupTags: part.healthGroupTags, parent: part.parent, geometry: part.geometry, proxy: part.proxyDefinition,
        frameTransfer: part.frameTransfer, chainDestruction: part.chainDestruction, stunPropagation: part.stunPropagation,
        dismemberment: part.dismemberment, otherConsequences: part.otherConsequences, layout: part.layoutLayer })}</pre>
    </details>`;
  $('preview-break')?.addEventListener('click', () => {
    if (state.previewHidden.size) state.previewHidden.clear();
    else { state.isolated = false; part.chainDestruction.forEach(rule => rule.destinations.forEach(id => state.previewHidden.add(id))); }
    renderParts(); renderDetails(); updateView();
  });
}

function renderDamage() {
  const part = selectedPart(), weapon = weapons?.find(w => w.id === $('weapon').value);
  if (!part || !weapon) return;
  const mode = $('damage-mode').value;
  $('distance').disabled = mode !== 'distance' || weapon.channel === 'explosive';
  const options = shotOptions();
  const result = calculateDamage(part, weapon, data.damageModel.data, options);
  if (weapon.channel === 'explosive') {
    const off = calculateDamage(part, weapon, data.damageModel.data, { ...options, explosiveFlag: false });
    const on = calculateDamage(part, weapon, data.damageModel.data, { ...options, explosiveFlag: true });
    $('damage-results').innerHTML = `<div class="scenario"><strong>Explosive setting OFF scenario:</strong> ${number(off.damage)} damage to the selected part.</div><div class="scenario"><strong>Explosive setting ON scenario:</strong> ${number(on.damage)} damage to the selected part.</div><p class="notice">Live setting is unknown. These are full-exposure direct-stage scenarios. Blast radius, surface exposure, frame transfer and final per-shot blast damage are unresolved. ${escape(weapon.radialNote)}</p>`;
  } else {
    $('damage-results').innerHTML = `<div class="damage-results">${stat(number(result.damage), `${mode === 'baseline' ? 'Baseline' : 'At distance'} part damage / shot`)}${stat(number(result.frameDamage), 'Damage reaching frame')}${stat(number(result.referenceHits), 'Reference hits to configured HP')}${stat(number(result.breakDamage), 'Extra Break DMG')}</div>
      <p class="calculation-note">${badge('calculated reference', 'calculated')} ${escape(weapon.name)} &middot; ${escape(weapon.configuration)} &middot; ${number(weapon.baseDamage)} baseline damage / projectile &middot; ${number(options.pellets)} of ${weapon.projectiles} projectile(s) on this part &middot; falloff ${number(result.falloff)}x. Uses recovered damage rules${weapon.assumptions.length ? ' and maintainer-reported inherited defaults' : ''}; expand the evidence for details.</p>
      <p class="notice">${escape(result.caveat)} Actual shots to break: <strong>unavailable</strong>. A breaking shot's normal damage and any extra Break DMG are separate.</p>${part.otherConsequences.events.map(event => `<p class="muted">Conditional health-group event: ${number(event.destructionDamage)} configured destruction damage. See Part Intel for the trigger; it is not added to this shot.</p>`).join('')}${result.reasons.map(s => `<p class="muted">${escape(s)}</p>`).join('')}`;
  }
  $('damage-results').insertAdjacentHTML('beforeend', `<details><summary>Calculation evidence &amp; limits</summary><p>Damage formula: ${sourceLink(`Stats/ARC/Damage_Model.md`, 'recovered script interpretation')}. The underlying script cache is not published. Weapon properties are read through exported inheritance; missing native defaults are labeled below. Only the listed standard configuration is supported.</p><p>No whole-machine shots-to-kill estimate is made. For pellet weapons, the direct-stage result assumes the selected projectiles strike this part with the same resistance before destruction changes the surface.</p><pre>${json({ weapon, model: data.damageModel, result })}</pre></details>`);
  if (hovered) showShotTooltip(hovered.id, hovered.point, hovered.target, true);
}

function updateView() {
  hideShotTooltip();
  const part = selectedPart();
  viewer?.update(state);
  $('original-mode').setAttribute('aria-pressed', state.mode === 'original');
  $('hitzone-mode').setAttribute('aria-pressed', state.mode === 'hitzones');
  for (const name of ['isolate', 'reveal', 'cutaway']) $(name).setAttribute('aria-pressed', name === 'isolate' ? state.isolated : state[name]);
  for (const name of ['isolate', 'hide-part', 'focus-part']) $(name).disabled = !part?.geometry || !modelReady;
  $('hide-part').textContent = state.hidden.has(state.selected) ? 'Show part' : 'Hide part';
  $('cutaway-control').hidden = !state.cutaway;
  $('explode-value').textContent = `${Math.round(state.explode * 100)}%`;
  $('selection-label').textContent = part ? `${part.name}${!part.geometry ? ' / no visible geometry' : !visiblePart(part, state) ? ' / hidden' : ''}` : 'Choose a part';
  const statuses = [state.isolated ? 'Selected part isolated.' : state.reveal ? 'Armor surfaces removed for inspection.' : 'Full assembly view.',
    state.hidden.size ? `${state.hidden.size} part(s) manually hidden.` : '', state.previewHidden.size ? `Chain preview: ${state.previewHidden.size} destination(s) hidden.` : '', state.cutaway ? 'Visual cutaway active.' : '', state.explode ? 'Exploded layout; offsets are illustrative.' : ''];
  $('view-status').textContent = statuses.filter(Boolean).join(' ');
}

function restore() {
  const selected = state.selected, mode = state.mode;
  state = { ...defaults(), selected, mode };
  $('explode').value = 0; $('cut-position').value = 0;
  renderParts(); renderDetails(); updateView();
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
  const sequence = ++loadSequence;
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
    data = next; state = defaults();
    $('part-search').value = ''; $('part-filter').value = 'visible'; $('explode').value = 0; $('cut-position').value = 0;
    $('machine-name').textContent = data.name; $('frame-hp').textContent = number(data.frameHp);
    if (observations.arcs[data.name]) { $('observation-arc').value = data.name; renderObservations(); }
    const first = data.parts.find(p => p.id === desiredPart) || data.parts.find(p => p.geometry && p.resistanceGroup === 'WeakPoint') || data.parts.find(p => p.geometry) || data.parts[0];
    selectPart(first.id); renderEvidence();
    if (!viewer) {
      const { ArcViewer } = await import('./viewer.mjs');
      if (sequence !== loadSequence) return;
      viewer = new ArcViewer($('stage'), id => selectPart(id, true), (id, point) => showShotTooltip(id, point));
    }
    const loaded = await viewer.load(data, percent => { if (sequence === loadSequence) $('loading').textContent = `Loading ${entry.name}${percent === null ? '...' : ` / ${percent}%`}`; });
    if (sequence !== loadSequence || !loaded) return;
    modelReady = true; $('loading').hidden = true;
    $('app-status').textContent = `${data.name} / ${coverageText(data.coverage)} / stats ${data.version.stats.split(' ')[0]}, model ${data.version.model.replace('Unpack_', '')}`;
    renderParts(); renderDetails(); updateView();
  } catch (error) {
    if (sequence !== loadSequence) return;
    $('loading').textContent = `Model unavailable: ${error.message}. The part list and field notes remain usable. Reload to retry.`;
    $('loading').classList.add('error');
    $('app-status').textContent = 'Model loading failed. Data and observations are available below.';
  }
}

function coverageText(c) { return `${c.gameParts} game records, ${c.partsWithGeometry} selectable parts`; }

function wireControls() {
  $('arc-selector').addEventListener('click', e => { const b = e.target.closest('[data-arc]'); if (b) switchArc(b.dataset.arc); });
  $('part-list').addEventListener('click', e => { const b = e.target.closest('[data-part]'); if (b) selectPart(b.dataset.part); });
  $('part-search').addEventListener('input', renderParts); $('part-filter').addEventListener('change', renderParts);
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
  for (const mode of ['original', 'hitzone']) $(`${mode}-mode`).addEventListener('click', () => { state.mode = mode === 'hitzone' ? 'hitzones' : 'original'; updateView(); });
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
  for (const id of ['weapon', 'weapon-config', 'damage-mode', 'distance', 'pellets']) $(id).addEventListener(id === 'distance' || id === 'pellets' ? 'input' : 'change', () => {
    if (id === 'weapon') { const w = weapons.find(w => w.id === $('weapon').value); $('pellets').max = w.projectiles; $('pellets').value = 1; }
    renderDamage();
  });
  $('observation-arc').addEventListener('change', renderObservations);
  $('stage').addEventListener('viewererror', e => { $('loading').textContent = e.detail; $('loading').hidden = false; $('loading').classList.add('error'); });
}

async function init() {
  [catalog, observations, review, weapons] = await Promise.all(['data/catalog.json', 'arc_hitzones.json', 'data/observations/review.json', 'data/weapons.json'].map(fetchJSON));
  $('arc-selector').innerHTML = catalog.arcs.map(a => `<button class="arc-choice" data-arc="${a.id}" aria-pressed="false"><strong>${escape(a.name)}</strong><small>${a.coverage.partsWithGeometry} visible parts &middot; ${number(a.frameHp)} frame HP</small></button>`).join('');
  $('catalog-summary').textContent = `${catalog.arcs.length} models available${catalog.withoutModels?.length ? ` / ${catalog.withoutModels.map(a => `${a.name}: no supplied model`).join(', ')}` : ''}`;
  $('legend').innerHTML = Object.entries(GROUP_COLORS).map(([name, color]) => `<span><i class="dot" style="background:${color}" aria-hidden="true"></i>${escape(name === 'WeakPoint' ? 'Weak point' : name)}</span>`).join('');
  $('weapon').innerHTML = weapons.map(w => `<option value="${w.id}">${escape(w.name)}</option>`).join('');
  $('observation-arc').innerHTML = Object.keys(observations.arcs).map(name => `<option>${escape(name)}</option>`).join('');
  renderObservations(); wireControls();
  const [arc, part] = location.hash.slice(1).split('/');
  await switchArc(catalog.arcs.some(a => a.id === arc) ? arc : catalog.arcs[0].id, part ? decodeURIComponent(part) : null);
}

if (new URLSearchParams(location.search).has('test')) {
  window.arcTest = { get viewer() { return viewer; }, get state() { return state; }, get data() { return data; }, get ready() { return modelReady; }, switchArc, selectPart };
}
init().catch(error => { $('app-status').textContent = `Unable to load field guide: ${error.message}. Serve this folder through HTTP and reload.`; $('loading').textContent = 'Field guide data unavailable.'; });
