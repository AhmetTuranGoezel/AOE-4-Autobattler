import { calculateDamage, curveValue } from './combat.mjs';

export function technicalPart(part) {
  return !part.geometry || !!part.proxyDefinition || /socket|proxy/i.test(part.kind) ||
    /(?:^|_)(?:socket|pivot|helper)(?:_|$)|Pivot$/i.test(part.id) || part.tags.some(t => /\.(Socket|Proxy|Helper|Pivot)(\.|$)/.test(t));
}

export function recipientKey(part) {
  return part.healthPool?.kind === 'shared-frame' && part.healthPool.combatPart ? `pool:${part.healthPool.combatPart}` : `part:${part.id}`;
}

export function orderedRecipients(hits, parts) {
  const byId = new Map(parts.map(p => [p.id, p])), seen = new Set();
  return [...hits].sort((a, b) => a.distance - b.distance).flatMap(hit => {
    const part = byId.get(hit.id);
    if (!part || technicalPart(part)) return [];
    const recipient = recipientKey(part);
    if (seen.has(recipient)) return [];
    seen.add(recipient);
    return [{ ...hit, recipient, part }];
  });
}

export function shotIntersections(hits, parts, weapon, model, options = {}) {
  return orderedRecipients(hits, parts).map((hit, index) => {
    const attenuation = index === 0 ? 1 : options.assumePenetration && Number.isFinite(weapon.penetration?.perHitMultiplier) ? weapon.penetration.perHitMultiplier ** index : null;
    const direct = calculateDamage(hit.part, weapon, model, { ...options, pellets: options.pellets ?? 1 });
    return { ...hit, attenuation, damage: attenuation !== null && direct.damage !== null ? direct.damage * attenuation : null,
      status: index === 0 ? 'calculated surface response' : attenuation === null ? 'geometric intersection only' : 'estimated eligible-recipient scenario' };
  });
}

// One periodic status per recipient: overlapping fires refresh, never stack full burns.
// Omitted native duration-refresh behavior is an explicit scenario, not an extracted rule.
export function burnTimeline(burn, applications = [0], { refresh = true, factor = 1, horizon = 12 } = {}) {
  if (!burn || ![burn.damagePerTick, burn.tickInterval, burn.duration, factor].every(Number.isFinite) || burn.stackLimit !== 1) return [];
  const starts = [...new Set(applications)].sort((a, b) => a - b);
  const events = [];
  let expiry = -1, nextTick = null;
  for (let step = 0; step <= Math.round(horizon * 1000); step++) {
    const t = step / 1000;
    if (starts.some(start => Math.abs(start - t) < 0.0005)) {
      if (t >= expiry - 1e-6) { expiry = t + burn.duration; nextTick = t + (burn.immediateTick ? 0 : burn.tickInterval); }
      else if (refresh) expiry = t + burn.duration;
    }
    if (nextTick !== null && t >= nextTick - 1e-6 && t < expiry - 1e-6) {
      events.push({ time: Number(t.toFixed(3)), component: 'burn', damage: burn.damagePerTick * factor });
      nextTick += burn.tickInterval;
    }
  }
  return events;
}

export function fireApplications(burn, shotTimes = [0]) {
  if (!burn || !Number.isFinite(burn.applicationInterval) || !Number.isFinite(burn.lifetime)) return [];
  return [...new Set(shotTimes.flatMap(start => Array.from({ length: Math.ceil(burn.lifetime / burn.applicationInterval) }, (_, i) => Number((start + i * burn.applicationInterval).toFixed(5)))))];
}

export function cumulative(events, time = Infinity) {
  const result = { impact: 0, blast: 0, burn: 0 };
  for (const e of events) if (e.time <= time) {
    if (!Number.isFinite(e.damage)) result[e.component] = null;
    else if (result[e.component] !== null) result[e.component] += e.damage;
  }
  return { ...result, total: Object.values(result).every(Number.isFinite) ? result.impact + result.blast + result.burn : null };
}

export function sampleBlast(samples, parts, weapon, model, { radius, explosiveFlag = null } = {}) {
  if (!(radius > 0)) return [];
  const byId = new Map(parts.map(p => [p.id, p])), groups = new Map();
  for (const sample of samples) {
    const part = byId.get(sample.id);
    if (!part || technicalPart(part)) continue;
    const key = recipientKey(part);
    if (!groups.has(key)) groups.set(key, { part, recipient: key, weight: 0, exposed: 0, radial: 0, samples: 0, ids: new Set() });
    const group = groups.get(key), weight = sample.weight ?? 1;
    group.weight += weight; group.samples++; group.ids.add(part.id);
    if (sample.distance > radius || !sample.exposed) continue;
    const keys = weapon.blast?.curve, position = sample.distance / radius;
    const falloff = keys?.length && position < keys[0].Time ? keys[0].Value : curveValue(keys, position);
    group.exposed += weight;
    if (!Number.isFinite(falloff)) group.unknownFalloff = true;
    else group.radial += weight * falloff;
  }
  return [...groups.values()].filter(g => g.exposed > 0).map(g => {
    const exposure = !g.unknownFalloff && g.weight ? g.radial / g.weight : null;
    const result = calculateDamage(g.part, weapon, model, { exposure, explosiveFlag });
    return { ...g, ids: [...g.ids], exposure, exposedFraction: g.exposed / g.weight, damage: result.damage, status: 'estimated surface exposure',
      reason: 'Area-weighted triangle samples and render-mesh occlusion, not recovered game collision or native blast aggregation. Inner curve region assumes constant first-key extrapolation.' };
  });
}
