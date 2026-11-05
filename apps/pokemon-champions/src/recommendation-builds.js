// Coherent build evidence for the offline recommendation engine. Aggregate usage
// distributions are deliberately NOT an input: no row here is assembled by
// combining unrelated move / Nature / item / spread percentages.
import { ITEMS, normalizeItem } from "./item-model.js";
import { NATURES, SET_STATS, canonicalSlug, validSpread } from "./set-model.js";
import { megaBaseSlug } from "./data.js";

const ZERO = Object.fromEntries(SET_STATS.map((key) => [key, 0]));
const CACHE = new WeakMap();
const SUPPORT = new Set(["tailwind", "trick-room", "fake-out", "follow-me", "rage-powder", "helping-hand", "wide-guard", "icy-wind", "electroweb", "thunder-wave", "spore", "will-o-wisp", "snarl", "parting-shot"]);
const FIELD_ABILITIES = new Set(["drizzle", "drought", "sand-stream", "snow-warning", "electric-surge", "psychic-surge", "grassy-surge", "misty-surge"]);
const PRACTICAL_ABILITIES = new Set([...FIELD_ABILITIES, "intimidate", "prankster", "friend-guard", "swift-swim", "chlorophyll", "slush-rush", "sand-rush", "levitate", "eelevate", "huge-power", "pure-power", "technician", "adaptability", "water-absorb", "storm-drain", "lightning-rod", "defiant", "competitive", "unaware", "regenerator", "sturdy"]);
const moveSlug = (move) => move.slug || canonicalSlug(move.name);
const signature = (build) => [build.slug, build.ability || "", build.item, build.nature || "?", SET_STATS.map((k) => build.spread?.[k] ?? "?").join(","), [...build.moves].sort((a, b) => a - b).join(",")].join("|");
const family = (mon) => mon.dex != null ? `dex:${mon.dex}` : megaBaseSlug(mon.slug);

export function recommendationRole(build, data) {
  const names = new Set(build.moves.map((id) => moveSlug(data.moves[id] || {})));
  if (names.has("trick-room")) return "Trick Room setter";
  if (names.has("tailwind")) return "Tailwind support";
  if (names.has("follow-me") || names.has("rage-powder")) return "Redirection support";
  if (FIELD_ABILITIES.has(build.ability)) return "Weather / terrain support";
  const attacks = build.moves.map((id) => data.moves[id]).filter((m) => m && m.class !== "status");
  if (names.has("fake-out") || names.has("helping-hand")) return "Offensive support";
  if (!attacks.length) return "Utility support";
  const physical = attacks.filter((m) => m.class === "physical").length;
  if (physical && physical < attacks.length) return "Mixed pressure";
  return physical ? "Physical pressure" : "Special pressure";
}

function indices(data) {
  const moves = new Map();
  for (const [id, move] of Object.entries(data.moves || {})) {
    moves.set(String(id), Number(id));
    moves.set(moveSlug(move), Number(id));
    moves.set(canonicalSlug(move.name), Number(id));
  }
  return { mons: new Map(data.pokemon.map((mon) => [mon.slug, mon])), moves };
}

function legalItem(item, mon) {
  if (!Object.hasOwn(ITEMS, item)) return false;
  if (["Comparison presets", "Legacy assumptions"].includes(ITEMS[item].group)) return false;
  if (item === "mega-stone") return !!mon.isMega;
  if (ITEMS[item].group === "Mega Stones") {
    // Catalogue stones have species-derived names, but several truncate their
    // ending (Alakazite, Manectite, Sablenite). A four-letter root plus explicit
    // X/Y/Z suffix is conservative and avoids giving a Mega an unrelated stone.
    const root = canonicalSlug(mon.name).slice(0, 4);
    if (!item.startsWith(root)) return false;
    if (["latias", "latios"].includes(canonicalSlug(mon.name)) && !item.startsWith(canonicalSlug(mon.name))) return false;
    if (mon.isMega) {
      const suffix = mon.slug.match(/-mega-([xyz])$/)?.[1];
      if (suffix ? !item.endsWith(`-${suffix}`) : /-[xyz]$/.test(item)) return false;
    }
  } else if (mon.isMega) return false;
  if (item === "leek" && !/^(?:farfetchd|sirfetchd)(?:-|$)/.test(mon.slug)) return false;
  if (item === "light-ball" && !/^pikachu(?:-|$)/.test(mon.slug)) return false;
  return true;
}

