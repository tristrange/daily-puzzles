# Horse Enclosure v2 — Experimental Generation Recommendation

## Summary

This document records the findings from the M4.3A experimentation phase and
recommends a direction for the future daily Horse Enclosure generator. All
measurements are difficulty proxies, not calibrated human difficulty ratings.

## Baseline (v1, 8×8)

The published v1 generator produces 8×8 boards with 6–10 walls, short random
water channels, and an interior horse. Over 50 seeds:

| Metric | Value |
| --- | --- |
| Success rate | 50/50 (100%) |
| Optimal score | 8–27, avg 15.8 |
| Greedy gap | 0–16, avg 3.6 |
| Solve time | avg 0.016s |
| Water cells | avg ~15 |
| Water components | avg ~2.5 |

The v1 boards are generally too easy: the greedy expansion often finds the
optimal or near-optimal solution, and the small board size limits strategic
depth.

## V2 Experimental Strategies

Five terrain strategies were implemented and benchmarked on 10×10 and 12×12
boards:

### River Valleys
Long interconnected water channels (2–4 rivers) divide the board into regions.
The horse starts in one valley. **Highest greedy gap of all strategies** —
players who greedily expand from the horse routinely miss large enclosed areas
across the rivers.

### Lakes and Pockets
Compact water blobs (3–5) grow and merge into irregular lakes, creating
enclosed grass pockets. Horse prefers positions near water. Good variety of
feasible scores.

### Bottlenecks
Parallel water walls with deliberate 1–2 cell gaps create chambers connected
by narrow passages. Fast to solve. Moderate greedy gap.

### Competing Regions
Central water cross, ring, or diagonal barriers divide the board into 3–5
regions of comparable value. **Most water components and bottlenecks** — the
wall budget forces choosing which regions to capture.

### Scattered Terrain
Randomly combines elements of all other strategies with extra random water.
Good for diversity in a curated set.

## Benchmark Results (10 seeds per run)

| Run | Score avg | Gap avg | Gap max | Solve avg | Water comp | Bottlenecks |
| --- | --- | --- | --- | --- | --- | --- |
| v1-8x8 | 17 | 3.6 | 16 | 0.016s | 2.5 | 12 |
| v2-10x10-river_valleys | 32 | 7.6 | 27 | 1.16s | 2.2 | 14 |
| v2-10x10-lakes_and_pockets | 34 | 6.7 | 25 | 0.087s | 2.0 | 17 |
| v2-10x10-bottlenecks | 32 | 3.3 | 15 | 0.027s | 3.1 | 17 |
| v2-10x10-competing_regions | 27 | 1.1 | 4 | 0.007s | 10.9 | 27 |
| v2-10x10-scattered_terrain | 34 | 5.0 | 21 | 0.017s | 2.2 | 18 |
| v2-12x12-river_valleys | 69 | 15.2 | 46 | 0.151s | 2.4 | 18 |
| v2-12x12-lakes_and_pockets | 62 | 7.0 | 37 | 1.18s | 3.2 | 23 |
| v2-12x12-bottlenecks | 51 | 6.1 | 30 | 0.349s | 3.1 | 18 |
| v2-12x12-competing_regions | 43 | 2.6 | 8 | 0.456s | 14.6 | 34 |
| v2-12x12-scattered_terrain | 50 | 6.5 | 31 | 0.231s | 2.9 | 25 |

All v2 runs achieved 100% generation success rate with zero inconclusive
solver results. Full data: [enclosure-benchmark-v2.json](measurements/enclosure-benchmark-v2.json).

## Curated Playtest Set

14 boards were curated across all strategies and both sizes, selected for
diverse greedy gaps (8–46), wall budgets, and terrain structures. Each board
has a CP-SAT-certified optimal score and a verified solution witness. They are
available at the dev-only route `#/preview/enclosure-experimental`.

| # | Size | Strategy | Score | Budget | Greedy gap |
| --- | --- | --- | --- | --- | --- |
| 1 | 12×12 | river_valleys | 64 | 16 | 46 |
| 2 | 12×12 | river_valleys | 71 | 19 | 38 |
| 3 | 12×12 | lakes_and_pockets | 62 | 14 | 37 |
| 4 | 12×12 | lakes_and_pockets | 57 | 22 | 15 |
| 5 | 12×12 | bottlenecks | 61 | 19 | 30 |
| 6 | 12×12 | bottlenecks | 59 | 19 | 25 |
| 7 | 12×12 | scattered_terrain | 42 | 14 | 31 |
| 8 | 12×12 | scattered_terrain | 62 | 19 | 25 |
| 9 | 12×12 | competing_regions | 42 | 15 | 8 |
| 10 | 10×10 | river_valleys | 39 | 11 | 32 |
| 11 | 10×10 | river_valleys | 41 | 11 | 29 |
| 12 | 10×10 | lakes_and_pockets | 41 | 11 | 34 |
| 13 | 10×10 | bottlenecks | 43 | 15 | 29 |
| 14 | 10×10 | scattered_terrain | 40 | 11 | 25 |

## Recommendation

**Adopt a v2 daily generator based on the `river_valleys` strategy at 10×10,
with `lakes_and_pockets` and `scattered_terrain` as rotation variants.**

Rationale:

1. **River valleys produces the highest greedy gap** (avg 7.6 on 10×10, 15.2
   on 12×12 vs 3.6 for v1), meaning greedy play is consistently suboptimal.
   This is the strongest available proxy for strategic depth.

2. **10×10 is the recommended daily size.** It offers roughly double the v1
   score range (avg 32 vs 17) with acceptable solve times (avg ~1s for river
   valleys, <0.1s for other strategies). 12×12 is viable but river valleys
   solve times can exceed 8s, which is risky for daily publication.

3. **Wall budgets of 10–16 on 10×10** force meaningful trade-offs without
   making enclosure infeasible. The v1 range of 6–10 on 8×8 is proportionally
   similar but the larger board creates more interesting decisions.

4. **Strategy rotation** (river valleys → lakes → scattered → bottlenecks →
   competing regions) provides variety across days while maintaining a
   consistent difficulty floor.

5. **All strategies achieve 100% certification rate** with zero inconclusive
   results in testing. The existing CP-SAT solver handles 10×10 and 12×12
   boards correctly within the deterministic time budget.

### Open questions for owner playtesting

- Do the larger boards feel better on touch screens? The 44px minimum target
  and 224px minimum board width are preserved, but 12×12 cells are smaller.
- Is the greedy gap a good predictor of perceived difficulty? Human playtest
  data is needed to calibrate.
- Should the daily generator use a fixed strategy per weekday (like Queens
  v4 weekday bands) or random rotation?

### What was NOT changed

- Daily publication is unchanged. All existing puzzles, saves, witnesses, and
  replay behavior are preserved.
- The v1 generator (`enclosure_gen.py`) is untouched except for renaming two
  internal diagnostic functions (`_greedy` → `greedy_diagnostics`, `_structure`
  → `structure_diagnostics`) to allow reuse by v2.
- No new dependencies. OR-Tools remains pinned to the Python engine only.
- Game mechanics are unchanged. No portals, power-ups, or special terrain.
