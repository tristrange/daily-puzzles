# Killer Sudoku Rule-of-45 Teaching Hint — Prototype Results

Evidence for the C-tier improvement "harder Killer Sudoku boards with teachable
45-rule innies/outies/cross-cage sums", stacked on cage inspection and
public-only hints. Everything here is a local prototype on
`feat/killer-45-rule-teaching`: no puzzle files, ratings, IDs or solution
assets were touched, and the less-given generator recipe exists only inside
the benchmark tool, inactive.

## Audit findings

- **Generation** (`engine/src/queens_engine/killer_sudoku_gen.py`): pattern
  solution, random cage split (sizes 2–4, max 5), givens added until `deduce`
  solves. `deduce` is cage-permutation feasibility + naked singles + optional
  hidden singles — no 45-rule logic anywhere. Tiers: easy ≤ 20 givens, medium
  ≤ 12 with 1–2 hidden singles, hard ≤ 8 with ≥ 3. `certify` requires a unique
  exhaustive solution AND direct-logic solvability, so every published board
  is solvable by the existing hints alone.
- **Difficulty** (`engine/src/queens_engine/difficulty.py`): weighted
  rule-trace scoring, wired only for Queens boards; Killer tiers come from
  hidden-single counts in the generator.
- **TS hints** (`app/src/domain/killerSudokuHints.ts`): visible conflicts →
  best cage-feasibility single → hidden single → raw-candidate notes fallback.
  Pure public-info deduction; the solver runs only in Check.
  `killerFortyFiveLessons.ts` teaches the 45 rule on four static boards as
  combination elimination, but no general 45-rule deduction existed.

## Prototype

`engine/src/queens_engine/killer_forty_five.py` and its port
`app/src/domain/killerFortyFiveHints.ts`. Bounded and deterministic:

- Units scanned rows → columns → boxes. One crossing cage yields single-cage
  innie/outie moves; two crossing cages yield combined cross-cage moves
  (matched by subtotal-sum grouping, O(n) not O(n²)); wider units are skipped.
- Per-cage assignment enumeration uses only placed digits, peer exclusions and
  the cage's remaining sum, capped at 20 000 assignments; a cage over the cap
  is skipped, never guessed about. States whose placed digits contradict the
  45 rule yield no move (the caller names conflicts first).
- Every move carries its public evidence: unit, side, crossing cages, target
  cells, the combined subtotal, inside/touching cage totals, and the candidate
  masks before/after. `place` moves (single surviving digit) are preferred;
  `restrict` moves are offered as notes reductions. Two cases were verified by
  hand end-to-end (preview 3 box 3: 45 − 25 = 20 leaving 1; preview 2 row 1
  cross-cage: 45 − 30 = 15 forcing 9, then 6, then 4).

## Parity corpus

`engine/tools/killer45_baseline.py` walks every Killer Sudoku board in the
archive — 288 published dailies, 3 previews, 4 lesson boards — through every
solution prefix (stride 1) and records the first move and first place move at
each position plus the certified solution both sides reconstruct states from.
`engine/tests/fixtures/killer45-baseline.json`: **21 629 positions**. The
engine test replays it and re-verifies soundness; the app test
(`killerFortyFiveBaseline.test.ts`) asserts the port produces the identical
move at every position (~1.7 s).

## Benchmark (`engine/tools/killer45_benchmark.py`)

### Archive (295 boards, 5 524 scans)

| Metric | Result |
| --- | --- |
| Certified unique | 295/295 |
| Direct logic solves from givens | 295/295 |
| States with any 45 move | 3 576 (65%) |
| States with a place move | 3 468 (63%) |
| Wrong placements / restrict violations | **0 / 0** |
| Scan latency (Python) | median 0.4 ms, p95 2.0 ms, max 12.6 ms |

### Less-given hard samples (prototype recipe, inactive; 250 layout seeds)

Unique-solution boards with 0/2/4 givens that direct logic cannot finish,
replayed direct-first with a 45 placement only when direct stalls:

| Givens | Unique | Direct solves | Solved with 45 | Restrict-only stall | Fully stuck | Wrong |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 19 | 0 | 3 | 16 | 0 | 0 |
| 2 | 44 | 0 | 14 | 28 | 2 | 0 |
| 4 | 62 | 9 | 25 | 26 | 2 | 0 |

Replay scans: 317, soundness **0 wrong / 0 violations**, latency median
2.1 ms p95 11.2 ms (Python; the TS port measures ~0.08 ms per scan).
"Restrict-only" stalls still offer eliminations a human can work from.

### Dormancy on published boards (decisive for review)

Across **104 110 correct-play states** on all 288 published dailies (five
placement orders each) plus ~21 000 mixed right/wrong-digit states on the
previews and lesson boards, direct cage-and-singles logic **never exhausted
while a 45 move existed: 0 firings**. With givens present, direct singles are
too dense; the 45 hint fires only on less-given boards (above) or states with
no givens at all. Consequence: the production wiring is behavior-preserving on
every published board — historical puzzle experience is unchanged — and goes
live exactly when the less-given recipe (inactive) ships boards.

## Decision and recommendation

- The deduction itself is sound, teachable and fast: evidence supports it.
- `findFortyFiveHint` is wired into `findKillerSudokuHint` **after** direct
  placements (cage singles, hidden singles) and before the raw-candidate notes
  fallback, so direct rules keep priority. Given the dormancy evidence this
  changes nothing for players on current content; it completes the teaching
  side so the hint works day one if the recipe is approved. Reviewers may
  prefer to revert that one hunk and wire it together with the recipe instead.
- The less-given recipe stays inactive inside the benchmark tool. Recommended
  next step when reviewed: promote it to a generator variant with its own
  `GENERATOR_VERSION`, certify uniqueness plus direct+45 solvability, and
  re-run this benchmark as the acceptance gate.

## Review notes

- A `restrict` hint applies `notes[cell] = after`, which can widen a player's
  narrower notes (same behavior as the existing cage-notes fallback).
- Placements that violate the 45 rule without a visible cage/unit conflict
  yield no 45 move (surviving set empty); naming that contradiction is future
  work for `describeKillerConflict`.
- Production browser checks: a committed product E2E
  ([killer45-hint.spec.ts](../app/e2e/killer45-hint.spec.ts)) serves the
  certified seed-236 sample through a test-only route interception at the
  usual puzzle URL — it loads via the app's own fetch and parsePuzzle
  validation, solution assets are blocked, and the real Hint button invokes
  the Rule-of-45 deduction with explicit arithmetic (`45 − 43 = 2`), named
  evidence cells/groups (`data-hint` target/support), apply, undo and reload.
  It passes on Chromium, WebKit and the iPhone project; a domain test
  certifies the same fixture in the fast suite. Earlier manual checks on
  desktop 1280×800 and iPhone 12 Pro 390×844 confirmed the published-board
  hint path is unchanged and the 45-rule lesson page completes on mobile.
