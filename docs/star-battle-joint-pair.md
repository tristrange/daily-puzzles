# Star Battle direct deductions: the joint-pair rule

## Problem

An audit at `main` 8246e03 found that only 11/96 archived Star Battle boards
could be completed using direct (non-trial) deductions alone. The remaining 85
required at least one trial-and-contradiction step. Of 4276 hints in a full
walk, 857 (20%) were trial-class.

The existing rule set (singles, fill, intersection, subset, arrangement) reasons
about one group at a time. On a 9x9 two-star board, no single region, row, or
column constrains its candidates enough for single-group rules to fire early in
the solve. The missing ingredient was cross-group reasoning: constraints that
only appear when two intersecting groups are considered together.

## The joint-pair rule

`joint-pair` enumerates every valid way two intersecting groups can place their
remaining stars **at once**, where stars in the intersection count for both
groups and all placed stars are pairwise non-touching.

For groups G1 (need n1) and G2 (need n2) with shared candidates S:

- choose s stars from S (0 <= s <= min(n1, n2))
- choose n1-s stars from G1-only cells (non-touching, not adjacent to S stars)
- choose n2-s stars from G2-only cells (non-touching, not adjacent to S or G1 stars)

A cell used by every joint placement must hold a star; a candidate used by none
is dead. This is sound because any valid board completion restricts to one of
these joint placements.

The rule fires across all six ordered group-kind pairs — region×row,
region×column, row×column, column×row, row×region, column×region — matching the
Python engine's `_GROUP_PAIRS` order exactly so both implementations pick the
same cell.

### Guards

- **k > 1 only**: at k = 1 (Queens) the single-group rules already capture
  everything pairwise enumeration adds. Enabling joint-pair for Queens would
  change rated boards, so it is restricted to Star Battle (k = 2).
- **Cell cap** (`JOINT_PAIR_CELL_CAP = 24`): pairs whose combined candidate
  count exceeds this are skipped.
- **Enumeration cap** (`JOINT_PAIR_CAP = 5000`): pairs whose joint placement
  enumeration exceeds this are skipped, never deduced from partially.
- **No-slack skip**: groups with `free <= need` are the singles/fill rules'
  business and are skipped.

## Results

Measured with `app/scripts/hint-quality-lab.mjs` over all 96 archived Star
Battle boards:

| Metric | Before | After |
|--------|--------|-------|
| Direct-only completion | 11/96 (11%) | 60/96 (63%) |
| Trial hints in full walk | 857/4276 (20%) | 129/4530 (3%) |
| Incorrect hints | 0 | 0 |
| Unproductive hints | 0 | 0 |
| Hint latency p95 | 4.2ms | 4.4ms |

The joint-pair rule fired 843 times across the archive walk, making it the
single highest-impact addition.

## Residual

36/96 boards still stall under direct-only rules. Analysis of the remaining
stall states shows:

- The cell cap (24) is not the bottleneck — max pair sizes at stall are 11-19.
- The remaining stalls likely need triple-wise joint enumeration (three groups
  at once) or deeper combinatorial reasoning.
- These boards fall through to the existing trial-and-contradiction fallback,
  which is clearly labeled as `trial` class and never mislabeled as a direct
  deduction.

## Implementation

- TypeScript: `app/src/domain/hints.ts` — `huntJointPairs`, `nonTouchingCombos`,
  `jointPairHint`
- Python: `engine/src/queens_engine/deduce.py` — `_rule_joint_pairs`,
  `_non_touching_combos`
- Conformance: `conformance/hint-cases/2026-11-08-star.puzzle.json` pins a
  joint-pair firing; `engine/tests/fixtures/hint-baseline.json` regenerated
  (11718 positions, up from 1299) with both languages agreeing on every one.
- Tests: `app/src/domain/hints.test.ts` (`joint-pair rule` describe block)