export function validateRecommendationBuild(build, data, { allowPartial = false } = {}) {
  const mon = build.mon || data.pokemon.find((candidate) => candidate.slug === build.slug);
  const errors = [];
  if (!mon || mon.available === false) return { valid: false, errors: ["Unavailable or unknown Pokémon/form"] };
  if (mon.learnset?.status !== "verified") errors.push("Unverified Champions learnset");
  const moves = build.moves || build.moveIds || [];
  if (!moves.length || moves.length > 4 || (!allowPartial && moves.length !== 4) || new Set(moves).size !== moves.length) errors.push("Invalid move slots");
  if (moves.some((id) => !data.moves[id] || !mon.moves.includes(Number(id)))) errors.push("Unconfirmed move for this form");
  if (build.ability != null && !mon.abilities?.some((a) => a.slug === build.ability)) errors.push("Ability does not belong to this form");
  if (!allowPartial && !build.ability && mon.abilities?.length) errors.push("Ability undisclosed");
  if (!legalItem(build.sourceItem || build.item || "none", mon)) errors.push("Illegal or inapplicable held item");
  if (build.nature != null && !NATURES.includes(String(build.nature).toLowerCase())) errors.push("Unknown Nature");
  if (build.spread != null && !validSpread(build.spread)) errors.push("Invalid Stat Points");
  if (!allowPartial && !build.nature) errors.push("Nature undisclosed");
  if (!allowPartial && !validSpread(build.spread)) errors.push("Stat Points undisclosed");
  return { valid: !errors.length, errors };
}

// Availability is only the shipped Champions roster, not an invented ranked
// eligibility whitelist. Snapshot regulation is checked separately and reported.
export function validateTeamBuilds(builds, { maxSize = 6, maxMega = 6, itemClause = true } = {}) {
  const errors = [];
  if (builds.length > maxSize) errors.push(`More than ${maxSize} Pokémon`);
  const species = builds.map((b) => family(b.mon || b));
  if (new Set(species).size !== species.length) errors.push("Species Clause: repeated species/forms");
  if (builds.filter((b) => (b.mon || b).isMega).length > maxMega) errors.push(`More than ${maxMega} selected Mega form`);
  const items = builds.map((b) => b.sourceItem || b.item || "none").filter((id) => id !== "none" && id !== "mega-stone");
  if (itemClause && new Set(items).size !== items.length) errors.push("Item Clause: repeated held item");
  return { valid: !errors.length, errors };
}

export function normalizeCurrentBuild(entry, data) {
  const mon = entry.mon || data.pokemon.find((m) => m.slug === entry.slug);
  if (!mon) return null;
  const selected = entry.moveIds || entry.moves || [];
  const moves = [...new Set(selected.map((id) => Number(id)).filter((id) => data.moves[id] && mon.moves.includes(id)))].slice(0, 4);
  const spreadKnown = validSpread(entry.spread);
  const natureKnown = NATURES.includes(String(entry.nature || "").toLowerCase());
  const build = { ...entry, mon, slug: mon.slug, moves, moveIds: moves,
    ability: mon.abilities?.some((a) => a.slug === entry.ability) ? entry.ability : null,
    item: normalizeItem(entry.item || "none", mon),
    nature: natureKnown ? entry.nature.toLowerCase() : null,
    spread: spreadKnown ? { ...entry.spread } : null,
    spreadKnown, natureKnown, sourceQuality: "current", source: { quality: "current", label: "Current Team Builder build", estimatedFields: [!spreadKnown && "spread (zero-point calculation baseline)", !natureKnown && "Nature (neutral calculation baseline)"].filter(Boolean) } };
  build.role = recommendationRole(build, data);
  build.id = `current:${signature(build)}`;
  return build;
}

