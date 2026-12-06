// Pure numerical mechanics extracted from the Damage view. Both consumers call
// evaluateMove: range, rounding, type overrides, abilities, items and KO guards
// have one implementation. This module does not depend on DOM or saved state.
import { grassKnotBP, confirmedMoveIds } from "./data.js";
import { statsFor } from "./effective-stats.js";
import { applyAbility } from "./type-defense.js";
import { hasFlag, abilityMods, hiStatOf, attackTyping, PROTEAN, stageMult, WEATHER_BALL_TYPE, TERRAIN_PULSE_TYPE, ESCALATING_HIT_POWERS, expectedHitsForAccuracy, expectedPowerForAccuracy } from "./offense-model.js";
import { normalizeItem, itemLabel, itemActive, itemDamage, itemAccuracy, itemSpeed, seedEffect, itemAtHit, isGrounded, resistBerry, critChance } from "./item-model.js";
import { natureMultiplier as natureMult } from "./set-model.js";

const pokeRound = (v) => { const f = Math.floor(v); return v - f > 0.5 ? f + 1 : f; };
function computeDamage(p) {
  let base = 0;
  if (p.power && p.atk && p.def) {
    base = Math.floor(2 * p.level / 5 + 2);
    base = Math.floor(base * p.power * p.atk / p.def);
    base = Math.floor(base / 50) + 2;
  }
  if (!base || p.type === 0) return { base, rolls: new Array(16).fill(0), min: 0, max: 0 };
  const rolls = [];
  for (let r = 85; r <= 100; r++) {
    let d = base;
    d = pokeRound(d * p.weather);
    d = pokeRound(d * p.crit);
    d = Math.floor(d * r / 100);
    d = pokeRound(d * p.stab);
    d = Math.floor(d * p.type);
    if (p.burn < 1) d = Math.floor(d * p.burn);
    d = pokeRound(d * p.other);
    rolls.push(Math.max(1, d));
  }
  return { base, rolls, min: Math.min(...rolls), max: Math.max(...rolls) };
}

function sumHitDamage(baseParams, hitBPs, bpMul, firstOther, laterOther) {
  let min = 0, max = 0;
  for (let i = 0; i < hitBPs.length; i++) {
    const r = computeDamage({
      ...baseParams,
      power: Math.max(1, Math.round(hitBPs[i] * bpMul)),
      other: i === 0 ? firstOther : laterOther,
    });
    min += r.min;
    max += r.max;
  }
  return { min, max };
}

// --- eHP breaker helpers --------------------------------------------------
// Offensive model for the "who can break this target" finder. Each roster mon is
// ranked by real damage (via computeDamage, the exact Gen-9 formula) vs the target's
// real Lv50 HP, folding in multi-hit, weight/speed-based power, the correct attacking/
// defending stat per move, offensive abilities, accuracy, and move practicality.
const NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// Moves whose damage is a flat amount or a fraction of HP, and unmodelable "return" moves.
const FIXED_DMG = { "Seismic Toss": 50, "Night Shade": 50, "Sonic Boom": 20, "Dragon Rage": 40 };  // Lv50
const FRAC_HP = { "Super Fang": 0.5, "Nature's Madness": 0.5, Ruination: 0.5, "Guardian of Alola": 0.75 };
const FIXED_BP = { Return: 102, Frustration: 102, "Hidden Power": 60, "Hard Press": 100 };   // variable BP → representative value (Hard Press: target at full HP = max 100)
const LOWHP_BP = new Set(["Flail", "Reversal"]);                          // BP rises as HP drops — assume full HP (weakest)
const SE_BOOST_MOVES = new Set(["Collision Course", "Electro Drift"]);    // ×1.3333 when super-effective
const COUNTER_MOVES = new Set(["Counter", "Mirror Coat", "Metal Burst", "Comeuppance"]);
// Damaging moves whose special mechanic isn't fully modeled → surface a "~approx" flag so the number isn't trusted blindly.
const UNMODELED = new Set(["Beat Up", "Fling", "Present", "Spit Up", "Trump Card", "Natural Gift", "Wring Out", "Crush Grip", "Punishment", "Stored Power", "Power Trip", "Grass Pledge", "Fire Pledge", "Water Pledge", "Eruption", "Water Spout", "Dragon Energy", "Final Gambit", "Endeavor"]);
const isOHKO = (mv) => /equal to the target's maximum hp/i.test(mv.effect || "");
// Turn-wasting / self-risking moves that shouldn't be a mon's headline threat:
// charge/recharge turns, fails-if-hit, user faints, ½-max-HP cost, crash on miss.
const RISKY_MOVES = new Set(["Focus Punch", "Explosion", "Self-Destruct", "Misty Explosion", "Final Gambit", "Steel Beam", "Mind Blown", "High Jump Kick", "Jump Kick", "Future Sight"]);   // Future Sight: hits 2 turns late
const isDrawback = (mv) => (mv.flags || []).includes("Recharge") || (mv.flags || []).includes("Two-turn") || RISKY_MOVES.has(mv.name);
// Charge moves with special handling: `skip` = weather that removes the charge turn
// (fires instantly — no longer a drawback); `boost` = stat stage gained while charging
// that applies to the hit itself (+1 = ×1.5). Power Herb is not in Champions.
const CHARGE_MOVES = {
  "Electro Shot": { boost: "spa", skip: "rain" },
  "Meteor Beam": { boost: "spa" },
  "Solar Beam": { skip: "sun" },
  "Solar Blade": { skip: "sun" },
};

