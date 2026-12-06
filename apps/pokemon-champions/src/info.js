// Detail popups for a single move or ability (shown on click; the lens button
// elsewhere is what filters the roster).
import { TYPE_COLORS, rarityTier, displayName, targetLabel, isSpread } from "./data.js";
import { DYNAMIC_BP } from "./moves-view.js";
import { escapeHtml } from "./set-model.js";

function learnerSprites(mons, cap) {
  const shown = mons.slice(0, cap).map((m) =>
    `<button class="lr learner-link" data-slug="${m.slug}" aria-label="View ${displayName(m)}" title="${displayName(m)}"><img loading="lazy" alt="" src="${m.sprite || m.artwork || ""}"></button>`).join("");
  const more = mons.length > cap ? `<span class="ab-more">+${mons.length - cap}</span>` : "";
  return shown + more;
}

export function renderMovePopup(move, learners, total, typing = null) {
  const r = rarityTier(move.count, total);
  const type = move.type
    ? `<span class="type" style="background:${TYPE_COLORS[move.type]}"${typing ? ' title="Listed move type"' : ""}>${move.type}</span>` : "";
  const typeName = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const flags = (move.flags || []).map((f) => `<span class="mflag">${f}</span>`).join("")
    || "<span class='muted'>none</span>";
  const prio = move.priority > 0 ? "+" + move.priority : move.priority;
  return `<div class="info-card">
    <button class="detail-close" data-close-popup aria-label="Close">✕</button>
    <div class="info-head">
      <h3>${move.name}</h3>${type}
      <span class="mv-class mv-${move.class}" title="${move.class}">${move.class[0].toUpperCase()}</span>
      <span class="rarity ${r.cls}">${r.label} · ${move.count} learn it</span>
    </div>
    ${typing ? `<p class="info-build-type">In this build: <b>${typeName(typing.baseType)} → ${typeName(typing.type)}</b> via ${escapeHtml(typing.abilityName)}${typing.powerMult !== 1 ? ` · ×${typing.powerMult} power` : ""}</p>` : ""}
    <div class="info-stats">
      <div><span class="t-lab">Power</span><span class="t-val">${move.power == null ? (move.class === "status" ? "—" : '<span class="mv-varies">varies</span>') : move.power}</span></div>
      <div><span class="t-lab">Accuracy</span><span class="t-val">${move.accuracy ?? "—"}</span></div>
      <div><span class="t-lab">PP</span><span class="t-val">${move.pp ?? "—"}</span></div>
      <div><span class="t-lab">Priority</span><span class="t-val">${prio}</span></div>
      <div><span class="t-lab">Category</span><span class="t-val cap">${move.class}</span></div>
      <div><span class="t-lab">Target</span><span class="t-val mv-target ${isSpread(move.target) ? "spread" : ""}">${targetLabel(move.target)}</span></div>
    </div>
    <div class="info-flags"><span class="il">Flags</span> ${flags}</div>
    ${(move.secondaries || []).length ? `<div class="info-secondaries">${move.secondaries.map(([c, l]) => `<span class="mv-chance">${c}%${l ? " " + l : ""}</span>`).join(" ")}</div>` : ""}
    <p class="info-effect">${move.effect || "No additional effect."}</p>
    <button class="btn accent filter-btn" data-move-filter="${move.id}">🔍 Show the ${learners.length} Pokémon that learn this</button>
    ${move.class !== "status" && (move.power != null || DYNAMIC_BP.has(move.name)) ? `<button class="btn filter-btn" data-move-rank="${move.id}" title="Rank every Pokémon's effective damage with this move">🏆 Who uses it best</button>` : ""}
    <div class="info-learners">${learnerSprites(learners, 48)}</div>
  </div>`;
}

export function renderAbilityPopup(ability, learners, total) {
  const r = rarityTier(ability.count, total);
  return `<div class="info-card">
    <button class="detail-close" data-close-popup aria-label="Close">✕</button>
    <div class="info-head">
      <h3>${ability.name}</h3>
      <span class="rarity ${r.cls}">${r.label} · ${ability.count} have it</span>
    </div>
    <p class="info-effect">${ability.desc || "No description available."}</p>
    ${ability.modelNote ? `<p class="info-effect muted">${escapeHtml(ability.modelNote)}</p>` : ""}
    <button class="btn accent filter-btn" data-ability-filter="${ability.slug}">🔍 Show the ${learners.length} Pokémon with this ability</button>
    <div class="info-learners">${learnerSprites(learners, 60)}</div>
  </div>`;
}
