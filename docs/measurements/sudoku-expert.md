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
