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

Each shared star reduces both remaining quotas. For example, two groups
owing two stars each can use three distinct stars if one star belongs to
both. The explanation names each quota separately.

The app enumerates pairs and triples with the same local search. Each bit
represents one candidate in the union of the selected groups. Choosing it
removes its neighbours and reduces every matching quota. A filled group
forbids its remaining cells. The search tracks the union and intersection
of valid placements. If every cell has appeared and none is common, later
placements cannot produce a deduction, so the search may stop. Only an
exhaustive enumeration within the cap can prove a move or a contradiction.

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

These measurements describe the original rule rollout. See the [public
admission audit](star-battle-public-logic-gate.md) for updated timings and
fresh-seed results.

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

## Trial hint: answer-independent proof by contradiction

The `trialHint` fallback is **fully solution-free**. It takes no solution
parameter and consults no solution data at any point.

### How it works

For each candidate cell in deterministic order (cell index ascending), it tries
**both** assumptions:

1. **Assume a star** at the cell. If the named rules (`runRules` — singles,
   fill, intersection, subset, arrangement, joint-pair, triple-joint) reach a
   contradiction, the cell is proven dead → hint: mark X.
2. **Assume the cell is dead**. If the named rules reach a contradiction, the
   cell is proven to hold a star → hint: place star.

**No recursive search.** An earlier version fell back to `searchCompletion` — a
recursive branching solver — when single-assumption refutation failed. That
fallback was removed: its result could not be presented as a replayable proof
(the "For example..." language showed one contradiction while claiming all
branches fail). Archive measurement confirmed the deep search was redundant —
all 98 trial hints in the full archive walk come from single-assumption
refutation alone.

When no single assumption refutes itself under the named rules, the function
returns `null` — an honest, uncharged stall. The rules simply cannot prove
anything from this position; that is reported as-is.

### Cumulative bounded work

Every rule application across every candidate branch draws from one shared
budget (1,000 rule applications). Both assumptions × every candidate cell
consume from this single pool. When exhausted, the function returns `null` —
an honest, uncharged stall. This bounds total work to keep hint latency
interactive (measured: median 0.03ms, p95 7.6ms, max 1.4s across the archive).

### Evidence chain

