# Combat Dashboard Verification

## Implemented

- Compact ARC / searchable weapon / configuration toolbar; alphabetical ARC picker.
- Model and pinned results side by side, with visible sortable weapon comparisons below.
- Searchable target drawer; explicit helper navigation/picking opt-in; individual repeated plates retained.
- Lighting-independent response colors, separate white pinned and gold hover outlines, HP bars and all five response channels.
- Assembly-space impact and adjustable direction; ordered logical-recipient intersections, not triangle-count damage.
- Movable blast with extent, surface-area sampling, occlusion and affected-part highlights/results.
- Separate blast/impact/burn components, time slider, cumulative chart and refresh scenario controls.
- Four in-memory placement comparisons, configuration/scenario/time snapshots, Load, Reset and Clear.
- 26 weapon identities and 181 quality/exported Amplified configurations, including both incendiary launchers.
- Additive vs fractional quality handling, active vs disabled baked modifiers, ambiguous mixed-operation candidates retained without picking an RPM.
- Full extraction data loads on demand through Details. Original observations and asset credits remain available.

## Evidence Snapshot

Pinned upstream: `21d92d55cba888658b4751547029cc4947f60733`.
Archive stats label: Steam 2.4.0 / CL1438640. Model metadata: `Unpack_2.2.0`.
These are not claims about the current live game. Teralix42's models/material work and upstream credits are preserved in [CREDITS](../CREDITS.md).

Source/property records: [weapon coverage](../data/weapon-coverage.json), [weapon extraction archive](../data/weapon-evidence.json), [transfer audit](../data/transfer-audit.json), [unit audit](../data/spatial-calibration.json), [source lock](../data/upstream-lock.json).
490 retained evidence files are checked against pinned Git blobs. Game exports remain primary; maintainer-recovered native defaults/graphs are labeled secondary. No observation silently overrides either.

## Coverage

| ARC | Game records | Normalized records | Geometry parts | Mapped source faces |
| --- | ---: | ---: | ---: | ---: |
| Bastion | 54 | 54 | 46 | 63,540 / 63,540 |
| Rocketeer | 44 | 44 | 37 | 29,416 / 29,416 |
| Leaper | 65 | 65 | 60 | 49,118 / 49,118 |
| Hydra | 29 | 32 | 22 | 8,575 / 8,575 |
| All 25 | 961 | 1,009 | 786 | 932,733 / 932,733 |

No unmapped named game records or exported surfaces. Model-only, nonvisual and missing-combat-assignment records remain explicit; coverage is not proof of recovered collision or runtime mechanics. All 25 data bundles were rebuilt without re-exporting or changing their GLBs.

## Verified

- 52 Node tests and 15 Python tests pass. GLB face/primitive ownership, queries, health, observations, unknown-vs-zero, damage components and ranking semantics are checked.
- 138 standard direct-damage cases match independently checked maintainer source tables. Priority examples include Anvil Armor 24 / Sturdy 16 / WeakPoint 60, and Jupiter 60 / 24 / 117.
- Tests cover zero propagation with nonzero blast, shared-pool/ray deduplication, no immediate burn tick, separate application/period timers, one-stack overlapping fires, inactive stale modifier data and mixed-order ambiguity.
- Chrome with real software WebGL and external network blocked loads all 25 models without browser or HTTP errors.
- Bastion, Rocketeer, Leaper and Hydra flows exercise selection, configuration, comparison sorting, shots, direction, penetration option, blast movement, time, saves/load/reset/clear and mobile navigation/tap/hover.
- Explicit rendered picks: Bastion canister, joint and head plate; Rocketeer thruster plate and thruster; Leaper core, body plate and indestructible-tagged upper thruster. Covered parts use inspection isolation; combat meshes remain assembled.
- Hide, isolation, cutaway and separation leave simulation transforms/results unchanged. Removing a Rocketeer cover does not remove its thruster.
- Fresh Hydra default captures use 1440x900, 1366x768 and 390x844. At 1366x768 at least three comparison rows are visible without opening a disclosure. No manual panel collapse is used for default captures.

Machine-readable browser results: [results.json](combat-dashboard/results.json).

## Estimated Or Unresolved

- Blast: 24 deterministic area-weighted triangle samples per primitive, render-mesh occlusion and constant first-key inner extrapolation. Small exposed areas can be undersampled; native sphere targeting/aggregation and actual collision are unavailable.
- Scale: the three inspected Blender scenes are metric with 0.01 rigs. The default 1 model unit/m is an editable estimate, not verified game-collision calibration. Documented 1 m effect radius is not projectile, visual-effect or force radius.
- Jupiter: 0.75 per penetrated hit is stored separately from 0.4 armor propagation. Engine eligibility/recipient identity is absent; later intersections get numbers only in the explicit eligibility-estimate scenario.
- Burn: continuous contact, one ARC recipient, first application at zero and exclusive expiry. Duration refresh and omitted ignore-hit behavior have scenario controls. PhysicsSpreadEffectWorldItem / PioneerNoAttributeDamageEffect native consumers and some defaults are unpublished. This is not verified multi-shot sustained burn DPS.
- Main-health transfer: missing BP_ConstructableBase and C_HeavyDrone_SharedBase / HealthGroupService templates, plus unpublished ConsumeDamageWithPerPartResistance, prevent a verified numeric factor. Configured armor propagation is not substituted for it.
- Timing: exact reload cycles and several charge/burst/bolt schedules remain unavailable. Sustained DPS stays unknown. Magazine values are static-surface impact/blast potential, not dynamic armor destruction, stacked burns or machine STK. Bantam RPM and Vulcano magazine conflicts remain traceable.
- Active mixed modifier order is unknown for Bettina/Hairpin Semi-Auto. Both source RPM candidates are retained; neither drives DPS. Inactive baked cache data is never treated as an active operation. Other graph-derived upgrade values retain their maintainer-evidence status.
- Conditional destruction rules and previews are retained, but complete armor-break/retargeting combat sequences and whole-machine kill simulation are not implemented. Leaper group bonus destination and Rocketeer plate/knockdown relationships are not invented.

## Screenshots

[Hydra desktop default](combat-dashboard/hydra-default-desktop.png), [1366 default](combat-dashboard/hydra-default-1366.png), [mobile default](combat-dashboard/hydra-default-mobile.png), [selected](combat-dashboard/hydra-selected-desktop.png), [desktop hover](combat-dashboard/hydra-hover-desktop.png), [mobile hover](combat-dashboard/hydra-mobile-hover.png).

[Bastion blast/burn](combat-dashboard/bastion-blast-burn-desktop.png), [Rocketeer hover](combat-dashboard/rocketeer-hover-desktop.png), [Leaper mobile](combat-dashboard/leaper-mobile.png). Additional captures are beside these files.

## Reproduce And Extend

Run the commands in [README](../README.md#verify). `build_data.py` regenerates weapons and transfer audits; `rebuild.py --offline --browser` also re-exports models and runs the read-only Blender unit audit. Full model re-export was unnecessary for this dashboard pass. Blender reports newer source-file minor versions during the unit audit; the existing production GLBs are unchanged.

For another ARC, add its pinned name to `tools/arc_registry.py`, run the pipeline, inspect coverage/unknowns, and add grounded readable labels/guide steps. Another weapon requires its documented blueprint and referenced quality/upgrade/projectile assets; the catalog importer discovers those configurations. Missing native consumers must be resolved before enabling a new damage or timing path, not filled with guessed defaults.