// Classify a move's base output. ctx = { userWeight, targetWeight, userSpe, targetSpe }.
// Returns one of: {kind:'normal', bp, hits, notes} | {kind:'fixed', dmg, notes}
//  | {kind:'frac', frac, notes} | {kind:'ohko', notes} | {kind:'skip', note}
function effectivePower(mv, ctx) {
  const name = mv.name || "";
  const eff = (mv.effect || "").toLowerCase();
  // Later sentences can describe conditional items such as Loaded Dice.
  const hitEffect = eff.split(/[.!]/, 1)[0];
  const notes = [];
  if (COUNTER_MOVES.has(name)) return { kind: "skip", note: "depends on the hit taken" };
  if (isOHKO(mv)) return { kind: "ohko", notes: ["OHKO"] };
  if (name in FIXED_DMG) return { kind: "fixed", dmg: FIXED_DMG[name], notes: ["fixed dmg"] };
  if (name in FRAC_HP) return { kind: "frac", frac: FRAC_HP[name], notes: [`${Math.round(FRAC_HP[name] * 100)}% HP`] };
  if (name in FIXED_BP) return { kind: "normal", bp: FIXED_BP[name], hits: 1, notes: [] };   // Return/Frustration/Hidden Power → representative BP
  if (LOWHP_BP.has(name)) return { kind: "normal", bp: 20, hits: 1, notes: ["low-HP move (assumes full HP)"] };   // Flail/Reversal weakest at full

  const done = (bp, hits = 1) => ({ kind: "normal", bp, hits, notes });
  const esc = ESCALATING_HIT_POWERS[name];
  if (esc) {
    const avgBp = esc.reduce((s, x) => s + x, 0) / esc.length;
    notes.push(`${esc.join("+")} (${esc.length} hits)`);
    return { kind: "normal", bp: avgBp, hits: esc.length, hitBPs: esc, notes };
  }
  if (name === "Grass Knot" || name === "Low Kick") { notes.push("weight"); return done(grassKnotBP(ctx.targetWeight || 0)); }
  if (name === "Heavy Slam" || name === "Heat Crash") {
    const r = ctx.targetWeight ? Math.floor((ctx.userWeight || 0) / ctx.targetWeight) : 0;
    notes.push("weight");
    return done(r >= 5 ? 120 : r === 4 ? 100 : r === 3 ? 80 : r === 2 ? 60 : 40);
  }
  if (name === "Gyro Ball") { notes.push("speed"); return done(ctx.userSpe ? Math.min(150, Math.floor((25 * (ctx.targetSpe || 0)) / ctx.userSpe) + 1) : 1); }
  if (name === "Electro Ball") {
    const r = ctx.targetSpe ? (ctx.userSpe || 0) / ctx.targetSpe : 0;
    notes.push("speed");
    return done(r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40);
  }
  let hits = 1;
  const range = hitEffect.match(/hits (\w+) to (\w+) times/);
  const fixedH = hitEffect.match(/hits (\w+) times/);
  if (range && NUMWORD[range[1]] && NUMWORD[range[2]]) {
    const lo = NUMWORD[range[1]], hi = NUMWORD[range[2]];
    hits = ctx.skillLink ? hi : lo === 2 && hi === 5 ? 3.1 : (lo + hi) / 2;   // Skill Link always max hits; 2–5 uses the Gen-5+ weighting
    if (ctx.skillLink && hi > 1) notes.push("Skill Link");
  } else if (fixedH && NUMWORD[fixedH[1]]) hits = NUMWORD[fixedH[1]];
  else if (/hits twice/.test(hitEffect)) hits = 2;
  if (hits !== 1) notes.push(`${hits % 1 ? hits.toFixed(1) : hits}× hits`);
  if (!mv.power) return { kind: "skip", note: "variable power (unmodeled)" };   // never emit phantom 1-pw rows
  return done(mv.power, hits);
}

// Conditional-damage effects, resolved from the real battle state we track. Each fn gets
// c = { eb, first, st, target }: first = attacker moves first (speed layer); st = attacker
// settings (item/ability/boost); target = the configured defender (item, Mega-ness, …).
// Returns { mult, bpMul, note, blocked }; flags without mult mark conditions we can't verify.
const CONDITIONAL = {
  "Weather Ball": (c) => (c.eb.weather !== "none" ? { mult: 2, note: `×2 · ${WEATHER_BALL_TYPE[c.eb.weather]}-type` } : null),
  "Solar Beam": (c) => (["sand", "rain", "snow"].includes(c.eb.weather) ? { mult: 0.5, note: "½ weather" } : null),
  "Solar Blade": (c) => (["sand", "rain", "snow"].includes(c.eb.weather) ? { mult: 0.5, note: "½ weather" } : null),
  Facade: (c) => (c.eb.userStatus !== "none" ? { mult: 2, note: "×2 status" } : null),
  Hex: (c) => (c.eb.targetStatus !== "none" ? { mult: 2, note: "×2 status" } : null),
  "Infernal Parade": (c) => (c.eb.targetStatus !== "none" ? { mult: 2, note: "×2 status" } : null),
  Venoshock: (c) => (c.eb.targetStatus === "psn" ? { mult: 2, note: "×2 poison" } : null),
  "Barb Barrage": (c) => (c.eb.targetStatus === "psn" ? { mult: 2, note: "×2 poison" } : null),
  "Dream Eater": (c) => (c.eb.targetStatus === "slp" ? { note: "vs sleep" } : { blocked: true, note: "needs sleep" }),
  Nightmare: (c) => (c.eb.targetStatus === "slp" ? null : { blocked: true, note: "needs sleep" }),
  // items — the attacker's OWN item (per-mon override honoured), and only removable target items
  Acrobatics: (c) => (itemAtHit(c.st.item, c.st.ability, c.eb.terrain) === "none" ? { mult: 2, note: "×2 no item" } : null),
  "Knock Off": (c) => (itemAtHit(c.target.item, c.target.ability, c.eb.terrain, c.target.mon) === "none" ? null
    : c.target.mon.isMega ? { note: "no boost — Mega stone can't be removed" }
    : { mult: 1.5, note: "×1.5 removes item" }),
  Poltergeist: (c) => (itemAtHit(c.target.item, c.target.ability, c.eb.terrain, c.target.mon) === "none" ? { blocked: true, note: "needs a target item" } : { note: "uses target's item" }),
  "Steel Roller": (c) => (c.eb.terrain === "none" ? { blocked: true, note: "needs terrain" } : null),
  // speed order
  "Bolt Beak": (c) => (c.first ? { mult: 2, note: "×2 first" } : null),
  "Fishious Rend": (c) => (c.first ? { mult: 2, note: "×2 first" } : null),
  Avalanche: (c) => (c.first === false ? { mult: 2, note: "×2 moving 2nd" } : { note: "×2 if it moves 2nd" }),
  Payback: (c) => (c.first === false ? { mult: 2, note: "×2 moving 2nd" } : { note: "×2 if it moves 2nd" }),
  Revenge: (c) => (c.first === false ? { mult: 2, note: "×2 moving 2nd" } : { note: "×2 if it moves 2nd" }),
  // boosts
  "Stored Power": (c) => (c.st.boost > 0 ? { bpMul: 1 + c.st.boost, note: `+${c.st.boost} boosts` } : null),
  "Power Trip": (c) => (c.st.boost > 0 ? { bpMul: 1 + c.st.boost, note: `+${c.st.boost} boosts` } : null),
  // terrain (grounded-gated: the boosted/protected side must be on the ground)
  "Rising Voltage": (c) => (c.eb.terrain === "electric" && (c.grounded || {}).target !== false ? { mult: 2, note: "×2 terrain (grounded target)" } : null),
  "Expanding Force": (c) => (c.eb.terrain === "psychic" && (c.grounded || {}).user !== false ? { mult: 1.5, note: "×1.5 terrain" } : null),
  "Terrain Pulse": (c) => (c.eb.terrain !== "none" && (c.grounded || {}).user !== false ? { mult: 2, note: `×2 · ${TERRAIN_PULSE_TYPE[c.eb.terrain]}-type` } : null),
  "Misty Explosion": (c) => (c.eb.terrain === "misty" && (c.grounded || {}).user !== false ? { mult: 1.5, note: "×1.5 terrain" } : null),
  // conditions we can't verify from tracked state — surfaced as explicit flags
  Assurance: () => ({ note: "×2 if target already hit this turn" }),
  "Lash Out": () => ({ note: "×2 if its stats were lowered this turn" }),
  "Sucker Punch": () => ({ note: "fails unless the target attacks" }),
  "Upper Hand": () => ({ note: "fails unless the target uses a priority move" }),
  "Fake Out": () => ({ note: "turn 1 only · flinches" }),
  "First Impression": () => ({ note: "turn 1 only" }),
  Belch: () => ({ note: "needs a berry eaten first" }),
  "Stomping Tantrum": () => ({ note: "×2 after a failed move" }),
  "Temper Flare": () => ({ note: "×2 after a failed move" }),
  Retaliate: () => ({ note: "×2 if an ally fainted last turn" }),
  "Last Resort": () => ({ note: "needs all other moves used" }),
  // variable-power mechanics we can't track — representative BP + explicit flag
  "Rage Fist": () => ({ note: "+50 BP per hit taken" }),
  "Last Respects": () => ({ note: "+50 BP per fainted ally" }),
  "Fickle Beam": () => ({ note: "30%: ×2 power" }),
  "Shell Side Arm": () => ({ note: "picks phys/spec — special assumed" }),
  "Salt Cure": () => ({ note: "+12.5–25%/turn chip (not counted)" }),
};
function conditionalMods(mv, ctx) {
  const fn = CONDITIONAL[mv.name];
  const r = fn && fn(ctx);
  if (!r) return { mult: 1, bpMul: 1, notes: [], blocked: false };
  return { mult: r.mult || 1, bpMul: r.bpMul || 1, notes: r.note ? [r.note] : [], blocked: !!r.blocked };
}

