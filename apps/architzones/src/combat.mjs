export const GROUP_COLORS = { Normal: '#b6c7da', Armor: '#dcac54', Sturdy: '#d57363', Fragile: '#85bb85', WeakPoint: '#59cfcc', Critical: '#f087b4', Unknown: '#777e8c' };

export function curveValue(keys, position) {
  if (!Number.isFinite(position) || !keys?.length || position < keys[0].Time || position > keys.at(-1).Time) return null;
  if (position === keys.at(-1).Time) return keys.at(-1).Value;
  const index = keys.findIndex((key, i) => i < keys.length - 1 && key.Time <= position && position < keys[i + 1].Time);
  if (index < 0) return null;
  const a = keys[index], b = keys[index + 1], span = b.Time - a.Time, t = (position - a.Time) / span;
  if (a.InterpMode === 'RCIM_Constant') return a.Value;
  if (a.InterpMode === 'RCIM_Linear') return a.Value + (b.Value - a.Value) * t;
  if (a.InterpMode === 'RCIM_Cubic' && a.TangentWeightMode === 'RCTWM_WeightedNone' && b.TangentWeightMode === 'RCTWM_WeightedNone') {
    return (2*t**3 - 3*t**2 + 1)*a.Value + (t**3 - 2*t**2 + t)*span*a.LeaveTangent + (-2*t**3 + 3*t**2)*b.Value + (t**3 - t**2)*span*b.ArriveTangent;
  }
  return null;
}

export function damageFactor(group, weapon, channels, flag = null) {
  if (!group || !channels?.[group]) return null;
  const response = channels[group];
  if (weapon.channel === 'explosive') {
    if (flag === null) return null;
    return response.explosive[flag ? 'damage_squish_enabled' : 'damage_squish_disabled'].damage_taken_multiplier;
  }
  const baseline = response[weapon.channel]?.damage_taken_multiplier;
  if (!Number.isFinite(baseline)) return null;
  if (weapon.channel !== 'physical') return baseline;
  if (group === 'Armor') return Number.isFinite(weapon.armorMultiplier) ? Math.min(1, Math.max(0, baseline * weapon.armorMultiplier)) : null;
  if (group === 'WeakPoint' || group === 'Critical') return Number.isFinite(weapon.weakpointMultiplier) ? baseline * weapon.weakpointMultiplier : null;
  return baseline;
}

export function hitsToConfiguredHp(part, damage) {
  return damage > 0 && Number.isFinite(part.partHp) && !part.indestructibleTag
    ? Math.ceil(part.partHp / damage - 1e-10) : null;
}

export function calculateDamage(part, weapon, damageModel, { mode = 'baseline', distance = 5, pellets = 1, explosiveFlag = null, exposure = 1 } = {}) {
  const factor = damageFactor(part.resistanceGroup, weapon, damageModel.groups, explosiveFlag);
  const falloff = mode === 'baseline' ? 1 : weapon.channel === 'explosive' ? null : curveValue(weapon.curve, distance * 100);
  const hits = Number.isInteger(pellets) && pellets >= 1 && pellets <= weapon.projectiles ? pellets : null;
  const supported = weapon.damagePath !== 'hit-normalized-unresolved';
  const valid = supported && [factor, falloff, hits, weapon.baseDamage, exposure].every(Number.isFinite) && exposure >= 0 && exposure <= 1;
  const damage = valid ? weapon.baseDamage * factor * falloff * hits * exposure : null;
  const reasons = [];
  if (!supported) reasons.push('HitsForFullDamage normalization consumer is absent; multiplying damage by pellet count is not supported.');
  if (factor === null) reasons.push(weapon.channel === 'explosive' && explosiveFlag === null ? 'The live explosive setting is unknown. Compare the two labeled scenarios.' : 'Resistance group or required weapon modifier is unavailable.');
  if (falloff === null) reasons.push(weapon.channel === 'explosive' ? 'Blast exposure and radial falloff are not determined by shooter distance. Use the full-exposure reference scenarios.' : 'Distance is outside the exported curve or interpolation is unsupported. Extrapolation defaults are unavailable.');
  if (hits === null) reasons.push('The number of projectiles hitting this part is invalid.');
  const frameDamage = damage !== null && part.frameTransfer.factor !== null ? damage * part.frameTransfer.factor : null;
  const referenceHits = hitsToConfiguredHp(part, damage);
  return { damage, frameDamage, referenceHits, shotsToBreak: null, breakDamage: part.breakDamage,
    factor, falloff, reasons, status: 'calculated',
    caveat: 'Direct stage before health propagation. Reference hits assume a full independent pool, identical hits and unchanged resistance. Actual break timing is unavailable until pool and runtime rules are resolved.' };
}

export function visiblePart(part, state) {
  if (!part.geometry || state.removed?.has(part.id)) return false;
  if (state.isolated) return part.id === state.selected;
  if (state.hidden.has(part.id) || state.previewHidden?.has(part.id)) return false;
  if (state.reveal && part.resistanceGroup === 'Armor') return false;
  return true;
}

export function shouldSelectPointer(start, end) {
  return !!start && start.button === 0 && !start.multi && !end.cancelled && start.pointerId === end.pointerId && Math.hypot(start.x - end.x, start.y - end.y) <= 5;
}
