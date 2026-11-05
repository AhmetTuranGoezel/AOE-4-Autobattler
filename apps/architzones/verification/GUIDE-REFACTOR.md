# Practical Damage Guide Refactor

Date: 2026-11-05. Scope: `apps/architzones/` only. All 25 supported models,
1,009 normalized records, original observations, geometry mappings and asset
credits remain. No ARC model or machine combat-data JSON was changed.

## Experience

- The searchable alphabetical picker opens as an overlay. The model no longer
  sits beneath the expanded catalog. Its selected ARC name stays visible.
- Weapon and five damage-type controls sit above the model. The default map is
  effective part damage; reduced-damage shades distinguish poor penetration.
  Original materials and resistance classes remain inspection choices.
- The selected panel starts with the multiplier and a direct percentage
  explanation. Other types are compared together; formulas and full evidence
  stay in expandable details. No large unknown Break DMG card remains.
- Hover is a compact role/multiplier/HP card. Clicking or tapping pins analysis.
  Repeated comparable parts collapse into region groups without hiding records.
- Each ARC has distinct editorial target advice grounded in source assignments
  and rules, with highlight controls and property-level evidence. Exact exposure
  and takedown relationships are not invented from model geometry.
- Camera state is remembered per ARC. Opening the picker and selecting parts
  do not move the model. The desktop workspace fits a 1366x768 viewport; mobile
  puts the model and pinned analysis before the parts list.
- Distance, projectile counts and absolute damage are in the optional calculator.
  They do not change the resistance multiplier map. Machine HP and part HP are
  explained once in How to read this guide, not treated as additive kill pools.

## Sources And Calculation Checks

Source snapshot remains `21d92d55cba888658b4751547029cc4947f60733`.
Stats are labeled 2.4.0 Steam / CL1438640; models remain Unpack_2.2.0.
The six newly retained UI metadata exports use that same source lock and Git
blob validation. There are now 143 retained source files/pages.

The level-I UI records directly supply ammo categories and ARC penetration
labels. These are informational. Numeric calculations still use the actual
weapon's ARC armor and weak-point properties, never an ammo-tier multiplier.

| Armor example | Part response | Weapon armor modifier | Effective part damage |
| --- | ---: | ---: | ---: |
| Anvil | 0.40x | 1.50x | 0.60x / 60% through, 40% less |
| Kettle | 0.40x | 0.20x | 0.08x / 8% through, 92% less |

Sturdy remains 0.40x for both weapons. Armor-only modifiers do not apply to it.
Fire, electric and melee each use their own channel, whose recovered class
responses match in this build. This does not grant a gun elemental rounds.
Electrical stun propagation and burning duration are not damage multipliers.
Weak-point modifiers against ARC are not Raider headshot multipliers.

Unknown response stays gray; confirmed zero has a distinct category. Low
nonzero response is not immunity. An indestructible tag is prominent beside the
part name, while huge configured local HP alone does not create that label.

Explosive maps start with an unknown live setting. OFF and ON must be explicitly
chosen and remain labeled scenarios. Absolute explosive scenarios assume full
blast exposure; shooter distance is not radial blast distance.

## Rocketeer Audit

The pinned assembly and health assignments provide 16 thruster plates with
24 local HP each, and four Fragile thrusters with 345 local HP each. Each plate
has its own named record, but this does not prove independent runtime pools.
Four actor health-group queries exist; decorator matching/parent resolution and
actual shared-pool behavior remain unresolved in the published exports.

Look under armor hides Armor-class geometry only, leaving all four thrusters
present. Manually hiding one plate leaves the other plates and its thruster
present. Neither action is labeled gameplay destruction.

No resolved plate-to-thruster destruction or knockdown sequence is supplied for
Rocketeer. Its gameplay-preview button stays disabled rather than fabricating
a group break or takedown. Its indestructible-tagged weapon assembly is labeled.
Model parentage, visual removal levels and ProbabilityOfBreakingOff do not enter
the preview algorithm.

For parts with explicit threshold destruction rules, the preview hides only
the named destinations at the stated threshold. Bastion's left-front joint at
1% HP previews its matching lower leg, not an inferred group of attached armor.
Stun links and conditional group extra damage remain separate in details.