// The attacking stat a move actually uses (Foul Play = target's Atk; Body Press = user's Def).
// `key` = which stat a nature/boost/invest applies to.
function attackStat(entry, target, mv, cat) {
  if (mv.name === "Foul Play") return { base: target.threat?.atk ?? target.lv.atk, invest: false, key: "atk", note: "target's Atk" };
  if (mv.name === "Body Press") return { base: entry.lv.def, invest: true, key: "def", note: "user's Def" };
  return { base: cat === "physical" ? entry.lv.atk : entry.lv.spa, invest: true, key: cat === "physical" ? "atk" : "spa", note: null };
}
// The defending stat a move hits (Psyshock family = Defense even though special).
const PSY_DEF = new Set(["Psyshock", "Psystrike", "Secret Sword"]);
const defendStat = (target, mv, cat) => (PSY_DEF.has(mv.name) ? target.lv.def : cat === "physical" ? target.lv.def : target.lv.spd);
// Same, but ignoring the target's boost stages (Sacred Sword / Chip Away / Darkest Lariat).
const defendStatRaw = (target, mv, cat) => (PSY_DEF.has(mv.name) ? target.defRaw : cat === "physical" ? target.defRaw : target.spdRaw);

// Offensive abilities: shared model (OFF_ABIL / abilityMods / -ate / Protean / default
// ability) lives in offense-model.js so the Moves table computes with the same rules.
const SPEED_ABIL = { "sand-rush": "sand", "swift-swim": "rain", chlorophyll: "sun", "slush-rush": "snow" };  // ×2 Spe in that weather
const MOLD_BREAKER = new Set(["mold-breaker", "teravolt", "turboblaze"]);   // ignore the target's ability
const PRIO_BLOCK = new Set(["dazzling", "queenly-majesty", "armor-tail"]);  // priority moves fail against these
const DAMP_BLOCKED = new Set(["Explosion", "Self-Destruct", "Mind Blown", "Misty Explosion"]);  // Damp shuts these down
// Heavy Metal doubles the holder's weight, Light Metal halves it (Grass Knot / Heavy Slam math)
const abilWeight = (w, ab) => (ab === "heavy-metal" ? w * 2 : ab === "light-metal" ? Math.max(0.1, Math.floor(w * 5) / 10) : w);
// Terrain only affects GROUNDED Pokémon: Flying-types and Levitate/Eelevate holders float.
const grounded = isGrounded;
// Moves that ignore the target's defensive stat changes (so a Def boost doesn't help).
const STAT_IGNORE = new Set(["Sacred Sword", "Chip Away", "Darkest Lariat"]);
// Attackers whose ability ignores (or punishes) Intimidate's Atk drop.
const INTIM_IMMUNE = new Set(["clear-body", "white-smoke", "hyper-cutter", "inner-focus", "own-tempo", "oblivious", "scrappy", "guard-dog", "defiant", "competitive", "contrary"]);
// Target abilities that scale INCOMING damage (category / HP / field / status based).
const TARGET_DMG = {
  "fur-coat": ({ cat }) => (cat === "physical" ? 0.5 : 1),
  "ice-scales": ({ cat }) => (cat === "special" ? 0.5 : 1),
  multiscale: () => 0.5,          // assume full HP (a counter's first hit)
  "shadow-shield": () => 0.5,
  fluffy: ({ mv, noContact }) => (hasFlag(mv, "Contact") && !noContact ? 0.5 : 1),   // ½ contact (Long Reach attackers bypass); its ×2 Fire is in DEF_ABILITIES
  "punk-rock": ({ mv }) => (hasFlag(mv, "Sound") ? 0.5 : 1),
  intimidate: ({ cat, atkAbility }) => (cat === "physical" && !INTIM_IMMUNE.has(atkAbility) ? 2 / 3 : 1),   // many abilities shrug it off
  "grass-pelt": ({ cat, terrain }) => (terrain === "grassy" && cat === "physical" ? 2 / 3 : 1),
  "marvel-scale": ({ cat, tStatus }) => (tStatus !== "none" && cat === "physical" ? 2 / 3 : 1),
};
// --- nature / item / field-condition model (items verified present in Champions) ----
// Natures: +10% / -10% on the [plus, minus] stats. Neutral natures omitted (no effect).