function capturedBuild(set, team, data, ix) {
  if (!set || !Array.isArray(set.moves) || (set.statsKnown && !validSpread(set.stats))) return null;
  const sourceMon = ix.mons.get(set.form || set.pokemon);
  let mon = sourceMon;
  if (!mon || mon.available === false || mon.learnset?.status !== "verified") return null;
  let derivedForm = false;
  if (!mon.isMega && ITEMS[set.item]?.group === "Mega Stones") {
    const megas = data.pokemon.filter((candidate) => candidate.isMega && candidate.available !== false && family(candidate) === family(mon) && legalItem(set.item, candidate));
    if (megas.length === 1) { mon = megas[0]; derivedForm = true; }
    else return null; // Do not recommend a guessed or mismatched Mega activation.
  }
  const moves = (set.moves || []).map((name) => ix.moves.get(String(name)) ?? ix.moves.get(canonicalSlug(name)));
  if (!moves.length || moves.some((id) => id == null) || moves.length > 4) return null;
  let ability = set.ability || null;
  let derivedAbility = false;
  if (ability && !mon.abilities.some((a) => a.slug === ability) && mon.isMega) {
    const base = derivedForm ? sourceMon : ix.mons.get(megaBaseSlug(mon.slug));
    if (base?.abilities.some((a) => a.slug === ability) && mon.abilities.length === 1) {
      ability = mon.abilities[0].slug;
      derivedAbility = true;
    }
  }
  const spread = set.statsKnown ? set.stats : null;
  const nature = set.nature?.toLowerCase() || null;
  const sourceItem = set.item || "none";
  // A recorded absence is known; an omitted item is not.
  const observed = { moves: moves.length === 4, ability: !!set.ability, item: set.item != null, nature: !!nature, spread: !!set.statsKnown };
  const complete = Object.values(observed).every(Boolean);
  const quality = complete ? "observed-complete" : "partial";
  const build = { mon, slug: mon.slug, ability, item: normalizeItem(sourceItem, mon), sourceItem,
    nature, spread: spread ? { ...spread } : null, moves, moveIds: moves, spreadKnown: !!set.statsKnown, natureKnown: !!nature,
    sourceQuality: quality, source: { quality, label: complete ? "Observed complete set" : "Partially observed set", kind: team.kind,
      teamIds: [team.id], url: team.publishedSource || team.source || null, date: team.date || null,
      fetchedAt: team.fetchedAt || null, regulation: team.regulation, observed,
      capturedForm: sourceMon.slug, capturedAbility: set.ability || null,
      derivedFields: [derivedForm && `Active Mega battle form from the matching captured ${set.item}`, derivedAbility && `post-Mega ${ability}; source captured pre-Mega ${set.ability}`].filter(Boolean),
      estimatedFields: [!observed.moves && "unfilled move slots", !observed.spread && "spread (zero-point calculation baseline)", !observed.nature && "Nature (neutral calculation baseline)", !set.ability && "ability (no effect assumed)", !observed.item && "item (none assumed)"].filter(Boolean) },
    observedTeamCount: 1 };
  if (!validateRecommendationBuild(build, data, { allowPartial: true }).valid) return null;
  build.role = recommendationRole(build, data);
  build.id = `captured:${signature(build)}`;
  return build;
}

