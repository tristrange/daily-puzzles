# Frontend Hint Quality Lab — methodology, results, proposals

Phase 3 primary milestone (B2/B3). Reproducible TypeScript benchmark that
walks committed archive puzzles through the **actual hint engines and
gameplay-state transitions** the app uses, plus the game-specific evidence
and ranked proposals that follow from the raw measurements.

- Tool: `app/scripts/hint-quality-lab.mjs` (run: `npm run lab:hints` from
  `app/`). Not wired into `npm test` or CI — it is a lab tool, like
  `engine/tools/benchmark.py`.
- Raw output: `docs/measurements/hint-quality-lab-2026-12.json`
  (full archive at commit `b46778f`: 76 star-battle, 249 train-tracks, 76
  tents, 76 nurikabe, 228 killer-sudoku boards; commit recorded in
  `meta.commit`). The archive has since grown (78/255/78/78/234 at `7e5330f`);
  wave-3 measurements below use the current archive and a new raw file.
- Wave-3 raw output: `docs/measurements/hint-quality-lab-wave3-2026-12.json`
  (measured at commit `7e5330f` on a dirty worktree — recorded in
  `meta.commit` / `meta.worktree_dirty`; the wave-3 engine changes are exactly
  the uncommitted diff).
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
(seedable via `--sample-seed`, capped via `--limit`). Additional flags:
`--archive <dir>` measures a held-out directory instead of the committed
archive; `--capture-stalls <file>` writes reproducible captured states —
`stalls[]` (the serialized game where the engine returned `none` while
unsolved) and `trialOnsets[]` (the first state where direct deductions
exhausted and trial reasoning began). `meta` records the measured code
revision (`commit`), whether the worktree was dirty (`worktree_dirty`), and
the archive path. Correctness is three-valued and aggregated separately:
`correct_actions` (verified against the family oracle), `incorrect_actions`,
`unverifiable_actions` (oracle not unique).

Word Paths now has a logical-deduction hint contract (`findWordTeachHint`:
forced-slot, forced-cell, and disjoint-elimination rules over bounded local
candidate sets with arc-consistency propagation) but is not yet wired into
the lab walk. Direct verification on December 28 across all 97 published
boards: **all 97 boards solve completely using teaching hints alone**
(0 stalls, max 5 steps per board). Proof type distribution across 467 hint
applications: forced-slot=390, forced-cell=63, disjoint-elimination=14.
Every hint is verified against the exact-cover oracle (`findWordHint`) —
after applying a teaching hint the oracle never reports dead-end on a
solvable board. Propagation uses monotonic deletion with per-pair domain
re-reads (no stale snapshots), meters inner compatibility checks, and
explains each actual removed path and the blocking domain in chronological
order, including prerequisite reductions. A proof beyond the readability
bounds stalls rather than presenting incomplete evidence. Budget exhaustion during enumeration or propagation returns
`limit`, never a false conflict. Horse Enclosure remains excluded: it has
no logical-deduction hint contract, so deduction metrics would be meaningless.

## Results (full archive, 2026-12 measurement)

| Family | Boards | Completed via hints | Stalled | Incorrect hint actions | Unproductive | Repeated | Hints/board med (p95/max) | Hint latency ms med (p95/max) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| star-battle | 76 | 76 (100%) | 0 | 0 | 0 | 0 | 54 (64/69) | 0.030 (111.6/408.6) |
| train-tracks | 249 | 249 (100%) | 0 | 0 | 0 | 0 | 118 (177/192) | 0.376 (0.777/2.9) |
| tents | 76 | 76 (100%) | 0 | 0 | 0 | 0 | 82 (82/82) | 0.220 (0.293/0.9) |
| nurikabe | 76 | **5 (6.6%)** | **71** | 0 | 0 | 0 | 41 (42/42) | 0.010 (0.089/19.2) |
| killer-sudoku | 228 | 228 (100%) | 0 | 0 | 0 | 0 | 73 (77/78) | 0.028 (0.125/60.4) |

Every suggested action was correct in all five families (0 incorrect of
58,156 hints, per the raw JSON; all 58,156 verified correct, 0 unverifiable)
— the engines never mislead; the gaps are completeness and latency, not
correctness.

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
   hints, and each trial hint costs a bounded search (median 25.5 ms, p95
   166.8 ms, max 408.6 ms, per the raw JSON — the earlier draft of this
   report quoted 55/261/924 ms, which the committed measurements do not
   support). The publish gate already accepts this (the app hint walk
   completes 76/76), but the latency tail is the thing players feel.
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

