// Shared offensive-ability model: how a mon's ONE active ability changes its damage.
// Used by the Damage lab (calc-view.js, full battle context) and the Moves table
// (moves-view.js, context-free expected damage). Single source of truth — moved out
// of calc-view.js verbatim so both views agree.

export const hasFlag = (mv, f) => (mv.flags || []).includes(f);

// Stat-stage multiplier (+1 = ×1.5, −1 = ×⅔ …).
export const stageMult = (n) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));

// Compatibility name for label consumers. Numerical effects live in item-model.js.
export { ITEMS as OFF_ITEMS } from "./item-model.js";

// Multi-hit moves whose power escalates per strike and whose accuracy rolls per strike
// (ending on the first miss): Triple Axel = 20+40+60 (120 max), Triple Kick = 10+20+30 (60 max).
export const ESCALATING_HIT_POWERS = {
  "Triple Axel": [20, 40, 60],
  "Triple Kick": [10, 20, 30],
};

// Population Bomb and escalating multi-hit moves (without Skill Link) reroll accuracy
// for every strike and end on the first miss.
export function expectedHitsForAccuracy(mv, hits, accuracy, skillLink = false) {
  const p = Math.max(0, Math.min(1, accuracy));
  if (hits <= 1 || p >= 1) return hits * p;
  const perHitRoll = mv?.name === "Population Bomb" || (!!ESCALATING_HIT_POWERS[mv?.name] && !skillLink);
  if (!perHitRoll) return hits * p;
  return p * (1 - p ** hits) / (1 - p);
}

// Expected total base power across hits, folding in per-hit accuracy checks.
export function expectedPowerForAccuracy(mv, bp, hits, accuracy, skillLink = false) {
  const p = Math.max(0, Math.min(1, accuracy));
  const hitPowers = ESCALATING_HIT_POWERS[mv?.name];
  if (hitPowers) {
    if (p >= 1) return hitPowers.reduce((s, x) => s + x, 0);
    if (skillLink) return hitPowers.reduce((s, x) => s + x, 0) * p;
    return hitPowers.reduce((s, x, i) => s + x * p ** (i + 1), 0);
  }
  return bp * expectedHitsForAccuracy(mv, hits, accuracy, skillLink);
}