// Offensive items (OFF_ITEMS) are shared via offense-model.js — the Moves table uses the same list.
// The target holds ONE item (Champions-only). Offensive ones (Life Orb…) boost its return damage;
// defensive ones (Focus Sash / resist berry) help it take a hit; Scarf boosts its Speed.

const WEATHERS = { none: "No weather", sand: "Sandstorm", snow: "Snow", rain: "Rain", sun: "Sun" };
const TERRAINS = { none: "No terrain", grassy: "Grassy", electric: "Electric", psychic: "Psychic", misty: "Misty" };
// Moves whose ACCURACY the weather decides: Thunder/Hurricane never miss in rain (shaky in sun), Blizzard never misses in snow.
const WEATHER_ACC = { Thunder: { rain: 100, sun: 50 }, Hurricane: { rain: 100, sun: 50 }, Blizzard: { snow: 100 } };
const SCREENS = { none: "No screen", reflect: "Reflect", "light-screen": "Light Screen", both: "Both screens" };
const EQ_MOVES = new Set(["Earthquake", "Bulldoze", "Magnitude"]);
// Spread moves (hit multiple targets) take ×0.75 in doubles — Champions is Reg M-B (doubles).
const isSpread = (mv) => mv.target === "all-opponents" || mv.target === "all-other-pokemon";

// Weather/terrain/screen multiplier on an attacker's damage for one move.
// Screens protect the TARGET only (skip via applyScreens=false for the target's own return
// damage); Infiltrator bypasses them. Terrain effects require the relevant side GROUNDED:
// the user for the 1.3 boosts, the target for the grassy-EQ and misty-Dragon reductions.
function fieldOffenseMult(mv, cat, eb, infiltrator = false, applyScreens = true, userGrounded = true, targetGrounded = true) {
  let m = 1; const notes = [];
  if (eb.weather === "rain") m *= mv.type === "water" ? 1.5 : mv.type === "fire" ? 0.5 : 1;
  else if (eb.weather === "sun") m *= mv.type === "fire" ? 1.5 : mv.type === "water" ? 0.5 : 1;
  if (m !== 1) notes.push(WEATHERS[eb.weather]);
  if (eb.terrain === "grassy") {
    if (mv.type === "grass" && userGrounded) { m *= 1.3; notes.push("grassy"); }
    if (EQ_MOVES.has(mv.name) && targetGrounded) { m *= 0.5; notes.push("grassy"); }
  } else if (eb.terrain === "electric" && mv.type === "electric" && userGrounded) { m *= 1.3; notes.push("terrain"); }
  else if (eb.terrain === "psychic" && mv.type === "psychic" && userGrounded) { m *= 1.3; notes.push("terrain"); }
  else if (eb.terrain === "misty" && mv.type === "dragon" && targetGrounded) { m *= 0.5; notes.push("misty"); }
  if (applyScreens && !infiltrator) {
    if ((eb.screen === "reflect" || eb.screen === "both") && cat === "physical") { m *= 0.5; notes.push("Reflect"); }
    if ((eb.screen === "light-screen" || eb.screen === "both") && cat === "special") { m *= 0.5; notes.push("Screen"); }
  } else if (applyScreens && infiltrator && eb.screen !== "none") notes.push("Infiltrator");
  return { m, notes };
}

const NO_STAGES = { atk: 0, spa: 0, def: 0, spd: 0, spe: 0 };

export { pokeRound, computeDamage, sumHitDamage, NUMWORD, FIXED_DMG, FRAC_HP, FIXED_BP, LOWHP_BP, SE_BOOST_MOVES, COUNTER_MOVES, UNMODELED, isOHKO, RISKY_MOVES, isDrawback, CHARGE_MOVES, effectivePower, CONDITIONAL, conditionalMods, attackStat, PSY_DEF, defendStat, defendStatRaw, SPEED_ABIL, MOLD_BREAKER, PRIO_BLOCK, DAMP_BLOCKED, abilWeight, grounded, STAT_IGNORE, INTIM_IMMUNE, TARGET_DMG, WEATHERS, TERRAINS, WEATHER_BALL_TYPE, TERRAIN_PULSE_TYPE, WEATHER_ACC, SCREENS, EQ_MOVES, isSpread, fieldOffenseMult };

export function moveEffectiveness(data, mvType, mvName, defTypes, defAbility, moldBreaker, scrappy = false, item = "none") {
  const iron = item === "iron-ball" && itemActive(item, defAbility);
  if (mvType === "ground" && mvName !== "Thousand Arrows" && item === "air-balloon" && itemActive(item, defAbility)) return 0;
  let e = defTypes.reduce((x, t) => {
    let m = data.typeChart[mvType]?.[t] ?? 1;
    if (iron && mvType === "ground" && t === "flying") m = 1;
    if (mvName === "Freeze-Dry" && t === "water") m = 2;                                     // Ice hits Water SE
    if ((mvName === "Thousand Arrows" || mvName === "Smack Down") && t === "flying") m = 1;  // Ground can hit Flying
    if (scrappy && t === "ghost" && (mvType === "normal" || mvType === "fighting")) m = 1;   // Scrappy hits Ghosts
    return x * m;
  }, 1);
  if (mvName === "Flying Press") e *= defTypes.reduce((x, t) => x * (data.typeChart.flying?.[t] ?? 1), 1);  // dual Fighting+Flying
  if (iron && mvType === "ground" && defTypes.includes("flying") && mvName !== "Thousand Arrows") e = 1;
  if (!moldBreaker && !(iron && mvType === "ground" && ["levitate", "eelevate"].includes(defAbility))) e = applyAbility(e, mvType, defAbility);
  return e;
}

