# Horse Enclosure vNext Investigation

**Date:** 2026-12-28
**Branch:** `feat/enclosure-vnext-terrain-study`
**Status:** Research complete. Evidence supports v5 development with winding water portals and dual signed tiles. No activation proposed at this time.

## Summary

This study investigates the approved follow-up direction from [enclosure-m44.md](enclosure-m44.md):

1. **Winding water** portal terrain beyond a straight water row/column
2. **Multiple signed tiles** (2–3, mixed cherries and bees) on the same board

Two experiments were conducted:

- **Measurement study** (heuristic tile placement): 35 boards across 7 variants, measuring exact CP-SAT optimal scores and per-mechanic ablation deltas without influence-based rejection.
- **Feasibility study** (solve-and-verify placement): a prototype `enclosure_gen_v5.py` using v4's strict solve-and-verify methodology for two tiles.

## Key Findings

### Winding Water Portals: Strong Evidence

| Metric | v4 Straight Cut | v5 Winding |
|--------|----------------|------------|
| Generation time (portal only) | 10.2s mean | 0.2s mean |
| Portal gain min / median / max | 9 / 34 / 73 | 6 / 18 / 28 |
| Seeds succeeded | 100/100 | 5/5 |

Winding water creates a meandering 4-connected water path from edge to edge that separates the board into two land components. Portal endpoints are placed on opposite sides using flood-fill side detection. All measured portal gains exceed v4's `MIN_PORTAL_GAIN=4` threshold. Generation is dramatically faster because the winding path creates natural strategic separation that CP-SAT certifies quickly.

### Dual Tiles — Placement Method Determines Quality

| Placement Method | STRICT | WEAK | DECORATIVE | Time/Board |
|-----------------|--------|------|------------|------------|
| Heuristic (dual bee) | 70% | 30% | 0% | ~1.5s |
| Heuristic (dual cherry) | 10% | 20% | 50% | ~2.7s |
| Heuristic (cherry+bee) | 30% | 30% | 30% | ~3.3s |
| **Solve-and-verify** | **100%** | **0%** | **0%** | **~30s** |

STRICT = ablation regret in [3, |delta|), meeting v4's influence threshold.
WEAK = some influence but below threshold.
DECORATIVE = no measurable influence on optimal strategy.

Heuristic placement (cherries adjacent to reachable region, bees inside it) produces many decorative tiles, especially for cherries. v4's solve-and-verify approach — probing candidate cells and proving influence by exact ablation — guarantees every tile changes optimal strategy, at roughly 3x v4's generation cost.

### Solve-and-Verify Feasibility (v5 Prototype)

| Config | Seeds OK | Mean Time | Attempts Range | Regrets | Portal Gain |
|--------|----------|-----------|---------------|---------|-------------|
| dual_bee, no portal | 5/5 | 27.6s | 20–214 | all (3,4) | — |
| dual_bee, winding+portal | 1/1 tested | 30.0s | 405 | (4,4) | 20 |
| cherry_bee, no portal | 1/1 tested | 32.7s | 271 | (3,4) | — |
| cherry_bee, winding+portal | 0/1 tested | — | 512 (exhausted) | — | — |

Both tiles individually meet v4's strict influence threshold. The second tile additionally requires the first tile's influence to survive its presence (re-verified by ablation). Combined changed cells meet v4's `MIN_CHANGED=6`.

**Reliability note**: The cherry_bee + winding + portal combination exhausted the 512-attempt budget. Winding water reduces available land, the portal constrains strategy, and mixed-sign tile interaction compounds the difficulty. Same-sign tiles (dual_bee) with winding+portal succeeded but needed 405 attempts — close to the limit. A production v5 recipe should either increase MAX_ATTEMPTS, drop the portal when using mixed-sign tiles, or use same-sign tile pairs with winding water.

### Three or More Tiles: Not Recommended

With heuristic placement, 3-tile boards show 7–33% STRICT rates. Interaction effects between tiles make individual influence unreliable. Solve-and-verify cost would scale prohibitively (3+ ablation solves per candidate). The schema's `tiles.maxItems: 2` already reflects this practical limit.

## Performance vs v4 Baseline

| Metric | v4 (n=100) | v5 Prototype |
|--------|-----------|--------------|
| Mean seconds/seed | 10.2 | ~28–36 |
| Max seconds/seed | 61.9 | ~50 |
| Mean attempts | 69 | ~110–405 |
| Max attempts | 401 | 512 (exhausted, 1 config) |
| Solver work per candidate | 0.18 | 0.18 |
| Tests | — | 11 passed, 1 skipped |

