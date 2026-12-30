# Prospective Killer hard study

## Protocol locked before sampling

Study base `542606d4`. No daily changes. Use 128 fixed layouts (10000–10127)
and 256 untouched holdout layouts (50000–50255), in increasing seed order,
outside the [prototype](killer45-prototype-results.md) range. Finish the fixed
run first. Do not tune on holdout, replenish failures or stop at a good seed.
Repeat both runs from fresh processes and compare deterministic records.

Pair both arms on the prototype's cage layout and clue permutation
(SplitMix64, seed + 7919). Control takes the first four cells. The proposed
recipe starts empty. Whenever the app runs out of placements, give the
first still-empty cell in that permutation its construction digit and restart
from just the givens. Stop at the first completion or after trying eight
givens. No retries for weak completions. A clue added during construction
is never a step in the final proof.

Use the actual app Hint and Apply on public boards with blank notes, at
most 81 placements per walk. Report 45 notes, ordinary notes and no move as
distinct stalls. No note propagation, Check or answer access. On each final
board separately search for two solutions (100,000 nodes, reject exhaustion)
and require exactly one valid answer matching construction. Check every
completed walk against independent Python public deductions and the exact
answer. A contradiction, wrong step, proof disagreement or replay mismatch
invalidates the study. Record all terminal outcomes, intermediate stalls,
strategy counts, node limits and costs. Abort and disclose incomplete runs
on infrastructure failure or a 10-minute wall limit per cohort run.

Primary quality requires direct logic to stall and the complete direct-first
walk to make 45 placements in at least **two distinct units** (kind and index).
Count only placements that shrink a multi-digit cage mask to one. Report
one-unit solves separately, and measure multi-open-cell and two-cage
geometry, clue counts and singles. These are technique proxies, with no
claim about human difficulty or the necessity of a particular proof order.

For a supply screen, partition each cohort into consecutive, disjoint
32-attempt batches. Look for at least one primary pass per batch and at
most 10 seconds per batch to first pass, counting unsuccessful attempts
and certification, with a warm app worker. Report startup separately.
This is a local feasibility target, not a publication guarantee. Report
the control even if the proposal misses. No fallback or activation.

## Decision

**Keep the adaptive recipe for a future playtest.** In the held-out set it
qualified 90/256 layouts (35.2%), versus 14/256 (5.5%) with four fixed
givens. Of the 90, 53 had at least four givens. Both arms faced the
same geometry requirement. The recipe varies the number and location of clues,
so it cannot isolate their individual effects. Both arms passed the local
supply screen.

The [daily recipe](../engine/src/queens_engine/killer_sudoku_gen.py) remains
unchanged. Its certificate requires a direct solve. Every qualifying board
here fails that requirement by design. A future version needs separate
replay and difficulty rules, player evidence and an explicit activation
decision. This study makes no change to publication, hints or stored data.

## Outcome accounting

Each column counts every layout once. Notes stop the placement walk even
when a human might use them to continue. Only the first row qualifies.

| Exact outcome and final walk | Fixed control | Fixed adaptive | Held-out control | Held-out adaptive |
| --- | ---: | ---: | ---: | ---: |
| Unique, two or more units | 9 | 40 | 14 | 90 |
| Unique, one unit | 7 | 27 | 11 | 49 |
| Unique, direct only | 5 | 46 | 11 | 85 |
| Unique, 45 notes | 11 | 2 | 28 | 1 |
| Unique, ordinary notes | 0 | 0 | 1 | 0 |
| Multiple, 45 notes | 50 | 0 | 92 | 7 |
| Multiple, ordinary notes | 45 | 13 | 99 | 23 |
| Node limit, 45 notes | 1 | 0 | 0 | 0 |
| Node limit, two or more units | 0 | 0 | 0 | 1 |
| Total | 128 | 128 | 256 | 256 |

