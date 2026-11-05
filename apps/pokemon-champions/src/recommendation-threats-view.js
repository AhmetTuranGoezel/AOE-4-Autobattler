// Inspection only: all numerical evidence comes from the cached recommendation
// result. Opening a row never evaluates a build or changes recommendation scores.
import { displayName } from "./data.js";
import { itemLabel } from "./item-model.js";
import { escapeHtml as esc, SET_STATS } from "./set-model.js";
import { threatInspection, matchupChanges, fieldAssumptions } from "./recommendation-threats-model.js";

const INITIAL_THREATS = 6;
const INITIAL_CHANGES = 4;
const statLabels = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const qualityLabels = { "observed-complete": "Observed complete set", partial: "Partially observed set", estimated: "Estimated legal build", current: "Current Team Builder build" };
const finite = value => typeof value === "number" && Number.isFinite(value);
const unique = values => [...new Set(values.filter(Boolean))];
const signed = value => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
const buildMon = (build, data) => build?.mon || data?.pokemon?.find(mon => mon.slug === build?.slug);
const buildName = (build, data) => {
  const mon = buildMon(build, data);
  return mon ? displayName(mon) : build?.slug || "Unknown opponent";
};
const indexText = value => finite(value) ? (value * 100).toFixed(1) : "Unavailable";
const indexValue = (value, gain = false) => finite(value)
  ? `<span class="fit-threat-index" title="Cached value: ${esc(value)}; displayed on a 0–100 response index scale">${gain ? signed(value * 100) : indexText(value)}</span>`
  : '<span class="fit-threat-unavailable">Unavailable</span>';

