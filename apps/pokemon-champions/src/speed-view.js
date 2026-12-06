import { displayName } from "./data.js";
import { STAT_LABELS } from "./effective-stats.js";
import { itemLabel, normalizeItem } from "./item-model.js";
import { retainRenderFocus } from "./render-focus.js";
import { escapeHtml as esc } from "./set-model.js";
import {
  DEFAULT_SPEED_PRESET, SPEED_PRESETS, baseStatContext, compareRosterSpeed,
  rankTeamSpeeds, speedBenchmarks, speedPreset, unmodifiedSpeed,
} from "./speed-model.js";

export const speedComparisonState = () => ({ open: false, preset: DEFAULT_SPEED_PRESET, member: null, showTies: false });
const displaySpeed = (n) => n ?? "—";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const name = (mon) => esc(displayName(mon));
const sprite = (mon) => {
  const url = mon.sprite || mon.artwork;
  return `<span class="speed-sprite" aria-hidden="true">${url ? `<img loading="lazy" decoding="async" src="${esc(url)}" alt="" onerror="this.hidden=true">` : ""}</span>`;
};
const overviewAssumptions = (spread, nature) => `${spread?.spe || 0} Speed SP · ${nature ? cap(nature) : "Neutral"} · no item or field`;

function renderSpeedResults(data, subject, ui, id) {
  if (!subject || subject.speed === null) return '<p class="speed-note">Speed unavailable for this build.</p>';
  const { mon, speed } = subject;
  const { total, faster, ties, slower } = compareRosterSpeed(data.pokemon, { slug: mon.slug, speed }, ui.preset);
  if (!total) return '<p class="speed-note">No other roster forms with Speed data to compare.</p>';
  const groups = [
    { key: "faster", label: "Faster opponents", rows: faster },
    { key: "ties", label: "Speed ties", rows: ties },
    { key: "slower", label: "Slower opponents", rows: slower },
  ];
  const row = ({ mon, speed: value }) => {
    const diff = value - speed;
    return `<li>${sprite(mon)}<span class="speed-neighbor-name">${name(mon)}</span><b>${value}</b><small>${diff > 0 ? "+" + diff : diff < 0 ? "−" + (-diff) : "tie"}</small></li>`;
  };
  return `<div class="speed-results-head"><strong>${name(mon)} · ${speed} Speed</strong><span>${total} other ${esc(data.meta?.regulation || "Champions")} roster forms</span></div>
    <div class="speed-bar" aria-hidden="true">${groups.map(({ key, rows }) => `<i class="speed-${key}" style="flex-grow:${rows.length}"></i>`).join("")}</div>
    <div class="speed-counts">${groups.map(({ key, rows }, i) => `<span class="speed-${key}"><b data-speed-count="${key}">${rows.length}</b> ${["faster", "tied", "slower"][i]}</span>`).join("")}</div>
    <div class="speed-neighbors">${groups.map(({ key, label, rows }) => `<div class="speed-neighbor-group speed-${key}">
      <h5>${label}</h5>
      ${rows.length ? `<ul class="speed-neighbor-list">${rows.slice(0, 3).map(row).join("")}</ul>` : '<p class="speed-note">None</p>'}
      ${key === "ties" && rows.length > 3 ? `<button type="button" class="btn-sm speed-ties-toggle" data-speed-ties aria-expanded="${ui.showTies}" aria-controls="${id}-ties">${ui.showTies ? "Show fewer ties" : `Show all ${rows.length} ties`}</button>
        <ul class="speed-neighbor-list speed-more-ties" id="${id}-ties" tabindex="0" aria-label="Additional Speed ties"${ui.showTies ? "" : " hidden"}>${ui.showTies ? rows.slice(3).map(row).join("") : ""}</ul>` : ""}
    </div>`).join("")}</div>
    <p class="speed-note">Opponents use the chosen preset with no item, ability boosts or field effects. These are Speed comparisons, not turn-order predictions.</p>`;
}

