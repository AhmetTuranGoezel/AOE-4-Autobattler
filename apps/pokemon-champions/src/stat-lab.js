// The build editor and the shared Level 50 math used by the app.
//
// eHP at Lv50: Physical = HP·Def, Special = HP·SpD. They share HP, so "Mixed" is
// their harmonic mean — effective HP against an equal physical+special mix.
import { STAT_KEYS, STAT_LABELS, statsFor } from "./effective-stats.js";
import { statColor } from "./table.js";
import { escapeHtml, natureMultiplier } from "./set-model.js";

export const POOL = 66;   // total points to distribute
export const CAP = 32;    // most points one stat can take
export const BULK_KEYS = ["hp", "def", "spd"];  // the stats that move eHP
const SCALE = 255;        // bar scale (a maxed Lv50 stat stays under 100%)

export const emptySpread = () => ({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
const used = (spread) => STAT_KEYS.reduce((s, k) => s + (spread[k] || 0), 0);
export const pointsUsed = used;
// Allocate on one row only. A missing spread is not materialized by reading its limit.
export const maxStatPoints = (spread, key) => Math.max(0, Math.min(CAP, POOL - used(spread || {}) + (spread?.[key] || 0)));
export const legalStatPoints = (spread, key, value) => Math.max(0, Math.min(maxStatPoints(spread, key), Math.trunc(Number(value)) || 0));
// A numeric-keypad text field exposes its caret to retainRenderFocus. Native
// number inputs don't expose selectionStart, so repainting between "1" and "7"
// can reverse the digits. Use for editors that rebuild their results live.
export const exactPointInput = (spread, key) =>
  `type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" role="spinbutton" aria-valuemin="0" aria-valuemax="${maxStatPoints(spread,key)}" aria-valuenow="${spread?.[key] || 0}"${spread ? "" : ' aria-valuetext="Not set"'}`;
export function bindExactPointKeys(root, selector) {
  root.addEventListener("keydown", (e) => {
    if (!e.target.matches(selector) || !["ArrowUp","ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    e.target.value = Math.max(0, (Number(e.target.value) || 0) + (e.key === "ArrowUp" ? 1 : -1));
    e.target.dispatchEvent(new Event("input", { bubbles:true }));
  });
}
// Shared presentation of an ordinary Lv50 build, before battle/item/stage effects.
export function statValues(mon, spread = emptySpread(), nature = null) {
  const lv = statsFor(mon, "lv50");
  return Object.fromEntries(STAT_KEYS.map(k => [k, Math.floor((lv[k] + (spread?.[k] || 0)) * natureMultiplier(nature, k))]));
}
export function renderStatSummary(mon, spread = emptySpread(), nature = null, { compact = false } = {}) {
  const values = statValues(mon, spread, nature);
  return `<div class="stat-summary${compact ? " compact" : ""}" aria-label="Calculated Level 50 stats">
    ${compact ? "" : '<div class="stat-summary-head"><span>Stat</span><span></span><span>Base</span><span>Lv50</span></div>'}
    ${STAT_KEYS.map(k => `<div class="stat-summary-row" data-stat-row="${k}"><span>${STAT_LABELS[k]}</span>${compact ? "" : `<span class="stat-summary-bar"><i style="width:${Math.min(100, values[k] / 255 * 100)}%;background:${statColor(values[k], 255)}"></i></span><span class="stat-summary-base">${mon.stats[k]}</span>`}<b data-stat-current="${k}">${values[k]}</b></div>`).join("")}
  </div>`;
}
const sep = (x) => Math.round(x).toLocaleString("en-US");
const fmtDelta = (value, base) => { const d = Math.round(value - base); return d > 0 ? `+${sep(d)}` : ""; };
const barPct = (v) => Math.max(0, Math.min(100, (v / SCALE) * 100));

// Effective-HP figures for a mon under a given point spread (Lv50 stats + points).
export function ehpValues(mon, spread, nature = null) {
  const lv = statsFor(mon, "lv50");
  const hm = (p, s) => (p + s ? (2 * p * s) / (p + s) : 0);
  const at = (h, d, s) => {
    const hp = lv.hp + h, def = Math.floor((lv.def + d) * natureMultiplier(nature, "def")), spd = Math.floor((lv.spd + s) * natureMultiplier(nature, "spd"));
    return { hp, def, spd, phys: hp * def, spec: hp * spd, mixed: hm(hp * def, hp * spd) };
  };
  const cur = at(spread.hp || 0, spread.def || 0, spread.spd || 0);
  cur.base = at(0, 0, 0);
  return cur;
}

// The eHP optimizer OWNS the bulk stats (HP/Def/SpD) and re-derives them for the
// chosen metric every time it's clicked, while KEEPING the user's offensive
// investment (Atk/SpA/Speed). So Physical→Special→Mixed can be switched freely, and
// the budget left for bulk is whatever isn't already spent on offense.
export function optimizeSpread(mon, metric, current = emptySpread(), nature = null) {
  const lv = statsFor(mon, "lv50");
  const atk = current.atk || 0, spa = current.spa || 0, spe = current.spe || 0;
  const rem = POOL - (atk + spa + spe);   // points available for HP/Def/SpD
  const score = (h, d, s) => {
    const hp = lv.hp + h, phys = hp * Math.floor((lv.def + d) * natureMultiplier(nature, "def")), spec = hp * Math.floor((lv.spd + s) * natureMultiplier(nature, "spd"));
    if (metric === "phys") return phys;
    if (metric === "spec") return spec;
    return phys + spec ? (2 * phys * spec) / (phys + spec) : 0;  // mixed (harmonic mean)
  };
  let best = { h: 0, d: 0, s: 0, v: -1 };
  for (let h = 0; h <= Math.min(CAP, rem); h++) {
    for (let d = 0; d <= Math.min(CAP, rem - h); d++) {
      const s = Math.min(CAP, rem - h - d);
      const v = score(h, d, s);
      if (v > best.v) best = { h, d, s, v };
    }
  }
  return { ...emptySpread(), atk, spa, spe, hp: best.h, def: best.d, spd: best.s };
}

// --- the three eHP cards (live region; updated by tick, never re-rendered) ---
function ehpCard(label, cls, value, base, hint) {
  return `<div class="ehp-card ${cls}" title="${hint}">
    <span class="ehp-lab">${label}</span>
    <span class="ehp-num"><b class="ehp-val">${sep(value)}</b><span class="ehp-delta">${fmtDelta(value, base)}</span></span>
  </div>`;
}
export function renderEhpCards(mon, spread, nature = null) {
  const v = ehpValues(mon, spread, nature);
  return `<div class="ehp-cards">
    ${ehpCard("Physical eHP", "phys", v.phys, v.base.phys, "HP × Def — survival vs physical hits")}
    ${ehpCard("Special eHP", "spec", v.spec, v.base.spec, "HP × Sp.Def — survival vs special hits")}
    ${ehpCard("Mixed eHP", "mixed", v.mixed, v.base.mixed, "Effective HP vs an equal physical+special mix (harmonic mean)")}
  </div>`;
}

const shortStat = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe", bst: "BST" };
function standing({ rank, bottomRank, total } = {}) {
  if (!rank || !bottomRank || !total) return "—";
  const top = rank <= bottomRank, pct = Math.max(1, Math.ceil(100 * (top ? rank : bottomRank) / total));
  return `${top ? "Top" : "Bottom"} ${pct}%`;
}

// The same six rows carry both immutable species context and the editable build.
export function renderStatRows(mon, spread, nature = null, context = []) {
  const values = statValues(mon, spread, nature);
  const byKey = new Map(context.map(row => [row.key, row]));
  const rows = STAT_KEYS.map(key => {
    const row = byKey.get(key), raw = mon.stats[key], name = shortStat[key];
    return `<tr class="stat-summary-row" data-stat-row="${key}">
      <th scope="row"><abbr title="${STAT_LABELS[key]}">${name}</abbr></th>
      <td class="ws-base">${raw ?? "—"}</td>
      <td><div class="ws-profile"><span class="ws-bar" aria-hidden="true"><i style="width:${barPct(raw || 0)}%"></i>${row?.median != null ? `<b style="left:${barPct(row.median)}%" data-base-median="${row.median}"></b>` : ""}</span><small data-stat-standing title="Base stat rank ${row?.rank ?? 'unknown'} of ${row?.total ?? 0}; median ${row?.median ?? 'unknown'}">${standing(row)}</small></div></td>
      <td><span class="ws-step point-control"><button type="button" class="point-limit" data-pt-clear="${key}" aria-label="Clear ${STAT_LABELS[key]} points">0</button><button type="button" data-pt-step="${key}" data-dir="-1" aria-label="Decrease ${STAT_LABELS[key]} points">−</button><input class="pt-num" type="number" inputmode="numeric" min="0" max="${maxStatPoints(spread,key)}" value="${spread[key] || 0}" data-pt-num="${key}" aria-label="${STAT_LABELS[key]} points"><button type="button" data-pt-step="${key}" data-dir="1" aria-label="Increase ${STAT_LABELS[key]} points">+</button><button type="button" class="point-limit" data-pt-max="${key}" aria-label="Maximize ${STAT_LABELS[key]} points">Max</button></span></td>
      <td class="ws-result"><b data-stat-current="${key}">${values[key]}</b><small aria-label="Attainable level 50 range">${row?.range?.join("–") || "—"}</small></td>
    </tr>`;
  }).join("");
  const bst = STAT_KEYS.reduce((s,k) => s + (mon.stats[k] || 0), 0);
  const allValues = Object.values(values).reduce((a,b) => a+b, 0), total = byKey.get("bst");
  const pointAllocation = mon.usage?.spread;
  return `<table class="ws-stat-table" aria-label="Base stats and editable level 50 build">
    <thead><tr><th scope="col">Stat</th><th scope="col">Base</th><th scope="col">Roster rank</th><th scope="col">Points</th><th scope="col">Lv50</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th scope="row">Total</th><td class="ws-base">${bst}</td><td><small data-stat-standing>${standing(total)}</small></td><td class="ws-total-points"><span data-points-used>${used(spread)}</span> / ${POOL}</td><td class="ws-result"><b data-build-total>${allValues}</b></td></tr></tfoot>
  </table>
  <div class="meta-help ws-source-notes lab-source-notes" id="stat-lab-info" popover role="dialog" aria-labelledby="stat-info-title"><h3 id="stat-info-title">Reading the stats</h3>
    <p>Bars show raw base stats on the same 0–255 scale; each notch marks the roster median. Top and bottom percentages use shared ranks among available forms. The range under each Lv50 value is that stat’s minimum and maximum, not a single build.</p>
    <p>Allocate up to 32 points per stat and 66 total. Lv50 values include Nature, before items, abilities or field effects.</p>
    ${pointAllocation ? `<h3>Featured-set allocation</h3><p class="lab-meta-note">Modal investment by stat. The percentage is its share of all allocated points, not the frequency of a spread. PokéBase ${escapeHtml(mon.metaRegulation || "snapshot")}, ${escapeHtml(mon.metaUsage?.fetchedAt?.slice(0,10) || "date unknown")}.</p><div class="ws-source-points">${STAT_KEYS.filter(k => pointAllocation[k]).map(k => `<span class="pt-meta">${shortStat[k]} +${+pointAllocation[k][0]} · ${+pointAllocation[k][1]}%</span>`).join("")}</div>` : ""}
    <button class="btn-sm" popovertarget="stat-lab-info" popovertargetaction="hide">Done</button>
  </div>`;
}

// Patch values in place so repeated key presses and number edits keep focus.
export function tickStatLab(root, mon, spread, nature = null) {
  const values = statValues(mon, spread, nature), u = used(spread);
  const set = (selector, value) => root.querySelectorAll(selector).forEach(el => { el.textContent = value; });
  set("[data-build-points]", `${POOL-u} left`);
  set("[data-points-used]", u);
  set("[data-build-total]", Object.values(values).reduce((a,b) => a+b, 0));
  for (const k of STAT_KEYS) {
    set(`[data-stat-current="${k}"]`, values[k]);
    const input = root.querySelector(`[data-pt-num="${k}"]`), pts = spread[k] || 0;
    if (input) {
      input.max = maxStatPoints(spread, k);
      if (+input.value !== pts || (!input.value && root.ownerDocument?.activeElement !== input)) input.value = pts;
    }
  }
  const ehp = ehpValues(mon, spread, nature);
  for (const k of ["phys","spec","mixed"]) {
    set(`.ehp-card.${k} .ehp-val`, sep(ehp[k]));
    set(`.ehp-card.${k} .ehp-delta`, fmtDelta(ehp[k],ehp.base[k]));
  }
}
