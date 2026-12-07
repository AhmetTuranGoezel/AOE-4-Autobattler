// Team Builder: pick up to 6 Pokémon (each with an optional 4-move set), save/load
// multiple teams, and see defensive weaknesses, offensive coverage (from the chosen
// moves), speed tiers and role balance. Pure render — app owns state + persistence
// and attaches the add/move autocompletes after each render.
import { TYPES, TYPE_COLORS, displayName, learnsetNotice, confirmedMoveIds } from "./data.js";
import { roleOf } from "./effective-stats.js";
import { rosterAbilities } from "./type-defense.js";
import { itemSelect, itemLabel } from "./item-model.js";
import { SET_STATS, NATURES } from "./set-model.js";
import { exactPointInput, statValues } from "./stat-lab.js";
import {
  buildDefensiveProfile, buildOffensiveProfile,
} from "./team-analysis.js";
import { renderBuildRecommendations } from "./recommendation-view.js";
import { attackTyping } from "./offense-model.js";
import { renderTeamSpeed } from "./speed-view.js";

export const TEAM_MAX = 6;
const ROLE_LABELS = { physical: "Physical", special: "Special", mixed: "Mixed", defensive: "Defensive" };

function effInfo(mult) {
  if (mult === 0) return { cls: "x0", txt: "×0" };
  if (mult <= 0.25) return { cls: "res2", txt: "×¼" };
  if (mult < 1) return { cls: "res", txt: "×½" };
  if (mult >= 4) return { cls: "weak2", txt: "×4" };
  if (mult >= 2) return { cls: "weak", txt: "×2" };
  return { cls: "neu", txt: "" };
}
const typePill = (t) => `<span class="type" style="background:${TYPE_COLORS[t]}">${t}</span>`;
const nameOf = (m) => m._display || displayName(m);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s = "") => s.charAt(0).toUpperCase() + s.slice(1);
const STAT_LABELS = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };

// Ordinary Lv50 build values; battle-dependent item/ability modifiers are shown
// in the analysis panels, not folded into an unexplained permanent stat number.
export const teamBuildStats = (mon, spread = null, nature = null) => statValues(mon, spread, nature);

