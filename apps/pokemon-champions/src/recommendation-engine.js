// Deterministic offline team-fit evaluation. Typing matrices remain diagnostics;
// they are NOT final ranking inputs. Numerical damage comes from the same pure
// evaluator used by the Damage view. Scores are scenario indices, not win odds.
import { buildRecommendationCandidates, buildThreatPool, normalizeCurrentBuild, validateTeamBuilds } from "./recommendation-builds.js";
import { evaluateBuildMatchup, buildStats, buildSpeed } from "./matchup-model.js";
import { evaluateTeamSynergies, synergyProfile } from "./team-synergy.js";
import { displayName } from "./data.js";
import { offenseMult } from "./offense-model.js";
import { isGrounded, itemDamage } from "./item-model.js";

const CACHE = new WeakMap();
const cap = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, Number(n) || 0));
const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const name = (b) => displayName(b.mon);
const sig = (b) => [b.slug, b.ability, b.item, b.nature, ...["hp", "atk", "def", "spa", "spd", "spe"].map(k => b.spread?.[k] ?? 0),
  ...(b.moves || b.moveIds || []), JSON.stringify(b.stages || {})].join(":");
const teamKey = (team) => team.map(sig).sort().join(";");
const weatherAbilities = { drizzle: "rain", drought: "sun", "sand-stream": "sand", "snow-warning": "snow" };
const terrainAbilities = { "electric-surge": "electric", "psychic-surge": "psychic", "grassy-surge": "grassy", "misty-surge": "misty" };

export function recommendationField(team) {
  const unique = (map) => [...new Set(team.map(b => map[b.ability]).filter(Boolean))];
  const weather = unique(weatherAbilities), terrain = unique(terrainAbilities);
  // Conflicting setters cannot both own the field. No assumed winning lead order.
  return { weather: weather.length === 1 ? weather[0] : "none", terrain: terrain.length === 1 ? terrain[0] : "none" };
}

function contextFor(data) {
  const previous = CACHE.get(data);
  if (previous && previous.snapshot === data.tournamentTeams && previous.regulation === data.metaRegulation) return previous;
  const next = { snapshot: data.tournamentTeams, regulation: data.metaRegulation, pairs: new Map(), teams: new Map(), results: new Map(), pairCount: 0 };
  CACHE.set(data, next);
  return next;
}

function matchup(a, b, data, field, ctx) {
  const key = `${sig(a)}>${sig(b)}@${JSON.stringify(field)}`;
  if (!ctx.pairs.has(key)) {
    ctx.pairCount++;
    ctx.pairs.set(key, evaluateBuildMatchup(a, b, data, field));
  }
  if (ctx.pairs.size > 24000) ctx.pairs.delete(ctx.pairs.keys().next().value);
  return ctx.pairs.get(key);
}

// One full-health action opportunity, not a predicted duel result. Moving first
// permits an attack; moving second requires surviving the modeled strongest hit.
// Low remaining HP discounts repeatability. A tie is explicitly not an advantage.
export function matchupResponse(outgoing, incoming) {
  let best = { value: 0, pressure: 0, safety: 0, move: null, incoming: incoming.best, speedAdvantage: false };
  for (const move of outgoing.moves) {
    // Full-HP shields and focus guards can turn a nominal 100% hit into a 2HKO.
    const pressure = Math.min(cap(move.minPct / 100), move.nMin > 1 ? 1 / (move.nMin - 0.5) : 1)
      * cap(move.acc / 100) * (move.risky ? 0.5 : 1) * (move.repeatability ?? 1);
    const responses = (incoming.moves.length ? incoming.moves : [null]).map(incomingMove => {
      const incomingMax = incomingMove?.maxPct || 0;
      const first = move.prio !== (incomingMove?.prio || 0) ? move.prio > (incomingMove?.prio || 0)
        : outgoing.attackerSpeed === outgoing.defenderSpeed ? "tie" : outgoing.attackerSpeed > outgoing.defenderSpeed;
      const survives = !incomingMove || incomingMax < 100 || (incomingMove.guard && incomingMove.nBest > 1);
      const remaining = cap(1 - incomingMax / 100);
      const opportunity = first === true ? 1 : first === "tie" ? (survives ? 0.85 : 0.5) : survives ? 0.65 + 0.35 * remaining : 0;
      return { value: pressure * opportunity, pressure, safety: survives ? remaining : 0, move, incoming: incomingMove,
        speedAdvantage: first === true, speedTie: first === "tie", survives, outgoingSpeed: outgoing.attackerSpeed, incomingSpeed: outgoing.defenderSpeed };
    }).sort((a, b) => a.value - b.value || a.safety - b.safety);
    const worst = responses[0];
    worst.speedAdvantage = responses.every(row => row.speedAdvantage);
    if (worst.value > best.value) best = worst;
  }
  return best;
}