function estimatedMoves(mon, data, support = false) {
  const pool = mon.moves.map((id) => ({ id, move: data.moves[id] })).filter((v) => v.move);
  const preference = mon.stats.atk >= mon.stats.spa ? "physical" : "special";
  const attacks = pool.filter(({ move }) => move.class !== "status" && Number(move.power) > 0)
    .map((v) => {
      const { move } = v;
      let reliability = Math.min(Number(move.power), 120) * (move.accuracy == null ? 1 : move.accuracy / 100);
      if (move.class !== preference) reliability *= Math.max(mon.stats.atk, mon.stats.spa) ? (move.class === "physical" ? mon.stats.atk : mon.stats.spa) / Math.max(mon.stats.atk, mon.stats.spa) : 1;
      if (mon.types.includes(move.type)) reliability *= 1.5;
      // No free points for suicide, charge/recharge, last-turn retaliation or
      // conditional giant BP. Estimated sets prefer repeatable direct attacks.
      if (/self.?destruct|explosion|memento|final-gambit/.test(moveSlug(move))) reliability *= 0.15;
      if (/recharge|charges? (?:up|on)|first turn|fails if|only works|only succeeds|must have|previous turn/i.test(move.effect || "")) reliability *= 0.45;
      if (/focus-punch|last-resort|dream-eater|belch|synchronoise/.test(moveSlug(move))) reliability *= 0.15;
      return { ...v, score: reliability };
    }).sort((a, b) => b.score - a.score || a.id - b.id);
  const chosen = [], types = new Set();
  const add = (entry) => { if (entry && !chosen.includes(entry.id) && chosen.length < 4) chosen.push(entry.id); };
  for (const entry of attacks) { if (!types.has(entry.move.type)) { add(entry); types.add(entry.move.type); } if (chosen.length === (support ? 2 : 3)) break; }
  const utilities = pool.filter(({ move }) => SUPPORT.has(moveSlug(move))).sort((a, b) => {
    const priority = (m) => ({ "tailwind": 9, "trick-room": mon.stats.spe <= 60 ? 9 : -1, "fake-out": 8, "follow-me": 7, "rage-powder": 7, "helping-hand": 6, "wide-guard": 5 }[moveSlug(m)] || 4);
    return priority(b.move) - priority(a.move) || a.id - b.id;
  });
  if (support) add(utilities[0]);
  add(pool.find(({ move }) => moveSlug(move) === "protect"));
  if (chosen.length < 4) add(utilities[0]);
  for (const entry of attacks) add(entry);
  for (const entry of pool) add(entry);
  return chosen;
}

function estimatedBuilds(mon, data) {
  if (mon.available === false || mon.learnset?.status !== "verified" || mon.moves.length < 4) return [];
  const abilities = [...mon.abilities].sort((a, b) => Number(PRACTICAL_ABILITIES.has(b.slug)) - Number(PRACTICAL_ABILITIES.has(a.slug)) || Number(a.hidden) - Number(b.hidden) || a.slug.localeCompare(b.slug));
  if (!abilities.length) abilities.push({ slug: null });
  const attacks = estimatedMoves(mon, data);
  const support = estimatedMoves(mon, data, true);
  const result = [];
  for (const [index, moves] of [attacks, support].entries()) {
    const moveObjects = moves.map((id) => data.moves[id]);
    const physical = moveObjects.filter((m) => m.class === "physical").reduce((n, m) => n + (m.power || 0), 0) * mon.stats.atk;
    const special = moveObjects.filter((m) => m.class === "special").reduce((n, m) => n + (m.power || 0), 0) * mon.stats.spa;
    const attack = physical >= special ? "atk" : "spa";
    const hasTrickRoom = moveObjects.some((m) => moveSlug(m) === "trick-room");
    const slow = mon.stats.spe <= 60 || hasTrickRoom;
    const spread = { ...ZERO, [attack]: 32, [slow || index ? "hp" : "spe"]: 32, [attack === "atk" ? "spd" : "def"]: 2 };
    const nature = slow ? (attack === "atk" ? "brave" : "quiet") : index ? (attack === "atk" ? "adamant" : "modest") : (attack === "atk" ? "jolly" : "timid");
    const build = { mon, slug: mon.slug, ability: abilities[Math.min(index, abilities.length - 1)].slug,
      item: mon.isMega ? "mega-stone" : "none", nature, spread, moves, moveIds: moves, spreadKnown: false, natureKnown: false,
      sourceQuality: "estimated", observedTeamCount: 0,
      source: { quality: "estimated", label: "Estimated legal build", regulation: null, teamIds: [], url: mon.learnset.url || null, date: null,
        observed: { moves: false, ability: false, item: false, nature: false, spread: false }, estimatedFields: ["four-move combination", "ability", "item", "Nature", "Stat Points"],
        note: "Deterministic verified-movepool template; not a captured set. No aggregate fields joined. No held item guessed." } };
    build.role = recommendationRole(build, data);
    build.id = `estimated:${signature(build)}`;
    if (validateRecommendationBuild(build, data).valid && !result.some((b) => b.id === build.id)) result.push(build);
  }
  return result;
}