Control 10064 and adaptive 50103 exhausted 100,000 nodes. The latter had
a complete public walk and still failed certification. There were no
zero-solution boards, no-move stalls, wall timeouts, contradictions,
wrong placements or proof disagreements. Intermediate adaptive walks
stopped at 525 Rule-of-45 and 187 ordinary notes hints on fixed layouts,
then 1,010 and 374 respectively on holdout. These restarts are included
in the cost. Only the final board goes through exact search and independent
proof review. All adaptive terminal stalls reached the eight-given ceiling.

An independent CP-SAT audit of all 768 final boards agreed on every
conclusive result, including all 153 passes across both arms. It reproduced
437 unique answers and found a second solution for each of the 329
multiple-solution trials. It also found multiple solutions for control
10064 and proved uniqueness for adaptive 50103. Both remain rejected.
There were no CP-SAT timeouts.

On holdout, 13 layouts passed both arms, 77 only adaptive, one only control
and 165 neither. On fixed layouts the corresponding counts were 9, 31, 0
and 88. The two arms share layouts, so pooling them as independent samples
would overstate the evidence.

## What players would actually have to do

Counts below cover accepted boards only. A unit is a row, column or box.
Two crossing cages can include one whose contribution is already fixed.
The last column counts boards with at least one move involving both two
crossing cages and multiple unfilled cells on the displayed side.

| Cohort and arm | Boards | Cage singles | Hidden singles | 45 placements | Multi-cell 45 placements | Boards with both features |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed control | 9 | 612 | 57 | 24 | 7 | 4 |
| Fixed adaptive | 40 | 2,675 | 284 | 114 | 38 | 24 |
| Held-out control | 14 | 932 | 99 | 47 | 15 | 10 |
| Held-out adaptive | 90 | 5,984 | 663 | 271 | 89 | 60 |

Held-out adaptive passes had a median of four givens (range 0–8) and
three 45 placements (2–8). Of 271 advanced placements, 196 used boxes,
39 rows and 36 columns. There were 135 innies and 136 outies. The first
advanced step came at position 3 in the median walk and by position 15
in every walk. Five passes used fewer than three hidden singles on this
walk. The existing hard threshold is defined on a different trace.

The two-unit threshold admits some simple subtractions. For a playtest
that specifically teaches combined subtotals, the last column suggests
a stricter option. It had 4–11 examples per held-out batch, an exploratory
observation that needs fresh seeds before adopting it as a new gate.
Neither the number of placements nor this one successful order measures
human difficulty, explanation clarity or all possible player paths.

### Worked fixed example, adaptive seed 10000

Four givens leave 77 empty cells. Direct rules supply four placements,
then stall. Box 2's touching cages total 49, forcing its sole outside
cell R4C6 to 4. After four more direct moves, Box 3 forces R4C8 to 2
and Box 5 forces R6C6 to 3. Step 12 then needs a two-cage split.

Box 4 touches cages totaling 7 + 15 + 22 + 16 = 60. Its outside cells
therefore total 15. R7C3 and R8C3 already contain 4 and 1, leaving 10
for R7C1 and R7C2. The 22 cage allows 2, 6, 7 or 8 at R7C1. The 16 cage
allows 2 or 6 at R7C2. Only 8 + 2 makes 10, so Hint places 8 at R7C1.
The complete walk uses 67 cage singles, six hidden singles and four 45s.
Exact search proves uniqueness in 2,651 nodes. The paired four-given
control stalls with 12 empty cells and has multiple solutions.

In a one-off production-build browser test, a local route supplied this
example through the ordinary puzzle page with service workers blocked.
All 77 Hint and Apply pairs matched the audited targets and digits. The
test checked the displayed arithmetic at step 12, the solved banner and
zero solution-asset requests. It passed on desktop Chromium, desktop
WebKit and the iPhone-sized Chromium project. This covers one board,
with no physical phone or offline test. The [fixed engine regression](../engine/tests/test_killer45_qualification.py)
reconstructs the same example without adding a published puzzle or answer.

## Reproduction and cost

