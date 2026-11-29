# Weapon timing

**Reading the comparison.** Rate & magazine uses the selected ARC part and distance, all configured projectiles hitting, and an unchanged surface. Damage per magazine is direct shot damage times discharges; it does not include burn, break events, frame transfer or a prediction of time to kill. Sustained RPM is ammunition discharges per minute, not pellets per minute. The missing-rounds input previews a reload on the equipped configuration; it does not change how other weapons are ranked.

## Inputs

- Weapon, quality, animation-stage and permutation properties: [Teralix42, 2.4.0 / CL1438640](https://github.com/Teralix42/ArcRaidersAssets/tree/21d92d55cba888658b4751547029cc4947f60733/Stats/Weapons). The importer resolves the default-object template before applying modifiers. Per-profile source paths and active upgrades are in weapon-evidence.json.
- [Decoded script defaults and modifier graphs](https://github.com/Teralix42/ArcRaidersAssets/tree/d5505df6251da9b2239e39ee61f17a1435a4c8b6/Stats/Sources/NativeScript): tools/timing-evidence.json retains timing-only operations from wiki_modifier_rules.json and UWeaponItem fields from wiki_combat_native_defaults.json. Each graph used is checked against its original blueprint Git blob. Levels select their graph row; Amplified uses its baseline quality and every applied upgrade once. Enabled baked deltas take precedence over graph deltas; inactive caches are not modifiers. Serialized but unused quality arrays do not change stats.
- [Native timer consumers, CL1450810](https://github.com/Teralix42/ArcRaidersAssets/blob/5ca7e210b019ff575712228b4cadc8a8dfa00a08/Stats/Weapons/Mechanics.md#firing-and-reload-timers): corroboration from a later build, not replacement weapon stats or measured cycle lengths.

## Reload boundaries

The 181 imported configurations contain 39 looping and 142 staged magazine reloads. An unstaged magazine uses the same whole-magazine action without saved checkpoints. A one-round capacity changes the firing sequence, not the meaning of the reload stat. The one-ammo-refills-clip flag concerns reserve consumption, not extra shots per trigger.

Zero missing rounds takes zero time. A looping reload estimates entry + ceil(missing / rounds per loop) x loop + exit. The exported settings distinguish these stages but do not place an ammo-grant notification inside entry or exit. Crediting one batch there would shorten the result by one loop. We do not assume it. For Rattler IV, 24 rounds at two per step takes 7 s; More Reload changes that to four per step (4 s). Its 64-round Drum Mag retains that prerequisite (9 s), including the incendiary combination.

For a fresh magazine action we estimate the effective BaseReloadTime after quality and upgrades, independent of missing rounds. PartialReloadDuration is the authored stage timeline: PartialReloadSteps have entry offsets, resize markers and visual actions. PartialReloadAnimationScale is a playback setting, not a second reload-time multiplier. Resuming an interrupted reload depends on the saved stage; missing rounds cannot identify it. For example, Arpeggio I has a 4 s modified stat, a 2.5 s stage timeline and scale 0.9. We use 4 s, not 2.25 s or their sum. ReloadGraceTime is not charged as a mandatory pause. Hullcracker Mag Reload disables looping; one action is 5 s, including permutations with Incendiary Rounds.

## Firing boundaries

Firing DPS uses the loaded repeating pattern (no reload). Single-round magazines have no loaded repeat rate. Sustained DPS divides magazine damage by the time from the first discharge to the first discharge of the next magazine. The last firing gate can expire during reload: use the longer of the outstanding gate and the reload, not their sum. Manual reload starts immediately in this scenario; automatic reload adds its configured start delay (normally 0.4 s, Ferro 0). No input latency, server tick rounding, animation cancels or skills.

- Ordinary shots use 60 / RPM. Bolt action selects cooldown **instead**; Ergonomic Bolt switches to the RPM gate. Jupiter adds ADS charge for each trigger. Hipfire/out-of-combat windup is excluded. Bantam uses ADS trigger delay and lets settling overlap the RPM gate. Timer overlap versus serial preparation is an estimate, not an observed cadence.
- Burst spacing uses RPM within each burst. We place the repeat cooldown after its last shot, overlapping the ordinary gate. If the cooldown starts at the first shot instead, actual sustained output can be higher. Charged Burst holds for the rounds available up to maximum; extra rounds cost the configured incremental charge. A short final burst does not charge for absent rounds.
- Equalizer charges once per held beam, including after each reload, not per round. Ramping Damage does not have constant damage across the magazine: its RPM is available but aggregate damage is not. Generic ChargeTimerDuration on a launcher is not evidence of a required windup.
- Unknown effective damage does not erase reload or RPM. Mixed fire-rate operation order for Bettina/Hairpin configurations remains unresolved. Unknown explosive scenario or target response is not zero.

## Independent checks

| Configuration | Estimated fresh reload | Check |
| --- | ---: | --- |
| Anvil I, 6 rounds | 5.55 s | [KILLMATH](https://killmath.com/arc-raiders/weapons/anvil) reports 5.5833 s at each tier (patch 1.27.0, in-game/community data). Difference: 0.033 s. |
| Rattler I through IV | 4 / 5 / 6 / 7 s | Matches the four reload durations in [KILLMATH's tier table](https://killmath.com/arc-raiders/weapons/rattler). |
| Ferro I through IV | 2.875 / 2.50 / 2.125 / 1.75 s | [KILLMATH](https://killmath.com/arc-raiders/weapons/ferro) reports 2.90 / 2.55 / 2.15 / 1.80 s. Using the unmodified 1.75 s animation timeline for all levels would miss this progression. |
| Il Toro I, 5 rounds | 5.00 s | [Embark patch 1.20.0](https://arcraiders.com/de/news/patch-notes-1-20-0) reported 5.7 s total. Six rounds under the pinned settings also give 5.7 s. The patch note does not identify a tier or timer boundary. |
| Renegade I / Hullcracker I | 5.20 / 8.10 s | Eight half-second / five 1.5-second steps, plus their respective entry and exit. |

Agreement with a previous patch is a cross-check, not current live verification. No same-build frame capture was available to establish notification timing, burst gate overlap or interrupted-stage duration.

Rebuild weapon outputs only: `python apps/architzones/tools/weapon_catalog.py` with the pinned upstream cache present. Run `node --test apps/architzones/tools/*.test.mjs` and `python apps/architzones/tools/test_import.py`.
