import { displayName } from "./data.js";
import { itemLabel, normalizeItem } from "./item-model.js";
import { retainRenderFocus } from "./render-focus.js";
import { escapeHtml as esc } from "./set-model.js";
import {
  DEFAULT_SPEED_PRESET, SPEED_PRESETS, compareRosterSpeed, rankTeamSpeeds,
  speedBenchmarks, speedDistribution, speedPreset, unmodifiedSpeed,
} from "./speed-model.js";

export const speedComparisonState = (mode = "base") => ({
  mode, preset: DEFAULT_SPEED_PRESET, member: null, bucket: null, showTies: false,
});
const displaySpeed = (n) => n ?? "—";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const name = (mon) => esc(displayName(mon));
const sprite = (mon) => {
  const url = mon.sprite || mon.artwork;
  return `<span class="speed-sprite" aria-hidden="true">${url ? `<img loading="lazy" decoding="async" src="${esc(url)}" alt="" onerror="this.hidden=true">` : ""}</span>`;
};
const overviewAssumptions = (spread, nature) => `${spread?.spe || 0} Speed SP · ${nature ? cap(nature) : "Neutral"}`;
const highToLow = (a, b) => b.speed - a.speed;
const displayedMode = (mode) => mode === "build" ? "build" : "base";
const titleByMode = (mode) => mode === "base" ? "Base Speed" : "Lv50 Speed";
const rosterLabel = (data) => esc(data.meta?.regulation || "Champions");

function renderLadderRow(row, current, mode, isSubject = false) {
  const { mon, speed } = row, delta = speed - current;
  const other = mode === "base" ? displaySpeed(unmodifiedSpeed(mon, { spe: 32 }, "timid"))
    : delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : "—";
  const contents = `<b class="speed-ladder-value">${speed}</b><span class="speed-ladder-name">${sprite(mon)}<span>${name(mon)}</span></span><span class="speed-ladder-extra">${other}</span>`;
  return isSubject
    ? `<div class="speed-ladder-row is-subject" data-speed-subject="${esc(mon.slug)}" tabindex="-1" aria-label="${name(mon)}, selected, ${speed} ${titleByMode(mode)}">${contents}</div>`
    : `<button type="button" class="speed-ladder-row" data-speed-open="${esc(mon.slug)}" tabindex="-1" title="Open ${name(mon)}">${contents}</button>`;
}

function renderLadder(cmp, bin, subject, ui, mode, id) {
  const header = `<div class="speed-ladder-head"><span>${mode === "base" ? "Base" : "Lv50"}</span><span>Pokémon</span><span>${mode === "base" ? "Max Lv50" : "Gap"}</span></div>`;
  const row = (r) => renderLadderRow(r, subject.speed, mode);
  if (bin) {
    const sorted = [...bin.rows].sort((a, b) => highToLow(a, b) || displayName(a.mon).localeCompare(displayName(b.mon), "en"));
    return `<div class="speed-bucket-head"><strong>${bin.lo}–${bin.hi} ${titleByMode(mode)} · ${sorted.length} ${sorted.length === 1 ? "form" : "forms"}</strong>
      <button type="button" class="btn-sm" data-speed-back>Back to my tier</button></div>
      <div class="speed-ladder">${header}<div class="speed-scroll speed-bucket-list" data-speed-scroll tabindex="0" role="region" aria-label="Pokémon in this Speed range, fastest first">${sorted.map(row).join("")}</div></div>`;
  }
  const ties = cmp.ties;
  const tieRow = (r) => `<button type="button" class="speed-tie" data-speed-open="${esc(r.mon.slug)}" tabindex="-1" title="${name(r.mon)} · ${r.speed}" aria-label="Open ${name(r.mon)}, tied at ${r.speed}">${sprite(r.mon)}</button>`;
  return `<div class="speed-ladder">
    <div class="speed-list-toolbar"><strong>Speed ladder</strong><div class="speed-list-nav">
      <button type="button" aria-label="Scroll to faster Pokémon" title="Scroll to faster Pokémon" data-speed-page="-1">↑</button>
      <button type="button" data-speed-center>My tier</button>
      <button type="button" aria-label="Scroll to slower Pokémon" title="Scroll to slower Pokémon" data-speed-page="1">↓</button>
    </div></div>
    ${header}
    <div class="speed-scroll" data-speed-scroll tabindex="0" role="region" aria-label="Full Speed ladder, fastest first. Use up and down to explore.">
    ${[...cmp.faster].sort(highToLow).map(row).join("")}
    ${renderLadderRow(subject, subject.speed, mode, true)}
    ${ties.length ? `<div class="speed-ladder-ties"><span>Ties</span><div class="speed-tie-strip">${ties.slice(0, 4).map(tieRow).join("")}
      ${ties.length > 4 ? `<button type="button" class="speed-ties-toggle" data-speed-ties aria-expanded="${Boolean(ui.showTies)}" aria-controls="${id}-ties">${ui.showTies ? "Fewer ties" : `All ${ties.length} ties`}</button>` : ""}
      </div></div>` : ""}
    <div class="speed-more-ties" id="${id}-ties"${ui.showTies && ties.length > 4 ? "" : " hidden"}>${ui.showTies && ties.length > 4 ? ties.map(row).join("") : ""}</div>
    ${cmp.slower.map(row).join("")}
    </div></div>`;
}

