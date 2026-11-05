import { calculateDamage, GROUP_COLORS } from './combat.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const format = value => Number.isFinite(value) ? value.toLocaleString('en', { maximumFractionDigits: 3 }) : 'Unknown';
const metric = (value, label) => `<div class="shot-stat"><strong>${escape(format(value))}</strong><span>${escape(label)}</span></div>`;

export function shotTooltipHtml({ part, weapon, arc, options, observedBreakDamage = null }) {
  const result = calculateDamage(part, weapon, arc.damageModel.data, options);
  const explosive = weapon.channel === 'explosive';
  const conditions = options.mode === 'distance' ? `${format(options.distance)} m / distance falloff applied` : 'Baseline reference / distance not applied';
  const names = ids => ids.map(id => arc.parts.find(p => p.id === id)?.name || id).join(', ');
  const scenarios = explosive ? [false, true].map(flag => {
    const scenario = calculateDamage(part, weapon, arc.damageModel.data, { ...options, explosiveFlag: flag });
    return `<div class="shot-scenario"><span>Explosive setting ${flag ? 'ON' : 'OFF'}</span><strong>${format(scenario.damage)}</strong><small>damage to part / full-exposure scenario</small></div>`;
  }).join('') : '';
  const equation = !explosive && [result.factor, result.falloff, result.damage].every(Number.isFinite)
    ? `<p class="shot-equation">${format(weapon.baseDamage)} base &times; ${format(result.factor)} hitzone &times; ${format(result.falloff)} falloff &times; ${format(options.pellets)} projectile(s) = <strong>${format(result.damage)}</strong></p>` : '';
  const events = part.otherConsequences.events.map(event => `<p class="shot-effect">On health-group destruction: <strong>${format(event.destructionDamage)} configured extra damage</strong>. Conditional group event; not added to this shot.</p>`).join('');
  const chains = part.chainDestruction.slice(0, 2).map(rule => `<p class="shot-effect">${rule.trigger.bHealthThresholdTrigger ? `At ${format(rule.trigger.HealthThreshold * 100)}% remaining HP` : 'Conditional destruction'}: ${escape(names(rule.destinations))}. Runtime conditions apply.</p>`).join('');
  return `<div class="shot-heading"><span class="eyebrow">SHOT PREVIEW / CALCULATED REFERENCE</span><h3>${escape(part.name)}</h3><span class="shot-class"><i class="dot" style="background:${GROUP_COLORS[part.resistanceGroup] || GROUP_COLORS.Unknown}"></i>${escape(part.resistanceGroup || 'Unknown hitzone')}</span></div>
    <p class="shot-weapon"><strong>${escape(weapon.name)}</strong> &middot; ${escape(weapon.configuration)}</p>
    <p class="shot-conditions">${escape(conditions)} &middot; ${format(options.pellets)} / ${format(weapon.projectiles)} projectile(s) hitting this part</p>
    ${explosive ? `<div class="shot-scenarios">${scenarios}</div>` : `<div class="shot-metrics">${metric(result.damage, 'Damage to part / shot')}${metric(result.frameDamage, 'Damage reaching frame')}</div>`}
    <div class="shot-metrics secondary">${metric(part.partHp, 'Configured part HP')}${metric(part.breakDamage, 'Extra part Break DMG')}</div>
    ${part.healthPool.kind === 'shared-frame' ? `<p class="shot-effect">Shared Frame: ${format(part.healthPool.configuredHp)} configured HP across ${part.healthPool.visualMembers.length} visual regions. This region has no independent limb HP.</p>` : ''}
    ${equation}
    <p class="shot-reference">Machine frame: ${format(arc.frameHp)} HP. Reference hits to this part's configured HP: <strong>${explosive ? 'Scenario-dependent' : format(result.referenceHits)}</strong>. Actual shots to break: <strong>Unknown</strong>.</p>
    ${observedBreakDamage !== null ? `<p class="shot-effect observed">Your observation: ${format(observedBreakDamage)} extra Break DMG / unverified. Separate from part HP and ordinary shot damage.</p>` : ''}
    ${events}${chains}
    ${explosive ? '<p class="shot-limit">Live explosive setting, blast exposure and final frame transfer are unknown. Neither scenario is confirmed live damage.</p>' : result.reasons.map(reason => `<p class="shot-limit">${escape(reason)}</p>`).join('')}
    <p class="shot-limit">${part.indestructibleTag ? 'Explicit indestructible tag recorded. ' : ''}Reference hits assume an independent full-health pool and identical hits; frame transfer and actual break timing remain unresolved.</p>
    <p class="shot-source">HP / class: ${escape(part.evidence)}. Damage: recovered rules${weapon.assumptions.length ? ' and maintainer-reported native defaults' : ''}. Press Escape to dismiss.</p>`;
}

export function tooltipPosition(anchor, size, viewport) {
  const margin = 10, gap = 16;
  const left = anchor.x + gap + size.width <= viewport.width - margin ? anchor.x + gap : anchor.x - size.width - gap;
  const top = anchor.y + gap + size.height <= viewport.height - margin ? anchor.y + gap : anchor.y - size.height - gap;
  return { x: Math.max(margin, Math.min(left, viewport.width - size.width - margin)),
    y: Math.max(margin, Math.min(top, viewport.height - size.height - margin)) };
}