## Wave 3 results (2026-12, implemented after the measurement above)

Raw output: `docs/measurements/hint-quality-lab-wave3-2026-12.json` (full
current archive: 78 star-battle, 255 train-tracks, 78 tents, 78 nurikabe, 234
killer-sudoku; measured at commit `7e5330f` with the wave-3 diff uncommitted —
`meta.worktree_dirty: true`). Before/after use the same archive and the same
walk; "before" is the `7e5330f` code re-run on the current archive.

### Nurikabe (workstream A) — 5/78 → 78/78 completed via hints

New direct rules in `app/src/domain/nurikabeHints.ts`, each enumerating a
numbered island's feasible full layouts (connected, exact clue size, not
touching other clues, consistent with current marks): `island-shape-land`
(a cell in every layout → land), `island-shape-sea` (a cell in no layout of
any island → sea; a more precise `unreachable`), `island-halo` (a cell
touching every layout of one island → sea, else two islands merge). When the
direct rules stall, `findNurikabeHint` falls back to an explained, bounded
contradiction search (`kind: 'trial'`, rule `trial`): assume the wrong value
for an undecided cell, prove no valid completion exists within the node budget,
conclude the opposite. The unique-solution oracle only orders the attempts.

| Metric (78 archive boards) | Before | After |
| --- | ---: | ---: |
| Completed via hints | 5 (6.4%) | **78 (100%)** |
| Stalled | 71, median 19 cells left (max 33) | 0 |
| Hints | 1,921 (all direct) | 3,233 = 3,008 direct (93.0%) + 225 trial (7.0%) |
| Verified correct / incorrect / unverifiable | 1,921 / 0 / 0 | 3,233 / 0 / 0 |
| New-technique usage | — | island-shape-land 54, island-shape-sea 90, island-halo 30, trial 225 (60/78 boards used ≥1 trial) |
| Hints per board med (p95/max) | 41 (42/42) | 42 (—/42) |
| Hint latency ms med (p95/max) | 0.009 (0.084/17.8) | 0.010 (0.181/18.2); trial-only med 0.119 (p95 0.687, max 7.8) |

Direct rules alone (no trial) complete 18/78; the trial fallback is what
closes the rest, and it is classified `trial`, never `deduction`.
Held-out check: 24 fresh boards from the frozen v1 generator (seeds
900001+, not in the archive) went from 2/24 completed (22 stalled, median 19
left) to **24/24**, 946 direct + 50 trial (95.0% direct), 0 incorrect,
latency med 0.014 / p95 0.185 / max 10.2 ms
(`node scripts/hint-quality-lab.mjs --families nurikabe --archive <dir>`).

### Star Battle (workstream B) — trial share 40.2% → 20.4%

New direct rule `arrangement` in both `app/src/domain/hints.ts` and
`engine/src/queens_engine/deduce.py` (parity kept; `hint-baseline.json`
regenerated, 8,408 positions, all oracle-checked): enumerate one group's
feasible star placements (pairwise non-touching candidates within the region
/ row / column); a cell in all of them is a forced star, a candidate in none
is dead. A latent parity gap was fixed alongside: intersection victim order is
now explicitly sorted in both languages. Lesson fixtures' `baselineIndex`
provenance was re-pinned (4 values; frozen moves and marks unchanged).

| Metric (78 archive boards) | Before | After |
| --- | ---: | ---: |
| Completed | 78 (100%) | 78 (100%) |
| Hints = direct + trial | 4,095 = 2,449 + 1,646 (**40.2% trial**) | 3,459 = 2,754 + 705 (**20.4% trial**) |
| Verified correct / incorrect | 4,095 / 0 | 3,459 / 0 |
| `arrangement` uses | — | 407 |
| Hints per board med (p95/max) | 54 (64/69) | 44 (58/60) |
| Hint latency ms med (p95/max) | 0.026 (112.5/406.2) | 0.014 (49.0/244.0) |

Held-out check: 16 freshly generated star boards (seeds 777001+) stayed
16/16 completed, trial share 41.3% → 20.4%, p95 latency 113.1 → 43.7 ms,
max 434.8 → 119.2 ms, 0 incorrect.