// Set only the inner viewport's scrollTop; scrollIntoView would move the entire sheet.
export function centerSpeedLadder(root, row = root.querySelector("[data-speed-subject]")) {
  const box = row?.closest("[data-speed-scroll]");
  if (!box || !box.clientHeight) return;
  const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTop += r.top - b.top + (r.height - box.clientHeight) / 2;
}

function renderChart(cmp, chart, current, mode, bin, id) {
  const { speed, mon } = current;
  const chartName = `${titleByMode(mode)} distribution · ${cmp.total} other roster forms`;
  const markerBin = chart.bins.find(({ lo, hi }) => lo <= speed && speed <= hi);
  const markerHeight = (markerBin?.rows.length || 0) / chart.maxCount;
  return `<div class="speed-plot" role="group" aria-label="${chartName}" data-speed-axis="${mode}">
    <div class="speed-plot-grid${chart.markerPercent > 85 ? " is-near-end" : ""}" style="--speed-columns:${chart.bins.length};--speed-position:${chart.markerPercent}%;--marker-height:${markerHeight}">
      ${chart.bins.map(({ lo, hi, rows }) => {
        const n = rows.length, active = lo === bin?.lo, where = hi < speed ? "slower" : lo > speed ? "faster" : "current";
        const label = `${lo}–${hi} ${titleByMode(mode)}: ${n} ${n === 1 ? "form" : "forms"}`;
        return `<button type="button" class="speed-bin is-${where}${active ? " is-inspected" : ""}" data-speed-bin="${lo}" data-bin-count="${n}" style="--bar-height:${n / chart.maxCount * 100}%" title="${label}" aria-label="${label}" aria-controls="${id}-ladder" aria-pressed="${active}" ${n ? "" : "disabled"}><i class="speed-bin-ink"></i></button>`;
      }).join("")}
      <span class="speed-plot-marker" data-speed-marker="${speed}" aria-label="${name(mon)}, ${speed} ${titleByMode(mode)}">${sprite(mon)}<b>${speed}</b></span>
    </div>
    <div class="speed-axis" aria-hidden="true">${chart.ticks.map(t => `<span style="--tick:${t / chart.end * 100}%">${t}</span>`).join("")}</div>
    </div>`;
}

function renderSpeedResults(data, subject, ui, id) {
  const mode = displayedMode(ui.mode);
  const speed = mode === "base" ? subject?.mon?.stats?.spe : subject?.speed;
  if (!Number.isFinite(speed) || speed <= 0) return '<p class="speed-note">Speed unavailable for this build.</p>';
  const current = { mon: subject.mon, speed };
  const cmp = compareRosterSpeed(data.pokemon, { slug: current.mon.slug, speed }, mode === "base" ? "base" : ui.preset);
  if (!cmp.total) return '<p class="speed-note">No other roster forms with Speed data to compare.</p>';
  const chart = speedDistribution(cmp, speed);
  const bin = chart.bins.find(b => b.lo === ui.bucket && b.rows.length);
  return `${renderChart(cmp, chart, current, mode, bin, id)}
    <div class="speed-counts"><strong class="speed-outspeeds">Outspeeds <b data-speed-percent>${chart.outspeedsPercent}%</b></strong>
    <span><b data-speed-count="slower">${cmp.slower.length}</b> slower</span>
    <span><b data-speed-count="ties">${cmp.ties.length}</b> tied</span>
    <span><b data-speed-count="faster">${cmp.faster.length}</b> faster</span></div>
    <div id="${id}-ladder">${renderLadder(cmp, bin, current, ui, mode, id)}</div>`;
}