export function evaluateMove(entry, target, mv, st, ctx, speFirst, data, eb) {
  const typeEffOf = (...args) => moveEffectiveness(data, ...args);
  if (!mv || mv.class === "status" || !mv.type) return null;
  // Mega Sol: the HOLDER's own moves behave as if it were sunny (offense-side only).
  const ebW = st.ability === "mega-sol" && eb.weather !== "sun" ? { ...eb, weather: "sun" } : eb;
  st = { ...st, item: normalizeItem(st.item, entry.mon) };
  const uGrd = grounded(entry.mon.types, st.ability, st.item);
  const typing = attackTyping(mv, st.ability, { weather: ebW.weather, terrain: eb.terrain, grounded: uGrd });
  const mvType = typing.type;
  if (eb.moveTypesOff.has(mvType)) return null;   // move-type filter: don't use moves of dropped types
  const cat = mv.class;
  const ep = effectivePower(mv, ctx);
  if (ep.kind === "skip") return null;
  const moldBreaker = MOLD_BREAKER.has(st.ability);
  if (!moldBreaker) {   // move-class immunities on the target
    if (target.ability === "bulletproof" && hasFlag(mv, "Bomb/Ball")) return null;
    if (target.ability === "soundproof" && hasFlag(mv, "Sound")) return null;
    if (target.ability === "damp" && DAMP_BLOCKED.has(mv.name)) return null;
  }
  const typeEff = typeEffOf(mvType, mv.name, target.mon.types, target.ability, moldBreaker, st.ability === "scrappy", target.item);
  if (typeEff === 0) return null;
  const tGrd = grounded(target.mon.types, target.ability, target.item);
  const se = typeEff > 1;
  const cond = conditionalMods(mv, { eb: ebW, first: speFirst, st, target, grounded: { user: uGrd, target: tGrd } });
  if (cond.blocked) return null;
  const realHP = target.lv.hp;
  const charge = CHARGE_MOVES[mv.name];
  const chargeSkipped = !!(charge && charge.skip && ebW.weather === charge.skip);
  let risky = isDrawback(mv);
  if (chargeSkipped) risky = false;   // Electro Shot in rain / Solar Beam in sun fire instantly
  let minPct, maxPct, laterMin = null, laterMax = null, notes = [...(ep.notes || []), ...cond.notes];
  if (chargeSkipped) notes.push(`fires instantly (${eb.weather})`);
  let noInvMax = 0, stab = 1, asNote = null, pw = null;
  if (moldBreaker) notes.push("Mold Breaker");
  // accuracy layer: No Guard (either side) → always hits; Hustle costs phys acc; weather evasion abilities
  let acc = mv.accuracy == null ? 100 : mv.accuracy;
  const wacc = WEATHER_ACC[mv.name];   // Thunder/Hurricane never miss in rain; Blizzard never misses in snow
  if (wacc && wacc[eb.weather] != null) { acc = wacc[eb.weather]; notes.push(`${WEATHERS[eb.weather]} acc ${acc}%`); }
  if (mv.accuracy == null || mv.accuracy > 100 || wacc?.[eb.weather] === 100 || st.ability === "no-guard" || target.ability === "no-guard") { if (acc < 100) notes.push("always hits"); acc = 100; }
  else {
    if (st.ability === "compound-eyes") { acc *= 1.3; notes.push("Compound Eyes"); }
    if (st.ability === "hustle" && cat === "physical") { acc = Math.round(acc * 0.8); notes.push("Hustle acc ×0.8"); }
    if ((target.ability === "sand-veil" && eb.weather === "sand") || (target.ability === "snow-cloak" && eb.weather === "snow")) { acc = Math.round(acc * 0.8); notes.push("evasion ×0.8"); }
    const accItem = itemAccuracy(st.item, st.ability, speFirst, entry.mon);
    if (accItem !== 1) { acc *= accItem; notes.push(`${itemLabel(st.item)} acc ×${accItem}`); }
    if (target.item === "bright-powder" && itemActive(target.item, target.ability)) { acc *= 0.9; notes.push("Bright Powder acc ×0.9"); }
    acc = Math.round(Math.min(100, acc) * 100) / 100;
  }
  const critProb = st.ability === "merciless" && eb.targetStatus === "psn" && !["shell-armor", "battle-armor"].includes(target.ability)
    ? 1 : critChance(mv, st.item, st.ability, entry.mon, moldBreaker ? null : target.ability);
  const critical = critProb === 1;
  const critMult = st.ability === "sniper" ? 2.25 : 1.5;
  if (critical || ["leek", "scope-lens"].includes(st.item)) notes.push(`crit chance ${(100 * critProb).toFixed(1)}%${critical ? " (guaranteed)" : "; range is noncritical"}`);

  if (ep.kind === "ohko") { minPct = maxPct = 100; noInvMax = 100; }
  else if (ep.kind === "fixed") { const p = (ep.dmg / realHP) * 100; minPct = maxPct = p; noInvMax = p; }
  else if (ep.kind === "frac") { const p = ep.frac * 100; minPct = maxPct = p; noInvMax = p; }
  else {
    const am = abilityMods(st.ability, { mv, cat, bp: ep.bp, weather: ebW.weather, terrain: eb.terrain, typeEff, first: speFirst, hiStat: hiStatOf(entry.mon), status: eb.userStatus });
    const protean = PROTEAN.has(st.ability);
    stab = protean || entry.mon.types.includes(mvType) ? (am.stab || 1.5) : 1;
    const as = attackStat(entry, target, mv, cat);
    asNote = as.note;
    let def = STAT_IGNORE.has(mv.name) || st.ability === "unaware" ? defendStatRaw(target, mv, cat) : defendStat(target, mv, cat);
    if (critical) def = Math.min(def, defendStatRaw(target, mv, cat));
    let atk = as.base;
    if (as.invest) {
      // "auto" = +10% to whatever stat the move uses (Atk / SpA / Def for Body Press); named natures via natureMult
      const natM = st.nature === "auto" ? 1.1 : natureMult(st.nature, as.key);
      atk = Math.floor((atk + (st.spread?.[as.key] ?? st.invest)) * natM);
      // Unaware target ignores the attacker's stat boosts (setup AND charge-turn boosts).
      // Stage = global "+attacking stat" preset + this mon's per-stat stage for the stat
      // THIS move uses (Body Press reads the Def stage — Iron Defense setups work).
      const seed = seedEffect(st.item, st.ability, eb.terrain, entry.mon);
      let stg = Math.max(-6, Math.min(6, (st.boost || 0) + ((st.stages || NO_STAGES)[as.key] || 0) + (seed?.stat === as.key ? seed.stages : 0)));
      if (critical) stg = Math.max(0, stg);
      if (stg && !(target.ability === "unaware")) atk = Math.max(1, Math.floor(atk * stageMult(stg)));
      if (charge && charge.boost === as.key && target.ability !== "unaware") {   // Electro Shot / Meteor Beam +1 SpA from the charge
        atk = Math.floor(atk * stageMult(1));
        notes.push("+1 SpA (charge)");
      }
    }
    let other = am.mult * cond.mult * typing.powerMult;
    am.notes.forEach((n) => notes.push(n));
    if (st.ability === "download" && ((cat === "physical" && target.def <= target.spd) || (cat === "special" && target.spd < target.def))) { other *= 1.5; notes.push("Download"); }
    if (SE_BOOST_MOVES.has(mv.name) && se) { other *= 4 / 3; notes.push("×1.33 SE"); }
    if (UNMODELED.has(mv.name)) notes.push("~approx");
    if (typing.ability) notes.push(`→ ${mvType}${typing.ability === "liquid-voice" ? " (Liquid Voice)" : ""}`);
    if (protean && !entry.mon.types.includes(mvType)) notes.push("Protean");
    const itemM = itemDamage(st.item, { type: mvType, cat, se, ability: st.ability, mon: entry.mon, moveName: mv.name });
    other *= itemM;
    if (itemM !== 1) notes.push(`${itemLabel(st.item)} ×${itemM}${st.item === "normal-gem" ? " (first attack only)" : ""}`);
    if (target.ability === "fairy-aura" && mvType === "fairy") { other *= 4 / 3; notes.push("Fairy Aura (aura is field-wide)"); }   // the aura boosts EVERYONE's fairy moves
    const field = fieldOffenseMult({ ...mv, type: mvType }, cat, ebW, st.ability === "infiltrator" || critical, true, uGrd, tGrd); other *= field.m; field.notes.forEach((n) => notes.push(n));
    if (eb.doubles && isSpread(mv)) { other *= 0.75; notes.push("spread"); }   // doubles spread reduction
    // one-time reductions apply to the FIRST hit only (full-HP shields / a consumed berry);
    // later hits in the KO simulation use the unshielded number.
    let oneTime = 1;
    const berryM = resistBerry(target.item, mvType, typeEff, target.ability, st.ability);
    if (berryM !== 1) { oneTime *= target.ability === "ripen" ? 0.25 : berryM; notes.push(`${itemLabel(target.item)} (1st hit)`); }
    if (!moldBreaker && (target.ability === "multiscale" || target.ability === "shadow-shield")) { oneTime *= 0.5; notes.push(`${(data.abilities[target.ability] || {}).name} ½ (1st hit)`); }
    if (!moldBreaker && TARGET_DMG[target.ability] && target.ability !== "multiscale" && target.ability !== "shadow-shield") {
      const tdm = TARGET_DMG[target.ability]({ mv, cat, terrain: eb.terrain, tStatus: eb.targetStatus, noContact: st.ability === "long-reach", atkAbility: st.ability });
      if (tdm !== 1) { other *= tdm; notes.push(`${(data.abilities[target.ability] || {}).name || target.ability} ×${tdm.toFixed(2).replace(/\.?0+$/, "")}`); }
      else if (target.ability === "intimidate" && cat === "physical" && INTIM_IMMUNE.has(st.ability)) {
        notes.push(["defiant", "competitive", "contrary"].includes(st.ability) ? "Intimidate backfires (+boost)" : "ignores Intimidate");
      }
    }
    pw = Math.max(1, Math.round(ep.bp * cond.bpMul));
    // burn halves the burned user's physical damage — Guts and Facade ignore it
    const burn = eb.userStatus === "brn" && cat === "physical" && st.ability !== "guts" && mv.name !== "Facade" ? 0.5 : 1;
    if (burn < 1) notes.push("burn ½");
    // one-time shields (Multiscale/berry) only cover the FIRST strike of a multi-hit move
    const hits = ep.hits || 1;
    const baseParams = { level: 50, atk, def, type: typeEff, stab, crit: critical ? critMult : 1, weather: 1, burn };
    const knockRemoved = mv.name === "Knock Off" && cond.mult === 1.5 && (target.ability !== "sticky-hold" || moldBreaker);
    const laterOther = other / (st.item === "normal-gem" ? itemM : 1) / (knockRemoved ? 1.5 : 1);
    if (ep.hitBPs) {
      const r = sumHitDamage(baseParams, ep.hitBPs, cond.bpMul, other * oneTime, laterOther);
      if (!r.max) return null;
      minPct = (r.min / realHP) * 100; maxPct = (r.max / realHP) * 100;
      if (oneTime !== 1 || (st.item === "normal-gem" && itemM !== 1) || knockRemoved) {
        const rl = sumHitDamage(baseParams, ep.hitBPs, cond.bpMul, laterOther, laterOther);
        laterMin = (rl.min / realHP) * 100; laterMax = (rl.max / realHP) * 100;
      }
    } else {
      const shieldMult = hits > 1 ? (oneTime + (hits - 1)) / hits : oneTime;
      const r = computeDamage({ ...baseParams, power: pw, other: other * shieldMult });
      if (!r.max) return null;
      minPct = (r.min * hits / realHP) * 100; maxPct = (r.max * hits / realHP) * 100;
      if (shieldMult !== 1 || (st.item === "normal-gem" && itemM !== 1) || knockRemoved) {
        const rl = computeDamage({ ...baseParams, power: pw, other: laterOther });
        laterMin = (rl.min * hits / realHP) * 100; laterMax = (rl.max * hits / realHP) * 100;
      }
    }
    const invested = st.spread?.[as.key] ?? st.invest;
    noInvMax = as.invest && invested ? maxPct * (as.base / (as.base + invested)) : maxPct;
  }
  // one-hit guards: Disguise blocks the first single hit outright; Sash/Sturdy absorb a
  // would-be KO from full HP (multi-hit moves break all three)
  const singleHit = (ep.hits || 1) <= 1;
  let guard = null;
  if (target.ability === "disguise" && singleHit && !moldBreaker) guard = "Disguise";
  else if (maxPct >= 100 && singleHit) {
    if (target.item === "focus-sash" && itemActive(target.item, target.ability)) guard = "Sash";
    else if (target.ability === "sturdy" && !moldBreaker) guard = "Sturdy";
  }
  // honest KO count: sequential hits with one-time shields, Leftovers/Sitrus recovery,
  // and per-turn status chip on the target (burn −6.25%, poison −12.5%; Magic Guard blocks
  // chip, Poison Heal turns poison into +12.5%, Ice Body/Rain Dish heal in their weather)
  let chip = 0;
  if (eb.targetStatus === "brn" && target.ability !== "magic-guard") chip -= 6.25;
  else if (eb.targetStatus === "psn") chip += target.ability === "poison-heal" ? 12.5 : (target.ability === "magic-guard" ? 0 : -12.5);
  if (target.ability === "ice-body" && eb.weather === "snow") chip += 6.25;
  if (target.ability === "rain-dish" && eb.weather === "rain") chip += 6.25;
  const simOpts = {
    block: guard === "Disguise", absorb: guard === "Sash" || guard === "Sturdy",
    leftovers: target.item === "leftovers" && itemActive(target.item, target.ability) && (mv.name !== "Knock Off" || (target.ability === "sticky-hold" && !moldBreaker)),
    sitrus: ["sitrus-berry", "oran-berry"].includes(target.item) && itemActive(target.item, target.ability) && st.ability !== "unnerve" && (mv.name !== "Knock Off" || (target.ability === "sticky-hold" && !moldBreaker)),
    healBerry: (target.item === "oran-berry" ? 1000 / realHP : 25) * (target.ability === "ripen" ? 2 : 1),
    chip,
  };
  const nMin = simKO(minPct, laterMin ?? minPct, simOpts);
  const nBest = simKO(maxPct, laterMax ?? maxPct, simOpts);
  const prio = (mv.priority || 0)
    + (st.ability === "gale-wings" && mvType === "flying" ? 1 : 0)                       // Gale Wings
    + (mv.name === "Grassy Glide" && eb.terrain === "grassy" && uGrd ? 1 : 0);           // Grassy Glide in terrain
  if (prio > 0 && PRIO_BLOCK.has(target.ability) && !moldBreaker) return null;   // Dazzling & co: priority moves fail
  const skillLink = st.ability === "skill-link";
  const expectedHits = eb.useAccuracy ? expectedHitsForAccuracy(mv, ep.hits || 1, acc / 100, skillLink) : (ep.hits || 1);
  const accW = eb.useAccuracy && ep.hitBPs
    ? expectedPowerForAccuracy(mv, ep.bp, ep.hits || 1, acc / 100, skillLink) / ep.hitBPs.reduce((s, x) => s + x, 0)
    : expectedHits / (ep.hits || 1);
  if (eb.useAccuracy && mv.name === "Population Bomb" && acc < 100) notes.push(`expected ${expectedHits.toFixed(2)} hits`);
  // Random crits are a neutral-stage expectation, not a guaranteed KO. Stage/screen
  // bypass is exact for guaranteed crits; probabilistic expectation stays approximate.
  const expected = maxPct * accW * (risky ? 0.5 : 1) * (critical || ep.kind !== "normal" ? 1 : 1 + critProb * (critMult - 1));
  if (st.item === "life-orb" && itemActive(st.item, st.ability, entry.mon) && st.ability !== "magic-guard" && !(st.ability === "sheer-force" && mv.secondaries?.length)) notes.push("Life Orb recoil: 10% user HP; not in survival verdict");
  if (target.item === "rocky-helmet" && itemActive(target.item, target.ability) && hasFlag(mv, "Contact") && !["long-reach", "magic-guard"].includes(st.ability)) notes.push(`Rocky Helmet: ~${(100 / 6 * (ep.hits || 1)).toFixed(1)}% user HP; not in survival verdict`);
  if ([st.item, target.item].some((id) => ["red-card", "eject-button", "binding-band", "focus-band", "quick-claw", "metronome"].includes(id))) notes.push("~approx: item turn effects not simulated (see item note)");
  return { id: null /* set by movesVsTarget */, mv, effType: mvType, cat, kind: ep.kind, stab, asNote, typeEff, acc, risky, minPct, maxPct, nMin, nBest, noInvMax, expected, se, sash: !!guard, guard, prio, notes, pw };
}

