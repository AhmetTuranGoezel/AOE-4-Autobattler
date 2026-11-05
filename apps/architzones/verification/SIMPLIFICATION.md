# Visual Simplification

The default view now contains one compact ARC/weapon/type toolbar, the model,
one practical hint and one small part card. Ammo and ARC penetration appear
once. The selected multiplier is not repeated in a comparison tile.

Parts, Compare types, Model tools and How it works start closed. More details
is the only entry for calculator, field notes, sources, formulas and technical
records; all its sections also start closed. Selection does not open them.
The full directory and all previous model controls remain available.

## Hydra Captures

Before images capture the actual existing Hydra page before this pass.
After images are captured from fresh loads at 1440x900 and 390x844. The test
asserts the default closed states; it does not manually collapse panels before
capturing any default, selected or hover image.

| State | Desktop Before | Desktop After | Mobile Before | Mobile After |
| --- | --- | --- | --- | --- |
| Default | [Before](simplification/hydra-desktop-before-default.png) | [After](simplification/hydra-desktop-after-default.png) | [Before](simplification/hydra-mobile-before-default.png) | [After](simplification/hydra-mobile-after-default.png) |
| Selected plate | [Before](simplification/hydra-desktop-before-selected.png) | [After](simplification/hydra-desktop-after-selected.png) | [Before](simplification/hydra-mobile-before-selected.png) | [After](simplification/hydra-mobile-after-selected.png) |
| Hover | [Before](simplification/hydra-desktop-before-hover.png) | [After](simplification/hydra-desktop-after-hover.png) | [Before](simplification/hydra-mobile-before-hover.png) | [After](simplification/hydra-mobile-after-hover.png) |

Mobile selection uses actual touchscreen input. The narrow-viewport hover
capture uses a mouse pointer; native touch does not create hover cards.
Camera fitting is checked against projected model bounds, not just draw calls.
Default text is at least 14px rather than compressed to accommodate controls.

## Checks

Passed: **52 focused tests**, the desktop/mobile Hydra flows, and **786 physical
hover/click checks across all 25 ARCs**. The full run reported **zero browser
errors and zero HTTP errors**. Bastion rule previews and Rocketeer armor
inspection also passed their retained-behavior regressions.

```powershell
python apps/architzones/tools/test_import.py
node --test apps/architzones/tools/combat.test.mjs apps/architzones/tools/damage-guide.test.mjs apps/architzones/tools/shot-tooltip.test.mjs apps/architzones/tools/part-card.test.mjs
python apps/architzones/tools/browser_check.py --all-parts
```

The focused suite contains 52 checks (15 Python and 37 Node). Card-length tests
cover 7,063 combinations of all 1,009 records, damage types and explosive
scenarios; each remains below 40 words. Unknown and verified zero stay distinct.
Indestructible replaces HP without asserting zero received or transferred damage.

The browser checks default/selected/hover states, instant type and color updates,
weapon changes, other-type comparison, closed-state invariants, directory search,
technical opt-in, keyboard/touch selection, weak-point highlights, full guide,
orbit/pan/zoom/reset, model tools, evidence access, calculator and ARC switching.
The full audit checks physical hover/click selection on all model surfaces.
Current results are recorded in [simplification/results.json](simplification/results.json);
focused results use separate `results-<arc>.json` files.

All models, machine combat JSON, observations, source records and attribution
are preserved. This pass does not resolve new gameplay mechanics; existing
uncertainties and the explosive live-setting caveat remain available in details.