### Unchanged families

train-tracks 255/255 (24 trial, 0.08%), tents 78/78 all direct, killer-sudoku
234/234 all direct — all 0 incorrect, latency distributions unchanged.

## Final verification — Phase 3 closure (2026-12-10)

Reproducible closure benchmark run from a **clean, committed revision**:
`6e1f73d` (branch `fix/nurikabe-search-budgets`: Nurikabe search-budget
hardening + the lab's `--direct-only` flag), `git status --porcelain` empty at
measurement time (`meta.worktree_dirty: false` in every output), Node
v26.14.0. Raw outputs, all new files — previous measurement files are
preserved untouched:

- `docs/measurements/hint-quality-lab-final-2026-12.json` — full archive,
  all five families, with trial reasoning.
- `docs/measurements/hint-quality-lab-final-direct-only-2026-12.json` — same
  run with `--direct-only` (trial-class hints count as a stall).
- `docs/measurements/hint-quality-lab-final-heldout-2026-12.json` and
  `...-heldout-direct-only-2026-12.json` — held-out boards: 24 fresh boards
  from the frozen v1 generator, seeds 900001–900024 (ids
  `2027-01-01-nurikabe` … `2027-01-24-nurikabe`, not in the archive),
  generated with
  `uv run python -c "from queens_engine.nurikabe_gen import generate; …"` from
  `engine/` and measured via `--families nurikabe --archive <dir>`.

### Identical-ID comparison against the historical baselines

- vs wave-3 (`hint-quality-lab-wave3-2026-12.json`, measured at `7e5330f`):
  all **723/723 common puzzle IDs identical** — same outcome, same hint
  count, and the same per-hint technique sequence per board. The budget
  hardening is a behavioral no-op on the archive; only latency tails moved
  within noise.
- vs the original baseline (`hint-quality-lab-2026-12.json`, `b46778f`):
  on the 76 common nurikabe ids, completion went **5/76 → 76/76**; every
  other family stayed at 100% on its common ids.

### Final numbers (full archive, 723 boards, commit `6e1f73d`)

| Family | Boards | Completed (with trial) | Direct-only | Hints (direct+trial) | Verified / incorrect / unverifiable | Latency ms med (p95/max) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| star-battle | 78 | **78 (100%)** | 7 | 3,459 (2,754+705) | 3,459 / 0 / 0 | 0.021 (56.2/288.3) |
| train-tracks | 255 | **255 (100%)** | 241 | 30,331 (30,307+24) | 30,331 / 0 / 0 | 0.421 (1.01/7.7) |
| tents | 78 | **78 (100%)** | 78 | 6,368 (all direct) | 6,368 / 0 / 0 | 0.219 (0.29/0.9) |
| nurikabe | 78 | **78 (100%)** | 18 | 3,233 (3,008+225) | 3,233 / 0 / 0 | 0.010 (0.18/18.9) |
| killer-sudoku | 234 | **234 (100%)** | 234 | 16,919 (all direct) | 16,919 / 0 / 0 | 0.028 (0.13/60.9) |

Held-out nurikabe (24 boards, seeds 900001–900024): **24/24 completed** with
trial (996 hints = 946 direct + 50 trial, 95.0% direct, 996/0/0 verified),
latency med 0.015 (p95 0.19/max 11.2) ms; **6/24 direct-only**. Identical to
the wave-3 held-out run on the same seeds.

No regression was identified, so no further solver changes were made.

## Ranked improvement proposals (evidence-backed; status after wave 3)

1. **Nurikabe sea-connectivity and island-layout deductions** — IMPLEMENTED
   in wave 3 as `island-shape-land` / `island-shape-sea` / `island-halo` plus
   an explained bounded trial fallback: 5/78 → 78/78 completion, 93% direct
   hints, 0 incorrect (see wave-3 table above).
2. **Star Battle trial-share reduction** — IMPLEMENTED in wave 3 as the
   `arrangement` rule (TS + Python parity): trial share 40.2% → 20.4%, p95
   latency 112.5 → 49.0 ms, completion unchanged at 100%, 0 incorrect. The
   remaining trial hints still cost a bounded search (max 244 ms); memoizing
   trial results across hint requests within a board is the next candidate
   only if profiling shows it matters.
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