Every rule application during proof replay is recorded as a `ProofStep` (rule
name, cell, action, and the hint's human-readable `reason`). The hint's reason
presents the complete chain as numbered steps, each showing the rule's own
evidence — not raw rule IDs:

> If a star were at row 1, column 3, the named rules force a contradiction.
> The forced moves are: 1. The region containing row 2, column 1 still needs
> 1 star. Its only available cell is row 2, column 9, so place a star there.
> 2. The row 3 still needs 2 stars. There are exactly 2 available cells left…
> … The region containing row 7, column 2 would still need 2 stars but one
> cell is left. So row 1, column 3 must be marked X.

No "For example..." pseudo-proof language. The entire proof is presented.

The contradiction is derived **exclusively** by the named deduction rules. No
exact search, solution oracle, or correctness key is consulted. The proof is
answer-independent: any valid completion must agree with a proven cell, because
the opposite assumption was refuted by the rules alone.

### Public conflict detection (uncharged, evidence-only)

`publicHint` detects directly visible rule violations before attempting any
deduction, using only public constraints:

- **Touching stars / overfilled groups** (`conflicts()` from `game.ts`):
  two stars adjacent, a row/column/region over capacity.
- **Contradictory marks** (`detectContradiction` from `hints.ts`): a group
  owes more stars than it has candidate cells left (crosses ruled out too
  many cells).

Both return a `{ kind: 'conflict' }` result — **uncharged and evidence-only**.
A visible violation establishes that *at least one* entry is wrong, not *which*
one. No cell is singled out for clearing, no hint is charged, no Apply action
is offered. The UI announces the conflict message and highlights the involved
cells; the player decides which entry to review.

**Visible notice**: the conflict/stall explanation is rendered visibly
(`.conflict-notice` in the `hint-text` area) for sighted players, not just in
the sr-only announcement. The result carries a `highlight` field — the
conflicting pair(s), or the contradicting group's cells together with placed
stars and crossed cells inside it. The UI merges this into the board's
conflict-cell highlighting. The notice clears on any edit, undo, dismiss, or
Check (via `resetHint`). Stall (`kind: 'none'`) and unverified results also
render a visible notice with an empty highlight.

**No fast skip**: `detectContradiction` always runs, even with zero marks.
Non-touching, non-overcapacity stars can still eliminate every candidate of
another group through adjacency — a star-induced contradiction with zero
crosses. The message distinguishes the cause: "Placed queens have eliminated
too many candidates through adjacency or group completion" (star-induced) vs
"Your crosses have ruled out too many cells" (cross-induced). This is
determined by building both the full state and a queens-only state.

**Capacity conflict messages** name the overfull group, its quota, and ALL
star cells in that group — not just the first pair. For a 2-star group, two
stars are explicitly allowed; naming only two cells as "incompatible" would be
false. The violation is the group exceeding its quota, and every star in that
group is evidence.

### Hint vs Check separation

The Hint action (`publicHint`) is solution-free: public conflict detection
(uncharged, evidence-only), direct named rules, then answer-independent proof
by contradiction. It **never** returns `'wrong-piece'`/`'wrong-cross'`
corrections — those require the solution.

The Check action (`checkMarksEntries` / `checkedHint`) compares player entries
against the verified unique solution and returns `'wrong-piece'`/`'wrong-cross'`
corrections with an Apply action. This is explicitly separate from the Hint
action — it is the only hint-path function that consults the solution, and it
is only reachable from the Check button and the explicit "Show the mistake"
flow.

In `PuzzleView.tsx`, the Hint button calls `getPublicHint` (solution-free)
while the Check button and "Show the mistake" flow call `getHint`
(solution-based). The Queens v4 `pressure` rule is preserved in both paths via
`publicQueensHint` / `checkedQueensHint`.

### Browser tests

`app/e2e/hint-check-separation.spec.ts` covers the production build across
chromium, webkit, and iphone viewports (33 tests = 11 scenarios × 3 browsers):

- Star Battle Hint gives solution-free direct deductions
- Touching stars → VISIBLE uncharged conflict, no Apply, no hint panel,
  evidence cells highlighted, no hint charged
- Contradictory marks → VISIBLE uncharged conflict with group evidence highlight
- Conflict notice clears on edit (stale invalidation, desktop + mobile)
- Check detects solution-based mistakes; Show the mistake reveals the answer
- Trial hint presents the full replayable evidence chain
- Queens Hint is solution-free; same-row queens → VISIBLE row-capacity conflict
- Mobile viewport (375×667) Hint and conflict flows
- Stale panel dismissal when the player makes a manual move

**Selector note**: three elements share `[role="status"][aria-live="polite"]`
— the `GameplayToolbar` message line, the `.puzzle-link-share` copy-link
feedback, and the main `sr-only` announcement at the bottom of `.marks-game`.
The spec targets `.marks-game p.sr-only[role="status"][aria-live="polite"]`
for Hint/conflict announcements and `.game-check-result:not(.sr-only)
p[role="status"]` for Check results.

**Queens vs Star Battle conflict wording**: on a Queens board (capacity 1 per
group), two queens in the same row trigger a row-capacity conflict ("row 1
holds 2 queens... but its quota is 1"), not a touch conflict. The "adjacent"
wording is for touch conflicts on k>1 boards where sharing a row is allowed up
to the quota.

## Implementation

- TypeScript: `app/src/domain/hints.ts` — `huntJointPairs`, `jointPlacement`,
  `jointPairHint`, `huntTripleJoint`, `tripleJointHint`
- Python: `engine/src/queens_engine/deduce.py` — `_rule_joint_pairs`,
  `_non_touching_combos`, `_rule_triple_joint`
- Conformance: `conformance/hint-cases/2026-11-08-star.puzzle.json` pins a
  joint-pair firing; `conformance/hint-cases/2026-10-26-star.puzzle.json` pins
  a triple-joint firing; `engine/tests/fixtures/hint-baseline.json` regenerated
  (11783 positions) with both languages agreeing on every one.
- Tests: `app/src/domain/hints.test.ts` (`joint-pair rule` and `triple-joint
  rule` describe blocks)

## Unranked Star Battle challenges

The [preview](app.md#star-battle-challenge-preview) uses [three fixed
partitions](../app/src/data/star-battle-challenge-v1.json), each with ten
connected regions and two stars per row, column and region. Both board
models support 10×10. The daily Star Battle generator admits only 8×8 and
9×9. Its recipes and [publication gate](star-battle-public-logic-gate.md)
are unchanged.

For this playtest a local search paired nearby stars in legal 10×10
placements, connected each pair by an orthogonal path, then grew the regions
into unclaimed cells. Of 1,200 candidates screened as unique by the search,
710 completed the direct app rules from empty. Only 348 of those also passed
the normal app Check budget in their original orientation. We inspected
rotations and reflections of promising layouts and retested the final
orientations. Region shapes and order affect the hint sequence, and the
row-by-row exact solver can hit its limit in one orientation but finish in
another. The fixed clues are the reproducible inputs. The exploratory search
is outside the repository and its yield is not a generator guarantee.
Changing a partition requires a new ID.

### Difficulty evidence

One deterministic public Hint walk per board, starting empty. A joint move
uses a pair or triple of groups after simpler rules have run out. The share
divides these moves by all applied hints. The distinct combinations column
counts each set of source groups once, even when it yields many crosses.
Opening counts crosses before the first star. The comparison covers all
89 archived 9×9 boards through 2027-01-03, excluding 11 smaller boards.

| Board | Moves | Joint | Of which triples | Joint share | Distinct group combinations | Opening |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 9×9 daily median | 48 | 9 | 0 | 18.5% | 7 | 11 |
| 9×9 daily maximum per column | 61 | 27 | 6 | 47.1% | 22 | 32 |
| 58 direct-only dailies, median | 46 | 6 | 0 | 14.0% | 5 | 11 |
| Challenge 1 | 79 | 38 | 0 | 48.1% | 27 | 25 |
| Challenge 2 | 69 | 30 | 1 | 43.5% | 21 | 23 |
| Challenge 3 | 70 | 33 | 9 | 47.1% | 23 | 8 |

Each challenge has more joint moves than any daily in this sample, with
over 40% of its moves using joint reasoning and at least 20 distinct
combinations. These are selection criteria for a curated playtest.
They measure how often this solver depends on intersecting groups.
A person may find a shortcut. Larger grids offer more groups, and 31 of
the daily walks used bounded refutations, whose cost this table does not
capture. No human difficulty rating or ordering is implied.

### Three different deductions

The step numbers follow repeated Hint → Apply from empty. R7C8 means row 7,
column 8. **Supporting deductions** explains the local alternatives for
every arrangement, pair and triple along these walks. It uses the hint's
public candidate state, accounts for shared stars and shows only complete
arguments. It cannot pick the move. The existing named rules choose it.

- **Challenge 1, step 26.** After 25 crosses, the first star is forced at
  R7C8. Without it, the region at R7C6 must use R8C4 with either R8C6 or
  R9C6. Both pairs block R7C3 and R7C4. Row 7 would need two stars in
  adjacent R7C1 and R7C2.
- **Challenge 2, step 50.** Leaving out R7C1 forces R7C3, which blocks
  R6C4 and R8C4. Column 4 must then use R4C4 and R10C4. The region at
  R5C1 would need two stars among R5C1, R5C2 and R6C1, all touching.
  R7C1 must hold a star.
- **Challenge 3, step 44.** A star at R5C6 would fill column 6 and
  block R6C7. The region at R6C7 would have to use R7C5 and R8C9.
  Row 8 would still need one star. R8C4 touches R7C5 and both R8C8 and
  R8C10 touch R8C9. Cross out R5C6.

All 218 steps are direct. Neither the trial fallback nor Check contributes
moves. This certifies the walks from empty, not arbitrary player positions.

### Recheck the frozen boards

From the repository root with dependencies installed, run the following
through the local heavy-job queue where applicable.

```sh
(cd engine && uv run pytest -q tests/test_star_preview.py)
(cd app && STAR_PREVIEW_STUDY=1 npm test -- starPreviewEvidence --reporter=verbose --silent=false)
(cd app && npm run test:e2e -- star-preview.spec.ts)
```

The Python test pins the clue file and enumerates solutions from each
untouched partition, requiring exactly one. The app test walks public Hint
with auto-mark off and on, checks local explanations and compares the
completed star set against a fresh exact solve with no fixed cells. The
optional study flag prints the daily comparison. The production browser
tests play all three boards with the mounted Hint and Apply buttons,
blocking solution and backend requests.
