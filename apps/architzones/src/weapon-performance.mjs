import { calculateDamage } from './combat.mjs';
import { firingSequence, reloadSeconds, reloadBasis } from './weapon-timing.mjs';

export function weaponMetrics(part, weapon, model, options = {}) {
  const result = calculateDamage(part, weapon, model, { ...options, pellets: options.pellets ?? weapon.projectiles });
  const p = weapon.performance || {}, shot = result.damage;
  const sequence = firingSequence(p, options.automaticReload);
  const effectiveRpm = sequence.cycle > 0 ? p.magazine * 60 / sequence.cycle : null;
  const magazineDamage = Number.isFinite(shot) && Number.isInteger(p.magazine) && !p.sequence?.variableDamage ? shot * p.magazine : null;
  const sustainedDps = magazineDamage !== null && sequence.cycle > 0 ? magazineDamage / sequence.cycle : null;
  return { shot, referenceHits: result.referenceHits, ammoType: weapon.ammoType || null,
    firingDps: magazineDamage !== null && sequence.firingRate !== null ? shot * sequence.firingRate : null,
    sustainedDps, effectiveRpm, reloadSeconds: reloadSeconds(p), magazineDamage, frameDamage: result.frameDamage,
    armorMultiplier: weapon.armorMultiplier, weakpointMultiplier: weapon.weakpointMultiplier, armorPropagationMultiplier: weapon.armorPropagationMultiplier,
    timingHint: sequence.reason, reloadHint: reloadBasis(p),
    reasons: [...result.reasons, sequence.reason, ...(p.sequence?.variableDamage ? ['Damage changes with beam charge; no constant per-round damage assumed.'] : []), ...(weapon.burn ? ['Direct damage only. Burn is evaluated separately.'] : [])].filter(Boolean) };
}

export function rankWeapons(rows, metric = 'shot', direction = 'desc') {
  return [...rows].sort((a, b) => {
    const x = a.metrics[metric], y = b.metrics[metric];
    if (metric === 'ammoType') {
      const known = v => typeof v === 'string' && v.length > 0 && v.toLowerCase() !== 'unknown';
      if (known(x) !== known(y)) return known(x) ? -1 : 1;
      return (known(x) ? (direction === 'asc' ? x.localeCompare(y) : y.localeCompare(x)) : 0) || a.weapon.name.localeCompare(b.weapon.name);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(x) ? -1 : Number.isFinite(y) ? 1 : a.weapon.name.localeCompare(b.weapon.name);
    return (direction === 'asc' ? x - y : y - x) || a.weapon.name.localeCompare(b.weapon.name);
  });
}
