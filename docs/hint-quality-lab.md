# Frontend Hint Quality Lab — methodology, results, proposals

Phase 3 primary milestone (B2/B3). Reproducible TypeScript benchmark that
walks committed archive puzzles through the **actual hint engines and
gameplay-state transitions** the app uses, plus the game-specific evidence
and ranked proposals that follow from the raw measurements.

- Tool: `app/scripts/hint-quality-lab.mjs` (run: `npm run lab:hints` from
  `app/`). Not wired into `npm test` or CI — it is a lab tool, like
  `engine/tools/benchmark.py`.
- Raw output: `docs/measurements/hint-quality-lab-2026-12.json`
  (full archive: 76 star-battle, 249 train-tracks, 76 tents, 76 nurikabe,
  228 killer-sudoku boards; commit recorded in `meta.commit`).
- Representative end-to-end verification: `app/e2e/hint-walk.spec.ts`
  (Playwright, `@smoke`, runs in PR CI; 3/3 passing at commit time).
- Reuses the archive hint-verification pattern of
  `app/scripts/verify-star-hints.mjs` (vite `ssrLoadModule` over
  `src/domain/*`), so the measured code is byte-identical to what ships.

## Methodology

Per puzzle, the walk mirrors the stage components exactly: request a hint via
the same function the stage calls (`checkedHint` for star battle,
`findTrackHint`, `findTentsHint`, `findNurikabeHint`, `findKillerSudokuHint`),
then apply it via the same transition (`placeQueenAutoMark`/`toggleMark`/
`clearCell`, `applyTrackHint`, `editTent`, `applyNurikabeHint`,
`applyKillerSudokuHint`). No manual moves. Per hint we record:

- **class**: `direct` (a stated deduction rule), `trial` (trial-and-
  contradiction: star-battle `trial` rule, train-tracks contradiction
  steps), `correction` (fixing a wrong player entry). No solution-revealing
  fallback exists in these five families; the class would be recorded if it
  did.
- **technique**: the rule label (e.g. `intersection`, `sea-connection`,
  `cage-combinations`).
- **correctness**: the suggested action checked against the family's unique
  solution oracle (`solveMarks`/`solveTracks`/`solveTents`/`solveNurikabe`/
  `solveKillerSudoku`).
- **latency** (ms), **repeated** (same signature as the previous hint),
  **unproductive** (application left the state unchanged).

Per board: completed/stalled/timeout outcome, hint count, remaining unsolved
cells at a stall. Aggregates: median/p95/max for latency and hints-per-board
(median = mean of two middle values for even n; p95 = nearest-rank
`ceil(0.95n)-1`). Sampling is stratified by id-suffix variant + board shape
(seedable via `--sample-seed`, capped via `--limit`).

Word Paths and Horse Enclosure are deliberately excluded: they have no
logical-deduction hint contract, so deduction metrics would be meaningless.

## Results (full archive, 2026-12 measurement)

| Family | Boards | Completed via hints | Stalled | Incorrect hint actions | Unproductive | Repeated | Hints/board med (p95/max) | Hint latency ms med (p95/max) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| star-battle | 76 | 76 (100%) | 0 | 0 | 0 | 0 | 54 (64/69) | 0.030 (111.6/408.6) |
| train-tracks | 249 | 249 (100%) | 0 | 0 | 0 | 0 | 118 (177/192) | 0.376 (0.777/2.9) |
| tents | 76 | 76 (100%) | 0 | 0 | 0 | 0 | 82 (82/82) | 0.220 (0.293/0.9) |
| nurikabe | 76 | **5 (6.6%)** | **71** | 0 | 0 | 0 | 41 (42/42) | 0.010 (0.089/19.2) |
| killer-sudoku | 228 | 228 (100%) | 0 | 0 | 0 | 0 | 73 (77/78) | 0.028 (0.125/60.4) |

Every suggested action was correct in all five families (0 incorrect of
~55k hints) — the engines never mislead; the gaps are completeness and
latency, not correctness.

### Class and technique distributions

- **star-battle**: 3,989 hints = 2,379 direct + **1,610 trial (40%)**
  (the walk applies queen hints with `toggleQueen`, the app's default
  auto-mark-off transition; an A/B check on the archive shows the hint
  stream is identical either way — only the end-board mark count differs —
  and `--auto-mark` is recorded in `meta.auto_mark`).
  By stratum: 9x9 boards 1,454/3,564 trial (41%); 8x8 156/425 (37%).
  Technique counts: intersection 883, single-region 563, subset 458,
  fill 240, singles-row/col 235, trial 1,610. Trial latency median 25.5 ms,
  max 408.6 ms, vs direct median 0.007 ms — trial hints are ~3,600x slower
  and dominate p95.
- **train-tracks**: 29,601 hints, only 24 trial (0.08%); trial concentrated
  in small boards (13/6,295 on 8x8, 1/1,288 on 7x7). Techniques:
  connection 123/sample-dominated direct steps, row/column-count, line-capacity,
  loop.
