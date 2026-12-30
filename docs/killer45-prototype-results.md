# Killer Sudoku Rule-of-45 hints

## Where the rule fits

The current [generator](../engine/src/queens_engine/killer_sudoku_gen.py)
adds givens until cage feasibility and singles solve the board. Certification
requires a unique solution and a direct solve within the tier's hidden-single
limits. The Rule of 45 plays no part in generation or ratings.

[Hint](../app/src/domain/killerSudokuHints.ts) checks visible conflicts and
cage feasibility first, then tries cage singles and hidden singles. Only
when those placements run out does it try a 45 placement, followed by a
45 notes reduction and ordinary cage candidates. Notes and crossed-out
combinations never constrain the proof. Only Check uses exact verification.

## Public proof and limits

The [TypeScript scan](../app/src/domain/killerFortyFiveHints.ts) and
[Python implementation](../engine/src/queens_engine/killer_forty_five.py)
visit rows, columns and boxes in order. With one or two crossing cages,
the complete cages inside a unit leave a known part of 45 for the innies.
The sum of touching cages minus 45 gives the complementary outie total.
The panel uses the side containing the target and subtracts any digits
already placed in that group.

Each crossing cage is enumerated using its remaining sum, distinct digits
and exclusions from placed peers. A capped enumeration (20,000 assignments)
is discarded. For two cages, each contribution must have a complementary
subtotal in the other cage. This is a necessary condition. It can retain
pairs that would clash elsewhere, so the scan may miss deductions. Any
actual completion must survive the filter. Hint places a digit only if
every surviving assignment agrees. An empty set for an exhaustively
checked subtotal reports a conflict without blaming a specific entry.

A notes hint replaces the target's notes with the publicly supported
candidates, like the existing cage fallback. A narrower compatible set
suppresses the hint. An incompatible set may gain missing candidates.
The app uses one stable reduction per cell to avoid alternating between
different proofs. A stall costs nothing and makes no claim about solvability.

## Parity and independent checks

The [snapshot](../engine/tools/killer45_baseline.py) covers 294 dailies
through 2027-01-01, three previews and four lesson boards. The cutoff keeps
future publications independent of the fixture. From `engine/`, run
`uv run python -m tools.killer45_baseline` for a read-only byte comparison.
The six dailies added since the original measurement contribute 438 new
positions. All 295 prior entries and the metadata are unchanged.

- The engine re-certifies uniqueness, fills open cells in index order,
  and checks that every placement and candidate reduction retains the
  solution digit. The [app replay](../app/src/domain/killerFortyFiveBaseline.test.ts)
  compares the first move and first placement at all **22,067 positions**.
  The product path chose direct placements on every unfinished prefix and
  returned no move on completed boards. The full Hint results matched
  `c4902ba` in a one-off comparison over the same positions.
- A [separate check](../engine/tests/test_killer_forty_five.py) permutes
  whole cages, including placed digits, on the seven preview and lesson
  boards and the hard sample. It reconstructs the groups, uses the Cartesian
  product of contributions and verifies the before and after masks without
  consulting a solution. Separate tests check uniqueness and direct stalls.
- The [browser regression](../app/e2e/killer45-hint.spec.ts) intercepts
  the usual puzzle fetch with seed 236 and blocks solution assets. On this
  four-given board, Box 1 contains complete cages totaling 9 + 14 + 20 = 43.
  Only R3C1 of the 6 cage lies inside, so it must be 45 − 43 = 2.
  The tests check all nine support cells, the sole target, Apply, Undo,
  reload, a blocking 2 at R1C3, visible conflict handling and Check's
  explicit reveal. The iPhone project uses mobile Chromium emulation.

## Benchmark (`engine/tools/killer45_benchmark.py`)

These are the original prototype measurements, before the six additional
dailies. The benchmark reads the live archive, so counts change as days are
published. Latencies describe that run only.

### Original archive (295 boards, 5 524 scans)

| Metric | Result |
| --- | --- |
| Certified unique | 295/295 |
| Direct logic solves from givens | 295/295 |
| States with any 45 move | 3 576 (65%) |
| States with a place move | 3 468 (63%) |
| Wrong placements / restrict violations | **0 / 0** |
| Scan latency (Python) | median 0.4 ms, p95 2.0 ms, max 12.6 ms |

### Less-given hard samples (prototype recipe, inactive; 250 layout seeds)

The benchmark checks uniqueness with a bounded search. For unique boards
that stall on direct logic it tries a 45 placement, then resumes direct
logic. “Solved with 45” counts additional completions.

| Givens | Unique | Direct solves | Solved with 45 | Restrict-only stall | Fully stuck | Wrong |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 19 | 0 | 3 | 16 | 0 | 0 |
| 2 | 44 | 0 | 14 | 28 | 2 | 0 |
| 4 | 62 | 9 | 25 | 26 | 2 | 0 |

Replay scans: 317, soundness **0 wrong / 0 violations**, latency median
2.1 ms p95 11.2 ms (Python; the TS port measures ~0.08 ms per scan).
"Restrict-only" stalls still offer eliminations a human can work from.

## Publication implications

The original five-order sample of 104,110 correct-play states on 288 dailies
showed no 45 hints. The updated index-order replay likewise found none in
21,548 daily positions. These are sampled paths. Neither result covers
arbitrary player mistakes or every reachable state.

To make this technique a regular part of hard dailies, a future generator
would need to admit boards where direct logic stalls and require a certified
unique solution plus a successful public deduction walk. The less-given
recipe remains confined to the benchmark. In particular, 28 of the 53
unique four-given samples that stalled on direct logic still lacked a
complete placement walk with the extra rule. No new recipe is active.

The [prospective hard study](killer45-qualification.md) compares that
four-given control with an adaptive clue recipe on fresh layouts. It
requires placements in two distinct units and a complete app walkthrough.
