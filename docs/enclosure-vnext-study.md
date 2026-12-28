# Horse Enclosure vNext Investigation

**Date:** 2026-12-28
**Branch:** `feat/enclosure-vnext-terrain-study`
**Status:** Research complete. Winding portal-only shows production-ready reliability (10/10). Tile-based variants are unreliable under CPU contention. No activation proposed at this time.

## Summary

This study investigates the approved follow-up direction from [enclosure-m44.md](enclosure-m44.md):

1. **Winding water** portal terrain beyond a straight water row/column
2. **Multiple signed tiles** (2–3, mixed cherries and bees) on the same board

Three experiments were conducted:

- **Measurement study** (heuristic tile placement): 35 boards across 7 variants, measuring exact CP-SAT optimal scores and per-mechanic ablation deltas without influence-based rejection.
- **Feasibility study** (solve-and-verify placement): a prototype `enclosure_gen_v5.py` using v4's strict solve-and-verify methodology for two tiles.
- **Reliability benchmark** (matched seeds, n=10 per variant): v4 baseline vs three v5 variants on identical seeds, with per-seed 120s timeout and 30-minute total budget. All outcomes recorded including timeouts, exhaustions, rejection reasons, witness checks, and ablation data. Raw data: [enclosure-v5-reliability.jsonl](measurements/enclosure-v5-reliability.jsonl).

## Key Findings

### Winding Water Portals: Strong Evidence

| Metric | v4 Straight Cut (matched n=10) | v5 Winding (matched n=10) |
|--------|-------------------------------|---------------------------|
| Success rate | 9/10 | **10/10** |
| Mean time | 26.6s | **3.4s** |
| Max time | 121s (timeout) | 9.4s |
| Portal gain min / max | 7 / 37 | 4 / 61 |
| Mean attempts | 58 | 23 |

Winding water creates a meandering 4-connected water path from edge to edge that separates the board into two land components. Portal endpoints are placed on opposite sides using flood-fill side detection. All measured portal gains exceed v4's `MIN_PORTAL_GAIN=4` threshold. On matched seeds, winding portal-only is 7.8x faster than v4 with perfect reliability — the v4-timeout seed succeeded in 1.34s.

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

### Reliability Benchmark (Matched Seeds, n=10)

Run on 2026-12-28 with system load average ~30 (heavy CPU contention from unrelated processes). Per-seed timeout: 120s. Total budget: 30 minutes. All outcomes recorded — successes, timeouts, exhaustions, rejection reasons, witness verification, and ablation proofs. Raw data: [enclosure-v5-reliability.jsonl](measurements/enclosure-v5-reliability.jsonl).

| Variant | OK | Timeout | Fail | Mean Time (OK) | Max Time | Mean Attempts |
|---------|-----|---------|------|----------------|----------|---------------|
| **v4 baseline** | 9/10 | 1/10 | 0/10 | 26.6s | 59.8s | 58 |
| **winding_portal_only** | **10/10** | 0/10 | 0/10 | **3.4s** | 9.4s | 23 |
| **cherry_bee_no_portal** | 4/10 | 6/10 | 0/10 | 60.5s | 94.3s | 87 |
| **dual_bee_winding_portal** | 1/5 | 2/5 | 2/5 | 57.5s | 57.5s | 405 |

**Matched comparison**: On identical seeds, winding_portal_only is 7.8x faster than v4 (3.4s vs 26.6s mean) with perfect reliability (10/10 vs 9/10). The v4-timeout seed (445718731) succeeded on winding_portal_only in 1.34s.

**Quality of successful boards**: 100% witness+bound verified across all variants. 100% ablation solves proved. All tile regrets in [4,4] — every successful 2-tile board has both tiles at maximum strict influence.

**cherry_bee_no_portal failures**: 6/10 timeouts at 120s. The solve-and-verify approach for mixed-sign tiles requires ~3x more CP-SAT solves per attempt than v4 (double ablation for tile 2). Under CPU contention, this pushes generation past the timeout. When it succeeds (4/10), all boards have STRICT regrets [4,4].

**dual_bee_winding_portal failures**: 2 exhaustions + 2 timeouts out of 5. Rejection reasons: terrain (238), placement (212), tile1_local (146). The winding water reduces available land below what reliable 2-tile placement requires.

**Environmental caveat**: System load average was ~30 during the run (unrelated processes). v4 itself had 1 timeout. The relative differences between variants are meaningful, but absolute times are inflated by contention. A production benchmark should run on an idle system.

### Three or More Tiles: Not Recommended

With heuristic placement, 3-tile boards show 7–33% STRICT rates. Interaction effects between tiles make individual influence unreliable. Solve-and-verify cost would scale prohibitively (3+ ablation solves per candidate). The schema's `tiles.maxItems: 2` already reflects this practical limit.

## Performance vs v4 Baseline (Matched Seeds)

