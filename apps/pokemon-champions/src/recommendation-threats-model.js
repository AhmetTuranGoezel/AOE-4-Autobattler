// Presentation-only projections of the evaluator's cached evidence. Never call
// a damage, team or recommendation evaluator from this module.
import { displayName } from "./data.js";

export const RESPONSE_GAP = 0.65;
export const MATCHUP_CHANGE_THRESHOLD = 0.01;
const finite = value => typeof value === "number" && Number.isFinite(value);
const label = build => build?.mon ? displayName(build.mon) : build?.slug || "Unknown opponent";
const rowFor = (rows, build, index) => {
  const indexed = rows?.[index];
  if (indexed?.threat === build || build?.id && indexed?.threat?.id === build.id) return indexed;
  return rows?.find(row => build?.id && row.threat?.id === build.id);
};
const hasResponse = answer => !!answer?.move && finite(answer.value) && answer.value > 0;

export function fieldAssumptions(field) {
  if (!field) return ["Field details unavailable for this evaluation."];
  const notes = ["Lv50 · full HP · doubles", `Weather: ${field.weather || "none"}`, `Terrain: ${field.terrain || "none"}`];
  if (field.screen && field.screen !== "none") notes.push(`Screen: ${field.screen}`);
  if (field.tailwind || field.defenderTailwind) notes.push(`Tailwind: ${field.tailwind ? "team" : "opponents"}${field.tailwind && field.defenderTailwind ? " and opponents" : ""}`);
  // The current evaluator carries Trick Room as conditional synergy, not an
  // established action-order scenario. Do not imply it reversed these ranges.
  notes.push("Trick Room / setup success not simulated in these matchup rows");
  notes.push("Automatic setters are unopposed field assumptions; switching and turn sequences are not simulated");
  return notes;
}

function uncertainties(build, answers) {
  const notes = [];
  if (!build?.source) notes.push("Build provenance unavailable");
  else if (build.source.quality === "estimated") notes.push("Estimated legal build, not a captured set");
  else if (build.source.quality === "partial") notes.push("Incomplete captured build");
  if (!build?.nature) notes.push("Nature undisclosed; neutral calculation baseline");
  if (!build?.spread) notes.push("Stat Points undisclosed; zero-point calculation baseline");
  if (!build?.ability) notes.push("Ability undisclosed; no ability effect assumed");
  if (build?.source?.observed?.item === false && build.source.quality !== "estimated") notes.push("Held item undisclosed; none assumed");
  for (const answer of answers) {
    for (const move of [answer.move, answer.incoming]) {
      for (const note of move?.notes || []) if (/approx|recoil|not repeatable|charge turn|delayed|current-HP|recharge|3\.1/.test(note)) notes.push(note);
    }
  }
  return [...new Set(notes)];
}

function problemFor(answers, response) {
  if (!finite(response)) return "Detailed matchup evidence is unavailable for this evaluated entry.";
  const usable = answers.filter(hasResponse);
  const best = usable[0];
  if (!best) return "No usable damaging response in the cached selected-move model; status counterplay is not fully simulated.";
  const notes = [];
  if (best.incoming && finite(best.incoming.maxPct)) notes.push(`Incoming ${best.incoming.mv?.name || "attack"}: ${Math.floor(best.incoming.minPct)}–${Math.ceil(best.incoming.maxPct)}% into ${label(best.build)}`);
  if (best.survives === false) notes.push("that answer can be knocked out by the modeled hit");
  if (best.speedTie) notes.push("action order can tie");
  else if (best.speedAdvantage === false) notes.push("the best answer is not first against every modeled reply");
  if (best.move && finite(best.move.minPct)) notes.push(`reply ${best.move.mv?.name || "attack"}: ${Math.floor(best.move.minPct)}–${Math.ceil(best.move.maxPct)}%`);
  if (usable.length === 1) notes.push("only one selected member provides a nonzero damaging response");
  return notes.join("; ") || "Difficulty follows the cached team response index, including damage, accuracy and action opportunity.";
}

export function threatInspection(result) {
  const threats = Array.isArray(result?.threats) ? result.threats : [];
  const totalWeight = threats.reduce((sum, build) => sum + (build.weight || 1), 0) || 1;
  const entries = threats.map((build, index) => {
    const row = rowFor(result?.baseline?.rows, build, index);
    const response = finite(row?.value) ? row.value : null;
    const answers = Array.isArray(row?.answers) ? row.answers : [];
    const uncertain = uncertainties(build, answers);
    return { key: `${build.id || "threat"}#${index}`, index, build, name: label(build), response,
      difficulty: response === null ? null : 1 - response, weight: build.weight || 1,
      weightShare: (build.weight || 1) / totalWeight, answers,
      problem: problemFor(answers, response), approximate: uncertain.length > 0, uncertainties: uncertain };
  });
  const dangerous = entries.filter(row => row.response !== null && (row.response < RESPONSE_GAP || !row.answers.some(hasResponse)))
    .sort((a, b) => a.response - b.response || a.index - b.index);
  return { entries, dangerous, missingCount: entries.filter(row => row.response === null).length,
    scope: result?.scope || "full", field: result?.baseline?.field,
    assumptions: fieldAssumptions(result?.baseline?.field), regulation: result?.regulation || null };
}

export function matchupChanges(recommendation, result) {
  const inspection = threatInspection(result);
  const groups = { improved: [], worse: [], unchanged: [], unavailable: [], threshold: MATCHUP_CHANGE_THRESHOLD };
  for (const entry of inspection.entries) {
    const change = recommendation?.changes?.find(row => row.threat === entry.build || entry.build.id && row.threat?.id === entry.build.id);
    const known = change && [change.before, change.after, change.gain].every(finite);
    const beforeAnswers = entry.answers;
    const afterAnswers = [...new Map([change?.answer, change?.candidateAnswer].filter(Boolean).map(answer => [answer.build?.id || answer.build?.slug, answer])).values()];
    const row = { ...change, key: entry.key, build: entry.build, beforeAnswers, afterAnswers,
      problem: entry.problem, resolved: !!known && change.before < RESPONSE_GAP && change.after >= RESPONSE_GAP && change.gain >= MATCHUP_CHANGE_THRESHOLD,
      fieldBefore: result?.baseline?.field, fieldAfter: recommendation?.afterField };
    if (!known) groups.unavailable.push(row);
    else if (change.gain >= MATCHUP_CHANGE_THRESHOLD) groups.improved.push(row);
    else if (change.gain <= -MATCHUP_CHANGE_THRESHOLD) groups.worse.push(row);
    else groups.unchanged.push(row);
  }
  groups.improved.sort((a, b) => b.gain - a.gain);
  groups.worse.sort((a, b) => a.gain - b.gain);
  return groups;
}