export const OFF_ABIL = {
  "huge-power": ({ cat }) => (cat === "physical" ? { mult: 2, note: "Huge Power" } : null),
  "pure-power": ({ cat }) => (cat === "physical" ? { mult: 2, note: "Pure Power" } : null),
  "water-bubble": ({ mv }) => (mv.type === "water" ? { mult: 2, note: "Water Bubble" } : null),
  adaptability: () => ({ stab: 2, note: "Adaptability" }),
  technician: ({ bp }) => (bp <= 60 ? { mult: 1.5, note: "Technician" } : null),
  transistor: ({ mv }) => (mv.type === "electric" ? { mult: 1.5, note: "Transistor" } : null),
  "dragons-maw": ({ mv }) => (mv.type === "dragon" ? { mult: 1.5, note: "Dragon's Maw" } : null),
  "rocky-payload": ({ mv }) => (mv.type === "rock" ? { mult: 1.5, note: "Rocky Payload" } : null),
  steelworker: ({ mv }) => (mv.type === "steel" ? { mult: 1.5, note: "Steelworker" } : null),
  "steely-spirit": ({ mv }) => (mv.type === "steel" ? { mult: 1.5, note: "Steely Spirit" } : null),
  // weather-conditional
  "sand-force": ({ mv, weather }) => (weather === "sand" && ["ground", "rock", "steel"].includes(mv.type) ? { mult: 1.3, note: "Sand Force" } : null),
  "solar-power": ({ cat, weather }) => (weather === "sun" && cat === "special" ? { mult: 1.5, note: "Solar Power" } : null),
  // move-flag based
  "iron-fist": ({ mv }) => (hasFlag(mv, "Punch") ? { mult: 1.2, note: "Iron Fist" } : null),
  "tough-claws": ({ mv }) => (hasFlag(mv, "Contact") ? { mult: 1.3, note: "Tough Claws" } : null),
  "strong-jaw": ({ mv }) => (hasFlag(mv, "Bite") ? { mult: 1.5, note: "Strong Jaw" } : null),
  "mega-launcher": ({ mv }) => (hasFlag(mv, "Pulse") ? { mult: 1.5, note: "Mega Launcher" } : null),
  sharpness: ({ mv }) => (hasFlag(mv, "Slicing") ? { mult: 1.5, note: "Sharpness" } : null),
  "punk-rock": ({ mv }) => (hasFlag(mv, "Sound") ? { mult: 1.3, note: "Punk Rock" } : null),
  "sheer-force": ({ mv }) => ((mv.secondaries || []).length ? { mult: 1.3, note: "Sheer Force" } : null),
  // pinch boosters (assume active, flagged)
  overgrow: ({ mv }) => (mv.type === "grass" ? { mult: 1.5, note: "Overgrow" } : null),
  blaze: ({ mv }) => (mv.type === "fire" ? { mult: 1.5, note: "Blaze" } : null),
  torrent: ({ mv }) => (mv.type === "water" ? { mult: 1.5, note: "Torrent" } : null),
  swarm: ({ mv }) => (mv.type === "bug" ? { mult: 1.5, note: "Swarm" } : null),
  // paradox — boost the highest offensive stat in sun (Proto) / electric terrain (Quark)
  protosynthesis: ({ cat, weather, hiStat }) => (weather === "sun" && ((hiStat === "atk" && cat === "physical") || (hiStat === "spa" && cat === "special")) ? { mult: 1.3, note: "Protosynthesis" } : null),
  "quark-drive": ({ cat, terrain, hiStat }) => (terrain === "electric" && ((hiStat === "atk" && cat === "physical") || (hiStat === "spa" && cat === "special")) ? { mult: 1.3, note: "Quark Drive" } : null),
  // status-boosted (ctx.status = the user's specific status: none|brn|psn|par)
  guts: ({ cat, status }) => (status !== "none" && cat === "physical" ? { mult: 1.5, note: "Guts" } : null),
  "toxic-boost": ({ cat, status }) => (status === "psn" && cat === "physical" ? { mult: 1.5, note: "Toxic Boost" } : null),
  "flare-boost": ({ cat, status }) => (status === "brn" && cat === "special" ? { mult: 1.5, note: "Flare Boost" } : null),
  // raw attack boosters
  hustle: ({ cat }) => (cat === "physical" ? { mult: 1.5, note: "Hustle" } : null),
  "gorilla-tactics": ({ cat }) => (cat === "physical" ? { mult: 1.5, note: "Gorilla Tactics" } : null),
  // hits twice (2nd at 25%) — Mega Kangaskhan
  "parental-bond": () => ({ mult: 1.25, note: "2 hits (Parental Bond)" }),
  // Kingambit: ×1.1 per fainted ally — team state we can't know; numbers show 0 fallen
  "supreme-overlord": () => ({ mult: 1, note: "×1.1/fallen ally not counted" }),
  // Champions-original mega abilities
  "fairy-aura": ({ mv }) => (mv.type === "fairy" ? { mult: 4 / 3, note: "Fairy Aura" } : null),
  "fire-mane": ({ mv }) => (mv.type === "fire" ? { mult: 1.5, note: "Fire Mane" } : null),
  // effectiveness / order based
  "tinted-lens": ({ typeEff }) => (typeEff < 1 ? { mult: 2, note: "Tinted Lens" } : null),
  neuroforce: ({ typeEff }) => (typeEff > 1 ? { mult: 1.25, note: "Neuroforce" } : null),
  analytic: ({ first }) => (first === false ? { mult: 1.3, note: "Analytic" } : null),
  reckless: ({ mv }) => (/recoil/i.test(mv.effect || "") ? { mult: 1.2, note: "Reckless" } : null),
};

// Damage effect of the ONE active ability.
export function abilityMods(ability, ctx) {
  const fn = ability && OFF_ABIL[ability];
  const res = fn && fn(ctx);
  if (!res) return { mult: 1, stab: null, notes: [] };
  return { mult: res.mult || 1, stab: res.stab || null, notes: res.note ? [res.note] : [] };
}

// Highest non-HP base stat key (for Protosynthesis / Quark Drive).
export const hiStatOf = (mon) => { const s = mon.stats; return ["atk", "def", "spa", "spd", "spe"].reduce((m, k) => (s[k] > s[m] ? k : m), "atk"); };

// -ate abilities retype Normal moves (and ×1.2); Protean/Libero give STAB to every move.
const ATE_ABIL = { aerilate: "flying", pixilate: "fairy", refrigerate: "ice", galvanize: "electric", dragonize: "dragon" };
const ATE_EXEMPT_MOVES = new Set(["Judgment", "Multi-Attack", "Natural Gift", "Revelation Dance", "Techno Blast"]);
export const PROTEAN = new Set(["protean", "libero"]);
export const WEATHER_BALL_TYPE = { rain: "water", sun: "fire", sand: "rock", snow: "ice" };
export const TERRAIN_PULSE_TYPE = { electric: "electric", grassy: "grass", psychic: "psychic", misty: "fairy" };

