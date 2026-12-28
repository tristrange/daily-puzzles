# Star Battle direct deductions: joint-pair and triple-joint rules

## Problem

An audit at `main` 8246e03 found that only 11/96 archived Star Battle boards
could be completed using direct (non-trial) deductions alone. The remaining 85
required at least one trial-and-contradiction step. Of 4276 hints in a full
walk, 857 (20%) were trial-class.

The existing rule set (singles, fill, intersection, subset, arrangement) reasons
about one group at a time. On a 9x9 two-star board, no single region, row, or
column constrains its candidates enough for single-group rules to fire early in
the solve. The missing ingredient was cross-group reasoning: constraints that
only appear when multiple intersecting groups are considered together.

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

## The triple-joint rule

`triple-joint` extends joint-pair to three groups simultaneously: a region, a
row, and a column. A star at the cell common to all three counts for all three
quotas; a star at a pairwise intersection counts for two. All placed stars are
pairwise non-touching.

The enumeration uses DFS with pruning over the union of the three groups'
candidate cells. Each cell is classified by which groups it belongs to, and the
DFS tracks how many stars each group has received so far, pruning branches that
exceed any group's need or cannot reach it with the remaining cells.

A cell used by every triple placement must hold a star; a candidate used by none
is dead. Sound because any valid board completion restricts to one of these
triple placements.

### Guards

- **k > 1 only**: same Queens-preservation guard as joint-pair.
- **Cell cap** (`TRIPLE_JOINT_CELL_CAP = 20`): triples whose union candidate
  count exceeds this are skipped.
- **Enumeration cap** (`TRIPLE_JOINT_CAP = 2000`): triples whose placement
  enumeration exceeds this are skipped.
- **Iteration order**: region ascending, row ascending, column ascending —
  matches the Python port exactly for parity.

## Results

Measured with `app/scripts/hint-quality-lab.mjs` over all 96 archived Star
Battle boards:

| Metric | Baseline | + joint-pair | + triple-joint |
|--------|----------|-------------|----------------|
| Direct-only completion | 11/96 (11%) | 60/96 (63%) | **64/96 (67%)** |
| Trial hints in full walk | 857/4276 (20%) | 129/4530 (3%) | **98/4506 (2%)** |
| Incorrect hints | 0 | 0 | **0** |
| Unproductive hints | 0 | 0 | **0** |
| Hint latency p95 | 4.2ms | 4.4ms | 5.4ms |

joint-pair fired 834 times and triple-joint fired 41 times across the archive
walk.

## Residual

32/96 boards still stall under direct-only rules. Analysis of the remaining
stall states shows:

- Capacity-based patterns (region partitioned by rows/columns where per-part
  max-independent-set sums to need) fire frequently but yield zero actionable
  forced/dead cells — the enumerations always have multiple max sets with no
  common cell and no dead cell.
- The joint-pair cell cap (24) is not the bottleneck — max pair sizes at stall
  are 11-19.
- Triple-joint with higher caps was tested and yields diminishing returns.
- These boards fall through to the existing trial-and-contradiction fallback.

## Trial hint assessment

The `trialHint` fallback uses the verified unique solution in two ways:

1. **Cell selection** (solution-directed): `solution.has(cell)` determines
   which assumption is "wrong" for each cell — a star where the solution has
   none, or no star where the solution has one. The engine tries the wrong
   assumption first.
2. **Candidate ordering** (solution-directed): in the deeper search, non-
   solution cells are tried before solution cells.

The **contradiction verification is solution-independent**: `runRules` applies
only the direct deduction rules to the branched state. The contradiction is
derived purely from the rules, not from the solution.

The hint is labeled `rule: 'trial'` and classified as `trial` hintClass in
measurements — it is never disguised as a direct deduction. The explanation
shows the actual contradiction chain ("if a star were at X, the forced moves
would run out of room: [detail]").

This is a proof by contradiction with solution-directed selection. It is
analogous to a human using intuition to guide which cells to try, then
verifying with logic. The proof itself is valid regardless of how the cell was
selected. The solution is never revealed — only the contradiction chain is
shown.

## Implementation

- TypeScript: `app/src/domain/hints.ts` — `huntJointPairs`, `nonTouchingCombos`,
  `jointPairHint`, `huntTripleJoint`, `tripleJointHint`
- Python: `engine/src/queens_engine/deduce.py` — `_rule_joint_pairs`,
  `_non_touching_combos`, `_rule_triple_joint`
- Conformance: `conformance/hint-cases/2026-11-08-star.puzzle.json` pins a
  joint-pair firing; `conformance/hint-cases/2026-10-26-star.puzzle.json` pins
  a triple-joint firing; `engine/tests/fixtures/hint-baseline.json` regenerated
  (11783 positions) with both languages agreeing on every one.
- Tests: `app/src/domain/hints.test.ts` (`joint-pair rule` and `triple-joint
  rule` describe blocks)
