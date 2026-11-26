# ARC Field Guide

Static Owl Tools app at `apps/architzones/index.html`. No build step or server
API is needed in production. Three.js and its license are vendored locally;
models, textures and data load without third-party network requests.

All 25 inspection models in the pinned archive are available on demand. Search
the ARC selector to find a machine. Frigate Cannon is listed as unavailable
because the archive supplies stats but no model.

The compact toolbar selects ARC, weapon and configuration. The desktop dashboard
places the model beside pinned target/results, with sortable weapon comparisons
directly underneath. Mobile retains the model and selected result and provides
a one-tap comparison link. Hover previews a different target with a gold outline;
the pinned target has a white outline. Analysis colors are lighting-independent,
with directional shading for shape. Cards do not have a word-count limit.

Parts is a closed searchable drawer. It lists model parts unless Include
technical parts is checked. Grouped components remain individually selectable;
the grouping never claims shared health. Show weak points outlines explicit
WeakPoint/Critical assignments without removing armor.

One channel selector changes the color map, not the weapon's ammunition.
Model tools contains visual-only isolation, hiding, peek under armor, cutaway,
separated view and materials. On a selected armor plate, **Remove plate**
changes the target setup instead. With an aim line it selects the next mapped
surface; directory selection never invents an aim line. Undo and Restore armor
reverse setup edits without applying damage or triggering destruction rules.
Basic camera controls stay visible. Camera state is remembered per ARC and reset
fits the complete model to the viewport.

Guide opens the existing machine-specific guide. Details is the
single entry for formulas, technical records, source provenance, calculator and
field notes. All these disclosures start closed; selection never opens them.
`src/machine-guides.mjs` owns the source-grounded advice; `src/dashboard.mjs`
owns results, placement controls, rankings, burn charts and saved setups.
Analysis options gates passthrough, sampled blast coverage and burn independently.
With all three off, selecting a part only needs a normal pick and direct damage.
Reference comparisons do not use the placed blast's exposure. Burn contact is
an explicit assumption, not an automatic consequence of selecting a launcher.
`src/spatial-combat.mjs` and `src/weapon-performance.mjs` are pure calculation
modules. Full weapon extraction evidence loads only when Details is opened.

Bullet responses use the actual weapon's modifiers, not an ammo-tier factor.
Distance and projectile counts affect direct-hit results, not the
resistance map. Explosive live settings remain unknown; OFF/ON are explicitly
labeled inspection scenarios. Indestructible is a destruction tag, not proof
of zero surface damage or zero machine-health transfer.

**Peek under armor** hides Armor-class surfaces for inspection only. It does not
destroy the component underneath. Gameplay previews hide only the explicit
targets of recovered threshold rules; parentage, visualization removal settings
and break-off probability are never used to invent a destruction sequence.

## Run

From the repository root:

```powershell
python -m http.server 8080
```

Open `http://localhost:8080/apps/architzones/`. Double-clicking the HTML file
does not allow the required module/data fetches. The existing Hub link and
app URL are preserved. Other apps and root dependencies are untouched.

## Reproduce

Requires Python 3, Node, Blender 5.2+ and internet access for the initial
download. Browser verification additionally requires Python Playwright and
Chrome (already available in this workspace). Override `CHROME_PATH` if needed.

```powershell
python apps/architzones/tools/rebuild.py --browser
```

To use the already downloaded inputs without network access:

```powershell
python apps/architzones/tools/rebuild.py --offline --browser
```

Pass `--blender "C:/path/to/blender.exe"` if Blender is elsewhere. Individual
steps are also available: `fetch_upstream.py`, `export_catalog.py` and
`export_model.py` (inside Blender), `build_data.py`, `test_import.py`,
`combat.test.mjs` and `shot-tooltip.test.mjs`. `audit_models.py` independently
inventories all Default assembly components; `inspect_model.py`
produces a read-only object/material/text inventory inside `.cache/inventory`.
All temporary upstream binaries remain in the app's ignored `.cache/` folder.
The exported GLBs and normalized data are committed production assets.

## Add Another ARC

Add the upstream machine name to `ARCS` in `tools/arc_registry.py`.
The source must include an inspection `.blend` and its game
exports. Run the pipeline and review its generated coverage report, unknowns,
source warnings and source-version differences before considering it supported.
Extend `part_name()` for any gameplay labels that need hand interpretation.
Add a source-grounded entry to `MACHINE_GUIDES` in `src/machine-guides.mjs`.
Review each highlight pattern against actual geometry and distinguish unknown
exposure/takedown conditions. The guide coverage test rejects empty targets.
The UI builds its alphabetical picker from `data/catalog.json`; no rendering
changes are needed for another compatible rigid-part model.

