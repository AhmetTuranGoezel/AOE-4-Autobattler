import { displayName } from "./data.js";
import { itemLabel } from "./item-model.js";
import { escapeHtml as esc, SET_STATS } from "./set-model.js";
import { renderEvaluatedOpponents, renderRecommendationMatchups } from "./recommendation-threats-view.js";

const signed = n => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
const qualityLabel = { "observed-complete": "Observed complete set", partial: "Partially observed", estimated: "Estimated legal build", current: "Current bench build" };
const statLabel = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };

function recommendationCard(row, data, result) {
  const b = row.build, mon = b.mon, action = row.action;
  const replaced = data.pokemon.find(mon => mon.slug === action.replaceSlug);
  const actionLabel = action.type === "selection" ? "Use these battle picks" : action.type === "replace" ? `Replace ${replaced ? displayName(replaced) : action.replaceSlug}` : "Add this build";
  const source = b.source, moves = b.moves.map(id => data.moves[id]?.name).filter(Boolean);
  return `<li class="fit-item fit-build" data-recommendation-build="${esc(b.id)}">
    <div class="fit-rep">
      <button class="fit-rep-main" data-open="${esc(b.slug)}" title="Inspect ${esc(displayName(mon))}"><img src="${esc(mon.sprite || mon.artwork || "")}" alt=""><span><strong>${esc(displayName(mon))}</strong><small>${esc(b.role)}</small></span></button>
      <span class="fit-score positive" title="Change in the modeled team response index, not a win probability">${signed(row.score)}</span>
    </div>
    <span class="fit-quality fit-quality-${esc(source.quality)}">${qualityLabel[source.quality] || esc(source.label)}</span>
    <p class="fit-build-identity">${esc(data.abilities[b.ability]?.name || "Ability undisclosed")} · ${esc(itemLabel(b.item))}<br>${esc(b.nature || "Nature undisclosed — neutral baseline")}${b.nature && source.quality === "estimated" ? " (estimated)" : ""}</p>
    <div class="fit-build-moves">${moves.map(move => `<span>${esc(move)}</span>`).join("")}</div>
    ${b.spread ? `<div class="fit-build-points" aria-label="Suggested Stat Points">${SET_STATS.map(key => `<span><small>${statLabel[key]}</small><b>${b.spread[key]}</b></span>`).join("")}</div>` : '<p class="fit-note">Stat Points undisclosed · zero-point calculation baseline</p>'}
    ${b.spread && source.quality === "estimated" ? '<small class="fit-note">Estimated points, not captured spread evidence.</small>' : ""}
    <ul class="fit-reasons">${row.reasons.slice(0, 3).map(reason => `<li>${esc(reason)}</li>`).join("")}</ul>
    ${row.warnings.length ? `<ul class="fit-warnings">${row.warnings.slice(0, 2).map(warning => `<li>${esc(warning)}</li>`).join("")}</ul>` : ""}
    ${action.type === "replace" ? `<p class="fit-replacement">Roster stays at six · replaces ${esc(replaced ? displayName(replaced) : action.replaceSlug)}</p>` : ""}
    ${action.selectedSlugs.length && row.selectedSize <= 4 && row.teamSize > row.selectedSize ? `<p class="fit-note">Battle selection: ${action.selectedSlugs.map(slug => esc(displayName(data.pokemon.find(mon => mon.slug === slug)))).join(", ")}</p>` : ""}
    <div class="fit-build-actions"><button class="btn-sm" data-apply-recommendation="${esc(b.id)}">${esc(actionLabel)}</button><details class="fit-breakdown"><summary>Evidence &amp; trade-offs</summary>
      <dl>${Object.entries(row.components).map(([key, value]) => `<div><dt>${esc(({ matchups: "Tested responses", opposingCores: "Opposing cores", viability: "Build viability", synergy: "Partner interactions" })[key])}</dt><dd>${signed(value)}</dd></div>`).join("")}</dl>
      <p>${esc(source.label)}${source.date ? ` · ${esc(source.date)}` : ""}${source.regulation ? ` · ${esc(source.regulation)}` : ""}</p>
      ${source.url && /^https?:\/\//.test(source.url) ? `<a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">Build source ↗</a>` : ""}
      ${source.estimatedFields?.length ? `<p>Not observed: ${source.estimatedFields.map(esc).join(", ")}</p>` : ""}
      ${source.derivedFields?.length ? `<p>Mechanics-derived: ${source.derivedFields.map(esc).join(", ")}. Source form/ability retained in the captured snapshot.</p>` : ""}
      <ul class="fit-warnings">${row.warnings.map(warning => `<li>${esc(warning)}</li>`).join("")}</ul>
      <p>Compared with ${row.beforeScore.toFixed(1)} → ${row.afterScore.toFixed(1)} response index. These are isolated full-health scenarios, not guaranteed battle outcomes.</p>
    </details>${renderRecommendationMatchups(row, result, data)}</div>
  </li>`;
}

export function renderBuildRecommendations(result, data, ui = {}) {
  if (!result) return `<section class="team-card team-recommendations" aria-busy="true"><h3>Competitive team recommendations</h3><p class="fit-note" role="status">Evaluating legal builds and modeled matchups…</p></section>`;
  if (result.error) return `<section class="team-card team-recommendations"><h3>Competitive team recommendations</h3><p role="alert">Analysis unavailable: ${esc(result.error)}</p><button class="btn-sm" data-retry-recommendations>Retry analysis</button></section>`;
  const columns = [["best", "Best Fit", "Largest tested improvement"], ["creative", "Creative Fit", "Distinct positive roles and partner interactions"], ["defensive", "Defensive Safety", "Survival plus usable counter-pressure"]];
  return `<section class="team-card team-recommendations" aria-label="Competitive team recommendations">
    <div class="fit-head"><div><h3>Competitive team recommendations</h3><p>${result.scope === "battle" ? "Valid Battle Four selections" : "Full-roster fit"} · ${result.rosterSize >= 6 ? "Specific replacements, not a seventh member" : "Build-level additions"}</p></div><span class="fit-pool">${result.candidatePokemonCount} Pokémon · ${result.candidateCount} builds · <button type="button" data-toggle-evaluated-threats aria-expanded="${!!ui.open}" aria-controls="fit-evaluated-opponents">${result.threats?.length || 0} threats</button></span></div>
    <section id="fit-evaluated-opponents" aria-labelledby="fit-evaluated-opponents-title" data-threat-count="${result.threats?.length || 0}" data-analysis-scope="${esc(result.scope || "full")}" data-evaluated-team="${esc((result.baseline?.team || []).map(build => build.slug).join(","))}"${ui.open ? "" : " hidden"}>${ui.open ? renderEvaluatedOpponents(result, data, ui) : ""}</section>
    <div class="fit-grid fit-build-grid">${columns.map(([key, title, subtitle]) => `<div class="fit-column"><h4>${title}<small>${subtitle}</small></h4>${result[key].length ? `<ol class="fit-list">${result[key].map(row => recommendationCard(row, data, result)).join("")}</ol>` : `<p class="fit-note">${key === "best" ? "No valid positive improvement found in this bounded pool. Review the current builds or try another analysis scope." : "No distinct positive alternative in this pool; suggestions are not repeated across categories."}</p>`}</div>`).join("")}</div>
    <details class="fit-method"><summary>Model, threat pool &amp; limitations</summary><p>${esc(result.methodology)}</p><p>Deep-tested ${result.performance.deepBuilds} builds from ${result.performance.screened} eligible candidates. Scores compare the same threat pool before and after a valid change.</p><p>Threats: ${result.threats.map(b => esc(displayName(b.mon))).join(", ")}</p><ul>${result.limitations.map(note => `<li>${esc(note)}</li>`).join("")}</ul>${data.tournamentTeamsError ? `<button class="btn-sm" data-retry-recommendations>Retry local team snapshot</button>` : ""}</details>
  </section>`;
}
