// Partner relationships, not a list of universally good abilities.
//
// A point is a small team-quality adjustment, not a win probability. Exact
// mechanical interactions and calculated Speed/damage evidence are separated
// from conditional turn-order assumptions. No relationship asserts that a move
// will successfully be established or that a switch is safe.
import { isGrounded, itemActive } from "./item-model.js";
import { applyAbility } from "./type-defense.js";
import { setupEffect } from "./move-effects.js";
import { buildStats, buildSpeed, evaluateBuildMatchup } from "./matchup-model.js";

const keyOf = build => String(build.id || build.key || build.mon?.slug || build.slug || "");
const nameOf = build => build.mon?.name || build.mon?.slug || build.slug || "Pokémon";
const lower = value => String(value || "").toLowerCase();
const round = value => Math.round(value * 1000) / 1000;

// Declarative rule facts. New mechanics belong here or in the shared matchup
// model; do not infer utility from arbitrary English move descriptions.
export const SYNERGY_FACTS = Object.freeze({
  weather: {
    rain: { abilities: ["drizzle"], moves: ["Rain Dance"], speedAbility: "swift-swim", boostedType: "water", reducedType: "fire", accurateMoves: ["Thunder", "Hurricane"] },
    sun: { abilities: ["drought", "orichalcum-pulse"], moves: ["Sunny Day"], speedAbility: "chlorophyll", boostedType: "fire", reducedType: "water", accurateMoves: [] },
    sand: { abilities: ["sand-stream"], moves: ["Sandstorm"], speedAbility: "sand-rush", accurateMoves: [] },
    snow: { abilities: ["snow-warning"], moves: ["Snowscape"], speedAbility: "slush-rush", accurateMoves: [] },
  },
  terrain: {
    electric: { abilities: ["electric-surge", "hadron-engine"], moves: ["Electric Terrain"] },
    grassy: { abilities: ["grassy-surge"], moves: ["Grassy Terrain"] },
    psychic: { abilities: ["psychic-surge"], moves: ["Psychic Terrain"] },
    misty: { abilities: ["misty-surge"], moves: ["Misty Terrain"] },
  },
  roles: {
    tailwind: ["Tailwind"], trickRoom: ["Trick Room"], fakeOut: ["Fake Out"],
    redirection: ["Follow Me", "Rage Powder"], helpingHand: ["Helping Hand"],
    protect: ["Protect", "Detect", "Spiky Shield", "Baneful Bunker", "King's Shield", "Obstruct", "Silk Trap", "Burning Bulwark"],
    speedDrop: ["Icy Wind", "Electroweb", "Bulldoze", "Rock Tomb", "Scary Face", "String Shot"],
    paralysis: ["Thunder Wave", "Nuzzle", "Glare"],
  },
  waterAbsorb: ["water-absorb", "storm-drain", "dry-skin"],
  intimidateImmune: ["clear-body", "white-smoke", "full-metal-body", "inner-focus", "oblivious", "own-tempo", "scrappy", "guard-dog", "hyper-cutter"],
  retaliateIntimidate: ["defiant", "competitive"],
});

function resolveBuild(build, data) {
  const mon = build.mon || data.pokemon.find(mon => mon.slug === build.slug);
  if (!mon) return null;
  const selected = build.moveIds || build.moves || [];
  const known = new Set((mon.moves || []).map(String));
  const moveEntries = selected.map(value => {
    const move = typeof value === "object" ? value.move || value : data.moves[value];
    if (!move) return null;
    const id = typeof value === "object"
      ? Object.keys(data.moves).find(id => data.moves[id] === move || data.moves[id].name === move.name)
      : String(value);
    // A saved or synthetic unconfirmed move may never manufacture synergy.
    return id && known.has(String(id)) ? move : null;
  }).filter(Boolean);
  const ability = (mon.abilities || []).some(value => value.slug === build.ability) ? build.ability : null;
  return { ...build, mon, slug: mon.slug, ability, _moves: moveEntries, _names: new Set(moveEntries.map(move => move.name)) };
}