Tick's visual regions explicitly reference the shared static Frame configuration
instead of claiming independent limb HP. Hydra's separate base component is
included; its missing combat assignments remain unknown and gray.

The exporter reads the actual rigid vertex groups. Each face must have one
unambiguous owner; mixed ownership or non-rigid weights fail the export.
One logical part may have several material primitives. It exports the posed
shape, original UVs, and reconstructed materials, then checks face coverage.
Every Default assembly component is included, including Hydra's separate base
rig. Cross-component identifier collisions stop the export for explicit review.
Textures use WebP at up to 1024 pixels. Shader conversion is an approximation,
with Blender's sampler warning documented in the verification report.
Unsupported emission is disabled to avoid packed texture channels appearing as
green/violet glow. Native glow effects are not reproduced in the browser.
Do not infer collision hitboxes or gameplay covering relationships from these
rendered surfaces. Model-layer removal and explosion offsets are inspection aids.

## Evidence Model

`data/upstream-lock.json` pins commit
`21d92d55cba888658b4751547029cc4947f60733` and records upstream Git blob hashes.
Downloads verify those hashes. The upstream README labels stats as 2.4.0 Steam,
CL1438640; embedded model metadata says `Unpack_2.2.0`. Both are shown in the
interface. Individual exports lack a trustworthy per-property build stamp.

`data/{arc}.json` contains every normalized record, rule matches, resistance
assignments, group memberships/events, chain destruction, source properties,
version references and unknowns. Exported primary data outranks the model's
embedded analysis and Markdown. Health query streams are decoded as hierarchical
UE gameplay tag queries, including nested ANY/ALL/NONE expressions. Differing
simultaneously matching HP assignments remain null if precedence is unavailable.
Source decoder warnings remain visible. No large-HP heuristic declares a part
indestructible.

`data/evidence/` retains the cited game exports and interpretation pages as
unchanged bytes, with Git blob hashes verified against the source lock. Focused
tests run on a fresh checkout using these local files; the large Blender input
cache is only required when re-exporting models or rebuilding normalized data.

Weapon ammo categories and ARC penetration ratings are imported from the actual
level-I `DA_UIMetaData_*` records: `TinyIcon.AssetPathName` and the
`ID_ITEMSTATS_STATIC_ARCARMOREFFICIENCY` trait's `DescriptionText.SourceString`.
Available UI exports are retained with pinned Git blob verification. Unlevelled
weapons use their actual display record; absent penetration labels remain null.
These displayed labels are distinct from numeric `AiArmorDamageMultiplier` and
`AiWeakpointDamageMultiplier` properties used by the calculation.

`breakDamage` is extra part-break damage, separate from `partHp` and shot damage.
Conditional health-group destruction has its own `destructionDamage` and trigger.
In particular, Leaper's core group has a configured 1000 damage event; it is not
1000 damage on every shot. Wasp's five published group rules explicitly configure
zero destruction damage. An unknown part-break bonus is not replaced by these
group values, nor is a group value's destination inferred from an empty query.

The importer includes 26 weapons and 181 exported/quality configurations, including
Amplified incendiary launchers. `weapon_catalog.py` follows class/default-object
inheritance and component templates, retains raw effects/targeting/reload inputs,
and distinguishes active baked modifiers from disabled stale deltas. Anvil's
quality RPM adjustment is additive; Il Toro, Vulcano and Hullcracker use
maintainer-recovered fractional operations. Missing graph bytecode stays a gap;
unambiguous maintainer upgrade calculations are labeled secondary evidence.
Physical calculations use
the actual weapon's base damage, armor/weak-point modifiers, projectile count,
and exported falloff curves. Unavailable native defaults are explicitly labeled
as maintainer-reported; the underlying script cache is not published. Unsupported
curve extrapolation returns unknown. Dolabra's missing HitsForFullDamage consumer
blocks its pellet-total calculation. Both recovered explosive-setting branches
remain explicitly labeled scenarios, not a confirmed live setting.

Clicking records an assembly-space point and view direction. Shot lines report
ordered logical recipients, deduplicating material primitives, repeated triangle
intersections and verified shared Frame bindings. Jupiter's 0.75 penetration
attenuation is separate from its 0.4 armor propagation. Later geometric hits
receive numeric damage only when the eligibility-estimate option is enabled.