function sourcePriority(build) {
  return build.sourceQuality === "observed-complete" ? (build.source.kind === "tournament" ? 0 : 1) : build.sourceQuality === "partial" ? 2 : 3;
}

export function buildRecommendationCandidates({ data, tournamentTeams = data.tournamentTeams, regulation = data.metaRegulation || data.meta?.regulation, maxPerPokemon = 3 } = {}) {
  const snapshot = Array.isArray(tournamentTeams) ? { teams: tournamentTeams } : tournamentTeams;
  const cache = CACHE.get(data);
  if (cache && cache.snapshot === snapshot && cache.regulation === regulation && cache.maxPerPokemon === maxPerPokemon) return cache.result;
  const ix = indices(data), bySpecies = new Map(), bySignature = new Map();
  const teams = (snapshot?.teams || []).filter((team) => team.regulation === regulation);
  let rejectedCaptured = 0;
  for (const team of teams) for (const set of team.members || []) {
    const build = capturedBuild(set, team, data, ix);
    if (!build) { rejectedCaptured++; continue; }
    const key = signature(build), previous = bySignature.get(key);
    if (previous) {
      if (!previous.source.teamIds.includes(team.id)) previous.source.teamIds.push(team.id);
      previous.observedTeamCount = previous.source.teamIds.length;
      if (sourcePriority(build) < sourcePriority(previous)) {
        build.source.teamIds = previous.source.teamIds;
        build.observedTeamCount = previous.observedTeamCount;
        bySignature.set(key, build);
      }
    } else bySignature.set(key, build);
  }
  for (const build of bySignature.values()) {
    if (!bySpecies.has(build.slug)) bySpecies.set(build.slug, []);
    bySpecies.get(build.slug).push(build);
  }
  const builds = [];
  for (const mon of data.pokemon) {
    const captured = (bySpecies.get(mon.slug) || []).sort((a, b) => sourcePriority(a) - sourcePriority(b) || b.observedTeamCount - a.observedTeamCount || (b.source.date || "").localeCompare(a.source.date || "") || a.id.localeCompare(b.id));
    const pokemonTeamCount = new Set(captured.flatMap((b) => b.source.teamIds)).size;
    for (const build of captured) build.pokemonTeamCount = pokemonTeamCount;
    const chosen = [], movesets = new Set();
    // Prefer distinct coherent movesets, then fill genuinely different complete
    // point/Nature variants; never promote a hybrid stitched from aggregates.
    for (const build of captured) {
      const key = [...build.moves].sort((a, b) => a - b).join(",") + `|${build.ability}`;
      if (!movesets.has(key) && chosen.length < maxPerPokemon) { chosen.push(build); movesets.add(key); }
    }
    for (const build of captured) if (!chosen.includes(build) && chosen.length < maxPerPokemon) chosen.push(build);
    for (const build of estimatedBuilds(mon, data)) if (chosen.length < maxPerPokemon) chosen.push({ ...build, pokemonTeamCount });
    builds.push(...chosen);
  }
  builds.sort((a, b) => a.slug.localeCompare(b.slug) || sourcePriority(a) - sourcePriority(b) || a.id.localeCompare(b.id));
  const limitations = ["Offline snapshot models isolated full-HP matchups, not win rates.", "Availability is the shipped Champions roster, not a complete regulation eligibility whitelist."];
  if (!teams.length) limitations.push(`No coherent captured teams loaded for ${regulation || "this regulation"}; recommendations use explicitly estimated legal builds.`);
  if (builds.some((b) => b.sourceQuality === "partial")) limitations.push("Undisclosed captured Nature/points use neutral/zero-point numerical baselines, never inferred aggregate associations.");
  const result = { builds, limitations, regulation, counts: { pokemon: new Set(builds.map((b) => b.slug)).size, builds: builds.length, capturedTeams: teams.length, rejectedCaptured,
    complete: builds.filter((b) => b.sourceQuality === "observed-complete").length, partial: builds.filter((b) => b.sourceQuality === "partial").length, estimated: builds.filter((b) => b.sourceQuality === "estimated").length } };
  CACHE.set(data, { snapshot, regulation, maxPerPokemon, result });
  return result;
}