export function simKO(firstPct, laterPct, o) {
  if (firstPct <= 0 && laterPct <= 0) return 99;
  let hp = 100, sitrus = o.sitrus, absorb = o.absorb, usedReal = false;
  for (let n = 1; n <= 12; n++) {
    let dmg;
    if (o.block && n === 1) dmg = 0;
    else if (!usedReal) { dmg = firstPct; usedReal = true; }
    else dmg = laterPct;
    const wasFull = hp >= 99.99;
    hp -= dmg;
    if (hp <= 0) {
      if (absorb && wasFull) { absorb = false; hp = 0.01; }   // Sash/Sturdy only work from full HP
      else return n;
    }
    if (sitrus && hp <= 50) { hp = Math.min(100, hp + (o.healBerry ?? 25)); sitrus = false; }
    if (o.leftovers) hp = Math.min(100, hp + 6.25);
    if (o.chip) { hp = Math.min(100, hp + o.chip); if (hp <= 0) return n; }   // status chip can finish the KO
  }
  return 99;
}

// Build adapter: exact selected Stat Points and named Nature, never auto-Nature
// or an independent max-offense preset. Missing values mean a neutral zero-point
// baseline, not an assertion that the source disclosed them.
const BASE_FIELD = Object.freeze({ weather: "none", terrain: "none", screen: "none",
  userStatus: "none", targetStatus: "none", doubles: true, useAccuracy: true });