// A second independent answer has diminishing value; an already complete answer
// cannot be improved by adding a third immunity. No resistance-only reward exists.
export function combineAnswers(values) {
  const ranked = [...values].sort((a, b) => b - a);
  return (ranked[0] || 0) + (1 - (ranked[0] || 0)) * (ranked[1] || 0) / 3;
}

function coreResponse(team, matrix, threats, core) {
  const members = core.members.filter(b => threats.some(t => t.id === b.id));
  let pair = [];
  for (let a = 0; a < members.length && !pair.length; a++) for (let b = a + 1; b < members.length && !pair.length; b++) {
    if (!(members[a].mon.isMega && members[b].mon.isMega) && members[a].mon.dex !== members[b].mon.dex) pair = [members[a], members[b]];
  }
  const indexes = pair.map(b => threats.findIndex(t => t.id === b.id));
  if (indexes.length < 2 || team.length < 2) return 0;
  let best = 0;
  for (let a = 0; a < team.length; a++) for (let b = 0; b < team.length; b++) if (a !== b) {
    if (team[a].mon.isMega && team[b].mon.isMega) continue;
    // Two simultaneous threats need different available responders. This is a
    // composition stress test, not a claim about opposing lead frequency.
    best = Math.max(best, Math.min(matrix[a][indexes[0]].value, matrix[b][indexes[1]].value));
  }
  return best;
}

export function evaluateCompetitiveTeam(team, { data, threats, cores = [], context = contextFor(data), field = recommendationField(team) }) {
  const cacheKey = `${teamKey(team)}|${team.map(b => b.id).sort().join(";")}|${threats.map(b => `${b.id}:${b.weight}`).join(";")}|${cores.map(c => c.teamId).join(";")}|${JSON.stringify(field)}`;
  if (context.teams.has(cacheKey)) return context.teams.get(cacheKey);
  const matrix = team.map(member => threats.map(threat => matchupResponse(
    matchup(member, threat, data, field, context), matchup(threat, member, data, field, context))));
  const rows = threats.map((threat, i) => ({ threat, value: combineAnswers(matrix.map(row => row[i].value)),
    answers: team.map((build, j) => ({ build, ...matrix[j][i] })).sort((a, b) => b.value - a.value || a.build.id.localeCompare(b.build.id)) }));
  const totalWeight = threats.reduce((n, threat) => n + (threat.weight || 1), 0) || 1;
  const responseIndex = rows.reduce((n, row) => n + row.value * (row.threat.weight || 1), 0) / totalWeight;
  const usableCores = cores.filter(core => core.members.some(a => core.members.some(b => a.id !== b.id && a.mon.dex !== b.mon.dex && !(a.mon.isMega && b.mon.isMega) && threats.some(t => t.id === a.id) && threats.some(t => t.id === b.id))));
  const coreIndex = mean(usableCores.map(core => coreResponse(team, matrix, threats, core)));
  const synergy = evaluateTeamSynergies(team, threats, data);
  // 80/20 single-threat/core stress split where coherent cores exist. Intrinsic
  // viability is bounded to 3 points and uses demonstrated response, never BST.
  const matchupPoints = responseIndex * (usableCores.length ? 80 : 100);
  const corePoints = usableCores.length ? coreIndex * 20 : 0;
  const viabilityPoints = mean(matrix.map(row => mean(row.map(cell => cell.value)))) * 3;
  const synergyPoints = Math.max(-15, Math.min(15, synergy.score));
  const result = { score: matchupPoints + corePoints + viabilityPoints + synergyPoints, rows, matrix, field, synergy,
    components: { matchups: matchupPoints, opposingCores: corePoints, viability: viabilityPoints, synergy: synergyPoints },
    defensiveIndex: mean(rows.map(row => Math.max(0, ...row.answers.map(a => a.safety * a.pressure)))), team };
  if (context.teams.size >= 1600) context.teams.delete(context.teams.keys().next().value);
  context.teams.set(cacheKey, result);
  return result;
}

