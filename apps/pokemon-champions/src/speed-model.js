// Static Level 50 benchmarks are not tournament spreads or battle simulations.
import { displayName } from "./data.js";
import { STAT_KEYS, statsFor } from "./effective-stats.js";
import { buildSpeed } from "./matchup-model.js";
import { stageMult } from "./offense-model.js";
import { NATURES, natureMultiplier } from "./set-model.js";
import { CAP, statValues } from "./stat-lab.js";

export const SPEED_PRESETS = [
  { id: "max", label: "Max +Spe", points: CAP, nature: "timid", assumption: `${CAP} SP · +Spe` },
  { id: "neutral", label: "Max neutral", points: CAP, nature: null, assumption: `${CAP} SP · neutral` },
  { id: "uninvested", label: "Uninvested", points: 0, nature: null, assumption: "0 SP · neutral" },
  { id: "min", label: "Min −Spe", points: 0, nature: "brave", assumption: "0 SP · −Spe" },
];
export const DEFAULT_SPEED_PRESET = SPEED_PRESETS[0].id;
export const speedPreset = (id) => SPEED_PRESETS.find((preset) => preset.id === id) || SPEED_PRESETS[0];
const validStat = (stat) => Number.isFinite(stat) && stat > 0;
const byName = (a, b) => displayName(a.mon).localeCompare(displayName(b.mon), "en") || a.mon.slug.localeCompare(b.mon.slug);

export function unmodifiedSpeed(mon, spread, nature) {
  return validStat(mon?.stats?.spe) ? statValues(mon, spread, nature).spe : null;
}

export function speedBenchmarks(mon) {
  return SPEED_PRESETS.map((preset) => {
    const speed = unmodifiedSpeed(mon, { spe: preset.points }, preset.nature);
    return { ...preset, speed, plusOne: speed === null ? null : Math.floor(speed * stageMult(1)), tailwind: speed === null ? null : speed * 2 };
  });
}

export function teamMemberSpeed(member, data) {
  // Saved Team builds have no battle stages or field. buildSpeed already applies
  // the existing item legality/activity rules (e.g. Mega Stone, Klutz, Iron Ball).
  if (!validStat(member?.mon?.stats?.spe)) return null;
  const { mon, spread, nature, item, ability } = member;
  return buildSpeed({ mon, spread, nature, item, ability }, data);
}

export function rankTeamSpeeds(team, data) {
  const rows = team.map((member) => ({ member, mon: member.mon, speed: teamMemberSpeed(member, data) }))
    .sort((a, b) => (b.speed ?? 0) - (a.speed ?? 0));
  const counts = new Map();
  for (const { speed } of rows) if (speed !== null) counts.set(speed, (counts.get(speed) || 0) + 1);
  return rows.map((row) => ({ ...row, tied: (counts.get(row.speed) || 0) > 1 }));
}

// Only static roster data is cached. Meta changes and team edits don't replace it.
const contexts = new WeakMap();
function rosterContext(pokemon) {
  if (!contexts.has(pokemon)) {
    const forms = new Map(pokemon.filter((mon) => mon.available !== false).map((mon) => [mon.slug, mon]));
    contexts.set(pokemon, { forms, presets: new Map(), stats: new Map() });
  }
  return contexts.get(pokemon);
}

export function compareRosterSpeed(pokemon, { slug, speed }, presetId = DEFAULT_SPEED_PRESET) {
  const faster = [], ties = [], slower = [];
  if (!validStat(speed)) return { total: 0, faster, ties, slower };
  const ctx = rosterContext(pokemon), preset = speedPreset(presetId);
  const key = presetId === "base" ? "base" : preset.id;
  if (!ctx.presets.has(key)) {
    ctx.presets.set(key, [...ctx.forms.values()].flatMap((mon) => {
      if (!validStat(mon.stats?.spe)) return [];
      const speed = key === "base" ? mon.stats.spe : unmodifiedSpeed(mon, { spe: preset.points }, preset.nature);
      return speed === null ? [] : [{ mon, speed }];
    }));
  }
  for (const row of ctx.presets.get(key)) {
    if (row.mon.slug === slug) continue;
    (row.speed > speed ? faster : row.speed < speed ? slower : ties).push(row);
  }
  faster.sort((a, b) => a.speed - b.speed || byName(a, b));
  ties.sort(byName);
  slower.sort((a, b) => b.speed - a.speed || byName(a, b));
  return { total: faster.length + ties.length + slower.length, faster, ties, slower };
}

// Bin the comparison itself, never a second roster or a set of weighted usage
// records. Nice integer steps keep both the axis and touch targets manageable.
export function speedDistribution(comparison, current) {
  const rows = [...comparison.slower, ...comparison.ties, ...comparison.faster];
  const peak = rows.reduce((max, row) => Math.max(max, row.speed), current || 0);
  const step = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].find(n => peak < n * 21)
    ?? Math.ceil(peak / 20);
  const count = Math.floor(peak / step) + 1, end = count * step;
  const bins = Array.from({ length: count }, (_, i) => ({ lo: i * step, hi: (i + 1) * step - 1, rows: [] }));
  for (const row of rows) bins[Math.floor(row.speed / step)].rows.push(row);
  const maxCount = Math.max(1, ...bins.map(bin => bin.rows.length));
  const stride = Math.max(1, Math.ceil(count / 4));
  const ticks = Array.from({ length: Math.ceil(count / stride) }, (_, i) => i * stride * step)
    .filter(n => n === 0 || end - n >= stride * step / 2);
  ticks.push(end);
  return { bins, end, maxCount, ticks, markerPercent: current / end * 100,
    outspeedsPercent: comparison.total ? Math.round(comparison.slower.length / comparison.total * 100) : null };
}

const STAT_MODS = Object.fromEntries(STAT_KEYS.map((key) => {
  const mods = NATURES.map((nature) => natureMultiplier(nature, key));
  return [key, { min: Math.min(...mods), max: Math.max(...mods) }];
}));
function baseStat(mon, key) {
  if (key !== "bst") return mon.stats?.[key];
  return STAT_KEYS.every((stat) => validStat(mon.stats?.[stat]))
    ? STAT_KEYS.reduce((sum, stat) => sum + mon.stats[stat], 0) : null;
}

export function baseStatContext(mon, pokemon) {
  const ctx = rosterContext(pokemon);
  const lv = mon.stats ? statsFor(mon, "lv50") : {};
  return [...STAT_KEYS, "bst"].map((key) => {
    if (!ctx.stats.has(key)) {
      const values = [...ctx.forms.values()].map((form) => baseStat(form, key)).filter(validStat).sort((a, b) => a - b);
      const mid = Math.floor(values.length / 2);
      const median = !values.length ? null : values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
      ctx.stats.set(key, { values, median });
    }
    const { values, median } = ctx.stats.get(key);
    const base = baseStat(mon, key);
    const mods = STAT_MODS[key];
    const range = mods && validStat(base) ? [Math.floor(lv[key] * mods.min), Math.floor((lv[key] + CAP) * mods.max)] : null;
    const rank = ctx.forms.has(mon.slug) && validStat(base) ? 1 + values.filter((value) => value > base).length : null;
    const bottomRank = rank === null ? null : 1 + values.filter((value) => value < base).length;
    return { key, range, median, rank, bottomRank, total: values.length };
  });
}
