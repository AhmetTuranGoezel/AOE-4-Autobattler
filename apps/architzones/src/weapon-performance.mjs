import { calculateDamage } from './combat.mjs';

export function weaponMetrics(part, weapon, model, options = {}) {
  const result = calculateDamage(part, weapon, model, { ...options, pellets: options.pellets ?? weapon.projectiles });
  const p = weapon.performance || {}, shot = result.damage;
  const conflicts = weapon.conflicts || [];
  const firingKnown = p.firingStatus === 'configured-cadence' && !conflicts.some(c => c.field === 'rpm') && p.rpm > 0 && p.burstSize === 1;
  const magKnown = Number.isFinite(p.magazine) && !conflicts.some(c => c.field === 'magazine');
  return { shot, firingDps: shot !== null && firingKnown ? shot * p.rpm / 60 : null,
    sustainedDps: shot !== null && firingKnown && magKnown && Number.isFinite(p.reloadCycleSeconds) ? shot * p.magazine / (p.magazine * 60 / p.rpm + p.reloadCycleSeconds) : null,
    magazineDamage: shot !== null && magKnown ? shot * p.magazine : null, frameDamage: result.frameDamage,
    armorMultiplier: weapon.armorMultiplier, weakpointMultiplier: weapon.weakpointMultiplier, armorPropagationMultiplier: weapon.armorPropagationMultiplier,
    reasons: [...result.reasons, ...(firingKnown ? [] : [p.firingStatus]), ...(weapon.burn ? ['Shot and magazine columns contain blast only. Burn is one refreshed status, evaluated separately on the timeline.'] : []), p.sustainedStatus].filter(Boolean) };
}

export function rankWeapons(rows, metric = 'shot', direction = 'desc') {
  return [...rows].sort((a, b) => {
    const x = a.metrics[metric], y = b.metrics[metric];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(x) ? -1 : Number.isFinite(y) ? 1 : a.weapon.name.localeCompare(b.weapon.name);
    return (direction === 'asc' ? x - y : y - x) || a.weapon.name.localeCompare(b.weapon.name);
  });
}