export function fourMemberSelections(roster) {
  const size = Math.min(4, roster.length), result = [];
  function visit(start, chosen) {
    if (chosen.length === size) { if (validateTeamBuilds(chosen, { maxSize: 4, maxMega: 1 }).valid) result.push(chosen); return; }
    for (let i = start; i <= roster.length - (size - chosen.length); i++) visit(i + 1, [...chosen, roster[i]]);
  }
  visit(0, []);
  return result;
}

function bestSelection(roster, scope, options) {
  if (scope !== "battle") return evaluateCompetitiveTeam(roster, options);
  return fourMemberSelections(roster).map(team => evaluateCompetitiveTeam(team, options))
    .sort((a, b) => b.score - a.score || teamKey(a.team).localeCompare(teamKey(b.team)))[0] || null;
}

// Cheap screening uses expected move power, actual offensive stat, relevant
// target types and selected utility. It is only a shortlist index, never damage
// displayed as calculated or part of the final recommendation score.
function preliminary(build, data, trouble, team) {
  const stats = buildStats(build, data), selected = build.moves.map(id => data.moves[id]).filter(Boolean);
  const attacks = selected.filter(move => move.class !== "status" && move.power > 0);
  const field = { ...recommendationField(team), grounded: isGrounded(build.mon.types, build.ability, build.item) };
  const pressure = mean(trouble.map(({ threat }) => Math.max(0, ...attacks.map(move => {
    const ability = ["overgrow", "blaze", "torrent", "swarm"].includes(build.ability) ? null : build.ability;
    const mods = offenseMult(ability, build.mon, move, move.power, false, field), type = mods.type;
    const mult = threat.mon.types.reduce((n, t) => n * (data.typeChart[type]?.[t] ?? 1), 1);
    const item = itemDamage(build.item, { type, cat: move.class, se: mult > 1, ability, mon: build.mon, moveName: move.name });
    return stats[move.class === "physical" ? "atk" : "spa"] * Math.min(150, move.power) * ((move.accuracy || 100) / 100)
      * (mods.stab || (build.mon.types.includes(type) ? 1.5 : 1)) * mods.mult * item * Math.min(2, mult) / 40000;
  }))));
  const profile = synergyProfile(build, data), opponents = trouble.map(row => row.threat);
  // Screen support by real threshold opportunities without constructing/scoring
  // an illegal seventh roster member or fifth participant. Final evaluation
  // below considers only legal modified teams and accounts for the removed slot.
  const speedNeed = team.reduce((sum, partner) => {
    const speed = buildSpeed(partner, data);
    return sum + opponents.filter(threat => {
      const theirs = buildSpeed(threat, data);
      return profile?.roles.tailwind ? speed <= theirs && speed * 2 > theirs
        : profile?.roles.trickRoom ? speed < theirs : false;
    }).length;
  }, 0) / Math.max(1, team.length * opponents.length);
  return pressure + speedNeed / 2 + Math.min(0.2, buildSpeed(build, data) / 1000);
}

function compareRows(before, after) {
  const previous = new Map(before.rows.map(row => [row.threat.id, row]));
  return after.rows.map(row => ({ threat: row.threat, before: previous.get(row.threat.id)?.value || 0, after: row.value,
    gain: row.value - (previous.get(row.threat.id)?.value || 0), answer: row.answers[0] })).sort((a, b) => b.gain - a.gain || a.threat.id.localeCompare(b.threat.id));
}