export function synergyProfile(build, data) {
  const entry = resolveBuild(build, data);
  if (!entry) return null;
  const roles = Object.fromEntries(Object.entries(SYNERGY_FACTS.roles).map(([role, names]) => [role, names.some(name => entry._names.has(name))]));
  roles.setup = entry._moves.some(move => setupEffect(move, { ability: entry.ability, types: entry.mon.types })?.changes
    && Object.entries(setupEffect(move, { ability: entry.ability, types: entry.mon.types }).changes).some(([stat, n]) => ["atk", "spa", "spe"].includes(stat) && n > 0));
  const weatherOptions = Object.entries(SYNERGY_FACTS.weather).filter(([, fact]) => fact.abilities.includes(entry.ability) || fact.moves.some(name => entry._names.has(name))).map(([id]) => id);
  const terrainOptions = Object.entries(SYNERGY_FACTS.terrain).filter(([, fact]) => fact.abilities.includes(entry.ability) || fact.moves.some(name => entry._names.has(name))).map(([id]) => id);
  // A source can carry alternative field plans, but they are not simultaneous
  // benefits. Without turn/lead selection, withhold the ambiguous field's bonus
  // rather than choosing whichever flatters each partner independently.
  const weather = weatherOptions.length === 1 ? weatherOptions : [];
  const terrain = terrainOptions.length === 1 ? terrainOptions : [];
  const attacks = entry._moves.filter(move => move.class !== "status" && (Number(move.power) > 0 || move.power === null && ["Body Press", "Foul Play"].includes(move.name)));
  return { ...entry, roles, weather, terrain, weatherOptions, terrainOptions, attacks };
}

function usefulAttack(profile, data) {
  const stats = buildStats(profile, data);
  return profile.attacks.some(move => Number(move.power) >= 60 && (move.name === "Body Press" ? stats.def : move.class === "physical" ? stats.atk : stats.spa) >= 100);
}

const memoByData = new WeakMap();
function cachedMatchup(attacker, defender, data, field, evaluator) {
  if (evaluator) return evaluator(attacker, defender, data, field);
  if (!memoByData.has(data)) memoByData.set(data, new Map());
  const cache = memoByData.get(data);
  const signature = entry => [entry.mon?.slug || entry.slug, entry.ability, entry.item, entry.nature,
    JSON.stringify(entry.spread), JSON.stringify(entry.stages), (entry.moves || entry.moveIds || []).map(move => typeof move === "object" ? move.name : move).join(",")].join("|");
  const key = `${signature(attacker)}>${signature(defender)}>${JSON.stringify(field)}`;
  if (!cache.has(key)) {
    if (cache.size >= 4096) cache.delete(cache.keys().next().value);
    cache.set(key, evaluateBuildMatchup(attacker, defender, data, field));
  }
  return cache.get(key);
}

/**
 * team/threats contain legal coherent builds; unavailable or unconfirmed selected
 * moves and abilities are additionally filtered here. `options.matchup` may use
 * the caller's shared matchup cache. `options.cheap` skips damage-dependent
 * relationships for bounded preliminary screening. All Speed thresholds exclude
 * ties. Inputs, including the source snapshots, are never mutated.
 */
