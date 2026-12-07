// Detail panel for a selected Pokemon: radar, cleaned-stat breakdown,
// abilities + moves with rarity, and "find similar".
import { statScaleMax, explainEffective } from "./effective-stats.js";
import { displayName, rarityTier, TYPE_COLORS, GEN_LABEL, formFamily, learnsetNotice } from "./data.js";
import { renderRadar } from "./radar.js";
import { findSimilar } from "./similarity.js";
import { typeBadges, ROLE_META } from "./table.js";
import { renderEhpCards, renderStatRows, pointsUsed, emptySpread, POOL } from "./stat-lab.js";
import { presentBuilds, renderMetaUsage } from "./meta-view.js";
import { NATURES, escapeHtml } from "./set-model.js";
import { renderOverviewSpeed } from "./speed-view.js";
import { baseStatContext } from "./speed-model.js";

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

function commonSpreads(mon) {
  const rows = presentBuilds(mon.metaUsage || {}).filter(row => row.index != null).slice(0, 2);
  if (!rows.length) return "";
  const labels = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
  return `<div class="ws-spreads"><div class="ws-minor-title">Common spreads <small>${escapeHtml(mon.metaRegulation || "Snapshot")}</small></div>
    <div class="ws-spread-list">${rows.map(row => {
      const points = Object.keys(labels).filter(k => row.stats[k] > 0).map(k => `${labels[k]} ${row.stats[k]}`).join(" · ") || "0 points";
      return `<button class="ws-spread-chip" type="button" data-meta-spread="${row.index}" data-overview-spread title="Apply these points; keep Nature"><span>${points}</span>${row.percent != null ? `<b>${row.percent}%</b>` : ""}</button>`;
    }).join("")}</div></div>`;
}

export function renderDetail(mon, { data, all, simCtx, statMode, spread, spreadNature, detailShiny, pinned, metaLimits = {}, detailTab = "overview", detailMetaView = "dashboard", metaTeamKind = null, metaTeamId = null, detailSpeed }) {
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
        ${tab !== "overview" ? formBar : ""}
      </div>
      <div class="detail-meta">
        <div class="detail-name" id="detail-title">${displayName(mon)} ${mon.isMega ? '<span class="mega-badge">MEGA</span>' : ""}</div>
        <div class="detail-sub">#${mon.dex} · ${GEN_LABEL(mon.gen)} · <span class="role ${role.cls}">${role.label}</span></div>
        <div class="types big">${typeBadges(mon.types)}</div>
        ${tab === "overview" ? `<div class="ws-identity-extras">${mon.weight != null ? `<span>${mon.weight} kg</span>` : ""}${mon.usagePct != null ? `<span title="PokéBase usage snapshot">Usage ${mon.usagePct}%</span>` : ""}</div>` : ""}
        <div class="detail-actions">
          ${tab === "overview" ? formBar : ""}
          <button class="btn cmp-detail ${pinned && pinned.has(mon.slug) ? "on" : ""}" data-pin="${mon.slug}" data-pin-icon title="Pin — stays on top of the roster through any filters">${pinned && pinned.has(mon.slug) ? "📌 Pinned" : "📌 Pin"}</button>
          <button class="btn cmp-detail" data-cmp="${mon.slug}" data-cmp-icon>＋ Compare</button>
          <button class="btn cmp-detail" data-team="${mon.slug}" data-team-icon>＋ Team</button>
        </div>
      </div>
    </div>

    <nav class="detail-tabs" role="tablist" aria-label="Pokémon detail sections">${DETAIL_TABS.map(key => `<button id="detail-tab-${key}" role="tab" aria-selected="${tab === key}" ${tab === key ? `aria-controls="detail-panel-${key}"` : ""} tabindex="${tab === key ? "0" : "-1"}" data-detail-tab="${key}">${key[0].toUpperCase() + key.slice(1)}${key === "moves" ? `<small>${moves.length}</small>` : ""}</button>`).join("")}</nav>
    <div class="detail-tab-panel" id="detail-panel-${tab}" role="tabpanel" aria-labelledby="detail-tab-${tab}" tabindex="0">
    ${tab === "overview" ? `
    <div class="overview-workspace">
      <section id="detail-build-editor" class="overview-lab" aria-labelledby="stat-workspace-title">
        <div class="ws-lab-heading"><h4 id="stat-workspace-title">Stats &amp; build</h4>
          <button type="button" class="meta-info" aria-label="About stats and roster percentiles" popovertarget="stat-lab-info">i</button>
          <span class="ws-reg-label">${escapeHtml(data.meta?.regulation || "Roster")} · Lv50</span>
        </div>
        <div class="ws-build-controls build-assumptions">
          <label>Nature <select id="detail-lab-nature" class="cl-sel" data-lab-nature><option value="">Neutral</option>${NATURES.map(n => `<option value="${n}" ${spreadNature === n ? "selected" : ""}>${escapeHtml(n[0].toUpperCase()+n.slice(1))}</option>`).join("")}</select></label>
          <span class="ws-point-budget">Points <b data-build-points>${POOL-pointsUsed(sp)} left</b></span>
          <button type="button" class="ws-text-btn" data-pt-reset>Reset all points</button>
        </div>
        ${renderStatRows(mon, sp, spreadNature, baseStatContext(mon, all))}
        ${commonSpreads(mon)}
        <div class="ws-bulk">
          ${renderEhpCards(mon, sp, spreadNature)}
          <div class="ws-opt"><span>Optimize bulk</span><div role="group" aria-label="Optimize effective HP">${[["phys","Physical"],["spec","Special"],["mixed","Mixed"]].map(([key,l]) => `<button type="button" data-pt-opt="${key}">${l}</button>`).join("")}</div></div>
        </div>
        <div class="ws-lab-actions"><button type="button" class="ws-action-btn" data-lab-to-team>Apply to team</button><button type="button" class="ws-text-btn" popovertarget="stat-radar">Radar &amp; ranking</button></div>
        <div id="stat-radar" class="meta-help ws-radar-help" popover role="dialog" aria-labelledby="stat-radar-title">
          <h3 id="stat-radar-title">Radar &amp; ranking</h3>
          <div class="detail-radar">${renderRadar(e.disp, e.eff, { max })}<div class="radar-legend"><span><i class="lg-raw"></i> Uninvested ${statMode === "base" ? "base" : "Lv50"}</span><span><i class="lg-eff"></i> Cleaned ranking</span></div></div>
          <p>Roster total <b>${e.bst}</b> · Cleaned <b>${e.cleaned}</b> · Excluded <b>${e.wasted}</b></p>
          <ul class="why">${explainEffective(mon, e).map(r => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
          <button type="button" class="btn-sm" popovertarget="stat-radar" popovertargetaction="hide">Done</button>
        </div>
      </section>
      ${renderOverviewSpeed(mon, data, sp, spreadNature, detailSpeed)}
    </div>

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