## Verification

```powershell
python apps/architzones/tools/test_import.py
node --test apps/architzones/tools/combat.test.mjs apps/architzones/tools/shot-tooltip.test.mjs apps/architzones/tools/damage-guide.test.mjs
python apps/architzones/tools/browser_check.py
```

The focused suite has 15 Python tests and 31 Node tests. It covers retained
source hashes, exact UI labels, unchanged observations, all model primitives,
30 independently checked weapon examples, multiplier/channel behavior, grouping
coverage, compact tooltips, unknown-versus-zero and explicit-only previews.

Completed validation: **46 focused tests passed; all 25 models / 786 unique
surface hover-and-click checks passed**, plus assembled picking, four live
damage-type maps per model and desktop/mobile controls. The full run recorded
**zero browser errors and zero HTTP errors**. A follow-up Bastion/Leaper/Rocketeer
pass also verified focus retention on regenerated buttons and keyboard picker
navigation. Friendly-label search has a dedicated Rocketeer regression check.

The browser harness runs real Chrome WebGL, verifies draw calls and a live
graphics context, and blocks non-local network requests. It physically hovers
and clicks mapped surfaces, checks all four nonexplosive color maps on every
model, assembled picking, original/class modes, grouped keyboard access, drag
protection, isolation, restoration, cutaway, orbit/pan/zoom, camera memory,
mobile touch and responsive overflow. Bastion, Leaper and Rocketeer receive
additional comparison, source-disclosure, calculator and armor-preview checks.

Full results are saved in [guide/results.json](guide/results.json). Focused runs
use `--arc bastion --arc leaper --arc rocketeer` and separate result files.

## Before And After

Before captures were taken from the UI at repository commit
`9acca2e87b37d8cd3c1ceb8cef6083f2a5b89cb9`, before these UI edits.
Desktop captures use 1440x900 and mobile captures 390x844. Each row uses the same
ARC and selected part. Mobile analysis captures show the new pinned panel below
the model; they are separate from the initial mobile view.

| View | Before | After |
| --- | --- | --- |
| Bastion / rear canister | [Desktop](guide/bastion-before-desktop.png) | [Desktop](guide/bastion-after-desktop.png) |
| Leaper / indestructible thruster | [Desktop](guide/leaper-before-desktop.png) | [Desktop](guide/leaper-after-desktop.png) |
| Rocketeer / thruster cover 1 | [Desktop](guide/rocketeer-before-desktop.png) | [Desktop](guide/rocketeer-after-desktop.png) |
| Bastion mobile | [Initial view](guide/bastion-before-mobile.png) | [Initial view](guide/bastion-after-mobile.png), [analysis](guide/bastion-after-mobile-analysis.png) |
| Leaper mobile | [Initial view](guide/leaper-before-mobile.png) | [Initial view](guide/leaper-after-mobile.png), [analysis](guide/leaper-after-mobile-analysis.png) |
| Rocketeer mobile | [Initial view](guide/rocketeer-before-mobile.png) | [Initial view](guide/rocketeer-after-mobile.png), [analysis](guide/rocketeer-after-mobile-analysis.png) |

Additional examples: [compact hover](guide/bastion-hover.png),
[Kettle armor comparison](guide/rocketeer-kettle-comparison.png),
[Rocketeer with armor hidden, thrusters intact](guide/rocketeer-armor-inspection.png).

## Remaining Limits

No live-game verification was performed. Many frame-transfer, shared-pool,
exposure, attachment and takedown conditions are not recovered; the viewer does
not simulate a kill sequence or claim actual shots-to-break. The explosive
setting's live state is unknown. Fire/electric/melee are response comparisons,
not added weapon variants or verified stun/burn simulations. Only standard
level-I weapons are supported. Models remain render geometry, not exact hitboxes.

Original break observations and uncertain zero/negative cells remain untouched
and secondary. Extra part-break damage and health-group destruction damage are
not added to ordinary hits. [Source coverage](REPORT.md) retains the detailed
model and extraction gaps, including Tick's unknown resistance, Hydra's missing
base combat assignments, partial decoding warnings and missing Frigate model.