| Metric | v4 (n=10) | winding_portal_only (n=10) | cherry_bee_no_portal (n=10) |
|--------|-----------|---------------------------|------------------------------|
| Success rate | 9/10 | **10/10** | 4/10 |
| Mean seconds (OK) | 26.6 | **3.4** | 60.5 |
| Max seconds | 121 (timeout) | 9.4 | 120 (timeout) |
| Mean attempts | 58 | 23 | 87 |
| Witness+bound verified | 9/9 | 10/10 | 4/4 |

*System load average ~30 during benchmark. Absolute times inflated by contention; relative differences are meaningful.*

## Interestingness Assessment

The ablation data directly measures whether mechanics create genuine strategic trade-offs:

- **Bees** placed inside the reachable region reliably create exclusion trade-offs (70% STRICT even with heuristics). The horse must give up area to avoid the penalty.
- **Cherries** placed adjacent to the reachable region are frequently decorative (50% DECORATIVE with heuristics). The bonus often isn't worth the wall cost to reach it. Solve-and-verify placement is essential for cherries.
- **Mixed signs** create richer decision spaces: the player must weigh taking a cherry (detour cost vs bonus) against avoiding a bee (area loss vs penalty). When both pass strict verification, the board offers genuinely competing strategies.
- **Winding water** changes the geometry of portal strategy. Instead of a predictable straight divide, the meandering path creates irregular shore lengths and approach angles, making portal usage less formulaic.

## What v5 Adds Over v4

1. **Winding water portal terrain** — meandering divide instead of straight row/column. **Production-ready**: 10/10 reliability, 7.8x faster than v4 on matched seeds.
2. **Two signed tiles per board** — same sign (dual cherry, dual bee) or mixed (cherry+bee). **Reliability concern**: solve-and-verify placement is sensitive to CPU contention (4/10 to 1/5 success under load). When successful, all tiles have STRICT influence.
3. **Cross-tile influence verification** — each tile's influence is re-verified in the presence of the other
4. **Combined change threshold** — total strategic shift meets v4's MIN_CHANGED

**Recommended recipe frequencies** (if v5 proceeds):
- winding_portal_only: ~70% (proven reliable)
- cherry_bee_no_portal: ~20% (quality guaranteed when it succeeds, but needs idle-system benchmark)
- dual_bee_winding_portal: ~10% or exclude (too constrained)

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
| `engine/tests/test_enclosure_v5.py` | Deterministic tests (11 passed, 1 skipped) |
| `engine/tools/enclosure_vnext_experiment.py` | Measurement study tool |
| `engine/tools/v5_feasibility.py` | Feasibility benchmark tool |
| `engine/tools/v5_reliability.py` | Matched-seed reliability benchmark |
| `engine/tools/enclosure_v5_fixtures.py` | Sample board fixture generator |
| `engine/tests/fixtures/enclosure_v5/` | Sample board visuals (ASCII + JSON) |
| `docs/measurements/enclosure-v5-reliability.jsonl` | Raw reliability benchmark data (35 records) |

No changes to `rulebook.py`, schema, publisher, app, or any v1–v4 code path. The v5 module is not referenced by any production code.

## Explicit Activation Plan (Future — Not Proposed Now)

If the owner approves v5 after reviewing sample boards:

1. **Schema**: Add `generatorVersion: 5` branch to `schema/puzzle.schema.json`. The existing `tiles.maxItems: 2` and `optimalWeightedScore` bounds (-7 to 206) are sufficient for two tiles. No mechanics version bump needed (version 2 already supports multiple tiles).
2. **Rulebook**: Add `ENCLOSURE_V5_START` date constant and version dispatch in `EnclosureRulebook.generate()` and `replay()`. Add version 5 to the supported versions tuple in `parse_board()`.
3. **Benchmark**: Run 100-seed benchmark on an idle system matching v4 methodology (`tools/enclosure_m44.py` pattern). Verify all seeds certify within the attempt budget. Pay special attention to tile-based variant reliability — the solve-and-verify approach for 2 tiles is sensitive to CPU contention. Consider recipe frequencies that favor winding_portal_only.
4. **Playtest**: Owner reviews sample boards from `engine/tests/fixtures/enclosure_v5/`. Gate criteria same as v4: features change plans, improvements feel discoverable, no repetitive tapping.
5. **Activation PR**: Separate reviewed PR setting `ENCLOSURE_V5_START` beyond the last published date plus the 3-day advance window. Exercise publisher in disposable output directory. Verify replay, 14-day terrain exclusion, witness generation, catalog bounds.
6. **App client**: Verify weighted scoring handles two tiles correctly (the `Mechanics` class and browser flood-fill already support arbitrary tile counts). Check catalog score bounds accommodate two-tile score ranges.

## Preservation Guarantees

- All v1–v4 published puzzles, witnesses, and replay remain byte-for-byte identical
- No changes to leaderboard schema or signed score migration
- No changes to the Jan 2 v4 activation date
- No new publication, DB migration, or app deployment