const PINCH_ABILITIES = new Set(["overgrow", "blaze", "torrent", "swarm"]);
// Recommendation action economy is deliberately stricter than the free-form
// calculator. These conditions do not change raw Damage ranges; they constrain
// whether that damage can be used as a repeatable answer in a fresh matchup.
const SINGLE_USE_ATTACKS = new Map([
  ["Fake Out", "opening-turn attack"], ["First Impression", "opening-turn attack"],
  ["Explosion", "user faints"], ["Self-Destruct", "user faints"],
  ["Misty Explosion", "user faints"], ["Final Gambit", "user faints"],
]);
const UNESTABLISHED_ATTACKS = new Map([
  ["Belch", "requires a previously consumed berry"],
  ["Last Resort", "requires all other selected moves to have been used"],
]);
const resolveBuildMon = (build, data) => build.mon || data.pokemon.find(mon => mon.slug === build.slug);
const buildSpread = (build) => Object.fromEntries(["hp", "atk", "def", "spa", "spd", "spe"].map(k => [k, Number(build.spread?.[k]) || 0]));

export function buildSpeed(build, data, field = {}) {
  const mon = resolveBuildMon(build, data);
  if (!mon) return 0;
  const f = { ...BASE_FIELD, ...field }, ability = build.ability;
  const status = field.status || f.userStatus;
  let speed = Math.max(1, Math.floor((statsFor(mon, "lv50").spe + buildSpread(build).spe) * natureMult(build.nature, "spe")));
  speed = Math.max(1, Math.floor(speed * stageMult(Math.max(-6, Math.min(6, build.stages?.spe || 0)))));
  if (f.weather !== "none" && SPEED_ABIL[ability] === f.weather) speed *= 2;
  else if (ability === "surge-surfer" && f.terrain === "electric") speed *= 2;
  else if (ability === "quick-feet" && status !== "none") speed = Math.floor(speed * 1.5);
  else if (((ability === "protosynthesis" && f.weather === "sun") || (ability === "quark-drive" && f.terrain === "electric")) && hiStatOf(mon) === "spe") speed = Math.floor(speed * 1.3);
  speed = Math.max(1, Math.floor(speed * itemSpeed(normalizeItem(build.item, mon), ability, f.terrain, mon)));
  if (status === "par" && ability !== "quick-feet") speed = Math.floor(speed / 2);
  if (field.tailwind) speed *= 2;
  return speed;
}

