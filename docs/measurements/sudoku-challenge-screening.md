# Standard Sudoku challenge screening

**One of three needed boards qualified.** Keep the existing previews.
Of 777 held-out Hard boards, six matched the deepest archived chain.
Only seed 1020772 also had a shorter singles opening than that archive
board. No candidate exceeded the archive maximum for depth or number of
distinct advanced patterns.

Snapshot at `c8c5e6a6` (2026-09-26 through 2027-01-03 inclusive).
This measures the path taken by the app's deterministic solver. It cannot
establish human difficulty, a shortest proof or that every solving order
requires the same moves.

## Selection rule

Run [deduceSudoku](../../app/src/domain/sudokuHints.ts) from givens. Count
placements available from peer elimination and naked or hidden singles
before the first stronger rule. Count distinct Hard-only premises (naked
triple, hidden triple, X-Wing), ignoring which target is eliminated. For
example, a triple that narrows three cells counts once. Depth is the largest
number of distinct such premises on one path through the trace's backward
dependency links. Keep sets along each path separately, without combining
sibling branches. The links include conservative unit dependencies, so
depth measures recorded evidence rather than logical necessity.

Before screening the held-out pool, require at least three distinct
Hard-only premises on one path, at most six opening singles, a Medium
stall and a complete Hard solve. Require the actual public Hint and Apply
sequence to finish from empty notes and show at least three distinct
advanced premises. Neither clue count nor total steps qualifies a board.
The Learn-only XY-Wing and Swordfish exercises are outside the live rules.

## Comparison

The archive had 100 boards per level. The first three rows below give
medians for the singles opening and counts of boards in each depth and
pattern bin. The last row uses the same metrics for the held-out pool.

| Group | Opening singles, median (range) | Depth 0 / 1 / 2 / 3 | Distinct patterns 0 / 1 / 2 / 3 |
| --- | --- | --- | --- |
| Easy | 45 (45–45) | 100 / 0 / 0 / 0 | 100 / 0 / 0 / 0 |
| Medium | 15 (2–31) | 100 / 0 / 0 / 0 | 100 / 0 / 0 / 0 |
| Hard | 9.5 (1–32) | 0 / 86 / 13 / 1 | 0 / 83 / 15 / 2 |
| Held-out Hard | 11 (0–33) | 0 / 723 / 48 / 6 | 0 / 697 / 72 / 8 |

The three [original previews](../../app/src/data/sudoku-previews.json)
opened with 45, 20 and 11 singles respectively. Easy and Medium had no
Hard-only steps. Hard used one hidden triple at depth one. Both archive
boards with three patterns opened with seven singles. October 13 reached
depth two and December 17 reached depth three. This is why the cutoff
requires fewer than seven singles at depth three. Allowing seven would
admit two candidates. Allowing nine would admit three, but two would
tie or trail December 17 on all three measures.

## Search and replay

A local optimized screen of the [v1 recipe](../../engine/src/queens_engine/sudoku_gen.py)
matched the original Python generator's 16 Hard survivors and their exact
clues on pilot seeds 910000–914999. The separate search covered seeds
1000000–1199999 in four batches of 50,000. The screen returned 185, 195,
200 and 197 Hard boards with no search-limit exceptions. Each clue array
was distinct and absent from the archive and original previews. The app
replayed all 777. The optimized screen was temporary and may have missed
candidates outside the pilot. For a reference rerun, use
`candidate(seed, "hard")` for each seed individually, skipping `None`.
Using `generate` would retry subsequent seeds and duplicate boards.

The table covers every survivor with three distinct patterns. For each,
regenerating with Python and running `certify(grid, "hard")` confirmed
identical clues, a Medium stall, a unique answer and valid restrictions.
Starting at `createSudokuGame(board)` with empty notes, repeatedly calling
[findSudokuHint and applySudokuHint](../../app/src/domain/sudokuHints.ts)
showed the same three premises and reached that answer in every case.
Each returned candidate mask retained the independently verified digit.
The two three-pattern dailies and original Hard preview also finished by
Hint and Apply with the expected patterns.

| Seed | Opening singles | Depth | Advanced Hint actions | Total Hint actions | Exact search nodes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1020772 | 4 | 3 | 8 | 138 | 411 |
| 1105406 | 7 | 3 | 7 | 128 | 1,338 |
| 1135702 | 9 | 3 | 6 | 132 | 357 |
| 1156324 | 11 | 3 | 6 | 139 | 2,070 |
| 1189272 | 11 | 3 | 7 | 130 | 756 |
| 1167640 | 20 | 3 | 10 | 124 | 1,853 |
| 1001143 | 4 | 2 | 7 | 136 | 661 |
| 1112211 | 17 | 2 | 7 | 134 | 497 |

On 1020772, the first two advanced hints use the same naked triple.
R2C9, R4C9 and R6C9 reserve 5, 7 and 8 in column 9, narrowing R1C9
to 2, 4 or 6 and forcing 2 in R3C9. The next two patterns are a triple
in column 4 and another in row 1. This gives eight advanced actions
from three patterns, all using one technique.

The search stopped at the preset bound. No new rule, preview, publication
or save format was introduced. Verification covered the public domain
functions. There was no new UI to build or exercise in browsers.
