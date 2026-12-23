# Horse Enclosure v2 — Experimental Generation Recommendation

## Summary

This document records findings from the M4.3A experimentation phase and
recommends a direction for the future daily Horse Enclosure generator. All
measurements are difficulty proxies, not calibrated human difficulty ratings.

## Process: iterative refinement based on owner feedback

The generator went through four iterations:

1. **Connected organic formations** (river valleys, lakes) — rejected: too
   unlike the enclose.horse reference boards provided by the owner.
2. **Scattered geometric formations** (2x2 blocks, single tiles, bars) —
   rejected: too sparse, too easy, water didn't create enough strategic
   depth.
3. **Mutation-based from reference templates** — rejected: mutations created
   disconnected grass pockets, low budget utilization, and boards where the
   greedy algorithm found the optimal (greedy gap = 0).
4. **Quality-filtered generation from scratch** — accepted by owner as "a
   big improvement" over the live v1 boards, though "still a bit too easy."

## Reference board analysis

Four reference boards were extracted from owner screenshots and analyzed to
derive quality metrics:

| Metric | Ref 1 (15x15) | Ref 2 (15x15) | Ref 3 (12x12) | Ref 4 (16x16) |
| --- | --- | --- | --- | --- |
| Water density | 37% | 43% | 28% | 45% |
| Wall budget | 8 | 9 | 12 | 12 |
| Initial reachable | 100% | 56% | 99% | 100% |
| Optimal score | 65 (46% of land) | 62 (48%) | 61 (59%) | 111 (79%) |
| Budget utilization | 100% | 89% | 100% | 100% |
| Greedy gap | 14 | 0 | 28 | 43 |
| Water components | 17 | 47 | 30 | 31 |
| Bottlenecks | 87 | 110 | 39 | 103 |
| Solver time | 21.4s | 0.0s | 3.7s | 0.4s |

All four reference boards solve successfully with the existing CP-SAT solver.
MAX_SIZE was raised from 12 to 16 in both Python and TypeScript to
accommodate these board sizes.

## Quality filters

Every generated board must pass all of these filters before acceptance:

| Filter | Threshold | Rationale |
| --- | --- | --- |
| Initial reachable | >= 75% of land | No large disconnected grass pockets |
| Budget utilization | >= 75% | Walls matter; water doesn't do the work |
| Greedy gap | >= 8 | Strategic depth beyond greedy play |
| Water components | >= 12 | Fragmented, maze-like terrain |
| Optimal score | 25-75% of land | Meaningful but not trivial |

## Generation strategies

Three strategies, all producing 100% budget utilization on accepted boards:

- **fragmented_grid**: Water on a rough grid (every 2 cells) with low
  extension rates. Best results — gaps 25-51 on 12x12.
- **scattered_bars**: Short horizontal/vertical bars (3-5 cells) with gaps.
  Gaps 16-42 on 12x12.
- **checkerboard**: Checkerboard pattern with jitter. Gaps 8-26 on 12x12.

## Solver verification

The CP-SAT solver handles all reference board sizes. Solve times vary
significantly by board structure — reference_1 (15x15) took 21.4s while
reference_4 (16x16) took 0.4s. Board structure matters more than size for
solve time.

Inconclusive search results do occur during generation (candidates that
exceed the deterministic time limit are rejected and retried). The quality
filters ensure only fully certified boards are accepted. See the benchmark
data for per-run inconclusive counts.

## Playtest set

24 boards at `#/preview/enclosure-experimental` (dev-only):

- **Boards 1-4**: Owner's reference boards (the quality benchmark)
- **Boards 5-24**: Generated boards across 3 strategies on 10x10 and 12x12
  - All have 100% budget utilization
  - Greedy gaps: 8-51
  - Initial reachable: 77-100%

## Recommendation

The quality-filtered approach is a solid foundation. The owner notes boards
are "still a bit too easy" but a "big improvement" over live v1.

### Future improvements

- **Tune filter thresholds upward**: Increase MIN_GREEDY_GAP (currently 8),
  MIN_BUDGET_UTILIZATION_PCT (currently 0.75), and
  MIN_INITIAL_REACHABLE_PCT (currently 0.75) to match the higher end of
  the reference range.
- **Explore larger generated boards**: The solver handles 15x15 and 16x16
  (reference boards prove this), but generated boards at those sizes haven't
  been extensively tested with the quality filters.
- **Add more strategies**: The three current strategies produce different
  difficulty profiles. More variety would help daily rotation.
- **Calibrate against human difficulty**: Greedy gap is a proxy. Owner
  playtesting data would help calibrate filters to perceived difficulty.

### What was NOT changed

- Daily publication, existing puzzles, saves, witnesses, replay behavior
- Game mechanics (no portals, power-ups, or special terrain)
- No new dependencies
- v1 generator behavior (only internal function renames:
  `_greedy`→`greedy_diagnostics`, `_structure`→`structure_diagnostics`)