function sourceUrls(source = {}) {
  return unique([source.url, ...(Array.isArray(source.urls) ? source.urls : [])]
    .map(value => typeof value === "string" ? value : value?.url)
    .filter(url => /^https?:\/\//i.test(url)));
}

// Shared by opponent inspection and recommendation deltas, so the exact modeled
// form, selected move slots and provenance remain inspectable in both places.
function modeledBuild(build, data, regulation) {
  if (!build) return '<p class="fit-threat-note">Modeled build details unavailable.</p>';
  const mon = buildMon(build, data), source = build.source || {};
  const quality = source.quality || build.sourceQuality;
  const estimated = quality === "estimated";
  const moves = build.moves || build.moveIds || [];
  const observed = source.observed || {};
  const ability = build.ability ? data.abilities?.[build.ability]?.name || build.ability : "Undisclosed — no ability effect assumed";
  const selectedItem = build.sourceItem ?? build.item;
  const item = observed.item === false && !estimated ? "Undisclosed — no item assumed" : selectedItem == null ? "Undisclosed — no item assumed" : selectedItem === "none" ? "No held item" : itemLabel(selectedItem);
  const nature = build.nature || "Undisclosed — neutral calculation baseline";
  const pointsLabel = !build.spread ? "Stat Points undisclosed — zero-point calculation baseline" : estimated ? "Estimated Stat Points" : "Modeled Stat Points";
  const urls = sourceUrls(source);
  return `<div class="fit-threat-build">
    <p class="fit-threat-quality">${esc(qualityLabels[quality] || source.label || "Source quality undisclosed")}${estimated ? " · not an observed tournament set" : ""}</p>
    <dl class="fit-threat-facts">
      <div><dt>Modeled form</dt><dd>${esc(buildName(build, data))}${mon?.slug || build.slug ? ` <small>(${esc(mon?.slug || build.slug)})</small>` : ""}</dd></div>
      <div><dt>Ability${estimated ? " · estimated" : ""}</dt><dd>${esc(ability)}</dd></div>
      <div><dt>Held item${estimated ? " · estimated" : ""}</dt><dd>${esc(item)}</dd></div>
      <div><dt>Nature${estimated ? " · estimated" : ""}</dt><dd>${esc(nature)}</dd></div>
    </dl>
    <p class="fit-threat-label">Selected moves${estimated ? " · estimated combination" : ""}</p>
    <ul class="fit-threat-moves">${Array.from({ length: Math.max(4, moves.length) }, (_, i) => `<li>${moves[i] != null ? esc(data.moves?.[moves[i]]?.name || `Unknown move ${moves[i]}`) : '<span class="fit-threat-unavailable">Unfilled / undisclosed slot</span>'}</li>`).join("")}</ul>
    <p class="fit-threat-label">${esc(pointsLabel)}</p>
    <dl class="fit-threat-points">${SET_STATS.map(key => `<div><dt>${statLabels[key]}</dt><dd>${esc(build.spread?.[key] ?? 0)}</dd></div>`).join("")}</dl>
    <details class="fit-threat-provenance"><summary>Source &amp; calculation assumptions</summary>
      <dl class="fit-threat-facts">
        <div><dt>Source</dt><dd>${esc(source.label || "Not supplied")}</dd></div>
        <div><dt>Source date</dt><dd>${esc(source.date || "Not supplied")}</dd></div>
        <div><dt>Fetched</dt><dd>${esc(source.fetchedAt || "Not supplied")}</dd></div>
        <div><dt>Source regulation</dt><dd>${esc(source.regulation || "Not attributed to a regulation")}</dd></div>
        <div><dt>Evaluation regulation</dt><dd>${esc(regulation || "Not supplied")}</dd></div>
      </dl>
      ${urls.length ? `<ul class="fit-threat-sources">${urls.map((url, i) => `<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${estimated ? "Verified movepool source" : "Build source"}${urls.length > 1 ? ` ${i + 1}` : ""} ↗<small>${esc(url)}</small></a></li>`).join("")}</ul>` : '<p class="fit-threat-note">Source URL not supplied.</p>'}
      ${source.estimatedFields?.length ? `<p class="fit-threat-note"><strong>${estimated ? "Estimated, not observed" : "Missing / undisclosed"}:</strong> ${source.estimatedFields.map(esc).join("; ")}.</p>` : ""}
      ${source.derivedFields?.length ? `<p class="fit-threat-note"><strong>Mechanics-derived:</strong> ${source.derivedFields.map(esc).join("; ")}. The captured source form and ability are not overwritten.</p>` : ""}
      ${source.capturedForm ? `<p class="fit-threat-note">Captured form: ${esc(source.capturedForm)} · captured ability: ${esc(source.capturedAbility || "undisclosed")}.</p>` : ""}
      ${source.note ? `<p class="fit-threat-note">${esc(source.note)}</p>` : ""}
    </details>
  </div>`;
}

function damageRange(move) {
  if (!move) return "No modeled incoming attack";
  if (!finite(move.minPct) || !finite(move.maxPct)) return "Damage range unavailable";
  return `${move.minPct.toFixed(1)}–${move.maxPct.toFixed(1)}% HP`;
}

function actionOrder(answer) {
  if (!answer?.move) return "Unavailable — no usable selected attack";
  if (!answer.incoming) return "No modeled incoming attack for comparison";
  if (answer.speedAdvantage === true) return "Moves first against modeled incoming attacks";
  if (answer.speedTie === true) return "Speed tie — not an action-order advantage";
  const outgoingPriority = answer.move.prio, incomingPriority = answer.incoming.prio;
  if (finite(outgoingPriority) && finite(incomingPriority) && outgoingPriority !== incomingPriority) {
    return outgoingPriority > incomingPriority ? "Moves first against this incoming attack (priority)" : "Moves second against this incoming attack (priority)";
  }
  if (finite(answer.outgoingSpeed) && finite(answer.incomingSpeed)) {
    return answer.outgoingSpeed === answer.incomingSpeed ? "Speed tie — not an action-order advantage"
      : answer.outgoingSpeed > answer.incomingSpeed ? "Moves first against this incoming attack" : "Moves second against this incoming attack";
  }
  return "Action order unavailable";
}

function answerEvidence(answer, data, label) {
  if (!answer) return `<div class="fit-threat-answer"><h6>${esc(label)}</h6><p class="fit-threat-note">Cached answer details unavailable. No outcome can be inferred.</p></div>`;
  const outgoing = answer.move, incoming = answer.incoming;
  const qualifiers = unique([...(outgoing?.notes || []).map(note => `Outgoing: ${note}`), ...(incoming?.notes || []).map(note => `Incoming: ${note}`),
    outgoing?.risky && "Outgoing attack is marked risky in the model", outgoing?.repeatable === false && "Outgoing attack is not repeatable"]);
  return `<div class="fit-threat-answer">
    <h6>${esc(label)} <span>${esc(buildName(answer.build, data))}</span></h6>
    <dl class="fit-threat-facts">
      <div><dt>Answer response index</dt><dd>${indexValue(answer.value)}</dd></div>
      <div><dt>Outgoing</dt><dd>${outgoing ? `${esc(outgoing.mv?.name || data.moves?.[outgoing.id]?.name || "Selected attack")} · <strong>${esc(damageRange(outgoing))}</strong>${finite(outgoing.acc) ? ` · ${esc(outgoing.acc)}% accuracy` : ""}` : '<span class="fit-threat-unavailable">No usable selected attack</span>'}</dd></div>
      <div><dt>Incoming</dt><dd>${incoming ? `${esc(incoming.mv?.name || data.moves?.[incoming.id]?.name || "Selected attack")} · <strong>${esc(damageRange(incoming))}</strong>${finite(incoming.acc) ? ` · ${esc(incoming.acc)}% accuracy` : ""}` : '<span class="fit-threat-unavailable">No modeled incoming attack; not a blanket immunity claim</span>'}</dd></div>
      <div><dt>Modeled Speed</dt><dd>${finite(answer.outgoingSpeed) && finite(answer.incomingSpeed) ? `${esc(answer.outgoingSpeed)} vs ${esc(answer.incomingSpeed)} (opponent)` : "Unavailable"}</dd></div>
      <div><dt>Action order</dt><dd>${esc(actionOrder(answer))}</dd></div>
      <div><dt>Conservative pressure index</dt><dd>${indexValue(answer.pressure)}</dd></div>
      <div><dt>Full-HP modeled survival</dt><dd>${!incoming ? "Not tested — no modeled incoming attack" : answer.survives === true ? "Survives this modeled incoming action" : answer.survives === false ? "Does not survive this modeled incoming action" : "Unavailable"}${incoming && finite(answer.safety) ? ` · remaining-HP safety index ${indexValue(answer.safety)}` : ""}</dd></div>
    </dl>
    ${incoming?.guard ? `<p class="fit-threat-note">Incoming calculation guard: ${esc(incoming.guard)}${finite(incoming.nBest) ? ` · best-case modeled action count ${esc(incoming.nBest)}` : ""}.</p>` : ""}
    ${outgoing?.guard ? `<p class="fit-threat-note">Outgoing calculation guard: ${esc(outgoing.guard)}${finite(outgoing.nMin) ? ` · conservative modeled action count ${esc(outgoing.nMin)}` : ""}.</p>` : ""}
    ${qualifiers.length ? `<ul class="fit-threat-qualifiers">${qualifiers.map(note => `<li>${esc(note)}</li>`).join("")}</ul>` : ""}
  </div>`;
}

function answerList(answers, data, label) {
  if (!answers?.length) return answerEvidence(null, data, label);
  return `<details class="fit-threat-answers"><summary>${esc(label)} (${answers.length})</summary>${answers.map((answer, i) => answerEvidence(answer, data, i === 0 ? "Highest cached response" : `Response ${i + 1}`)).join("")}</details>`;
}

function threatRow(entry, inspection, data) {
  const build = entry.build, mon = buildMon(build, data), source = build?.source || {};
  const best = entry.answers?.[0];
  const sprite = mon?.sprite || mon?.artwork;
  const evidence = qualityLabels[source.quality || build?.sourceQuality] || source.label || "Evidence unavailable";
  return `<details class="fit-threat-row" data-threat-key="${esc(entry.key)}" data-response="${finite(entry.response) ? esc(entry.response) : ""}" data-weight="${finite(entry.weight) ? esc(entry.weight) : ""}">
    <summary><span class="fit-threat-identity">${sprite ? `<img src="${esc(sprite)}" alt="" loading="lazy">` : ""}<span><strong>${esc(entry.name || buildName(build, data))}</strong><small>Opponent ${esc(entry.index + 1)} · ${esc(evidence)}${entry.approximate ? " · approximate / qualified" : ""}</small></span></span><span class="fit-threat-metric"><small>Response index</small>${indexValue(entry.response)}</span></summary>
    <div class="fit-threat-detail">
      <p class="fit-threat-problem">${esc(entry.problem || "No cached challenge explanation available.")}</p>
      <p class="fit-threat-note">Difficulty index: ${indexValue(entry.difficulty)} · Relative scenario weight: <strong>${finite(entry.weight) ? esc(entry.weight) : "unavailable"}</strong>${finite(entry.weightShare) ? ` (${(entry.weightShare * 100).toFixed(1)}% of modeled scenario weighting)` : ""}. Weighting is not tournament usage or win probability.</p>
      ${finite(build?.pokemonTeamCount) || finite(build?.observedTeamCount) ? `<p class="fit-threat-note">Captured representation: ${[finite(build?.pokemonTeamCount) && `this form appears across ${build.pokemonTeamCount} captured teams`, finite(build?.observedTeamCount) && `this exact build appears across ${build.observedTeamCount} captured teams`].filter(Boolean).map(esc).join("; ")}. Snapshot counts, not usage percentages.</p>` : ""}
      ${best ? `<p class="fit-threat-note">Highest cached answer: <strong>${esc(buildName(best.build, data))}</strong>${best.move ? ` · ${esc(best.move.mv?.name || data.moves?.[best.move.id]?.name || "Selected attack")}` : " · no usable selected attack"}.</p>` : '<p class="fit-threat-note">No cached answer details available.</p>'}
      ${entry.uncertainties?.length ? `<ul class="fit-threat-qualifiers">${entry.uncertainties.map(note => `<li>${esc(note)}</li>`).join("")}</ul>` : ""}
      ${modeledBuild(build, data, inspection.regulation)}
      ${answerList(entry.answers, data, "Current-team cached answers")}
    </div>
  </details>`;
}

export function renderEvaluatedOpponents(result, data, ui = { view: "all", showAll: false }) {
  const inspection = threatInspection(result), dangerousView = ui.view === "dangerous";
  const entries = dangerousView ? inspection.dangerous : inspection.entries;
  const shown = ui.showAll ? entries : entries.slice(0, INITIAL_THREATS);
  return `<section class="fit-threat-panel" aria-label="Opponents evaluated">
    <div class="fit-threat-head"><div><h3 id="fit-evaluated-opponents-title">Opponents evaluated</h3><p class="fit-threat-note">${inspection.entries.length} modeled opponent builds · ${inspection.scope === "battle" ? "Battle Four" : "Full-roster"} scope${inspection.regulation ? ` · ${esc(inspection.regulation)}` : ""}</p></div><button type="button" class="btn-sm fit-threat-close" data-close-evaluated-threats>Close opponents</button><div class="fit-threat-switch" role="group" aria-label="Opponent view"><button type="button" data-threat-view="all" aria-pressed="${!dangerousView}">All evaluated opponents (${inspection.entries.length})</button><button type="button" data-threat-view="dangerous" aria-pressed="${dangerousView}">Threats to your team (${inspection.dangerous.length})</button></div></div>
    <p class="fit-threat-note">Lower response = harder modeled matchup. Indices are not win chances.</p>
    ${inspection.missingCount ? `<p class="fit-threat-notice" role="status">${inspection.missingCount} opponent evaluation${inspection.missingCount === 1 ? " is" : "s are"} missing usable cached detail. Unavailable does not mean safe.</p>` : ""}
    <details class="fit-threat-context"><summary>Field, sorting &amp; assumptions</summary><p class="fit-threat-note">Response and difficulty use a 0–100 scale, not the total team-fit score. “Threats to your team” shows responses below 65 or no usable answer, weakest response first. This is an inspection filter, not a scorer threshold. Missing evaluations stay unavailable; these are modeled challenges, not predicted wins or losses.</p><ul>${(inspection.assumptions?.length ? inspection.assumptions : fieldAssumptions(inspection.field)).map(note => `<li>${esc(note)}</li>`).join("")}</ul></details>
    <div class="fit-threat-list">${shown.length ? shown.map(entry => threatRow(entry, inspection, data)).join("") : `<p class="fit-threat-note">${dangerousView && inspection.entries.length ? "No evaluated opponents meet the modeled response-gap threshold. This is not a guarantee of battle safety." : "No evaluated opponents in the cached pool."}</p>`}</div>
    ${entries.length > INITIAL_THREATS ? `<button type="button" class="btn-sm fit-threat-show-all" data-threat-show-all aria-expanded="${!!ui.showAll}">${ui.showAll ? `Show first ${INITIAL_THREATS}` : `Show all ${entries.length} ${dangerousView ? "modeled challenges" : "opponent builds"}`}</button>` : ""}
    <p class="fit-threat-note fit-threat-count" aria-live="polite">Showing ${shown.length} of ${entries.length}${dangerousView ? " modeled challenges" : " evaluated opponents"}.</p>
  </section>`;
}

function changeIndex(label, value, gain = false) {
  return `<div><dt>${esc(label)}</dt><dd>${indexValue(value, gain)}</dd></div>`;
}

function matchupChange(change, row, result, data) {
  const build = change.build || change.threat;
  const before = change.beforeAnswers?.[0] || null;
  const after = change.answer || change.afterAnswers?.[0] || null;
  const fieldNotes = (label, field) => `<details class="fit-matchup-field"><summary>${label}</summary><ul>${fieldAssumptions(field).map(note => `<li>${esc(note)}</li>`).join("")}</ul></details>`;
  return `<details class="fit-matchup-row" data-matchup-key="${esc(change.key)}" data-matchup-threat="${esc(change.key)}" data-before="${finite(change.before) ? esc(change.before) : ""}" data-after="${finite(change.after) ? esc(change.after) : ""}" data-gain="${finite(change.gain) ? esc(change.gain) : ""}">
    <summary><span><strong>${esc(buildName(build, data))}</strong><small>${finite(change.before) && finite(change.after) ? `${indexText(change.before)} → ${indexText(change.after)} response index` : "Comparison unavailable"}</small></span>${indexValue(change.gain, true)}</summary>
    <div class="fit-matchup-row-body">
      <dl class="fit-matchup-indices">${changeIndex("Before response", change.before)}${changeIndex("After response", change.after)}${changeIndex("Change · index points", change.gain, true)}</dl>
      ${change.problem ? `<p class="fit-threat-problem">Prior challenge: ${esc(change.problem)}</p>` : ""}
      ${change.resolved === true ? '<p class="fit-matchup-resolved">Prior response gap cleared in model: below 65 → at least 65 response index. This is a threshold crossing, not a battle win.</p>' : ""}
      <div class="fit-matchup-answers">${answerEvidence(before, data, "Best baseline response before")}${answerEvidence(after, data, "Best cached team response after")}</div>
      ${answerEvidence(change.candidateAnswer, data, `Proposed build’s own response (${buildName(row.build, data)})`)}
      ${change.afterAnswers?.length > 1 ? answerList(change.afterAnswers, data, "Best / proposed responses after (not the complete modified team)") : ""}
      <div class="fit-matchup-fields">${fieldNotes("Field before", change.fieldBefore)}${fieldNotes("Field after", change.fieldAfter)}</div>
      <details class="fit-matchup-opponent"><summary>Exact modeled opponent build</summary>${modeledBuild(build, data, result?.regulation)}</details>
    </div>
  </details>`;
}

function changeGroup(key, label, changes, row, result, data) {
  return `<details class="fit-matchup-group fit-matchup-${key}" data-matchup-group="${key}"><summary>${label} <span>${changes.length}</span></summary>${changes.length ? `<div class="fit-matchup-list">${changes.slice(0, INITIAL_CHANGES).map(change => matchupChange(change, row, result, data)).join("")}${changes.length > INITIAL_CHANGES ? `<details class="fit-matchup-more"><summary>Show all ${changes.length} ${label.toLowerCase()} matchups</summary>${changes.slice(INITIAL_CHANGES).map(change => matchupChange(change, row, result, data)).join("")}</details>` : ""}</div>` : '<p class="fit-threat-note">None in this comparison.</p>'}</details>`;
}

export function renderRecommendationMatchups(row, result, data) {
  const changes = matchupChanges(row, result);
  return `<details class="fit-matchup-panel fit-matchup-changes"><summary>Evaluated matchup changes <small>${changes.improved.length} improved · ${changes.worse.length} worse · ${changes.unchanged.length} effectively unchanged${changes.unavailable.length ? ` · ${changes.unavailable.length} unavailable` : ""}</small></summary>
    <p class="fit-threat-note">Before/after response indices compare the same modeled opponent builds; these are not win chances or the total recommendation score. Improvements and regressions need at least ${esc(changes.threshold * 100)} index point${changes.threshold * 100 === 1 ? "" : "s"}; smaller changes are effectively unchanged. Inspect each row’s field before and after: a changed weather or terrain scenario can affect existing teammates too. After evidence contains the best / proposed cached responses, not every modified-team answer.</p>
    ${changeGroup("improved", "Improved", changes.improved, row, result, data)}
    ${changeGroup("worse", "Worse", changes.worse, row, result, data)}
    ${changeGroup("unchanged", "Effectively unchanged", changes.unchanged, row, result, data)}
    ${changes.unavailable.length ? changeGroup("unavailable", "Unavailable", changes.unavailable, row, result, data) : ""}
  </details>`;
}
