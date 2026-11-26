import { damageFactor } from './combat.mjs';

export const DAMAGE_TYPES = { physical: 'Bullets', fire: 'Fire', electric: 'Electric', melee: 'Melee', explosive: 'Explosives' };
export const MULTIPLIER_COLORS = { increased: '#68d7be', normal: '#b6c7da', reduced: '#e1ae55', zero: '#e8757d', unknown: '#777e8c' };
export const formatNumber = n => Number.isFinite(n) ? n.toLocaleString('en', { maximumFractionDigits: 3 }) : 'Unknown';
export const formatMultiplier = n => Number.isFinite(n) ? `${formatNumber(n)}\u00d7` : 'Unknown';

export function multiplierCategory(n) {
  return !Number.isFinite(n) ? 'unknown' : n === 0 ? 'zero' : n > 1 ? 'increased' : n < 1 ? 'reduced' : 'normal';
}

export function multiplierExplanation(n) {
  if (!Number.isFinite(n)) return 'Damage response not established';
  if (n === 0) return 'Verified zero damage to this part for this response';
  if (n === 1) return '100% gets through to this part';
  return n < 1 ? `${formatNumber(n * 100)}% gets through / ${formatNumber((1 - n) * 100)}% less damage`
    : `${formatNumber((n - 1) * 100)}% more damage to this part`;
}

export function multiplierColor(n) {
  const category = multiplierCategory(n);
  if (!['reduced', 'increased'].includes(category)) return MULTIPLIER_COLORS[category];
  const [from, to, weight] = category === 'reduced' ? (n <= 0.5 ? [0xc44a29, 0xf5913b, n * 2] : [0x4279bd, 0x68b2ef, (n - 0.5) * 2]) : (n <= 1.5 ? [0x32cbaa, 0x55f0bf, (n - 1) * 2] : [0xdd5396, 0xff7cbb, Math.min(1, n - 1.5)]);
  const channel = shift => Math.round(((from >> shift) & 255) * (1 - weight) + ((to >> shift) & 255) * weight);
  return '#' + [16, 8, 0].map(shift => channel(shift).toString(16).padStart(2, '0')).join('');
}

export function analyzeMultiplier(part, weapon, arc, type = 'physical', explosiveFlag = null) {
  const group = part.resistanceGroup, channels = arc.damageModel.data.groups;
  const base = type === 'explosive' ? damageFactor(group, { channel: type }, channels, explosiveFlag)
    : channels[group]?.[type]?.damage_taken_multiplier ?? null;
  const unsupported = type === 'physical' && weapon.channel !== 'physical';
  const factor = unsupported ? null : damageFactor(group, { ...weapon, channel: type }, channels, explosiveFlag);
  const modifier = type === 'physical' && group === 'Armor' ? weapon.armorMultiplier
    : type === 'physical' && ['WeakPoint', 'Critical'].includes(group) ? weapon.weakpointMultiplier : null;
  return { factor, base, modifier, modifierApplies: type === 'physical' && ['Armor', 'WeakPoint', 'Critical'].includes(group), capped: type === 'physical' && group === 'Armor', category: multiplierCategory(factor),
    color: multiplierColor(factor),
    modifierLabel: group === 'Armor' ? 'Weapon ARC armor modifier' : 'Weapon ARC weak-point modifier',
    explanation: unsupported ? 'This weapon has no supported bullet calculation against ARC.' : multiplierExplanation(factor),
    scenarios: type === 'explosive' ? [false, true].map(flag => ({ flag, factor: damageFactor(group, { channel: type }, channels, flag) })) : [],
    scenario: type === 'explosive' && explosiveFlag !== null };
}

export function partRole(part) {
  if (!part.geometry) return 'Socket / technical record';
  if (part.resistanceGroup === 'Armor') return 'Armor plating';
  if (/weakpoint/i.test(part.id)) return 'High-response target';
  if (/core/i.test(part.id)) return 'Internal core';
  if (/thruster/i.test(part.id)) return /armor|root/i.test(part.id) ? 'Thruster structure' : 'Movement thruster';
  if (/inside|subframe/i.test(part.id)) return 'Inner structure';
  if (/leg|ankle|foot|joint/i.test(part.id)) return 'Leg / joint';
  if (/weapon|gun|barrel|rifle|turret|launcher/i.test(part.id)) return 'Weapon assembly';
  if (/eye|head|scanner/i.test(part.id)) return 'Head / sensor';
  return 'Body structure';
}