- **tents**: 6,205 hints, all direct: placement-rule 5,800,
  line-arrangements 405.
- **nurikabe**: 1,881 hints, all direct; **71/76 boards stall** with median
  **19 cells remaining** (max 33). Techniques at stall: sea-connection 40,
  unreachable 11, completed-island 9, sea-square 8, island-expansion 3.
  All-time technique counts: completed-island 893, unreachable 443,
  sea-connection 183, sea-square 161, island-expansion 125, separate-islands 76.
- **killer-sudoku** (stratified by displayed difficulty): easy 76/76
  complete, mean 68.8 hints/board (single 2,148, cage-combinations 3,084);
  medium 76/76, 73.1 (single 2,172, cage 3,269, hidden-single 115); hard
  76/76, 74.9 (single 2,201, cage 2,962, **hidden-single 529**). The
  difficulty bands show up exactly where expected (hidden-single is a
  hard-board technique), so the displayed difficulty is a meaningful signal.

## Game-specific evidence (B3)

1. **The Queens samples that needed trial reasoning** are `2026-10-02` and
   `2026-09-28` (the v1 baseline's sample caught the first; the v2 stratified
   re-run over the archive, `docs/measurements/benchmark-v2-2026-12.json`,
   caught both). Both are generator version **1** (legacy), carry **no
   difficulty band** (pre-ramp) and are 8x8. The ramp and its logic-only gate
   landed 2026-10-02 (commit `017434a`) and the v3 three-cell-minimum
   generator gate on 2026-10-29 (`ff57e8b`), so both boards **predate the
   relevant generation gates**: historical artifacts, not current-policy
   defects. Every banded (post-ramp) Queens board in the v2 sample solves by
   pure deduction.
2. **Star Battle direct-deduction bottleneck**: after singles/intersection/
   subset exhaust, 9x9 boards fall to trial-and-contradiction for ~41% of
   hints, and each trial hint costs a bounded search (median 55 ms, p95
   261 ms, max 924 ms). The publish gate already accepts this (the app hint
   walk completes 76/76), but the latency tail is the thing players feel.
3. **Nurikabe logical completion rate: 5/76 (6.6%)**. Direct deductions
   stall with a median of 19 unsolved cells; the stall is dominated by
   missing sea-connectivity reasoning (sea-connection is the last technique
   firing on 40/71 stalled boards).
4. **Sudoku/Killer stratified by displayed difficulty**: see table above;
   killer hard boards use hidden-single 529 vs 115 (medium) — bands behave.
5. **Structural diversity**: the v2 engine benchmark's symmetry-aware
   duplicate counts over stratified samples are in its output
   (`benchmark-v2-2026-12.json`); the v1 baseline found 0 duplicates in
   120 files and v2 confirms over larger stratified samples.

## Ranked improvement proposals (evidence-backed; NOT implemented — findings for review)

1. **Nurikabe: add sea-connectivity deductions** (e.g. "the sea must stay
   connected, so this undecided cell adjacent to an isolated sea region is
   sea/land"). Evidence: 71/76 boards stall, median 19 cells remaining,
   sea-connection the last firing technique on 40/71. Highest impact on
   hint-completeness of any family.
2. **Star Battle: reduce trial-hint cost and share**. Evidence: 40% of
   hints are trial on 9x9; trial median 25.5 ms / max 408.6 ms vs direct
   0.007 ms. Candidates: memoize trial results across hint requests within a
   board, order trial candidates by contradiction-likelihood (the engine
   already uses the solution for branch order — quantify that), or add
   direct pair/region-subset rules to shrink the trial share.
3. **Killer Sudoku: nothing structural** — 100% completion, 0 incorrect;
   hidden-single concentration on hard boards matches the difficulty labels.
   Only watch latency max (64 ms) on hard boards.
4. **Train Tracks: fine as is** — 0.08% trial, all boards complete; small
   boards could get one more direct rule if trial share there is unwanted
   (13/6,295 on 8x8).
5. **Tents: fine as is** — 100% direct completion; line-arrangements already
   covers the hard steps (405 uses).

## Limitations

- Hint walks start from the empty board with the default auto-mark-off
  transition (`--auto-mark` to measure the other one); a player mid-board
  may get different hints (corrections never occur in these walks because
  no mistakes are made).
- Latency is in-process (no UI/render cost); the Playwright spec covers the
  end-to-end path representatively, not at scale.
- Correctness is checked against the app's own solution oracles, which are
  pinned to the Python engine by conformance tests.
- Star Battle's `trialHint` uses the solution to *order* candidate
  assumptions; the hint itself is still contradiction-derived, so it is
  classed `trial`, not `solution-revealing`.
- The engine benchmark v2 output and its interpretation live with PR
  `fix/benchmark-correctness-v2`; this report's raw data is the frontend
  lab's JSON above.