function renderSpeedComparison(data, subject, ui, members = null) {
  const mode = displayedMode(ui.mode), selectedPreset = speedPreset(ui.preset).id;
  const id = members ? "team-speed-compare" : "overview-speed-compare";
  return `<section class="speed-comparison" id="${id}" data-speed-compare aria-label="Speed tier">
    <div class="speed-tier-heading"><h4>Speed tier</h4>
      <div class="speed-mode-switch" role="group" aria-label="Speed comparison basis">${[["base","Base tiers"], ["build","This build"]].map(([key,label]) => `<button type="button" data-speed-mode="${key}" aria-pressed="${mode === key}">${label}</button>`).join("")}</div>
      <button type="button" class="speed-help" popovertarget="${id}-info" aria-label="How Speed tiers work">ⓘ</button></div>
    <div id="${id}-info" class="speed-help-popover" popover><strong>Speed tiers · ${rosterLabel(data)}</strong><p>Bar height counts other available roster forms in each Speed range. The marker is your Pokémon. The percentage counts strictly slower forms, not ties or tournament usage.</p><p>Base tiers compare species stats. This build compares Lv50 stats against the chosen preset, without opposing items, ability boosts, or field effects. +1 and Tailwind are separate benchmarks, not turn-order predictions.</p><button type="button" class="btn-sm" popovertarget="${id}-info" popovertargetaction="hide">Close</button></div>
    <div class="speed-compare-controls">
      ${members ? `<label>Member <select class="cl-sel" data-speed-member aria-label="Team member for Speed comparison">${members.map(({ mon }) => `<option value="${esc(mon.slug)}"${mon.slug === subject?.mon?.slug ? " selected" : ""}>${name(mon)}</option>`).join("")}</select></label>` : ""}
      <label data-speed-preset-label${mode === "build" ? "" : " hidden"}>Opponent <select class="cl-sel" data-speed-preset>${SPEED_PRESETS.map(({ id, label }) => `<option value="${id}"${id === selectedPreset ? " selected" : ""}>${label}</option>`).join("")}</select></label>
      <span class="speed-roster-label">${rosterLabel(data)} roster</span>
    </div>
    <div class="speed-results" data-speed-results>${renderSpeedResults(data, subject, ui, id)}</div>
  </section>`;
}

export function updateSpeedResults(root, data, subject, ui) {
  const panel = root.querySelector("[data-speed-compare]");
  if (!panel) return;
  const mode = displayedMode(ui.mode);
  panel.querySelectorAll("[data-speed-mode]").forEach(el => el.setAttribute("aria-pressed", String(mode === el.dataset.speedMode)));
  panel.querySelector("[data-speed-preset-label]").hidden = mode !== "build";
  const results = panel.querySelector("[data-speed-results]");
  const restoreFocus = retainRenderFocus(results);
  results.innerHTML = renderSpeedResults(data, subject, ui, panel.id);
  centerSpeedLadder(panel);
  restoreFocus();
}

export function renderOverviewSpeed(mon, data, spread, nature, ui = speedComparisonState()) {
  const speed = unmodifiedSpeed(mon, spread, nature);
  return `<section class="overview-speed" aria-labelledby="detail-speed-heading">
    <div class="speed-heading">
      <h4 id="detail-speed-heading">Speed at Lv50</h4>
      <span class="speed-current" title="${esc(overviewAssumptions(spread, nature))}">This build <b data-current-speed>${displaySpeed(speed)}</b></span>
    </div>
    <div class="speed-benchmarks">${speedBenchmarks(mon).map(({ id, label, assumption, speed, plusOne, tailwind }) => `<div class="speed-benchmark" data-speed-benchmark="${id}">
      <span>${label}</span><b data-benchmark-value>${displaySpeed(speed)}</b><small>${assumption}</small>
      <div class="speed-scenarios"><span>+1 <b>${displaySpeed(plusOne)}</b></span><span title="Tailwind doubles Speed">×2 <b>${displaySpeed(tailwind)}</b></span></div>
    </div>`).join("")}</div>
    ${renderSpeedComparison(data, { mon, speed }, ui)}
  </section>`;
}

export function updateOverviewSpeed(root, mon, data, spread, nature, ui) {
  const value = root.querySelector("[data-current-speed]");
  if (!value) return;
  const speed = unmodifiedSpeed(mon, spread, nature);
  const changed = value.textContent !== String(displaySpeed(speed));
  value.textContent = displaySpeed(speed);
  value.parentElement.title = overviewAssumptions(spread, nature);
  // Base comparisons do not depend on allocation. Leave their rows undisturbed.
  if (changed && ui.mode === "build") updateSpeedResults(root, data, { mon, speed }, ui);
}

export function renderTeamSpeed(team, data, ui = speedComparisonState("build")) {
  const rows = rankTeamSpeeds(team, data);
  const subject = rows.find((row) => row.mon.slug === ui.member) || rows[0];
  return `<section class="team-card team-speed" aria-labelledby="team-speed-heading">
    <h3 id="team-speed-heading">Team Speed <small>Lv50 · no field</small></h3>
    <div class="spd-list">${rows.map(({ member, mon, speed, tied }) => {
      const points = member.spread ? `${member.spread.spe || 0} SP` : "0 SP assumed";
      const nature = member.nature ? cap(member.nature) : "Neutral assumed";
      const itemId = normalizeItem(member.item, mon);
      const item = itemId === "mega-stone" ? "Mega Stone" : itemLabel(itemId);
      return `<button type="button" class="spd-row" data-open="${esc(mon.slug)}" data-team-speed-row="${esc(mon.slug)}" title="Open ${name(mon)} details">
        ${sprite(mon)}<span class="spd-name">${name(mon)}<small>${points} · ${esc(nature)} · ${esc(item)}</small></span>
        <span class="spd-val"><b>${displaySpeed(speed)}</b>${tied ? "<small>tie</small>" : ""}</span>
      </button>`;
    }).join("")}</div>
    ${renderSpeedComparison(data, subject, ui, rows)}
  </section>`;
}
