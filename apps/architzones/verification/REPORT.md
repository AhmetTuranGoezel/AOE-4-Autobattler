# ARC Viewer Verification

Scope: all **25 published inspection models** in the pinned upstream snapshot.
The app remains at `apps/architzones/`; other Owl Tools apps and root
dependencies are unchanged by this work. Frigate Cannon has a stats page but
no supplied inspection model, so it is explicitly listed as unavailable.

## Behavior

The latest visual simplification, fresh Hydra default/selected/hover captures,
and current browser checks are documented in [SIMPLIFICATION.md](SIMPLIFICATION.md).
The directory, comparison, tools and guide start closed; formulas, calculator,
field notes and technical records are all behind More details. The coverage
below is unchanged.

The defaults are **Parts with model geometry** and **Damage multiplier**.
The alphabetical searchable ARC picker overlays the workspace without moving
it. Weapon and damage-type controls sit beside the model. Original materials
and resistance-class colors remain available. Repeated parts are grouped by
region and comparable settings, never assumed to share a health pool.

Hover cards show the multiplier, practical role, weapon/ammo/penetration when
relevant, local HP and at most one established consequence. Click/tap pins the
persistent comparison. Keyboard focus and Escape are supported; dragging and
touch do not create hover cards. Absolute damage and range are optional advanced
calculations. Technical records remain in details.

See [damage-guide refactor validation](GUIDE-REFACTOR.md) for navigation,
comparisons, the Rocketeer audit and matched before/after screenshots.

## Coverage

| ARC | Game records | Visible parts | Source faces mapped |
| --- | ---: | ---: | ---: |
| Bastion | 54 | 46 | 63,540 |
| Wasp | 21 | 11 | 13,211 |
| Snitch | 16 | 9 | 28,249 |
| Leaper | 65 | 60 | 49,118 |
| Bombardier | 55 | 47 | 74,326 |
| Bully | 64 | 56 | 38,862 |
| Comet | 31 | 30 | 18,715 |
| Fireball | 11 | 9 | 8,896 |
| Firefly | 30 | 20 | 17,807 |
| Hornet | 25 | 15 | 13,885 |
| Hydra | 29 | 22 | 8,575 |
| Matriarch | 123 | 96 | 181,757 |
| Pop | 5 | 4 | 4,428 |
| Queen | 111 | 87 | 166,289 |
| Reclaimer | 10 | 5 | 12,670 |
| Rocketeer | 44 | 37 | 29,416 |
| Sentinel | 9 | 7 | 15,630 |
| Shredder | 30 | 22 | 13,846 |
| Skulker | 22 | 21 | 7,350 |
| Spotter | 13 | 4 | 10,650 |
| Surveyor | 38 | 31 | 16,828 |
| Tick | 2 | 19 | 4,126 |
| Turbine | 85 | 78 | 75,810 |
| Turret | 6 | 3 | 5,660 |
| Vaporizer | 62 | 47 | 53,089 |
| Total | 961 | 786 | 932,733 |

All source faces in the independent [assembly inventory](../data/model-inventory.json)
are accounted for, including Hydra's second Default rig. There are 1,009 total
normalized records, including visual regions, sockets and model-only structures;
772 have an independently assigned configured local HP value. Zero source
surfaces or named game records are omitted from the normalized catalog.
This is record and geometry coverage, not recovered collision/runtime coverage.
Per-machine source warnings, unknowns and mapping records are linked from the
viewer's Sources, versions & coverage panel and [catalog](../data/catalog.json).

## Checks

The original 25-model mapping pass checked 786 surfaces. Current interaction
results are recorded in [the simplification report](SIMPLIFICATION.md) and
[browser results](simplification/results.json), separately from earlier UI captures.

```powershell
python apps/architzones/tools/test_import.py
node --test apps/architzones/tools/combat.test.mjs apps/architzones/tools/shot-tooltip.test.mjs apps/architzones/tools/damage-guide.test.mjs apps/architzones/tools/part-card.test.mjs
python apps/architzones/tools/browser_check.py
```