export function displayPartName(part, arcId) {
  const side = value => value === 'L' ? 'Left' : value === 'R' ? 'Right' : 'Center';
  let match = /^ThrusterArmor_(\d+)$/.exec(part.id);
  if (arcId === 'rocketeer' && match) {
    const parent = /^Thruster_([LR])_(\d+)$/.exec(part.parent || '');
    return parent ? `${side(parent[1])} thruster ${Number(parent[2])} / cover ${(Number(match[1]) - 1) % 4 + 1}` : part.name;
  }
  match = /^Thruster_([LR])_(\d+)$/.exec(part.id);
  if (match) return `${side(match[1])} thruster ${Number(match[2])}`;
  if (['bastion', 'bombardier'].includes(arcId)) {
    if (part.id === 'Weakpoint_02') return 'Rear canister';
    match = /^Weakpoint_01_([LR])_(\d+)$/.exec(part.id);
    if (match) return `${side(match[1])} leg joint ${Number(match[2])}`;
    match = /^Head_01_Armor_(\d+)_([LR])_\d+$/.exec(part.id);
    if (match) return `${side(match[2])} head plate ${Number(match[1])}`;
  }
  if (arcId === 'rocketeer') {
    if (part.id === 'HeavyDrone_01_Missile_Weapon_Body_01') return 'Missile weapon housing';
    match = /^HeavyDrone_01_Missile_Weapon_Launcher_([LR])_01$/.exec(part.id);
    if (match) return `${side(match[1])} missile launcher`;
    return part.name.replace(/^Heavy Drone 1 Missile /, 'Missile ');
  }
  return part.name;
}

export function shortConsequence(part, arc) {
  if (part.indestructibleTag) return 'Indestructible-tagged; not a break target.';
  const rule = part.chainDestruction.find(r => r.destinations.length && r.trigger.bHealthThresholdTrigger && Number.isFinite(r.trigger.HealthThreshold));
  if (rule) {
    const names = rule.destinations.map(id => arc.parts.find(p => p.id === id)?.name || id);
    return `At ${formatNumber(rule.trigger.HealthThreshold * 100)}% HP: destroys ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}.`;
  }
  const event = part.otherConsequences.events.find(e => e.destructionDamage > 0);
  if (event) return `Health-group destruction: ${formatNumber(event.destructionDamage)} extra damage; destination unresolved.`;
  return null;
}

export function destructionPreview(part) {
  // Only explicit game-rule targets are hidden; model parentage is not a rule.
  return [...new Set(part.chainDestruction.filter(r => r.trigger.bHealthThresholdTrigger && Number.isFinite(r.trigger.HealthThreshold))
    .flatMap(r => r.destinations))];
}

function region(part) {
  if (!part.geometry) return 'Sockets & technical';
  if (/leg|ankle|foot|joint|weakpoint_01/i.test(part.id)) return 'Legs & joints';
  if (/thruster/i.test(part.id)) return 'Thrusters';
  if (/weapon|gun|barrel|rifle|launcher|turret/i.test(part.id)) return 'Weapons';
  if (/head|eye|sensor|scanner/i.test(part.id)) return 'Head & sensors';
  if (/core|weakpoint/i.test(part.id)) return 'Cores & weak points';
  return 'Body & covers';
}

export function groupParts(parts) {
  const regions = new Map();
  for (const part of parts) {
    const name = region(part);
    if (!regions.has(name)) regions.set(name, new Map());
    const stem = part.id.replace(/(?:^|_)(?:L|R|C|A|B|D|Left|Right|\d+)(?=_|$)/gi, '_').replace(/\d+/g, '').replace(/_+/g, '_');
    const key = JSON.stringify([stem, part.resistanceGroup, part.partHp, part.indestructibleTag, part.healthPool.kind]);
    const families = regions.get(name);
    if (!families.has(key)) families.set(key, { key, name: partRole(part), parts: [] });
    families.get(key).parts.push(part);
  }
  return [...regions].map(([name, families]) => ({ name, families: [...families.values()] }));
}