function explain(build, action, before, after, data) {
  const candidateAnswers = new Map(after.rows.map(row => [row.threat.id, row.answers.find(answer => answer.build.id === build.id) || null]));
  const changes = compareRows(before, after).map(row => ({ ...row, candidateAnswer: candidateAnswers.get(row.threat.id) }));
  const solved = changes.filter(row => row.gain >= 0.05), lost = changes.filter(row => row.gain <= -0.05);
  const distinct = rows => rows.filter((row, index) => rows.findIndex(other => other.threat.slug === row.threat.slug) === index);
  // A card must never present an existing teammate's hit as evidence for the
  // proposed build. Keep a direct candidate answer separate from the team's
  // strongest answer; the latter can be useful for a Battle Four selection,
  // but is explicitly labelled as such below.
  const candidateSolved = distinct(solved.filter(row => row.candidateAnswer?.move && row.candidateAnswer.value > 0.03));
  const damageReason = (answer, threat, prefix = "") => {
    const move = answer.move;
    return move ? `${prefix}${name(answer.build)} uses ${move.mv.name} for ${Math.floor(move.minPct)}–${Math.ceil(move.maxPct)}% into ${name(threat)}${answer.speedAdvantage ? " and moves first in the modeled state" : ""}; adds a tested response.` : "";
  };
  const reasons = candidateSolved.slice(0, 2).map(row => damageReason(row.candidateAnswer, row.threat)).filter(Boolean);
  const beforeLinks = new Set(before.synergy.relationships.map(row => `${row.id}|${row.source}|${row.partner}`));
  const addedLinks = after.synergy.relationships.filter(row => !beforeLinks.has(`${row.id}|${row.source}|${row.partner}`));
  const candidateLinks = addedLinks.filter(row => row.score > 0 && (row.source === build.id || row.partner === build.id));
  reasons.push(...candidateLinks.slice(0, 2).map(row => row.reason));
  // A Battle Four recommendation can deliberately change the selected four
  // around the candidate. Surface a promoted existing member's contribution
  // only as a selection benefit, never as if it belonged to the candidate.
  if (reasons.length < 2 && after.team.length <= 4) {
    const promoted = new Set(after.team.filter(member => member.id !== build.id && !before.team.some(previous => previous.id === member.id)).map(member => member.id));
    const selectionGain = distinct(solved).find(row => promoted.has(row.answer.build.id) && row.answer.move);
    if (selectionGain) reasons.push(damageReason(selectionGain.answer, selectionGain.threat, "Selected Battle Four: "));
  }
  const warnings = distinct([...lost].reverse()).slice(0, 2).map(row => `Weakens the tested response to ${name(row.threat)} (${Math.round(row.before * 100)} → ${Math.round(row.after * 100)} index).`);
  warnings.push(...addedLinks.filter(row => row.score < 0 && (row.source === build.id || row.partner === build.id)).slice(0, 2).map(row => row.reason));
  const qualification = candidateSolved.flatMap(row => row.candidateAnswer.move?.notes || []).find(note => /approx|recoil|not repeatable|charge turn|delayed|recharge/.test(note));
  if (qualification) warnings.push(`Damage qualification: ${qualification}`);
  if (build.source.quality === "partial") warnings.push("Captured set is incomplete: undisclosed Nature/points use neutral/zero baselines, not exact evidence.");
  if (build.source.quality === "estimated") warnings.push("Estimated legal combination, not an observed tournament set; no held item guessed.");
  if (action.type === "replace") {
    const removed = before.team.find(row => row.slug === action.replaceSlug);
    if (removed) {
      const removedMoves = removed.moves.map(id => data.moves[id]?.name).filter(Boolean);
      const afterMoves = new Set(after.team.flatMap(row => row.moves.map(id => data.moves[id]?.name)));
      const utility = removedMoves.filter(n => ["Fake Out", "Tailwind", "Trick Room", "Follow Me", "Rage Powder", "Helping Hand"].includes(n) && !afterMoves.has(n));
      if (utility.length) warnings.push(`Replacing ${name(removed)} removes your only ${utility.join(" / ")} user.`);
    }
  }
  if (!reasons.length) reasons.push(after.score > before.score ? "Small net improvement across the modeled pool; no single large matchup gain." : "No net competitive improvement in this modeled pool.");
  return { reasons: reasons.slice(0, 4), warnings: warnings.slice(0, 4), changes, synergies: addedLinks };
}