There are **15 Python checks** and **37 Node checks**. These cover source Git
blob hashes, lossless observation migration, all GLB nodes/primitives, all
Default assembly components, tag queries, static components, shared-frame
bindings, conditional group destruction, actual weapon modifiers, falloff,
pellets, unknown versus zero, explosive alternatives, tooltip escaping and
placement. Physical damage agrees with 30 independently maintained examples
across five actual weapons.

The browser harness checks every selectable surface with actual pointer input,
verifies hover does not change selection, then clicks it. It also checks
assembled-model picking, the defaults, All parts access, tooltip placement and
Escape dismissal, search, isolation, hide/show, restore, cutaway, camera controls,
drag protection, mobile touch and rapid ARC switching. External requests are
blocked. [Browser results](simplification/results.json) enumerate the exact part IDs,
interaction checks and any browser/HTTP errors. `--arc <id>` runs a focused pass.

## Screenshots

Current before/after desktop and mobile analysis captures are in
`verification/guide/`, linked from [the refactor report](GUIDE-REFACTOR.md).
`verification/screenshots/` retains the original model-import inspection pass
as historical geometry/material evidence, not screenshots of the refactored UI.

## Sources And Limits

Upstream: [Teralix42/ArcRaidersAssets at commit 21d92d55](https://github.com/Teralix42/ArcRaidersAssets/tree/21d92d55cba888658b4751547029cc4947f60733).
The [source lock](../data/upstream-lock.json) contains full commit
`21d92d55cba888658b4751547029cc4947f60733` and per-file Git blob hashes. Stats
are labeled **2.4.0 Steam / CL1438640**; all inspection models identify
**Unpack_2.2.0**. Values are imported from the current pinned game exports;
the model's older inspector is secondary comparison evidence. 143 cited exports
and interpretation pages are preserved in the [local evidence index](../data/evidence/index.json).

- **Unknown combat definitions:** Hydra's base covers and Main geometry are
  included, with unknown HP/resistance where combat definitions are absent.
  Unknown surfaces stay gray; no normal/immune classification is fabricated.
- **Shared visual regions:** Tick has one static Frame configuration with
  10 HP, displayed across 19 visual regions. Those regions have no independent
  limb HP. Tick's missing resistance assignment remains unknown, so damage
  calculations are unavailable rather than guessed.
- **Part versus machine damage:** frame propagation and most independent/shared
  pool behavior remain unresolved. A frame tag alone does not establish 1:1
  damage transfer. Actual shots to break and whole-machine STK are unavailable.
  Reference hits to configured HP are explicitly conditional arithmetic.
- **Extra damage:** part-break bonuses, ordinary shot damage and conditional
  group destruction are separate. Bastion's rear canister has 450 configured
  part HP and an unverified user observation of 90 extra Break DMG. Leaper's
  core group configures a 1000-damage destruction event; Wasp's five subgroup
  rules explicitly configure zero destruction damage. These are not added to
  every shot and their unresolved parent destinations are not guessed.
- **Recovered formulas:** the maintainer cites a script-cache hash and recovered
  symbols, but the underlying cache is not published. Formula/native-default
  interpretation is labeled. The live explosive-squish setting is unknown;
  Hullcracker shows separately labeled full-exposure off/on scenarios.
- **Supported weapon settings:** six named weapons in standard level-I
  configurations. Attachments, skills, Amplified variants and other levels
  remain unsupported. Unsupported falloff/exposure calculations stay unknown.
- **Geometry and shading:** rendered surfaces are not exact collision hitboxes.
  Cutaway, armor removal and exploded offsets are inspection aids. Browser
  shading approximates reconstructed Unreal materials; unsupported emission is
  suppressed to avoid packed texture channels appearing as colored glow.
- **Extraction gaps:** 13 machine packages carry upstream partial-decoding
  warnings. Missing native defaults, dismemberment assets and runtime rules
  remain explicit gaps. These do not justify filling missing fields with zero.

Original observations remain unchanged in the byte archive. The working dataset
renames `breakHp` to `breakDamage` while preserving values. The review retains
98 unresolved cells: five negative values and 93 missing-damage/zero-multiplier
combinations. None is silently promoted to immunity or healing.

See [README](../README.md) for the rebuild and shared ARC registry, and
[CREDITS](../CREDITS.md) for Teralix42's requested attribution and asset ownership.
