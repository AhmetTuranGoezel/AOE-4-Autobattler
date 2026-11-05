# ARC Field Guide

Static Owl Tools app at `apps/architzones/index.html`. No build step or server
API is needed in production. Three.js and its license are vendored locally;
models, textures and data load without third-party network requests.

All 25 inspection models in the pinned archive are available on demand. Search
the ARC selector to find a machine. Frigate Cannon is listed as unavailable
because the archive supplies stats but no model.

The initial part filter is **Parts with model geometry**, and the initial
display is **Hitzone colors**. The All parts filter still exposes every socket,
proxy and record without geometry. Hover a model surface or part-list button
to see a shot preview for the current weapon, distance and projectile count.
Keyboard focus also opens the card; Escape dismisses it. Hover does not change
selection and is disabled while dragging or using touch camera gestures.
Unavailable values remain unknown, and explosive previews show both scenarios.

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
The UI builds its ARC selector from `data/catalog.json`; no viewer changes are
needed for another compatible rigid-part model.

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

`breakDamage` is extra part-break damage, separate from `partHp` and shot damage.
Conditional health-group destruction has its own `destructionDamage` and trigger.
In particular, Leaper's core group has a configured 1000 damage event; it is not
1000 damage on every shot. Wasp's five published group rules explicitly configure
zero destruction damage. An unknown part-break bonus is not replaced by these
group values, nor is a group value's destination inferred from an empty query.

Damage calculations support Anvil, Ferro, Kettle, Rattler, Il Toro and Hullcracker
in explicitly labeled standard level-I configurations. Physical calculations use
the actual weapon's base damage, armor/weak-point modifiers, projectile count,
and exported falloff curves. Unavailable native defaults are explicitly labeled
as maintainer-reported; the underlying script cache is not published. Unsupported
curve extrapolation returns unknown. Hullcracker offers the two recovered
explosive-setting branches at full exposure; neither is claimed to be the live
setting. Shooter distance is not treated as blast exposure.

Reference hits to configured HP are conditional arithmetic, not a verified break
time. Actual shots-to-break, downstream frame transfer, and whole-machine STK
remain unavailable where health-pool and runtime rules are missing. Frame-tagged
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
node --test apps/architzones/tools/combat.test.mjs apps/architzones/tools/shot-tooltip.test.mjs
python apps/architzones/tools/browser_check.py
```

The Python tests exercise query semantics, lossless migration, primary health
rules, conditional zero-valued events, and full record coverage. Node checks all
GLB nodes/primitives, direct damage against independent source examples, falloff,
pellets, unknown-vs-zero, frame separation, explosive scenarios and pointer guards.
The browser harness blocks external network requests, physically clicks every
selectable part, exercises controls and mobile touch, and writes screenshots plus
`verification/browser-results.json`. Reports cover published named records and
render surfaces; they do not establish unexported runtime behavior or collision.

See `verification/REPORT.md` for coverage, screenshots, validation and specific
gaps. See `CREDITS.md` for requested asset attribution and ownership.
