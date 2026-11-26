# AoE4 Battler Architecture

## Purpose
This app is split so future work can stay inside one feature area instead of opening the whole battler.

## File Map
- `index.html`
  Thin shell for the battler UI. Loads `src/main.js`.
- `src/main.js`
  Bootstraps the app and wires compatibility globals.
- `src/shared/data.js`
  Loads `units_restructured.json` and `units_index.json`.
- `src/shared/constants.js`
  Shared civ ordering, flag paths, and cross-mode UI helpers.
- `src/unit-battler/index.js`
  Core combat surface for Unit Battler, vs Building, Multi Battle, and shared combat navigation.
- `src/build-order/index.js`
  Build Order timeline, simulation, UI, and metrics.
- `src/vs-building/index.js`
  Thin wrapper for vs Building exports.
- `src/multi-battle/index.js`
  Thin wrapper for Multi Battle exports.

## Data Guidance
- `units_restructured.json`
  Canonical full combat dataset.
- `units_index.json`
  Generated lightweight metadata for dropdowns, civ grouping, tags, and most Build Order unit lists/defaults.
- `tools/generate_unit_index.py`
  Regenerates `units_index.json` from the canonical dataset.

## Prompt Scope
- Build Order work:
  Start with `src/build-order/index.js`, then `src/shared/data.js` if unit metadata is involved.
- Unit Battler / vs Building work:
  Start with `src/unit-battler/index.js`, then `src/shared/constants.js` or `src/shared/data.js` as needed.
- Multi Battle work:
  Start with `src/unit-battler/index.js` and `src/multi-battle/index.js`.
- Data work:
  Start with `units_index.json`; only open `units_restructured.json` when you need deep combat stats.

## Notes
- The November 2026 battler roster was checked against [AoE4 World's 17.x unit data](https://github.com/aoe4world/data/tree/7aa27d94ea4ef1b61fbc43431a9b9cf07647ee31) and the [official balance notes through 17.0.12303](https://www.ageofempires.com/news/age-of-empires-iv-update-17-0/). The game data and flags are local; they are not fetched during battles.
- To reproduce the roster update, run `python tools/import_raiders.py path/to/units/all.json path/to/technologies/all.json` from this app. It preserves the earlier curated matchups, applies the patch changes, and rebuilds the selector index. The Castle Age Border Reiver is the muster version. The regular Japanese Ozutsu is Imperial; the Castle version belongs to Sengoku.
- The simulator uses selected combat conditions rather than a map. Forest ambushes, the Bondi formation buff, individual Berserkergang / Hamrammr triggers, and the random impact locations of Hagl Brodda are reference-only. Support units can be targets without dealing minimum attack damage. Unit stats do not simulate recruitment, Sagas, Crucible boons, or naval maneuvering.
- Run `node --test tools/patch-17.test.mjs` for the balance checks and `python tools/check_battler.py` for desktop/mobile interaction checks (Playwright and Chrome required).
- The battler stays static-browser friendly: native ES modules, no bundler.
- The old battler monolith is archived under `research/legacy/` and should not be the default entrypoint for new work.