// Attack typing for a single active ability, without changing the catalog move.
// Weather Ball and Terrain Pulse keep their own rules even in a neutral field.
// Status moves keep their listed type in build previews and are not attacks.
export function attackTyping(move, ability, { weather, terrain, grounded = false } = {}) {
  const baseType = move?.type ?? null;
  const result = { baseType, type: baseType, ability: null, powerMult: 1 };
  if (!baseType || move.class === "status") return result;
  if (move.name === "Weather Ball") return { ...result, type: WEATHER_BALL_TYPE[weather] ?? baseType };
  if (move.name === "Terrain Pulse") return { ...result, type: (grounded && TERRAIN_PULSE_TYPE[terrain]) || baseType };
  if (ability === "liquid-voice" && baseType !== "water" && hasFlag(move, "Sound")) {
    return { ...result, type: "water", ability };
  }
  if (baseType === "normal" && Object.hasOwn(ATE_ABIL, ability) && !ATE_EXEMPT_MOVES.has(move.name)) {
    return { ...result, type: ATE_ABIL[ability], ability, powerMult: 1.2 };
  }
  return result;
}

// The attacker's default active ability: its most-used from usage, else its first.
export function offDefaultAbility(mon) {
  const abils = (mon.abilities || []).map((a) => a.slug);
  if (!abils.length) return null;
  const used = mon.usage && mon.usage.abilities;
  if (used && used.length) {
    for (const [name] of used) {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      if (abils.includes(slug)) return slug;
    }
  }
  return abils[0];
}

// --- helpers for context-free views (the Moves table) --------------------------------

// The subset of a mon's abilities that can change its damage output.
// Abilities that change Expected Power through ACCURACY rather than a damage multiplier — they still
// belong in the damage picture (No Guard makes a 70%-accurate Hurricane land every time).
export const ACC_ABIL = new Set(["no-guard", "compound-eyes"]);
export function damageAbilities(mon) {
  return (mon.abilities || []).map((a) => a.slug)
    .filter((s) => s in OFF_ABIL || Object.hasOwn(ATE_ABIL, s) || s === "liquid-voice" || PROTEAN.has(s) || ACC_ABIL.has(s)
      || ["klutz", "unburden", "super-luck", "sniper", "simple", "contrary", "levitate", "eelevate"].includes(s));
}

// Ability effect on one move WITHOUT a battle: neutral context normally; with
// bestCase, conditional abilities (weather / terrain / status / pinch) count at their
// most favorable state. Target-dependent abilities (Tinted Lens, Neuroforce, Analytic)
// never fire here — they need a real matchup.
// Returns { mult, stab, acc, type, note }.
export function offenseMult(ability, mon, mv, bp, bestCase, field = {}) {
  const typing = attackTyping(mv, ability, field);
  const out = { mult: typing.powerMult, stab: null, acc: 1, alwaysHits: false, type: typing.type,
    note: typing.ability ? `→ ${typing.type}${typing.ability === "liquid-voice" ? " (Liquid Voice)" : ""}` : "" };
  if (!ability) return out;
  const cat = mv.class;
  if (PROTEAN.has(ability)) { out.stab = 1.5; out.note = "Protean"; }
  const hiStat = hiStatOf(mon);
  // A field the caller has actually pinned (Rain, Electric Terrain …) is REAL: best-case must not
  // upgrade it to "whichever weather flatters this ability most" — it only explores what's still unset.
  const weather = field.weather && field.weather !== "none" ? field.weather : "none";
  const terrain = field.terrain && field.terrain !== "none" ? field.terrain : "none";
  const base = { mv, cat, bp, weather, terrain, status: "none", typeEff: 1, first: null, hiStat };
  const ctxs = bestCase
    ? [base,
      ...(weather === "none" ? [{ ...base, weather: "sand" }, { ...base, weather: "sun" }, { ...base, weather: "rain" }, { ...base, weather: "snow" }] : []),
      ...(terrain === "none" ? [{ ...base, terrain: "electric" }] : []),
      { ...base, status: "brn" }, { ...base, status: "psn" }]
    : [base];
  let best = { mult: 1, stab: null, notes: [] };
  for (const ctx of ctxs) {
    const r = abilityMods(ability, ctx);
    if (r.mult > best.mult || (r.stab && !best.stab)) best = r;
  }
  out.mult *= best.mult;
  // a stab-modifying ability (Adaptability) only upgrades REAL STAB — the mon must have the
  // move's (post--ate) type, exactly like the calc's matchup math gates it
  const stabOk = best.stab && mon.types.includes(out.type);
  if (stabOk) out.stab = best.stab;
  // drop the ability's note when its only contribution was a stab boost that didn't apply
  if (best.notes.length && (best.mult !== 1 || stabOk)) out.note = out.note ? `${out.note} · ${best.notes[0]}` : best.notes[0];
  if (ability === "hustle" && cat === "physical") out.acc = 0.8;   // Hustle's accuracy cost
  if (ability === "compound-eyes") out.acc = 1.3;                  // Compound Eyes sharpens every move
  if (ability === "no-guard") out.alwaysHits = true;               // No Guard — accuracy stops mattering
  return out;
}