The [worker](../app/scripts/walk-killer45.mjs) receives only public board
fields. It starts a fresh game on each request, calls the real Hint and
Apply, and records the side of the subtotal containing the target.
The [study](../engine/tools/killer45_qualification.py) checks terminal
traces by permuting whole cages, checking each direct placement and ruling
out all cage and hidden singles before each 45. It compares the app proof
to the Python scan. An additional check reconstructs the crossing group
and pairs whole-cage contributions including placed digits. The construction
answer is used for clue creation and error detection, never to choose a
hint. Exact search starts from the final board's public clues alone.

The separate `--cross-check` audit reconstructs each final board and
verifies its digest. It gives OR-Tools CP-SAT the givens, all-different
constraints on each unit and cage, and cage sums. It solves from scratch,
forbids that entire assignment and solves again. Only infeasibility of
the second model proves uniqueness. Each solve has one worker and a
five-second limit. Inconclusive results abort this secondary check.
It shares public board definitions with the engine and uses a different
search algorithm. It cannot change which boards qualified.

From `engine/` with frozen engine dependencies and `npm ci` in `app/`,
run the bounded experiment on the Mac with the following command.
The JSON lines include per-seed outcomes, zero-based clue and target
indices, intermediate stalls, proof and board digests, node counts and
seconds for construction with walks, public audit and exact search.

```sh
out=$(mktemp -d)
export out
~/.local/bin/agent-heavy-queue sh -ec '
  for cohort in fixed holdout; do
    for run in 1 2; do
      uv run --frozen python -m tools.killer45_qualification "$cohort" > "$out/$cohort-$run.jsonl"
    done
    uv run --frozen python -m tools.killer45_qualification "$cohort" --compare \
      "$out/$cohort-1.jsonl" "$out/$cohort-2.jsonl"
    uv run --frozen python -m tools.killer45_qualification "$cohort" --cross-check \
      "$out/$cohort-1.jsonl"
  done
'
```

The [protocol](#protocol-locked-before-sampling) was committed at
`67c6df1` before sampling. Two fresh runs and a third with the extra
independent geometry check matched on every record. Across 768 final
walks, the public checker verified 42,086 placements including 1,205
Rule-of-45 steps, counting each trial once. Comparison excludes timing
only. The table gives the SHA-256 digests of the ordered records computed
by `--compare`.

| Cohort | Digest |
| --- | --- |
| Fixed | `af352ab81001e08db8597fecc61a4190e0844d56ec8abc40e91fd7b014eb4321` |
| Held out | `73b1cb0c21e28fddb4e0b22e7f756d00d9761b061a3ee25ba9295b0bafd3fbe5` |

On Apple M5, Python 3.13.15 and Node 26.15.1, the first two fixed runs
took 16.58 and 16.72 seconds, and holdout took 36.17 and 35.68 seconds
for both arms together. Worker startup was 0.118–0.126 seconds. The
following first-run costs sum attempts in each arm separately up to and
including the first pass. They exclude startup, report serialization
and the later research-only CP-SAT and geometry cross-checks.

| Cohort and arm | Attempts to first pass by batch | Median seconds | Max seconds |
| --- | --- | ---: | ---: |
| Fixed control | 14, 4, 5, 4 | 0.540 | 0.808 |
| Fixed adaptive | 1, 2, 5, 2 | 0.111 | 0.204 |
| Held-out control | 25, 13, 9, 8, 11, 23, 23, 6 | 0.912 | 2.138 |
| Held-out adaptive | 3, 6, 1, 2, 3, 1, 4, 6 | 0.216 | 0.382 |

For all 256 held-out adaptive attempts, construction and walks cost
7.41 seconds, independent audit 2.61 and exact search 9.56. The largest
accepted search visited 47,431 nodes. These local runs reuse a Node
worker and Python caches. They exclude installation, publisher overhead,
other families and CI contention. Twelve successful batches cannot
establish a production failure rate.