function diversify(rows, limit, excluded = new Set(), mode = "best") {
  const family = row => row.build.mon.dex != null ? `dex:${row.build.mon.dex}` : row.build.slug.replace(/-mega(?:-[a-z0-9]+)?$/, "");
  const selected = [], roles = new Map();
  const pool = rows.filter(row => !excluded.has(family(row)));
  while (pool.length && selected.length < limit) {
    pool.sort((a, b) => {
      const value = row => mode === "defensive" ? row.defensiveGain * 100 + row.score / 4
        : mode === "creative" ? row.score / (1 + (roles.get(row.build.role) || 0)) : row.score;
      return value(b) - value(a) || b.score - a.score || a.build.id.localeCompare(b.build.id);
    });
    const row = pool.shift();
    if (excluded.has(family(row))) continue;
    selected.push(row); excluded.add(family(row)); roles.set(row.build.role, (roles.get(row.build.role) || 0) + 1);
  }
  return selected;
}

export function rankBuildRecommendations({ data, activeTeam = [], fullTeam = activeTeam, scope = "full", limit = 3,
  candidates: suppliedCandidates, threats: suppliedThreats, shortlistSize = 48 } = {}) {
  const started = performance.now(), ctx = contextFor(data), initialPairCount = ctx.pairCount;
  const roster = fullTeam.map(row => normalizeCurrentBuild(row, data)).filter(Boolean);
  const active = activeTeam.map(row => normalizeCurrentBuild(row, data)).filter(Boolean).slice(0, scope === "battle" ? 4 : 6);
  const cacheKey = [teamKey(roster), teamKey(active), scope, limit, shortlistSize].join("/");
  if (!suppliedCandidates && !suppliedThreats && ctx.results.has(cacheKey)) return ctx.results.get(cacheKey);
  const sourced = suppliedCandidates ? { builds: suppliedCandidates, limitations: [], counts: { builds: suppliedCandidates.length } } : buildRecommendationCandidates({ data });
  const threatPool = suppliedThreats ? { builds: suppliedThreats, cores: [], limitations: [] } : buildThreatPool({ data, limit: 24 });
  const threats = threatPool.builds, options = { data, threats, cores: threatPool.cores || [], context: ctx };
  const baseline = evaluateCompetitiveTeam(active, options), rows = [];
  const legality = validateTeamBuilds(roster, { maxMega: 6 });
  const limitations = [...new Set([...sourced.limitations, ...threatPool.limitations])];
  if (!legality.valid) limitations.push(`Existing roster needs rules review: ${legality.errors.join("; ")}. Only valid resulting rosters can be applied.`);
  if (scope === "battle" && !validateTeamBuilds(active, { maxSize: 4, maxMega: 1 }).valid) limitations.push("Current Battle Four violates modeled selection restrictions. Baseline is diagnostic only; proposed selections are validated and contain at most one active Mega.");
  if (roster.filter(b => b.mon.isMega).length > 1) limitations.push("Roster contains multiple Mega forms: Battle Four only tests selections with one active Mega. Alternate pre-Mega states are not simulated.");
  const trouble = [...baseline.rows].sort((a, b) => a.value - b.value || a.threat.id.localeCompare(b.threat.id)).slice(0, 8);
  const legalCandidates = sourced.builds.filter(build => !roster.some(row => sig(row) === sig(build)) && (roster.length >= 6 || !roster.some(row => row.mon.dex != null && row.mon.dex === build.mon.dex || row.slug === build.slug)));
  const screened = legalCandidates.map(build => ({ build, screen: preliminary(build, data, trouble, active) }))
    .sort((a, b) => b.screen - a.screen || a.build.id.localeCompare(b.build.id));
  const shortlist = [], speciesCounts = new Map();
  // Bound expensive evaluation while keeping variant/species diversity. Reserve
  // half the shortlist for direct pressure and half for support/synergy evidence.
  const add = build => { if (!shortlist.includes(build) && (speciesCounts.get(build.slug) || 0) < 2 && shortlist.length < shortlistSize) { shortlist.push(build); speciesCounts.set(build.slug, (speciesCounts.get(build.slug) || 0) + 1); } };
  for (const { build } of screened.slice(0, Math.ceil(shortlistSize * 0.7))) add(build);
  for (const { build } of screened.filter(row => /support|setter/.test(row.build.role))) add(build);
  for (const { build } of screened) add(build);
  const addResult = (build, action, modified, evaluated) => {
    if (!evaluated) return;
    const evidence = explain(build, action, baseline, evaluated, data);
    const components = Object.fromEntries(Object.keys(baseline.components).map(key => [key, evaluated.components[key] - baseline.components[key]]));
    rows.push({ build, action: { ...action, selectedSlugs: evaluated.team.map(b => b.slug) }, score: evaluated.score - baseline.score,
      beforeScore: baseline.score, afterScore: evaluated.score, afterField: evaluated.field, components, defensiveGain: evaluated.defensiveIndex - baseline.defensiveIndex,
      teamSize: modified.length, selectedSize: evaluated.team.length, ...evidence });
  };
  if (scope === "battle" && roster.length > active.length) {
    const promoted = bestSelection(roster, scope, options);
    const bench = promoted?.team.find(row => !active.some(b => b.slug === row.slug));
    if (bench && promoted.score > baseline.score + 0.001) addResult(bench, { type: "selection", replaceSlug: active.find(row => !promoted.team.some(b => b.slug === row.slug))?.slug }, roster, promoted);
  }
  for (const build of shortlist) {
    const slots = roster.length >= 6 ? roster.map((_, i) => i) : [-1];
    let best = null;
    for (const index of slots) {
      const modified = index < 0 ? [...roster, build] : roster.map((row, i) => i === index ? build : row);
      if (!validateTeamBuilds(modified, { maxMega: 6 }).valid) continue;
      const evaluated = bestSelection(modified, scope, options);
      if (!evaluated || !evaluated.team.some(row => row.id === build.id)) continue;
      if (!best || evaluated.score > best.evaluated.score) best = { modified, evaluated, action: { type: index < 0 ? "add" : "replace", replaceSlug: index < 0 ? null : roster[index].slug } };
    }
    if (best) addResult(build, best.action, best.modified, best.evaluated);
  }
  rows.sort((a, b) => b.score - a.score || a.build.id.localeCompare(b.build.id));
  const positive = rows.filter(row => row.score > 0.001), excluded = new Set();
  const best = diversify(positive, limit, excluded);
  const defensive = diversify(positive.filter(row => row.defensiveGain > 0), limit, excluded, "defensive");
  // Creative = distinct role/mechanism plus positive tested improvement, never a
  // rarity bonus. Low usage has no direct term in either score or this selection.
  const bestRoles = new Set(best.map(row => row.build.role));
  const creative = diversify(positive.filter(row => !bestRoles.has(row.build.role) || row.synergies.some(link => link.score > 0)), limit, excluded, "creative");
  const result = { best, creative, defensive, ranked: rows, baseline, candidateCount: sourced.builds.length,
    candidatePokemonCount: new Set(sourced.builds.map(b => b.slug)).size, threatCount: threats.length, threats, counts: sourced.counts,
    limitations, scope, regulation: data.metaRegulation || data.meta?.regulation || null, rosterSize: roster.length, performance: { candidates: sourced.builds.length, screened: screened.length, deepBuilds: shortlist.length,
      pairEvaluations: ctx.pairCount - initialPairCount, milliseconds: performance.now() - started },
    methodology: "Full-HP Lv50 doubles response index; conservative damage rolls, accuracy, survival/action order, distinct answers, captured cores and explicit partner interactions. Not a win probability or switch-safety guarantee. Automatic unopposed field setters define the damage scenario; opposing lead order, setup success, switching and complete turn sequences are not simulated." };
  if (!suppliedCandidates && !suppliedThreats) { if (ctx.results.size >= 12) ctx.results.delete(ctx.results.keys().next().value); ctx.results.set(cacheKey, result); }
  return result;
}

export function recommendationMember(row) {
  const b = row.build;
  return { slug: b.slug, ability: b.ability, item: b.item, moves: [...b.moves], nature: b.nature,
    spread: b.spread ? { ...b.spread } : null, picked: row.action.selectedSlugs.includes(b.slug) };
}
