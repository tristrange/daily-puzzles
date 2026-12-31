# Standard Sudoku Expert experiment

## Frozen protocol before sampling

Base `6138460f`. The [Hard study](sudoku-challenge-screening.md) sampled
a generator that discards Hard stalls. Here, construct an independent
completed grid per root by randomized minimum-remaining-values search,
then try deleting each clue once in shuffled order, retaining only
unique deletions. Exact search is for offline construction and verification
only. Use a cheap logical prefilter to skip unpromising grids. The app
decides eligibility.

Pilot roots 2100000–2100099 are for checking the tools only. Screen
disjoint roots 2200000–2219999 once in ascending order. Stop after three
qualifiers covering both new rules, exhaustion or ten minutes of foreground
search across both pools, whichever comes first. Keep the first three
qualifiers, substituting the first board using a missing technique for
the third if needed. No pilot substitutes or weaker fallback. Require
distinct roots, clue arrays absent from daily and preview boards, and
different solved grids. Expose nothing unless three pass.

- Require exact uniqueness (independent Python engine and app Check
  solver, 200,000 nodes each), and stalls on Medium and ordinary Hard.
- From clues, run Hard to each stall, then try XY-Wing before Swordfish.
  Require a complete solve, at most six singles before the first
  non-peer, non-single rule, and three or more distinct advanced premises
  on one backward dependency path. Count triples, X-Wing, XY-Wing and
  Swordfish. Count a premise once across targets, never sum siblings.
- From empty notes replay actual Hint and Apply to completion. Require
  at least three distinct advanced premises shown and at least one
  XY-Wing or Swordfish action. Verify every restriction and applied
  hint retains the independent answer. Never use the answer to pick a move.

## Outcome

**One of three required boards qualified.** The protocol was committed as
`e97aca9` before sampling. The 100-root pilot sent one board to app replay
and it stalled. Of 20,000 held-out roots, the prefilter sent 162 to the app.
Ordinary Hard solved four. Of the 158 Hard stalls, 117 still stalled and
41 finished with the extension. Of those 41, 31 reached depth one, nine
reached depth two and one reached depth four. No board reached depth three
and finished. The two completions using Swordfish both reached depth two.
Keep the existing preview set.

| Root | Opening singles | Depth | Empty at Hard stall | Expert Hint actions | XY-Wing / Swordfish actions | Exact nodes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2219156 | 3 | 4 | 29 | 67 | 2 / 0 | 918 |
| 2209863 | 5 | 2 | 47 | 75 | 3 / 5 | 701 |
| 2215482 | 1 | 2 | 51 | 75 | 1 / 1 | 2,298 |

Ordinary Hard Hint and Apply also stalled on those three after 91, 73
and 79 actions respectively. On 2219156, the seven X-Wing hints came from
two patterns. Move 38 used the pivot at R2C5 (1 or 2) and wings at R3C6
(2 or 9) and R8C5 (1 or 9) to remove 9 from R1C5. Move 42 used a different
XY-Wing to leave only 6 at R2C7. All four premises occur on one recorded
dependency path. On 2209863 three distinct patterns appeared in Hint, but
only two occurred on one path. On 2215482 a Swordfish removed 8 at R5C9,
leaving 4 or 9. That cell became a wing for the next move. A further board,
2210852, reached depth three but stalled after both techniques.

## Methods and limits

The temporary offline constructor used xorshift32 (left 13, unsigned right
17, left 5) seeded per root. Each draw took the unsigned state modulo
the number of choices. Choose the first minimum-domain cell in row-major
order and draw from its remaining digits in increasing order without
replacement, consuming a draw even for one choice. After the first full
grid, Fisher–Yates shuffle indices 0–80 from the end. Try each removal with
an ascending-digit, two-answer search capped at 200,000 assignments.
Restore the clue on ambiguity or exhaustion. No completed grid was supplied
to the public solver.

The temporary filter saturated singles, skipped openings over six, then
propagated intersections and naked pairs and triples with singles. It
forwarded unfinished grids showing an immediate new pattern. This can
miss candidates, particularly those needing a hidden subset or X-Wing to
expose the first new pattern. The screen exhausted its declared range in
21.4 seconds. A repeat audit of the same pool took 22.5 seconds and added
no roots. Counts describe the screened sample, with no estimate of the
fraction of all grids that qualify.

The [extension](../../app/src/domain/sudokuExpert.ts) runs only after
ordinary Hard stalls and returns to Hard after each removal. XY-Wing
requires two non-peer wings that both see the pivot. Swordfish requires
two or three possible locations per source, three crossing lines and at
least two sources per crossing line. All 27 source cells contribute to
proof dependencies, while the hint marks only the possible locations.
The [Hint path](../../app/src/domain/sudokuHints.ts) rebuilds masks from
the clues and placed digits. In the experiment it skips filling empty
notes solely for peer checks, retaining those checks in the explanation.
Existing notes determine whether a hint has an effect. They cannot prove
a pattern. Apply updates one target or places its sole remaining digit
with ordinary peer note cleanup.

Depth uses the [prior study's](sudoku-challenge-screening.md) conservative
dependencies. Each path carries its own set of premises, with target and
conclusion excluded. This measures the recorded path. It cannot establish
a shortest proof, necessity under every solving order or human difficulty.

## Verification

The [Python exact solver](../../engine/src/queens_engine/sudoku.py) and
[app solver](../../app/src/domain/sudoku.ts) independently agreed on one
answer for each of the 162 held-out grids forwarded by the filter. All
21,603 public trace restrictions preserved the verified digit. At the
251 steps using a new rule, all 735 proposed eliminations across those
positions also preserved it, including alternatives to the first move.

All 41 new completions replayed through
[findSudokuHint and applySudokuHint](../../app/src/domain/sudokuHints.ts)
from empty notes. All 3,033 hint masks retained the verified digit,
including 62 XY-Wings and six Swordfish. The comparison used the answers
only for verification. A separate comparison with `6138460f` matched
the full default traces and first hints for 300 archived boards and the
three original previews.

From `app/`, run `npm test -- src/domain/sudokuExpert.test.ts` to replay
the qualifier, a Swordfish near miss, a stall and the six independent
[lesson certificates](sudoku-advanced-lessons.json). The tests block the
Hint path from using exact search. The research cases are test-only.
The temporary constructor and aggregate audit are described above and
are not part of this test. No browser path or public clue asset was added.