export function renderTeamView(container, {
  data, team, savedTeams = [], notice = "", share = null, analysisScope = "full", teamContext = {}, recommendationResult = null, recommendationUI = {}, teamSpeed,
}) {
  const chart = data.typeChart;
  const bySlug = new Map(data.pokemon.map((m) => [m.slug, m]));
  const pickedCount = team.filter((member) => member.picked).length;
  const battleTeam = team.filter((member) => member.picked).slice(0, 4);
  // Keep saved choices visible/removable, but never count unconfirmed moves in
  // coverage or recommendations after a data refresh changes a learnset.
  const confirmedTeam = team.map((entry) => ({ ...entry, moveIds: confirmedMoveIds(entry.mon, entry.moveIds) }));
  const analysisTeam = analysisScope === "battle" ? confirmedTeam.filter((entry) => entry.picked).slice(0, 4) : confirmedTeam;
  // Keep editing open while an input causes a live rerender, but do not
  // automatically expand imported builds or every saved-team row.
  const openBuilds = new Set([...container.querySelectorAll(".tm-build[open][data-team-build]")]
    .map((el) => el.dataset.teamBuild));
  const libraryOpen = !!container.querySelector(".tm-library[open]");

  // --- team manager (save / load / delete multiple teams) ---
  const savedRows = savedTeams.length
    ? savedTeams.map((t) => `<div class="tm-saved-row">
        <button class="tm-load ${teamContext.loadedId === t.id ? "on" : ""}" data-load-team="${esc(t.id)}" aria-pressed="${teamContext.loadedId === t.id}" title="Load this team">
          <span class="tm-saved-name">${esc(t.name)}</span>
          <span class="tm-saved-sprites">${t.members.slice(0, TEAM_MAX).map((mm) => {
            const mo = bySlug.get(mm.slug);
            return mo ? `<img src="${mo.sprite || mo.artwork || ""}" alt="" title="${nameOf(mo)}">` : "";
          }).join("")}</span>
        </button>
        <button class="tm-share" data-share-team="${esc(t.id)}" aria-label="Share team" title="Copy a share link — opening it imports this team anywhere">⤴</button>
        <button class="tm-del" data-del-team="${esc(t.id)}" aria-label="Delete team" title="Delete">✕</button>
      </div>`).join("")
    : `<p class="muted tm-none">No saved teams yet — build one below and press Save.</p>`;

  const manager = `<div class="team-manager">
    <div class="tm-save">
      <input class="team-name" aria-label="Team name" value="${esc(teamContext.name)}" placeholder="Team name…" maxlength="160" autocomplete="off">
      <button class="btn-sm" data-save-team ${team.length ? "" : "disabled"}>${teamContext.loadedId && teamContext.name?.trim() !== teamContext.originalName ? "Save as new" : "Save"}</button>
      <button class="btn-sm" data-new-team ${team.length ? "" : "disabled"} title="Clear the current team">Clear team</button>
      <button class="btn-sm" data-share-working ${team.length ? "" : "disabled"} title="Get a short share link — opening it imports the team on any browser/PC">⤴ Share</button>
      <input class="tm-import" placeholder="Import: paste a link or code…" autocomplete="off" spellcheck="false">
    </div>
    ${share ? `<div class="tm-share-pop">
      <div class="tm-share-head"><b>Share “${esc(share.name)}”</b><button class="tc-detail-x" data-share-close aria-label="Close">✕</button></div>
      <div class="tm-share-row">
        <input class="tm-share-link" readonly value="${esc(share.url)}" onclick="this.select()">
        <button class="btn accent" data-share-copy>Copy link</button>
      </div>
      <small class="muted">Anyone opening this link gets the team imported automatically — works on any browser or PC.</small>
    </div>` : ""}
    <small class="muted">${teamContext.loadedId ? "Loaded saved team. Keep its name to update it; change its name to save a new copy." : "Unsaved working team. Save creates a named team."}</small>
    ${notice ? `<div class="tm-notice" role="status">${esc(notice)}</div>` : ""}
    <details class="tm-library" ${libraryOpen ? "open" : ""}><summary>Saved teams · ${savedTeams.length}</summary>
      <div class="tm-saved">${savedRows}</div>
    </details>
  </div>`;

  const addRow = `<div class="team-add-row">
    <div class="ac-wrap">
      <input class="team-add" placeholder="Add a Pokémon…" autocomplete="off" ${team.length >= TEAM_MAX ? "disabled" : ""}>
    </div>
    <span class="team-count">${team.length} / ${TEAM_MAX}</span>
    ${team.length ? `<span class="team-battle-overview" aria-live="polite">${pickedCount}/4 battle picks</span>` : ""}
  </div>`;

  // --- member cards (sprite + types + ability + moveset) ---
  const itemCounts = new Map();
  for (const entry of team) if (entry.item && !["none", "mega-stone"].includes(entry.item)) itemCounts.set(entry.item, (itemCounts.get(entry.item) || 0) + 1);
  const members = team.map(({ mon, moveIds, ability, picked, item, nature, spread }) => {
    const unconfirmed = moveIds.filter((id) => !mon.moves.includes(id));
    const chips = moveIds.map((id) => {
      const mv = data.moves[id];
      if (!mv) return "";
      const { type, baseType, ability: conversion } = attackTyping(mv, ability);
      const typing = conversion ? `${cap(baseType)} → ${cap(type)} via ${data.abilities[conversion]?.name || conversion}` : cap(type || "");
      const pow = mv.power != null ? mv.power : (mv.class === "status" ? "" : "~");
      return `<span class="tm-move" data-attack-type="${type || ""}" style="--tc:${TYPE_COLORS[type] || "#555"}">
        <button type="button" class="tm-move-info" data-move-info="${id}" data-team-move-member="${esc(mon.slug)}" title="${esc(typing)} · ${mv.class}" aria-label="View ${esc(mv.name)} details · ${esc(typing)}${unconfirmed.includes(id) ? " · unverified" : ""}">
          <span class="tm-move-name">${esc(mv.name)}${unconfirmed.includes(id) ? ' <small class="learnset-warning">unverified</small>' : ''}</span>${conversion ? `<small class="tm-move-type">${cap(type)}</small>` : ""}${pow !== "" ? `<small class="tm-move-pow">${pow}</small>` : ""}
        </button>
        <button type="button" class="tm-move-x" data-move-remove="${id}" data-slug="${esc(mon.slug)}" aria-label="Remove ${esc(mv.name)}">✕</button></span>`;
    }).join("");
    const addMove = moveIds.length < 4
      ? `<div class="ac-wrap tm-move-addwrap"><input class="tm-move-add" data-slug="${mon.slug}" placeholder="+ add move…" autocomplete="off"></div>`
      : "";
    // Team fit uses the actual selected ability for immunities, mitigation and support.
    const abilities = rosterAbilities(mon);
    const abilSel = abilities.length ? `<div class="tm-abil" title="Used by move typing, coverage and team-fit recommendations">
      <span class="tm-abil-label">Ability</span>
      <button class="tm-abil-chip ${ability == null ? "on" : ""}" data-set-ability="null" data-slug="${mon.slug}" aria-pressed="${ability == null}">None assumed</button>
      ${abilities.map((slug) => `<button class="tm-abil-chip ${ability === slug ? "on" : ""}" data-set-ability="${slug}" data-slug="${mon.slug}" aria-pressed="${ability === slug}" title="Use this ability for team analysis">${(data.abilities[slug] || {}).name || slug}</button>`).join("")}
    </div>` : "";
    const pickDisabled = !picked && pickedCount >= 4;
    const stats = teamBuildStats(mon, spread, nature);
    const usedPoints = spread ? SET_STATS.reduce((sum, key) => sum + spread[key], 0) : null;
    const natureKey = String(nature || "").toLowerCase();
    return `<div class="team-member ${picked ? "battle-picked" : "battle-benched"}">
      <div class="tm-battle-row">
        <button class="tm-battle-pick ${picked ? "on" : ""}" data-battle-pick="${mon.slug}"
          aria-pressed="${picked ? "true" : "false"}" ${pickDisabled ? "disabled" : ""}
          aria-label="${picked ? `Remove ${nameOf(mon)} from Battle Four` : `Select ${nameOf(mon)} for Battle Four`}"
          title="${pickDisabled ? "Four Pokemon are already selected" : picked ? "Move to bench" : "Select for Battle Four"}">
          <span class="tm-pick-dot" aria-hidden="true"></span>${picked ? "Battle pick" : "Bench"}
        </button>
      </div>
      <div class="tm-head" data-open="${mon.slug}" title="Open details">
        <img class="tm-spr" src="${mon.sprite || mon.artwork || ""}" alt="">
        <div class="tm-info"><span class="tm-name">${nameOf(mon)}</span>
          <span class="types">${mon.types.map(typePill).join("")}</span></div>
        <button class="team-remove" data-team-remove="${mon.slug}" aria-label="Remove">✕</button>
      </div>
      <div class="tm-current-stats" aria-label="${esc(nameOf(mon))} calculated level 50 stats" title="Lv50 · Stat Points and Nature included; battle-dependent item and ability effects are separate">
        ${SET_STATS.map((key) => `<button type="button" class="tm-current-stat" data-team-edit-stat="${key}" data-slug="${esc(mon.slug)}" title="Edit ${STAT_LABELS[key]} points" aria-label="${esc(nameOf(mon))} ${STAT_LABELS[key]} ${stats[key]}; edit Stat Points"><span>${STAT_LABELS[key]}</span><b data-team-stat-value="${key}">${stats[key]}</b></button>`).join("")}
      </div>
      <div class="tm-nature"><label>Nature <select class="cl-sel" data-team-nature data-slug="${mon.slug}" aria-label="${esc(nameOf(mon))} nature"><option value="">Neutral (assumed)</option>${NATURES.map((n) => `<option value="${n}" ${natureKey === n ? "selected" : ""}>${n[0].toUpperCase() + n.slice(1)}</option>`).join("")}</select></label><span class="tm-level">Lv50</span></div>
      <small class="tm-build-assumptions">${spread ? `${usedPoints}/66 points` : "Points unknown · assuming 0"}${nature ? "" : " · Nature unknown"}</small>
      ${abilSel}
      <div class="tm-abil"><span class="tm-abil-label">Held item</span>${itemSelect(`data-team-item="${mon.slug}"`, item, mon, ability)}</div>
      ${(itemCounts.get(item) || 0) > 1 ? `<p class="learnset-note learnset-warning">Duplicate ${itemLabel(item)}: check Item Clause before battling.</p>` : ""}
      ${mon.learnset?.status === "unverified" ? `<p class="learnset-note learnset-warning">${learnsetNotice(mon)}</p>` : ""}
      ${unconfirmed.length ? `<p class="learnset-note learnset-warning">${unconfirmed.length} saved move(s) not confirmed by this snapshot; excluded from team analysis.</p>` : ""}
      <div class="tm-moves">${chips}${addMove}</div>
      <details class="tm-build" data-team-build="${mon.slug}" ${openBuilds.has(mon.slug) ? "open" : ""}><summary>Edit Stat Points${spread ? ` · ${usedPoints}/66` : " · not set"}</summary>
        <div class="tm-build-points">${SET_STATS.map((k) => `<div class="tm-alloc-row"><label for="points-${esc(mon.slug)}-${k}">${STAT_LABELS[k]}</label>
          <div class="team-point-control point-control"><button type="button" class="point-limit" data-team-point="${k}" data-endpoint="zero" data-slug="${esc(mon.slug)}" aria-label="Clear ${STAT_LABELS[k]} points">0</button>
          <input id="points-${esc(mon.slug)}-${k}" ${exactPointInput(spread,k)} value="${spread?.[k] ?? ""}" placeholder="—" data-team-stat="${k}" data-slug="${esc(mon.slug)}" aria-label="${esc(nameOf(mon))} ${k} points">
          <button type="button" class="point-limit" data-team-point="${k}" data-endpoint="max" data-slug="${esc(mon.slug)}" aria-label="Maximize ${STAT_LABELS[k]} points">Max</button></div></div>`).join("")}</div>
        <small class="item-note">${spread ? "Calculated stats update with these points and the selected Nature." : "No exact spread set. Stats above assume 0 points; Damage uses its configured defaults until you enter points."}</small></details>
    </div>`;
  }).join("") || `<p class="team-empty">No Pokémon yet — add up to ${TEAM_MAX} above to analyse the team.</p>`;

  const head = `<div class="team-head"><h2>Team Builder</h2>
    <details class="workspace-help"><summary>How builds &amp; saving work</summary><p>Up to 6 Pokémon with movesets — coverage and speed update live. Working edits persist in this browser; use Save to update a named team.</p></details></div>`;

  const analysisBar = team.length ? `<div class="team-analysis-bar">
    <div class="team-analysis-copy">
      <span class="team-analysis-label">Analyze roster</span>
      <small>${analysisScope === "battle" ? "All panels use the selected battle squad." : "All panels use every team member."}</small>
    </div>
    <div class="seg team-scope" role="group" aria-label="Team analysis roster">
      <button data-team-scope="full" class="${analysisScope === "full" ? "active" : ""}" aria-pressed="${analysisScope === "full"}">Full Team</button>
      <button data-team-scope="battle" class="${analysisScope === "battle" ? "active" : ""}" aria-pressed="${analysisScope === "battle"}" ${pickedCount ? "" : "disabled"}>Battle Four</button>
    </div>
    <span class="team-pick-count ${pickedCount === 4 ? "complete" : ""}" aria-live="polite">${pickedCount}/4 selected</span>
  </div>` : "";

  if (!team.length) {
    container.innerHTML = `<div class="team">${head}${manager}${addRow}<div class="team-members">${members}</div>${analysisBar}</div>`;
    return;
  }

  if (!analysisTeam.length) {
    container.innerHTML = `<div class="team">${head}${manager}${addRow}
      <div class="team-members">${members}</div>
      ${analysisBar}
      <div class="team-card team-analysis-empty">Select one to four Battle picks to analyze this squad.</div>
    </div>`;
    return;
  }

  const mons = analysisTeam.map((t) => t.mon);

  // --- defensive matrix (ability-aware: Levitate → Ground ×0, Thick Fat → ½ Fire/Ice, …) ---
  const rows = buildDefensiveProfile(analysisTeam, chart).rows
    .map((row) => ({
      atk: row.attackType,
      cells: row.cells,
      weak: row.weakCount,
      resist: row.resistCount,
    }))
    .sort((a, b) => b.weak - a.weak || a.resist - b.resist || TYPES.indexOf(a.atk) - TYPES.indexOf(b.atk));

  const matrix = `<div class="team-matrix-scroll"><table class="team-matrix"><thead><tr><th>Type</th>
    ${mons.map((m) => `<th><img src="${m.sprite || m.artwork || ""}" alt="" title="${nameOf(m)}"></th>`).join("")}
    <th class="tm-tally" title="Members weak to this type">weak</th><th class="tm-tally" title="Members that resist or are immune to this type">res</th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td class="tm-type">${typePill(r.atk)}</td>
      ${r.cells.map((v) => { const e = effInfo(v); return `<td class="tm-cell ${e.cls}">${e.txt}</td>`; }).join("")}
      <td class="tm-tally ${r.weak >= 3 ? "hot" : ""}">${r.weak || ""}</td>
      <td class="tm-tally ${r.resist >= 3 ? "good" : ""}">${r.resist || ""}</td>
    </tr>`).join("")}
  </tbody></table></div>`;

  const topWeak = rows.filter((r) => r.weak >= 2).slice(0, 4)
    .map((r) => `${r.atk[0].toUpperCase() + r.atk.slice(1)} (${r.weak})`).join(" · ");
  const callout = topWeak
    ? `<div class="team-callout warn">⚠ Shared weaknesses: ${topWeak}</div>`
    : `<div class="team-callout ok">✓ No type weakness shared by 2+ members.</div>`;

  // --- offensive coverage MATRIX: defending types × members, from SELECTED damaging
  // moves only. Each super-effective cell is marked ★ when it comes from a STAB move
  // (effective move type ∈ the member's types) vs a plain coverage move. No STAB fallback.
  const offensiveProfile = buildOffensiveProfile(analysisTeam, chart, data.moves);
  const anyDamaging = offensiveProfile.hasDamagingMoves;
  const offRows = offensiveProfile.rows.map((row) => ({
    def: row.defendingType,
    cells: row.cells.map((cell) => ({
      cat: cell.category === "neutral" ? "neu"
        : cell.category === "resisted" ? "res"
          : cell.category === "immune" ? "zero" : cell.category,
      mult: cell.mult,
      stab: cell.stab,
      attack: cell.move ? `${esc(nameOf(cell.mon))} · ${esc(cell.move.name)} (${cap(cell.type)})` : "",
    })),
    tally: row.superEffectiveMembers,
    canNeutral: row.canDealNeutral,
  })).sort((a, b) => b.tally - a.tally || (b.canNeutral - a.canNeutral) || TYPES.indexOf(a.def) - TYPES.indexOf(b.def));

  const offMatrix = `<div class="team-matrix-scroll"><table class="team-matrix team-off"><thead><tr><th>Type</th>
    ${mons.map((m) => `<th><img src="${m.sprite || m.artwork || ""}" alt="" title="${nameOf(m)}"></th>`).join("")}
    <th class="tm-tally">SE</th></tr></thead><tbody>
    ${offRows.map((r) => `<tr data-defending-type="${r.def}">
      <td class="tm-type ${r.tally ? "" : (r.canNeutral ? "co-gap" : "co-wall")}">${typePill(r.def)}</td>
      ${r.cells.map((c) => {
        if (c.cat === "se") {
          const cls = c.stab ? "co-stab" : "co-cover";
          return `<td class="tm-cell ${cls}" title="${c.attack} · ${c.stab ? "STAB" : "coverage"} ×${c.mult}">${(c.stab ? "★" : "") + (c.mult >= 4 ? "4" : "2")}</td>`;
        }
        if (c.cat === "neu") return `<td class="tm-cell co-neu" title="${c.attack} ×1 — normal damage">1</td>`;
        if (c.cat === "res") return `<td class="tm-cell co-res" title="${c.attack} ×${c.mult} — only reduced damage">${c.mult === 0.25 ? "¼" : "½"}</td>`;
        return `<td class="tm-cell co-none" title="${c.attack ? `${c.attack} ×0 — no effect` : "no damaging move for this type"}">·</td>`;
      }).join("")}
      <td class="tm-tally ${r.tally ? "" : (r.canNeutral ? "hot" : "wall")}">${r.tally || (r.canNeutral ? "⚠" : "⛔")}</td>
    </tr>`).join("")}
  </tbody></table></div>
  <div class="tm-legend co-legend"><span class="tm-cell co-stab">★2</span> STAB
    <span class="tm-cell co-cover">2</span> coverage
    <span class="tm-cell co-neu">1</span> neutral
    <span class="tm-cell co-res">½</span> reduced only
    <span class="co-dim">· = can't</span></div>`;

  const teamBest = (r) => Math.max(0, ...r.cells.map((c) => c.mult || 0));            // best multiplier ANY member reaches
  const reducedOnly = offRows.filter((r) => !r.canNeutral && teamBest(r) > 0).map((r) => r.def);  // best case is not-very-effective
  const noDamage = offRows.filter((r) => !r.canNeutral && teamBest(r) === 0).map((r) => r.def);    // nothing on the team even touches it
  const seGapTypes = offRows.filter((r) => r.canNeutral && !r.tally).map((r) => r.def);
  const covParts = [];
  if (reducedOnly.length) covParts.push(`<div class="team-callout bad cov-gap">⛔ Only reduced damage vs: ${reducedOnly.map(cap).join(" · ")}</div>`);
  if (noDamage.length) covParts.push(`<div class="team-callout bad cov-gap">🚫 Can't damage at all: ${noDamage.map(cap).join(" · ")}</div>`);
  if (seGapTypes.length) covParts.push(`<div class="team-callout warn cov-gap">⚠ No super-effective answer to: ${seGapTypes.map(cap).join(" · ")}</div>`);
  if (!covParts.length) covParts.push(`<div class="team-callout ok">✓ Something on the team hits every type super-effectively.</div>`);
  const covGap = covParts.join("");

  const offBody = anyDamaging
    ? `${covGap}${offMatrix}`
    : `<p class="cov-help cov-empty">Add damaging moves to your team to see super-effective coverage.</p>`;

  // --- role / balance ---
  const roles = mons.map((m) => roleOf(m));
  const count = (r) => roles.filter((x) => x === r).length;
  const slow = mons.filter((m) => m.stats.spe <= 55).length;
  const nudges = [];
  if (!roles.some((r) => r === "special" || r === "mixed")) nudges.push("No special attacker");
  if (!roles.some((r) => r === "physical" || r === "mixed")) nudges.push("No physical attacker");
  if (!roles.includes("defensive")) nudges.push("No defensive wall");
  if (slow >= Math.ceil(mons.length * 0.7)) nudges.push(`${slow}/${mons.length} are slow (≤55 base)`);
  const roleChips = Object.entries(ROLE_LABELS).map(([k, l]) =>
    `<span class="role-tally"><b>${count(k)}</b> ${l}</span>`).join("");

  const recommendationPanel = renderBuildRecommendations(recommendationResult, data, recommendationUI);

  container.innerHTML = `<div class="team">
    ${head}${manager}${addRow}
    <div class="team-members">${members}</div>
    ${analysisBar}
    ${recommendationPanel}
    <div class="team-grid">
      <div class="team-col team-col-matrix">
        <section class="team-card team-def">
          <h3>Defensive coverage <small>— how each member takes hits of every type</small></h3>
          ${callout}
          ${matrix}
          <div class="tm-legend"><span class="tm-cell weak2">×4</span><span class="tm-cell weak">×2</span><span class="tm-cell neu">×1</span><span class="tm-cell res">×½</span><span class="tm-cell res2">×¼</span><span class="tm-cell x0">×0</span></div>
        </section>
        <section class="team-card team-off-card">
          <h3>Offensive coverage <small>— selected attacks and abilities · no field (★ = STAB)</small></h3>
          ${offBody}
        </section>
      </div>
      <div class="team-col">
        ${renderTeamSpeed(analysisTeam, data, teamSpeed)}
        <section class="team-card">
          <h3>Roles &amp; balance</h3>
          <div class="role-tallies">${roleChips}</div>
          ${nudges.length ? `<ul class="team-nudges">${nudges.map((n) => `<li>${n}</li>`).join("")}</ul>` : `<p class="team-ok">✓ Well-rounded spread.</p>`}
        </section>
      </div>
    </div>
  </div>`;
}
