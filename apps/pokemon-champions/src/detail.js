// Detail panel for a selected Pokemon: radar, cleaned-stat breakdown,
// abilities + moves with rarity, and "find similar".
import { statScaleMax } from "./effective-stats.js";
import { displayName, rarityTier, TYPE_COLORS, GEN_LABEL, formFamily, learnsetNotice } from "./data.js";
import { renderRadar } from "./radar.js";
import { findSimilar } from "./similarity.js";
import { typeBadges, ROLE_META } from "./table.js";
import { renderEhpCards, renderStatRows, renderStatSummary, pointsUsed, emptySpread } from "./stat-lab.js";
import { renderMetaUsage } from "./meta-view.js";
import { NATURES, escapeHtml } from "./set-model.js";
import { renderBaseStatContext, renderOverviewSpeed } from "./speed-view.js";

function rarityBadge(count, total) {
  const r = rarityTier(count, total);
  const pct = Math.round(r.pct * 100);
  return `<span class="rarity ${r.cls}" title="${count} of ${total} (${pct}%) can use this">` +
    `${r.label} · ${count}</span>`;
}

function moveRow(id, data) {
  const mv = data.moves[id];
  if (!mv) return "";
  const type = mv.type
    ? `<span class="type tiny" style="background:${TYPE_COLORS[mv.type]}">${mv.type}</span>` : "—";
  const r = rarityTier(mv.count, data.total);
  return `<tr class="mv-row" data-move-info="${id}" data-name="${mv.name.toLowerCase()}" data-class="${mv.class}" data-type="${mv.type || ""}" data-power="${mv.power || 0}" data-count="${mv.count || 0}" title="View move details">
    <td class="dm-name"><button class="lens" data-move-filter="${id}" title="Find Pokémon that learn this">🔍</button>${mv.name}</td>
    <td>${type}</td>
    <td><span class="mv-class mv-${mv.class}" title="${mv.class}">${mv.class[0].toUpperCase()}</span></td>
    <td class="num">${mv.power == null ? (mv.class === "status" ? "—" : '<span class="mv-varies">var</span>') : mv.power}</td>
    <td class="num"><span class="rarity ${r.cls}">${mv.count}</span></td>
  </tr>`;
}

// Derive a shiny artwork/sprite URL from a PokeAPI sprite path by inserting /shiny/.
// NOTE: official-artwork/shiny/ images are fan-made recolors (no official painted shiny
// art exists), so a few palettes deviate from the in-game shiny — accepted by the user,
// who prefers the consistent painted style over 3D game renders.
function shinyUrl(url) {
  if (!url) return "";
  if (url.includes("/official-artwork/")) return url.replace("/official-artwork/", "/official-artwork/shiny/");
  return url.replace("/pokemon/", "/pokemon/shiny/");
}

export const DETAIL_TABS = ["overview", "meta", "moves"];