export function evaluateTeamSynergies(team, threats, data, options = {}) {
  const members = team.map(build => synergyProfile(build, data)).filter(Boolean).sort((a, b) => String(keyOf(a)).localeCompare(String(keyOf(b))));
  const opponents = threats.map(build => synergyProfile(build.build || build, data)).filter(Boolean);
  const relationships = [];
  const roleCounts = {};
  for (const profile of members) for (const [role, active] of Object.entries(profile.roles)) {
    if (active) (roleCounts[role] ||= []).push(keyOf(profile));
  }
  const matchup = (attacker, defender, field = {}) => cachedMatchup(attacker, defender, data, { doubles: true, ...field }, options.matchup);
  const add = (id, source, partner, score, mechanic, evidence, reason, confidence = "mechanics") => {
    if (!score || !Number.isFinite(score)) return;
    // A roster may retain alternative Mega choices, but only one can be active
    // in battle. Do not count an enabling relationship between two Mega forms.
    if (score > 0 && source !== partner && source.mon.isMega && partner.mon.isMega) return;
    relationships.push({ id, source: keyOf(source), sourceName: nameOf(source), partner: keyOf(partner), partnerName: nameOf(partner),
      kind: score < 0 ? "conflict" : "synergy", score, mechanic, confidence, evidence, reason });
  };
  const thresholds = (partner, speed, mode = "faster") => opponents.filter(threat => {
    const theirSpeed = buildSpeed(threat, data), base = buildSpeed(partner, data);
    return mode === "slower" ? base < theirSpeed : base <= theirSpeed && speed > theirSpeed;
  });

  for (const source of members) for (const partner of members) {
    if (source === partner) continue;
    const speed = buildSpeed(partner, data), attack = usefulAttack(partner, data);
    if (source.roles.tailwind && attack) {
      const gained = thresholds(partner, speed * 2);
      if (gained.length) add("tailwind-threshold", source, partner, 2 * gained.length / Math.max(1, opponents.length), "Tailwind doubles the ally's Speed", {
        speed, afterSpeed: speed * 2, threats: gained.map(keyOf), denominator: opponents.length,
      }, `Tailwind lets ${nameOf(partner)} outspeed ${gained.length} modeled threat${gained.length === 1 ? "" : "s"} (${speed} → ${speed * 2} Speed); establishing it is not guaranteed.`);
    }
    if (source.roles.trickRoom && attack) {
      const gained = thresholds(partner, speed, "slower");
      const lost = opponents.filter(threat => speed > buildSpeed(threat, data));
      // Compare useful and harmful reversed order. A fast team cannot obtain a
      // generic bonus merely by carrying Trick Room.
      const delta = 1.6 * (gained.length - lost.length) / Math.max(1, opponents.length);
      if (delta) add("trick-room-order", source, partner, delta, "Trick Room reverses order within the same priority bracket", {
        speed, gained: gained.map(keyOf), lost: lost.map(keyOf), denominator: opponents.length,
      }, `Trick Room gives ${nameOf(partner)} earlier same-priority action against ${gained.length} modeled threats but reverses ${lost.length} existing Speed advantage${lost.length === 1 ? "" : "s"}; priority and setup turns are separate.`);
    }
    if ((source.roles.speedDrop || source.roles.paralysis) && attack && opponents.length) {
      const controlMoves = source._moves.filter(move => [...SYNERGY_FACTS.roles.speedDrop, ...SYNERGY_FACTS.roles.paralysis].includes(move.name));
      const eligible = opponents.filter(threat => controlMoves.some(move => {
        const paralysis = SYNERGY_FACTS.roles.paralysis.includes(move.name), fraction = paralysis ? 0.5 : 2 / 3;
        if (paralysis && (threat.mon.types.includes("electric") || ["limber", "purifying-salt", "quick-feet"].includes(threat.ability))) return false;
        if (!paralysis && (["clear-body", "white-smoke", "full-metal-body", "mirror-armor", "contrary"].includes(threat.ability)
          || itemActive(threat.item, threat.ability, threat.mon) && threat.item === "clear-amulet")) return false;
        if ((move.class !== "status" || move.name === "Thunder Wave") && applyAbility(threat.mon.types.reduce((mult, type) => mult * (data.typeChart[move.type]?.[type] ?? 1), 1), move.type, threat.ability) === 0) return false;
        // Bulldoze also lowers the ally. Only count the clean Ground-immune
        // partner case instead of pretending the ally's Speed is unaffected.
        if (move.name === "Bulldoze" && isGrounded(partner.mon.types, partner.ability, partner.item) && applyAbility(1, "ground", partner.ability) !== 0) return false;
        return speed <= buildSpeed(threat, data) && speed > Math.floor(buildSpeed(threat, data) * fraction);
      }));
      if (eligible.length) add("speed-disruption", source, partner, 0.9 * eligible.length / opponents.length, source.roles.paralysis ? "Paralysis halves Speed" : "One Speed drop changes the Speed stage", {
        threats: eligible.map(keyOf), speed, selectedControlMoves: controlMoves.map(move => move.name),
      }, `${nameOf(partner)} crosses ${eligible.length} modeled Speed threshold${eligible.length === 1 ? "" : "s"} if ${nameOf(source)} successfully lands its Speed control.`, "conditional");
    }

    for (const weather of source.weather) {
      const fact = SYNERGY_FACTS.weather[weather];
      const umbrella = itemActive(partner.item, partner.ability, partner.mon) && partner.item === "utility-umbrella" && ["rain", "sun"].includes(weather);
      if (!umbrella && partner.ability === fact.speedAbility && attack) {
        const weatherSpeed = buildSpeed(partner, data, { weather });
        const gained = thresholds(partner, weatherSpeed);
        if (gained.length) add("weather-speed", source, partner, 1.7 * gained.length / Math.max(1, opponents.length), `${weather} activates ${partner.ability}`, {
          weather, speed, afterSpeed: weatherSpeed, threats: gained.map(keyOf), denominator: opponents.length,
        }, `${nameOf(source)}'s ${weather} lets ${nameOf(partner)} cross ${gained.length} modeled Speed threshold${gained.length === 1 ? "" : "s"} (${speed} → ${weatherSpeed}).`);
      }
      const boosted = partner.attacks.filter(move => move.type === fact.boostedType && Number(move.power) >= 60);
      if (!umbrella && boosted.length && attack) add("weather-pressure", source, partner, 0.7, `${weather} multiplies selected ${fact.boostedType} damage by 1.5`, {
        weather, moves: boosted.map(move => move.name), multiplier: 1.5,
      }, `${weather === "rain" ? "Rain" : "Sun"} boosts ${nameOf(partner)}'s selected ${boosted[0].name}; this is damage support, not a predicted KO.`);
      const accurate = partner.ability === "no-guard" ? [] : partner.attacks.filter(move => fact.accurateMoves.includes(move.name));
      if (!umbrella && accurate.length) add("weather-accuracy", source, partner, 0.45, `${weather} makes Thunder/Hurricane bypass accuracy`, {
        weather, moves: accurate.map(move => move.name), previousAccuracy: accurate.map(move => move.accuracy), afterAccuracy: 100,
      }, `Rain makes ${nameOf(partner)}'s selected ${accurate.map(move => move.name).join(" / ")} reliable while rain remains active.`);
      const weakened = partner.attacks.filter(move => move.type === fact.reducedType && Number(move.power) >= 60);
      if (!umbrella && weakened.length && attack) add("weather-pressure-loss", source, partner, -0.8, `${weather} halves selected ${fact.reducedType} damage`, {
        weather, moves: weakened.map(move => move.name), multiplier: 0.5,
      }, `${nameOf(source)}'s ${weather} halves ${nameOf(partner)}'s selected ${weakened[0].name}.`);
      if (source.weather.length && partner.weather.some(other => other !== weather) && String(keyOf(source)) < String(keyOf(partner))) add("weather-conflict", source, partner, -1.1, "Only one ordinary weather remains active", {
        sourceWeather: weather, partnerWeather: partner.weather,
      }, `${nameOf(source)} and ${nameOf(partner)} replace each other's weather; their weather benefits cannot be assumed simultaneously.`);
    }
    if (source.terrain.length && partner.terrain.some(terrain => !source.terrain.includes(terrain)) && String(keyOf(source)) < String(keyOf(partner))) add("terrain-conflict", source, partner, -0.8, "Only one terrain remains active", {
      sourceTerrain: source.terrain, partnerTerrain: partner.terrain,
    }, `${nameOf(source)} and ${nameOf(partner)} replace each other's terrain.`);
    const groundedOpponents = opponents.filter(threat => isGrounded(threat.mon.types, threat.ability, threat.item));
    if (source.terrain.includes("psychic")) {
      const blocked = partner._moves.filter(move => Number(move.priority) > 0 && !["user", "ally", "users-field", "all-allies", "user-and-allies"].includes(move.target));
      if (blocked.length && groundedOpponents.length) add("psychic-priority-conflict", source, partner, -0.6 * groundedOpponents.length / opponents.length, "Psychic Terrain protects grounded opponents from priority moves", {
        moves: blocked.map(move => move.name), threats: groundedOpponents.map(keyOf),
      }, `${nameOf(source)}'s Psychic Terrain blocks ${nameOf(partner)}'s selected ${blocked[0].name} against ${groundedOpponents.length} grounded modeled opponents.`);
    }
    const sleep = ["Spore", "Sleep Powder", "Hypnosis", "Lovely Kiss", "Sing", "Yawn", "Grass Whistle", "Dark Void"];
    const statusBlocked = source.terrain.includes("misty") ? [...sleep, "Will-O-Wisp", "Thunder Wave", "Glare", "Toxic", "Poison Powder"] : source.terrain.includes("electric") ? sleep : [];
    const blockedStatus = partner._moves.filter(move => statusBlocked.includes(move.name));
    if (blockedStatus.length && groundedOpponents.length) add("terrain-status-conflict", source, partner, -0.5 * groundedOpponents.length / opponents.length, "Active terrain prevents the selected status against grounded opponents", {
      terrain: source.terrain, moves: blockedStatus.map(move => move.name), threats: groundedOpponents.map(keyOf),
    }, `${nameOf(source)}'s terrain prevents ${nameOf(partner)}'s selected ${blockedStatus[0].name} against grounded opponents while it remains active.`);

    const needsSetup = partner.roles.trickRoom || partner.roles.tailwind || partner.roles.setup;
    const fakeOutTargets = opponents.filter(threat => (!threat.mon.types.includes("ghost") || source.ability === "scrappy")
      && !["inner-focus", "shield-dust", "armor-tail", "queenly-majesty", "dazzling"].includes(threat.ability)
      && !(itemActive(threat.item, threat.ability, threat.mon) && threat.item === "covert-cloak")
      && !(source.terrain.includes("psychic") && isGrounded(threat.mon.types, threat.ability, threat.item)));
    if (source.roles.fakeOut && needsSetup && fakeOutTargets.length) add("fake-out-enables", source, partner, 0.55 * fakeOutTargets.length / opponents.length, "Fake Out can deny one opposing action on the user's first turn", {
      action: partner.roles.trickRoom ? "Trick Room" : partner.roles.tailwind ? "Tailwind" : "setup", limitations: ["first turn only", "one opponent", "immunity/priority protection can block it"],
    }, `${nameOf(source)}'s Fake Out can give ${nameOf(partner)} an opportunity to establish ${partner.roles.trickRoom ? "Trick Room" : partner.roles.tailwind ? "Tailwind" : "setup"}; it is not guaranteed protection.`, "strategic");
    if (!options.cheap && source.roles.redirection && needsSetup) {
      const exposed = opponents.filter(threat => {
        const hit = matchup(threat, partner).best;
        return hit?.maxPct >= 50 && hit.mv?.target === "selected-pokemon"
          && !["propeller-tail", "stalwart"].includes(threat.ability)
          && !(source._names.has("Rage Powder") && !source._names.has("Follow Me") && (threat.mon.types.includes("grass") || threat.ability === "overcoat" || threat.item === "safety-goggles"));
      });
      if (exposed.length) add("redirection-enables", source, partner, 0.6 * exposed.length / Math.max(1, opponents.length), "Follow Me / Rage Powder redirects eligible single-target attacks", {
        exposedTo: exposed.map(keyOf), excludes: ["spread attacks", "redirection-ignoring moves/abilities", "powder immunity where applicable"],
      }, `${nameOf(source)} can redirect eligible single-target attacks from ${nameOf(partner)} during setup; ${exposed.length} modeled opponents deal at least 50% maximum damage before protection.`, "strategic");
    }

    if (source._names.has("Earthquake")) {
      const ironBall = itemActive(partner.item, partner.ability, partner.mon) && partner.item === "iron-ball";
      const ignoresAbility = ["mold-breaker", "teravolt", "turboblaze"].includes(source.ability);
      const immunityAbility = ignoresAbility || ironBall && ["levitate", "eelevate"].includes(partner.ability) ? null : partner.ability;
      const immune = !isGrounded(partner.mon.types, immunityAbility, partner.item) || applyAbility(1, "ground", immunityAbility) === 0;
      if (immune) add("earthquake-immunity", source, partner, 0.65, "Earthquake hits adjacent allies; the partner is Ground-immune", { move: "Earthquake", ability: partner.ability, item: partner.item },
        `${nameOf(partner)} can partner with ${nameOf(source)}'s selected Earthquake without friendly Ground damage (unless its immunity is removed).`);
      else if (partner.roles.protect) add("earthquake-protect", source, partner, 0.15, "Protect can prevent ally Earthquake on the protected turn", { move: "Earthquake", costsAllyAction: true },
        `${nameOf(partner)} can Protect against allied Earthquake, at the cost of its action; this is not permanent immunity.`, "conditional");
      else add("earthquake-friendly-fire", source, partner, -0.45, "Earthquake also hits a non-immune adjacent ally", { move: "Earthquake" },
        `${nameOf(source)}'s selected Earthquake can damage ${nameOf(partner)}; no immunity or selected Protect is present.`, "conditional");
    }
    if (source._names.has("Surf")) {
      if (SYNERGY_FACTS.waterAbsorb.includes(partner.ability)) add("surf-absorption", source, partner, 0.65, "Surf hits adjacent allies and the partner absorbs Water", { move: "Surf", ability: partner.ability },
        `${nameOf(partner)} absorbs ${nameOf(source)}'s selected Surf instead of taking allied Water damage; the secondary benefit depends on its ability.`);
      else if (!partner.roles.protect) add("surf-friendly-fire", source, partner, -0.45, "Surf also hits an ally without Water absorption", { move: "Surf" },
        `${nameOf(source)}'s selected Surf can damage ${nameOf(partner)}.`, "conditional");
    }
    if (!options.cheap && source.roles.helpingHand && attack && opponents.length) {
      const relevant = opponents.map(threat => ({ threat, hit: matchup(partner, threat).best })).filter(({ hit }) => hit && hit.minPct > 0 && hit.maxPct < 160);
      if (relevant.length) {
        // Helping Hand is an exact 1.5 damage multiplier, but flooring / move
        // selection is deliberately not presented as a guaranteed KO forecast.
        const pressure = relevant.reduce((sum, { hit }) => sum + Math.min(0.5, hit.minPct / 100 * 0.5), 0) / opponents.length;
        add("helping-hand-pressure", source, partner, pressure, "Helping Hand multiplies the ally's next damaging move by 1.5", {
          multiplier: 1.5, targets: relevant.map(({ threat, hit }) => ({ threat: keyOf(threat), move: hit.mv?.name || hit.move?.name, beforeMinPct: hit.minPct, beforeMaxPct: hit.maxPct })),
        }, `${nameOf(source)} can boost ${nameOf(partner)}'s demonstrated damage against ${relevant.length} modeled opponents; it spends the supporter's action and does not imply a guaranteed KO.`, "conditional");
      }
    }
    if (!options.cheap && source.ability === "intimidate" && opponents.length) {
      const exposed = opponents.filter(threat => !SYNERGY_FACTS.intimidateImmune.includes(threat.ability) && !SYNERGY_FACTS.retaliateIntimidate.includes(threat.ability)).map(threat => {
        const before = matchup(threat, partner).best;
        if (!before || before.mv?.class !== "physical" || before.maxPct < 35) return null;
        const after = matchup({ ...threat, stages: { ...threat.stages, atk: Math.max(-6, (threat.stages?.atk || 0) - 1) } }, partner).best;
        return after && after.maxPct < before.maxPct ? { threat, before: before.maxPct, after: after.maxPct } : null;
      }).filter(Boolean);
      if (exposed.length) add("intimidate-protection", source, partner, exposed.reduce((sum, row) => sum + (row.before - row.after) / 100, 0) / opponents.length, "Intimidate lowers an eligible opponent's Attack by one stage", {
        targets: exposed.map(({ threat, before, after }) => ({ threat: keyOf(threat), beforeMaxPct: before, afterMaxPct: after })),
      }, `${nameOf(source)}'s Intimidate reduces modeled physical damage into ${nameOf(partner)} against ${exposed.length} eligible threats; switching and activation are conditional.`, "conditional");
    }
    if (source.roles.setup && partner.roles.setup && !source.roles.fakeOut && !source.roles.redirection && !partner.roles.fakeOut && !partner.roles.redirection && String(keyOf(source)) < String(keyOf(partner))) add("setup-competition", source, partner, -0.3, "Both selected builds spend actions on offensive setup without mutual action denial", {
      requirement: "two establishment actions", uncertainty: "Both can be brought separately; this is a small sequencing cost, not an incompatibility",
    }, `${nameOf(source)} and ${nameOf(partner)} both need setup actions and do not directly protect each other's setup.`, "strategic");
  }

  // Intimidate response is meaningful only against an actually modeled opposing
  // setter, and Defiant only helps a build that carries physical attacks.
  const opposingIntimidate = opponents.filter(threat => threat.ability === "intimidate");
  for (const member of members) if (opposingIntimidate.length && SYNERGY_FACTS.retaliateIntimidate.includes(member.ability)) {
    const category = member.ability === "defiant" ? "physical" : "special";
    if (member.attacks.some(move => move.class === category && Number(move.power) >= 60)) add("intimidate-response", member, member, 0.5 * opposingIntimidate.length / opponents.length, `${member.ability} responds to an opposing stat drop`, {
      threats: opposingIntimidate.map(keyOf), category,
    }, `${nameOf(member)}'s ${member.ability} can punish modeled opposing Intimidate with its selected ${category} attacks; activation is conditional.`, "conditional");
  }

  // Duplicate setters/supporters do not multiply the same partner benefit.
  // First provider: full value; second: 20%; subsequent providers: 5%.
  const benefitCounts = new Map();
  for (const relation of relationships.sort((a, b) => a.id.localeCompare(b.id) || String(a.partner).localeCompare(String(b.partner)) || String(a.source).localeCompare(String(b.source)))) {
    if (relation.score > 0) {
      const key = `${relation.id}|${relation.partner}`, count = benefitCounts.get(key) || 0;
      relation.undiscountedScore = round(relation.score);
      relation.redundancyFactor = count === 0 ? 1 : count === 1 ? 0.2 : 0.05;
      relation.score *= relation.redundancyFactor;
      benefitCounts.set(key, count + 1);
    }
    relation.score = round(relation.score);
  }
  return {
    score: round(relationships.reduce((sum, relation) => sum + relation.score, 0)),
    relationships,
    roles: Object.fromEntries(Object.entries(roleCounts).map(([id, providers]) => [id, { count: providers.length, providers, marginalWeights: providers.map((_, index) => index === 0 ? 1 : index === 1 ? 0.2 : 0.05) }])),
    limitations: ["Conditional doubles partner relationships, not a turn simulator or win probability.", "Speed comparisons assume the same priority bracket, no ties, and successful field/control establishment.", "Weather/terrain can be replaced; friendly-fire protection costs actions where stated.",
      ...members.filter(member => member.weatherOptions.length > 1 || member.terrainOptions.length > 1).map(member => `${nameOf(member)} carries alternative field plans; ambiguous weather/terrain benefits are withheld rather than added together.`)],
  };
}