export function buildThreatPool(options = {}) {
  const { data, limit = 28 } = options;
  const candidates = buildRecommendationCandidates(options);
  const sorted = [...candidates.builds].sort((a, b) => (b.pokemonTeamCount || 0) - (a.pokemonTeamCount || 0) || a.slug.localeCompare(b.slug) || sourcePriority(a) - sourcePriority(b) || b.observedTeamCount - a.observedTeamCount || a.id.localeCompare(b.id));
  const builds = [], seen = new Set();
  const add = (build) => { if (build && !seen.has(build.slug) && builds.length < limit) { seen.add(build.slug); builds.push(build); } };
  // Most of the pool follows captured prevalence (representation, not strength).
  // Reserve slots for dangerous support/field/slow/fast archetypes so a small
  // tournament sample cannot erase them. No fabricated win rate is used.
  for (const build of sorted) { add(build); if (builds.length >= Math.max(1, limit - 10)) break; }
  for (const role of ["Trick Room setter", "Tailwind support", "Redirection support", "Weather / terrain support", "Physical pressure", "Special pressure"]) add(sorted.find((b) => !seen.has(b.slug) && b.role === role));
  add(sorted.filter((b) => !seen.has(b.slug) && b.mon.stats.spe <= 55).sort((a, b) => Math.max(b.mon.stats.atk, b.mon.stats.spa) - Math.max(a.mon.stats.atk, a.mon.stats.spa) || a.slug.localeCompare(b.slug))[0]);
  add(sorted.filter((b) => !seen.has(b.slug)).sort((a, b) => b.mon.stats.spe - a.mon.stats.spe || a.slug.localeCompare(b.slug))[0]);
  // Reserve a small number of slots for actual alternate common builds. Split
  // that form's representation weight across variants instead of counting the
  // same species' sample twice. Missing fields cannot establish an exact variant.
  let variants = 0;
  for (const first of [...builds]) {
    const alternate = sorted.find((b) => b.slug === first.slug && b.id !== first.id && b.sourceQuality === "observed-complete" && (
      b.role !== first.role || (b.spread && first.spread && SET_STATS.some((key) => Math.abs(b.spread[key] - first.spread[key]) >= 16))
      || b.moves.filter((id) => !first.moves.includes(id)).length >= 2));
    if (alternate && builds.length < limit && variants < 2) { builds.push(alternate); variants++; }
  }
  for (const build of sorted) add(build);
  const weighted = builds.map((build) => ({ ...build, weight: Math.min(3, 1 + Math.log2(1 + (build.pokemonTeamCount || build.observedTeamCount)) / 4) / builds.filter((b) => b.slug === build.slug).length }));
  const ids = new Set(builds.map((b) => b.id)), cores = [];
  const snapshot = options.tournamentTeams || data.tournamentTeams;
  for (const team of (Array.isArray(snapshot) ? snapshot : snapshot?.teams) || []) {
    if (team.regulation !== candidates.regulation) continue;
    const represented = builds.filter((b) => ids.has(b.id) && b.source.teamIds.includes(team.id));
    const members = [];
    // A captured six-roster may have alternative Mega stones. A modeled
    // simultaneous core may not activate two Megas or duplicate a species.
    for (const build of represented) if (validateTeamBuilds([...members, build], { maxSize: 6, maxMega: 1 }).valid) members.push(build);
    if (members.length >= 2 && !cores.some((core) => core.members.map((b) => b.slug).join("|") === members.map((b) => b.slug).join("|"))) cores.push({ teamId: team.id, members, date: team.date, source: team.publishedSource || team.source });
    if (cores.length >= 8) break;
  }
  return { builds: weighted, cores, limitations: candidates.limitations, regulation: candidates.regulation };
}