export function buildStats(build, data, field = {}) {
  const mon = resolveBuildMon(build, data);
  if (!mon) return null;
  const f = { ...BASE_FIELD, ...field }, base = statsFor(mon, "lv50"), spread = buildSpread(build);
  const seed = seedEffect(normalizeItem(build.item, mon), build.ability, f.terrain, mon);
  const values = { hp: base.hp + spread.hp };
  for (const key of ["atk", "def", "spa", "spd"]) {
    let stat = Math.floor((base[key] + spread[key]) * natureMult(build.nature, key));
    if ((key === "def" && f.weather === "snow" && mon.types.includes("ice")) || (key === "spd" && f.weather === "sand" && mon.types.includes("rock"))) stat = Math.floor(stat * 1.5);
    const stage = field.ignoreStages ? 0 : Math.max(-6, Math.min(6, (build.stages?.[key] || 0) + (seed?.stat === key ? seed.stages : 0)));
    values[key] = Math.max(1, Math.floor(stat * stageMult(stage)));
  }
  values.spe = buildSpeed(build, data, field);
  return values;
}

export function evaluateBuildMatchup(attacker, defender, data, field = {}) {
  const aMon = resolveBuildMon(attacker, data), dMon = resolveBuildMon(defender, data);
  if (!aMon || !dMon) return { moves: [], best: null, attackerSpeed: 0, defenderSpeed: 0 };
  const eb = { ...BASE_FIELD, moveTypesOff: new Set(), ...field };
  // Recommendations start at full health. The Damage view intentionally allows
  // conditional ability assumptions; do not activate pinch boosters here without
  // an explicit low-HP scenario. Other conditionals already use tracked field.
  const ability = PINCH_ABILITIES.has(attacker.ability) && !field.lowHP ? null : attacker.ability;
  const spread = buildSpread(attacker), aStats = buildStats(attacker, data, eb);
  const dField = { ...eb, userStatus: eb.targetStatus, tailwind: !!field.defenderTailwind };
  const dStats = buildStats(defender, data, dField), dRaw = buildStats(defender, data, { ...dField, ignoreStages: true });
  const aSpeed = aStats.spe, dSpeed = dStats.spe;
  const entry = { mon: aMon, lv: statsFor(aMon, "lv50") };
  const target = { mon: dMon, ...dStats, lv: dStats, defRaw: dRaw.def, spdRaw: dRaw.spd,
    item: normalizeItem(defender.item, dMon), ability: defender.ability,
    threat: { atk: dStats.atk } };
  const st = { ability, item: normalizeItem(attacker.item, aMon), nature: attacker.nature || "serious",
    spread, invest: 0, boost: 0, stages: { ...NO_STAGES, ...attacker.stages } };
  const ctx = { userWeight: abilWeight(aMon.weight, ability), targetWeight: abilWeight(dMon.weight, defender.ability),
    userSpe: aSpeed, targetSpe: dSpeed, skillLink: ability === "skill-link" };
  const ids = confirmedMoveIds(aMon, (attacker.moveIds || attacker.moves || []).map(Number));
  const moves = ids.map(id => {
    const selectedMove = data.moves[id];
    if (!selectedMove) return null;
    // These prerequisites are not established by a starting full-health build.
    if (UNESTABLISHED_ATTACKS.has(selectedMove.name)) return null;
    if (selectedMove.name === "Upper Hand" && !(field.targetPriority > 0)) return null;
    if (selectedMove.name === "Focus Punch" && (defender.moveIds || defender.moves || []).some(id => data.moves[id]?.class !== "status")) return null;
    const row = evaluateMove(entry, target, data.moves[id], st, ctx, aSpeed === dSpeed ? null : aSpeed > dSpeed, data, eb);
    if (!row || row.kind === "ohko") return null; // OHKO moves are not a dependable team answer.
    // Psychic Terrain blocks opposing priority into a grounded defender. The
    // field applies to the target's side, not to whether the attacker floats.
    if (row.prio > 0 && eb.terrain === "psychic" && grounded(dMon.types, defender.ability, target.item)) return null;
    const attackCountMin = row.nMin, attackCountBest = row.nBest;
    const singleUse = SINGLE_USE_ATTACKS.get(row.mv.name);
    if (singleUse) {
      if (row.nMin > 1) row.nMin = 99;
      if (row.nBest > 1) row.nBest = 99;
      row.notes.push(`not repeatable: ${singleUse}`);
      row.risky = true;
    }
    const charge = CHARGE_MOVES[row.mv.name];
    const chargeSkipped = charge?.skip && charge.skip === (ability === "mega-sol" ? "sun" : eb.weather);
    const futureHit = ["Future Sight", "Doom Desire"].includes(row.mv.name);
    const delayed = (hasFlag(row.mv, "Two-turn") && !chargeSkipped) || futureHit;
    const recharge = hasFlag(row.mv, "Recharge");
    // KO counts consumed below are action-turn costs, not a claim that a
    // two-turn/recharge move can deal this damage on every consecutive turn.
    if (!singleUse && (delayed || recharge)) {
      if (row.nMin < 99) row.nMin = row.nMin * (futureHit ? 3 : 2) - (recharge ? 1 : 0);
      if (row.nBest < 99) row.nBest = row.nBest * (futureHit ? 3 : 2) - (recharge ? 1 : 0);
      row.notes.push(futureHit ? "delayed attack; switching is not simulated" : delayed ? "requires a charge turn" : "requires a recharge turn between attacks");
      if (futureHit) row.risky = true;
    }
    // Percentage-of-current-HP attacks do not repeat their first-hit damage.
    // Preserve the initial range but never claim a finite KO from halving alone.
    if (row.kind === "frac") { row.nMin = row.nBest = 99; row.notes.push("current-HP damage; cannot finish alone"); }
    return { ...row, id, attackCountMin, attackCountBest, repeatable: !singleUse, requiresChargeTurn: !!delayed && !futureHit, delayedHit: futureHit,
      expectedPct: (row.minPct + row.maxPct) / 2 * row.acc / 100 * (row.risky ? 0.5 : 1),
      first: row.prio > 0 ? true : row.prio < 0 ? false : aSpeed === dSpeed ? "tie" : aSpeed > dSpeed };
  }).filter(Boolean).sort((a, b) => b.expectedPct - a.expectedPct || a.id - b.id);
  return { moves, best: moves[0] || null, attackerSpeed: aSpeed, defenderSpeed: dSpeed,
    assumptions: ["Lv50", "full HP", "selected moves only", "no turn sequence or switch simulation"],
    approximate: moves.some(row => row.notes.some(note => /approx|if |needs |only|3\.1|current-HP|repeatable|charge turn/.test(note))) };
}