Blast placement is movable on X/Y/Z. The estimate uses 24 area-weighted triangle
samples per primitive, distance falloff and render-mesh ray occlusion. Inner
curve extrapolation assumes a constant first key. Radius is the documented 1 m
effect radius, never projectile radius or visual/physics effect size. A Blender
unit audit records the metric scene and 0.01 rigs; model/game calibration remains
estimated (editable units/m). Occlusion and native target aggregation are not
claimed exact. The separate simulation meshes never inherit hide/isolate,
cutaway or exploded inspection changes. Clicking an offset inspection surface
maps the impact back to its original assembly position.

Burn charts distinguish impact, blast and periodic status damage. Launcher fire
lasts 4 s, applies every 0.5 s, and the status ticks 1.125 thermal every 0.1 s for
1.5 s. Small bullet burns use their own 0.5/tick and 2 s configuration. There is
no immediate damage tick. One stack per target is enforced; overlapping
applications refresh rather than multiply full burns. Continuous contact, one
ARC recipient, duration refresh and exclusive expiry are explicit scenarios:
the omitted native defaults/recipient consumer are unavailable. Hit effects
with bIgnoreHitDamageMultipliers=true bypass the part multiplier for that effect,
not the ordinary bullet. The UI allows a refresh/no-refresh comparison.

Weapon rankings are selected-target, not universal tiers. Firing DPS is provided
only for ordinary established cadence; charge, burst and one-round scheduling
are not inferred from raw RPM. Exact reload-cycle consumers remain unresolved,
so sustained DPS is unavailable. Magazine potential assumes unchanged surfaces
and all configured pellets hitting; incendiary rows contain blast/impact only,
not a full burn multiplied by magazine capacity. Up to four placements can be
saved locally with weapon, pellets, aim, plate removals and analysis settings.
Loading a setup restores the ARC first, then recomputes results.

Reference hits to configured HP are conditional arithmetic, not a verified break
time. Actual shots-to-break, downstream frame transfer, and whole-machine STK
remain unavailable where health-pool and runtime rules are missing.
`tools/audit_transfer.py` inspects inheritance, health groups and destruction
components and writes `data/transfer-audit.json`. In particular, missing
BP_ConstructableBase, C_HeavyDrone_SharedBase, HealthGroupService templates and
the unresolved downstream pool-health application prevent a verified
numeric main-health transfer factor. This is an audited source gap, not an
inference from the old hardcoded null. Frame-tagged
surfaces are identified, but a tag alone never establishes 1:1 transfer. Pellet results assume the chosen
number of projectiles hits the same current surface; destruction and retargeting
between projectiles are not simulated.

## Original Observations

`data/observations/original-arc_hitzones.json` preserves the original bytes and
the old misleading `breakHp` spelling. `arc_hitzones.json` migrates that field to
`breakDamage`, preserving all numbers, nulls, row names and notes. These values
are unverified observations with unknown date/version. The Bastion and Bombardier
canister findings of 90 are retained. Nothing overrides primary part HP.

`data/observations/review.json` individually records every negative-damage entry
and every missing-damage/zero-multiplier ambiguity, with its original cell and
reason. The app keeps all original ARC observation sets available, including
machines without an interactive model. It never labels ambiguous zeros immunity.

## Verify

```powershell
python apps/architzones/tools/test_import.py
node --test apps/architzones/tools/combat.test.mjs apps/architzones/tools/shot-tooltip.test.mjs apps/architzones/tools/damage-guide.test.mjs apps/architzones/tools/part-card.test.mjs apps/architzones/tools/spatial-combat.test.mjs apps/architzones/tools/target-setup.test.mjs
python apps/architzones/tools/browser_check.py
```

The Python tests exercise query semantics, lossless migration, primary health
rules, conditional zero-valued events, and full record coverage. Node checks all
GLB nodes/primitives, direct damage against independent source examples, falloff,
pellets, unknown-vs-zero, frame separation, explosive scenarios and pointer guards.
The browser harness exercises real WebGL on Bastion, Rocketeer and Leaper at
desktop and touch-phone sizes. It checks picking, armor removal and undo,
inspection independence, analysis call counts, burn assumptions, comparison
sorting and cross-ARC saved setups. Set ARC_TEST_URL to reuse a running site.
Current results and screenshots: `verification/target-setup/`. Older captures
in `verification/combat-dashboard/`, `simplification/` and `guide/` describe
prior layouts. Reports cover published named records and
render surfaces; they do not establish unexported runtime behavior or collision.

See `verification/COMBAT_DASHBOARD.md` for the preceding dashboard audit,
and `verification/REPORT.md` for source/model coverage and specific
gaps. See `CREDITS.md` for requested asset attribution and ownership.