v5 is approximately 3x slower than v4, primarily due to double ablation verification for the second tile (3 solves per candidate vs v4's 2). This is acceptable for offline daily generation — v4's own max was 61.9s.

## Interestingness Assessment

The ablation data directly measures whether mechanics create genuine strategic trade-offs:

- **Bees** placed inside the reachable region reliably create exclusion trade-offs (70% STRICT even with heuristics). The horse must give up area to avoid the penalty.
- **Cherries** placed adjacent to the reachable region are frequently decorative (50% DECORATIVE with heuristics). The bonus often isn't worth the wall cost to reach it. Solve-and-verify placement is essential for cherries.
- **Mixed signs** create richer decision spaces: the player must weigh taking a cherry (detour cost vs bonus) against avoiding a bee (area loss vs penalty). When both pass strict verification, the board offers genuinely competing strategies.
- **Winding water** changes the geometry of portal strategy. Instead of a predictable straight divide, the meandering path creates irregular shore lengths and approach angles, making portal usage less formulaic.

## What v5 Adds Over v4

1. **Winding water portal terrain** — meandering divide instead of straight row/column
2. **Two signed tiles per board** — same sign (dual cherry, dual bee) or mixed (cherry+bee)
3. **Cross-tile influence verification** — each tile's influence is re-verified in the presence of the other
4. **Combined change threshold** — total strategic shift meets v4's MIN_CHANGED

## What Stays the Same

- SplitMix64 PRNG (pinned, deterministic)
- CP-SAT exact optimizer with deterministic work limits
- All v4 quality filters (terrain, area, budget, greedy gap, beam gap)
- Strict influence thresholds (regret in [3, |delta|))
- Portal verification (gain >= 4, remote cells >= 4, escape route exists)
- Independent witness replay and bound certification

## Files Added

| File | Purpose |
|------|---------|
| `engine/src/queens_engine/enclosure_gen_v5.py` | Isolated v5 generator module |
| `engine/tests/test_enclosure_v5.py` | Deterministic tests |
| `engine/tools/enclosure_vnext_experiment.py` | Measurement study tool |
| `engine/tools/v5_feasibility.py` | Feasibility benchmark tool |
| `engine/tools/enclosure_v5_fixtures.py` | Sample board fixture generator |
| `engine/tests/fixtures/enclosure_v5/` | Sample board visuals (ASCII + JSON) |

No changes to `rulebook.py`, schema, publisher, app, or any v1–v4 code path. The v5 module is not referenced by any production code.

## Explicit Activation Plan (Future — Not Proposed Now)

If the owner approves v5 after reviewing sample boards:

1. **Schema**: Add `generatorVersion: 5` branch to `schema/puzzle.schema.json`. The existing `tiles.maxItems: 2` and `optimalWeightedScore` bounds (-7 to 206) are sufficient for two tiles. No mechanics version bump needed (version 2 already supports multiple tiles).
2. **Rulebook**: Add `ENCLOSURE_V5_START` date constant and version dispatch in `EnclosureRulebook.generate()` and `replay()`. Add version 5 to the supported versions tuple in `parse_board()`.
3. **Benchmark**: Run 100-seed benchmark matching v4 methodology (`tools/enclosure_m44.py` pattern). Verify all seeds certify within the attempt budget.
4. **Playtest**: Owner reviews sample boards from `engine/tests/fixtures/enclosure_v5/`. Gate criteria same as v4: features change plans, improvements feel discoverable, no repetitive tapping.
5. **Activation PR**: Separate reviewed PR setting `ENCLOSURE_V5_START` beyond the last published date plus the 3-day advance window. Exercise publisher in disposable output directory. Verify replay, 14-day terrain exclusion, witness generation, catalog bounds.
6. **App client**: Verify weighted scoring handles two tiles correctly (the `Mechanics` class and browser flood-fill already support arbitrary tile counts). Check catalog score bounds accommodate two-tile score ranges.

## Preservation Guarantees

- All v1–v4 published puzzles, witnesses, and replay remain byte-for-byte identical
- No changes to leaderboard schema or signed score migration
- No changes to the Jan 2 v4 activation date
- No new publication, DB migration, or app deployment
