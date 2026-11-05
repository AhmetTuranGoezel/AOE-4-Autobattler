import { analyzeMultiplier, displayPartName, formatMultiplier, formatNumber } from './damage-guide.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function percentageChange(factor) {
  if (!Number.isFinite(factor)) return 'Response unknown';
  if (factor === 0) return '100% less (verified zero)';
  if (factor === 1) return '0% change';
  return `${formatNumber(Math.abs(factor - 1) * 100)}% ${factor < 1 ? 'less' : 'more'} damage`;
}

export function compactConsequence(part, arc) {
  if (part.indestructibleTag) return null;
  const rule = part.chainDestruction.find(r => r.trigger.bHealthThresholdTrigger && Number.isFinite(r.trigger.HealthThreshold) && r.destinations.length);
  if (rule) {
    const destination = arc.parts.find(p => p.id === rule.destinations[0]);
    const target = rule.destinations.length === 1 && destination ? displayPartName(destination, arc.id) : `${rule.destinations.length} linked parts`;
    return `At ${formatNumber(rule.trigger.HealthThreshold * 100)}% HP: destroys ${target}.`;
  }
  const event = part.otherConsequences.events.find(e => e.destructionDamage > 0);
  return event ? `Group destruction: ${formatNumber(event.destructionDamage)} extra damage; destination unknown.` : null;
}

export function partCardHtml({ part, weapon, arc, type = 'physical', explosiveFlag = null, pinned = true }) {
  const result = analyzeMultiplier(part, weapon, arc, type, explosiveFlag);
  const change = type === 'explosive' && explosiveFlag === null ? 'Live setting unknown' : percentageChange(result.factor);
  const hp = part.indestructibleTag
    ? '<strong class="indestructible" tabindex="0" title="Destruction tag only; damage reception and machine-health transfer are not established." aria-description="Destruction tag only; this does not establish zero surface damage or zero machine-health transfer.">Indestructible</strong>'
    : part.healthPool.kind === 'shared-frame' ? `Shared Frame HP ${formatNumber(part.healthPool.configuredHp)}` : `Part HP ${formatNumber(part.partHp)}`;
  const consequence = compactConsequence(part, arc);
  return `<div class="part-card" style="--factor-color:${result.color}"><h3>${escape(displayPartName(part, arc.id))}</h3><div class="multiplier-line"><strong${pinned ? ' id="effective-multiplier"' : ''}>${formatMultiplier(result.factor)}</strong><span class="percentage-change">${escape(change)}${result.scenario ? ' / scenario' : ''}</span></div><p class="part-hp">${hp}</p>${consequence ? `<p class="effect-line">${escape(consequence)}</p>` : ''}</div>`;
}