export function renderDetail(mon, { data, all, simCtx, statMode, spread, spreadNature, detailShiny, pinned, metaLimits = {}, detailTab = "overview", detailMetaView = "dashboard", statEditorOpen = false, metaTeamKind = null, metaTeamId = null, detailSpeed }) {
  const tab = DETAIL_TABS.includes(detailTab) ? detailTab : "overview";
  const e = mon._eff;
  const role = ROLE_META[e.role];
  const max = statScaleMax(statMode);
  const sp = spread || emptySpread();
  const shiny = !!detailShiny;

  // Shiny artwork with a graceful fallback: shiny art → shiny sprite → normal art → placeholder.
  // The chain ends in .img-missing (CSS Pokéball placeholder) so a rate-limited CDN never
  // leaves a silent blank gap.
  const artNormal = mon.artwork || mon.sprite || "";
  const artSrc = shiny ? shinyUrl(mon.artwork || mon.sprite || "") : artNormal;
  const missing = "this.onerror=null;this.classList.add('img-missing')";
  const artOnErr = shiny
    ? `this.onerror=function(){this.onerror=function(){${missing}};this.src='${artNormal}'};this.src='${shinyUrl(mon.sprite || "")}'`
    : `this.onerror=function(){${missing}};this.src='${mon.sprite || ""}'`;

  // Form switch: base ⇄ its Mega form(s) — slug-derived family, so regional variants
  // (Galarian Slowbro, Alolan Raichu) never offer another form's Mega.
  const { base, megas } = formFamily(mon, all);
  const formList = [];
  if (base) formList.push(base);
  formList.push(...megas);
  const formBtns = formList.length > 1 ? formList.map((f) => {
    const label = f.isMega ? (f.formLabel || "Mega") : "Base";
    return `<button class="df-btn ${f.slug === mon.slug ? "on" : ""}" data-form="${f.slug}">${label}</button>`;
  }).join("") : "";
  // warm the caches the user is one click away from: the shiny variant + sibling forms'
  // artwork — the GitHub CDN rate-limits cold bursts, so fetch them early, one at a time
  try {
    if (!shiny && artNormal) { const i = new Image(); i.src = shinyUrl(artNormal); }
    formList.forEach((f) => { if (f.slug !== mon.slug && f.artwork) { const i = new Image(); i.src = f.artwork; } });
  } catch { /* prefetch is best-effort */ }
  const formBar = `<div class="detail-forms">
    <button class="df-btn ${shiny ? "on" : ""}" data-shiny title="Toggle shiny artwork">✨ Shiny</button>
    ${formBtns}
  </div>`;

  const abilities = mon.abilities.map((a) => {
    const meta = data.abilities[a.slug] || { name: a.slug, desc: "" };
    return `<div class="ab-row" data-ability-info="${a.slug}" title="View ability details">
      <button class="ab-name detail-text-action" data-ability-info="${a.slug}" aria-label="View ${meta.name} ability details">${meta.name}${a.hidden ? ` <span class="hidden-tag">Hidden</span>` : ""}</button>
      ${rarityBadge(meta.count, data.total)}
      <button class="lens" data-ability-filter="${a.slug}" title="Find Pokémon with this ability">🔍</button>
      <span class="ab-desc">${meta.desc || ""}</span>
    </div>`;
  }).join("");

  // moves: damaging (by power desc) then status (alpha)
  const moves = mon.moves.map((id) => ({ id, mv: data.moves[id] })).filter((x) => x.mv);
  const damaging = moves.filter((x) => x.mv.class !== "status")
    .sort((a, b) => (b.mv.power || 0) - (a.mv.power || 0));
  const status = moves.filter((x) => x.mv.class === "status")
    .sort((a, b) => a.mv.name.localeCompare(b.mv.name));
  const moveList = [...damaging, ...status].map((x) => moveRow(x.id, data)).join("");

  const similar = findSimilar(mon, all, simCtx).slice(0, 6).map((s) => {
    const sm = s.mon;
    return `<button class="sim-card" data-slug="${sm.slug}">
      <img loading="lazy" alt="" src="${sm.sprite || sm.artwork || ""}">
      <span class="sim-name">${sm._display}</span>
      <span class="sim-types">${typeBadges(sm.types)}</span>
      <span class="sim-score">${s.similarity}% match</span>
    </button>`;
  }).join("");

  return `<div class="detail-card detail-tab-${tab}">
    <button class="detail-close" data-close aria-label="Close">✕</button>
    <div class="detail-head">
      <div class="detail-artwrap">
        ${shiny ? '<span class="shiny-glitter" aria-hidden="true">✨</span>' : ""}
        <img class="detail-art ${shiny ? "is-shiny" : ""}" alt="" src="${artSrc}" onerror="${artOnErr}" decoding="async" fetchpriority="high">
        ${formBar}
      </div>
      <div class="detail-meta">
        <div class="detail-name" id="detail-title">${displayName(mon)} ${mon.isMega ? '<span class="mega-badge">MEGA</span>' : ""}</div>
        <div class="detail-sub">#${mon.dex} · ${GEN_LABEL(mon.gen)} · <span class="role ${role.cls}">${role.label}</span></div>
        <div class="types big">${typeBadges(mon.types)}</div>
        ${tab === "overview" ? `<div class="detail-totals">
          <div title="Roster baseline, with zero points and neutral Nature"><span class="t-lab">${statMode === "lv50" ? "Roster total" : "BST"}</span><span class="t-val">${e.bst}</span></div>
          <div class="hl" title="Roster ranking score, not a current-build battle stat"><span class="t-lab">Cleaned rank</span><span class="t-val">${e.cleaned}</span></div>
          <div class="wst" title="Stats excluded by roster ranking assumptions"><span class="t-lab">Rank excluded</span><span class="t-val">${e.wasted}</span></div>
          ${mon.weight != null ? `<div><span class="t-lab">Weight</span><span class="t-val">${mon.weight} kg</span></div>` : ""}
      ${mon.usagePct != null ? `<div title="PokéBase usage snapshot; format/date may differ from the roster regulation"><span class="t-lab">Usage</span><span class="t-val">${mon.usagePct}%</span></div>` : ""}
        </div>` : ""}
        <div class="detail-actions">
          <button class="btn cmp-detail ${pinned && pinned.has(mon.slug) ? "on" : ""}" data-pin="${mon.slug}" data-pin-icon title="Pin — stays on top of the roster through any filters">${pinned && pinned.has(mon.slug) ? "📌 Pinned" : "📌 Pin"}</button>
          <button class="btn cmp-detail" data-cmp="${mon.slug}" data-cmp-icon>＋ Compare</button>
          <button class="btn cmp-detail" data-team="${mon.slug}" data-team-icon>＋ Team</button>
        </div>
      </div>
    </div>

    <nav class="detail-tabs" role="tablist" aria-label="Pokémon detail sections">${DETAIL_TABS.map(key => `<button id="detail-tab-${key}" role="tab" aria-selected="${tab === key}" ${tab === key ? `aria-controls="detail-panel-${key}"` : ""} tabindex="${tab === key ? "0" : "-1"}" data-detail-tab="${key}">${key[0].toUpperCase() + key.slice(1)}${key === "moves" ? `<small>${moves.length}</small>` : ""}</button>`).join("")}</nav>
    <div class="detail-tab-panel" id="detail-panel-${tab}" role="tabpanel" aria-labelledby="detail-tab-${tab}" tabindex="0">
    ${tab === "overview" ? `
    <div class="overview-stats">
      <section class="overview-values">
        <div class="overview-stat-head"><h4>Stats</h4><button class="btn-sm" id="detail-edit-build" data-lab-toggle aria-expanded="${statEditorOpen}" aria-controls="detail-build-editor">${statEditorOpen ? "Close editing" : "Edit build"}</button></div>
        <p class="build-assumptions">Lv50 · <span data-build-nature>${spreadNature ? `${escapeHtml(spreadNature[0].toUpperCase() + spreadNature.slice(1))} Nature` : "Neutral Nature"}</span> · <span data-build-points>${pointsUsed(sp)}/66 points</span> · before battle modifiers</p>
        ${renderStatSummary(mon, sp, spreadNature)}
      </section>
      <section class="detail-ehp">
        <h4>Effective HP <span class="muted">Lv 50</span></h4>
        ${renderEhpCards(mon, sp, spreadNature)}
      </section>
    </div>
    <section class="stat-lab" id="detail-build-editor" ${statEditorOpen ? "" : "hidden"}>
      <div class="lab-head"><h4>Edit build</h4><span class="lab-hint">66 points · max 32 per stat · values update live</span></div>
      <label class="meta-lab-nature">Nature <select class="cl-sel" id="detail-lab-nature" data-lab-nature><option value="">Neutral / not selected</option>${NATURES.map(n => `<option value="${n}" ${spreadNature === n ? "selected" : ""}>${escapeHtml(n)}</option>`).join("")}</select></label>
      ${renderStatRows(mon, sp, spreadNature)}
      <button class="btn-sm" data-lab-to-team>Apply these points and Nature to Team Builder</button>
    </section>
    ${renderOverviewSpeed(mon, data, sp, spreadNature, detailSpeed)}
    <details class="detail-visualization"><summary>Radar &amp; stat context</summary><div class="detail-radar">${renderRadar(e.disp, e.eff, { max })}<div class="radar-legend"><span><i class="lg-raw"></i> Uninvested ${statMode === "base" ? "base" : "Lv50"}</span><span><i class="lg-eff"></i> Cleaned ranking</span></div></div>${renderBaseStatContext(mon, data)}</details>

    <section class="detail-ab">
      <h4>Abilities</h4>
      <div class="ab-list">${abilities}</div>
    </section>
    <section class="detail-sim">
      <h4>Similar Pokémon</h4>
      <div class="sim-list">${similar}</div>
    </section>` : ""}

    ${tab === "meta" ? renderMetaUsage(mon, data, metaLimits, { view: detailMetaView === "teams" ? "teams" : "meta", teamKind: metaTeamKind, teamId: metaTeamId }) : ""}

    ${tab === "moves" ? `
    <section class="detail-moves">
      <p class="learnset-note ${mon.learnset?.status === "verified" ? "muted" : "learnset-warning"}">${learnsetNotice(mon)} <a href="learnset-report.json" target="_blank" rel="noopener noreferrer">Source report</a></p>
      <div class="dm-head">
        <h4>Moves <span class="muted">${moves.length}</span></h4>
        <input class="mv-search" type="search" placeholder="Filter moves…" autocomplete="off">
        <button class="btn-sm dm-browse" data-browse-moves="${mon.slug}" title="Open the Moves tab filtered to this Pokémon">↗ Open in Moves</button>
      </div>
      <div class="dm-scroll">
        <table class="dm-table" data-dsort="type" data-ddir="asc">
          <thead><tr>
            <th class="sortable" data-dsort="name">Move</th>
            <th class="sortable" data-dsort="type">Type</th>
            <th class="sortable" data-dsort="class">Cat</th>
            <th class="num sortable" data-dsort="power">Pow</th>
            <th class="num sortable" data-dsort="count">#</th>
          </tr></thead>
          <tbody class="mv-list">${moveList}</tbody>
        </table>
      </div>
    </section>` : ""}
    </div>
  </div>`;
}