function renderSpeedComparison(data, subject, ui, members = null) {
  const selectedPreset = speedPreset(ui.preset).id;
  const id = members ? "team-speed-compare" : "overview-speed-compare";
  return `<details class="speed-comparison" id="${id}" data-speed-compare${ui.open ? " open" : ""}>
    <summary>Compare to roster</summary>
    <div class="speed-compare-controls">
      ${members ? `<label>Team member <select class="cl-sel" data-speed-member aria-label="Team member for Speed comparison">${members.map(({ mon }) => `<option value="${esc(mon.slug)}"${mon.slug === subject?.mon?.slug ? " selected" : ""}>${name(mon)}</option>`).join("")}</select></label>` : ""}
      <label>Opponent Speed <select class="cl-sel" data-speed-preset>${SPEED_PRESETS.map(({ id, label, assumption }) => `<option value="${id}"${id === selectedPreset ? " selected" : ""}>${label} · ${assumption}</option>`).join("")}</select></label>
    </div>
    <div class="speed-results" data-speed-results>${ui.open ? renderSpeedResults(data, subject, ui, id) : ""}</div>
  </details>`;
}

// Refresh only result rows. The comparison controls and the edit-build input
// keep their focus, even when Speed is edited while the comparison is open.
export function updateSpeedResults(root, data, subject, ui) {
  const disclosure = root.querySelector("[data-speed-compare]");
  const results = disclosure?.querySelector("[data-speed-results]");
  if (!disclosure?.open || !results) return;
  const restoreFocus = retainRenderFocus(results);
  results.innerHTML = renderSpeedResults(data, subject, ui, disclosure.id);
  restoreFocus();
}

export function renderOverviewSpeed(mon, data, spread, nature, ui = speedComparisonState()) {
  const speed = unmodifiedSpeed(mon, spread, nature);
  return `<section class="overview-speed" aria-labelledby="detail-speed-heading">
    <div class="speed-heading">
      <h4 id="detail-speed-heading">Speed at Lv50</h4>
      <span class="speed-current">Current build <b data-current-speed>${displaySpeed(speed)}</b></span>
    </div>
    <p class="speed-note" data-current-speed-assumptions>${esc(overviewAssumptions(spread, nature))}</p>
    <div class="speed-benchmarks">${speedBenchmarks(mon).map(({ id, label, assumption, speed, plusOne, tailwind }) => `<div class="speed-benchmark" data-speed-benchmark="${id}">
      <span>${label}</span><b data-benchmark-value>${displaySpeed(speed)}</b><small>${assumption}</small>
      <div class="speed-scenarios"><span>+1 <b>${displaySpeed(plusOne)}</b></span><span>Tailwind <b>${displaySpeed(tailwind)}</b></span></div>
    </div>`).join("")}</div>
    <p class="speed-note">+1 and Tailwind are separate scenarios. An active Choice Scarf matches +1 on a non-Mega with no other modifiers.</p>
    ${renderSpeedComparison(data, { mon, speed }, ui)}
  </section>`;
}

export function updateOverviewSpeed(root, mon, data, spread, nature, ui) {
  const value = root.querySelector("[data-current-speed]");
  if (!value) return;
  const speed = unmodifiedSpeed(mon, spread, nature);
  value.textContent = displaySpeed(speed);
  root.querySelector("[data-current-speed-assumptions]").textContent = overviewAssumptions(spread, nature);
  updateSpeedResults(root, data, { mon, speed }, ui);
}

export function renderTeamSpeed(team, data, ui = speedComparisonState()) {
  const rows = rankTeamSpeeds(team, data);
  const subject = rows.find((row) => row.mon.slug === ui.member) || rows[0];
  return `<section class="team-card team-speed" aria-labelledby="team-speed-heading">
    <h3 id="team-speed-heading">Speed tiers <small>Lv50 · selected builds · no field</small></h3>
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

export function renderBaseStatContext(mon, data) {
  return `<div class="stat-context">
    <h5>Base stat context</h5>
    <p class="speed-note">Ranks and medians use the available ${esc(data.meta?.regulation || "Champions")} forms. Ties share a rank. Lv50 ranges are per stat, not one legal spread.</p>
    <table class="stat-context-table">
      <thead><tr><th scope="col">Stat</th><th scope="col">Lv50 range</th><th scope="col">Base median</th><th scope="col">Base rank</th></tr></thead>
      <tbody>${baseStatContext(mon, data.pokemon).map(({ key, range, median, rank, total }) => `<tr>
        <th scope="row">${STAT_LABELS[key] || "BST"}</th><td>${range?.join("–") || "—"}</td><td>${median ?? "—"}</td><td>${rank === null ? "—" : `#${rank} / ${total}`}</td>
      </tr>`).join("")}</tbody>
    </table>
  </div>`;
}
