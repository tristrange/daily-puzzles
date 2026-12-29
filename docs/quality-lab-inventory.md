# Quality infrastructure inventory — workstream B1

Per-game survey of what the engine and app can *prove or measure* about each of the
ten published puzzle families at commit `ee45ce6` (branch `feat/quality-lab`). Scope:
generation gates, exact vs logical solvability certification, hint engines on both
sides of the language boundary, difficulty measurement, and existing benchmark tools.
Every claim is marked **CONFIRMED** (pinned by a named test/tool) or **UNMEASURED**.

Four claims are kept separate throughout, because the codebase keeps them separate:

| Claim | Meaning | Where it lives |
| --- | --- | --- |
| Exact solvability | at least one solution exists | exact counters (`solver.py`, per-family `solve`) |
| Unique solvability | exactly one solution | the publish-time certification, re-verified over the archive by `tools/verify.py` |
| Logical solvability | finishable by deduction without guessing | `deduce` engines and the generation/publish gates that use them |
| Enjoyable human solving | a player has a good time | **UNMEASURED for every family** — only proxies exist (bands, sizes, levels, score floors) |

## Shared machinery (documented once)

**Determinism.** `engine/src/queens_engine/prng.py:20` — hand-rolled SplitMix64
(`next_u64` :32, unbiased `below` :40, `shuffled` :52), pinned instead of Python's
`random` so a seed replays byte-for-byte on every platform; golden vectors in
`engine/tests/test_prng.py`. Seeds are uint32 (`generator.py:38 MAX_SEED`), derived
from the puzzle id by `tools/generate.py:53 seed_from_date` (SHA-256 of the id). Every
generator is a pure function of `(seed, generator_version)`; `generatorVersion` is
stored in each file and is part of replay. CONFIRMED: `test_generator.py`,
`test_tracks_gen.py` (pinned values), PYTHONHASHSEED-invariance across all 10 families
(audit-2026-12.md "verified sound").

**Generator versions.** Marks: Queens v1 legacy / v3 current, Star Battle v2
(`generator.py:47-52`). Tracks: v1/v2/v3 (`rulebook.py:128 TRACKS_GENERATOR_VERSION=3`,
replay branches `rulebook.py:644-660`; frozen fixtures `engine/tests/fixtures/tracks-v{2,3}-seed7.json`).
Word Paths: v1/v2/v3 (`word_paths_gen.py`, `word_paths_gen_v2.py`, `word_paths_gen_v3.py`;
replay `rulebook.py:827-833`). Trio/Tents/Nurikabe/Sudoku/Killer/Enclosure: v1 each
(`*_gen.py GENERATOR_VERSION = 1`).

**Exact solution counting (marks).** `solver.py` — `count_solutions(board, limit=2)`
:67 (`DEFAULT_LIMIT = 2` :38, returns `min(actual, limit)`), `iter_solutions` :82,
`has_unique_solution` :94. Mixed-radix packed state, per-call memo, no time cutoff.
CONFIRMED against an independent brute-force oracle in `engine/tests/test_solver.py`
(audit: 120 queens/star + 200 tracks boards, 0 mismatches).

**Deduction engine (marks).** `deduce.py` — rules `single-region/row/column` :302,
`intersection` :350, `subset` :492, plus bounded hypothesis search `_guess_search`
:655 (`DEFAULT_GUESS_CAP = 512` :62, `TRIAL` steps :58). `deduce()` :694 returns a
`DeductionTrace` (:109) with `solved`/`needs_guessing`/`solution`; `allow_guesses=False`
is the logic-only signal. `first_forced_move()` :582 is the engine half of the app's
hint engine. CONFIRMED: `test_deduce.py` (never-mislead hammering + determinism),
`tools/trace_baseline.py` → `engine/tests/fixtures/queens-traces.json` (48 boards,
full rule sequences; sizes 5-8 × seeds 0-11, `trace_baseline.py:51-52`) asserted by
`test_trace_baseline.py`.

**Difficulty.** `difficulty.py` — `score_difficulty` :82 from the trace:
`RULE_WEIGHTS` :43 (singles 1, intersection/fill 2, subset 4, trial 5 + 0.5/guess),
`GUESSING_FLOOR = 2` :58, `LEVEL_NAMES` :60, `SCORE_BANDS` :66. A *soft* signal by
design (module docstring). Only Queens is `rated` (`rulebook.py:171`), and only Queens
files carry `difficulty`. **Since PR #236 (commit `faa1818`) Queens bands are
internal-only**: `app/src/domain/games.ts:144 PUZZLE_TYPE_HAS_DIFFICULTY` has
`queens: false`, so Today cards, archive and header never print them — the engine
still records and verifies the band (`verify_replay` compares it,
`rulebook.py:1913-1921`; ramp check `verify.py:151`).

**Ramp.** `ramp.py` — `WEEKLY_RAMP` :100 (Mon 7x7 Medium … Sun 9x9 Expert),
`RAMP_START` :90, `RAMP_ATTEMPTS` :112, `generate_ramped` :131: walks the seed upward,
requires `deduce(allow_guesses=False).solved` (ramp.py:172) — **the logic-only gate for
Queens** — and never accepts a band above target. CONFIRMED: `test_ramp.py`,
`test_rulebook.py` (the set of `on_ramp` types is exactly Queens), ramp check in
`verify.py:151-191`.

**Rulebook registry.** `rulebook.py:135 Rulebook` (per-type facts: `certification`
:143, `on_ramp` :155, `rated` :171, `logic_only` :176, `published` :190,
`seed_batch_size` :193) with abstract `generate`/`count_solutions`/`deduce`/`replay`/
`parse_board`/`board_to_dict`; `_RULEBOOKS` :1844 registers all ten types.
`verify_replay` :1883 regenerates from the seed and compares board **and**
`generator_version` **and** recorded difficulty.

**Archive verification.** `engine/tools/verify.py` `main` :249 — per committed file:
id/filename match, type match, `verify_replay`, ramp check (:151), cross-file layout
repeat windows (`_star_repeat_problem` :69, `_nurikabe_repeat_problem` :109,
`_enclosure_repeat_problem` :129; 14-day windows), and canonical-byte equality.
`--jobs N` parallel replay (spawn pool); budget `RuntimeError`s fail one file, not the
run (`_check_file` :223, `_repeat_problem` :201; audit C3). CONFIRMED:
`engine/tests/test_verify_parallel.py`; perf measured in
`docs/measurements/archive-verification-parallel.json` and
`docs/archive-verification-performance.md` (906 puzzles, 539 s serial single-worker
diagnostic).

**Publishing.** `engine/tools/publish.py` `main` :296 — idempotent gap-fill from
`ARCHIVE_START` to today+lead; per-type recipe chosen by `book.on_ramp`
(`_generate` :236-293): ramped types get `generate_ramped` + recorded band
(:256); off-ramp types bump the seed by `seed_batch_size` on failure, skip
nearby-layout repeats for star/nurikabe/enclosure, and for Train Tracks / Star Battle
additionally require the **app's hint engine to complete the board**
(`tracks_hints_solve` :286, `star_hints_solve` :289 → `tools/track_hints.py:14`,
`tools/star_hints.py:14` → `app/scripts/verify-track-hints.mjs`,
`app/scripts/verify-star-hints.mjs`; npm scripts `check:tracks-hints`,
`check:star-hints`, `app/package.json:11-12`). `--check` is the read-only monitor.
Entry point for one-off generation: `tools/generate.py:85` (`--logic-only` walks
`LOGIC_ONLY_TRIES = 32` seeds, :44).

**Schema + cross-language conformance.** `schema/puzzle.schema.json` (structural
only; the `id` pattern is generated from `conformance/id-cases/manifest.json` by
`tools/schema_ids.py --check`). `conformance/` suites are asserted from **both**
languages: `schema-cases/`, `board-cases/`, `hint-cases/`, `id-cases/`, `band-cases/`,
`word-paths/` (30 replay files + vocabulary digests), `enclosure-cases/`,
`sudoku-preview/` — engine side `engine/tests/test_conformance_{schema,board,hints,ids,bands}.py`,
app side `app/src/domain/{conformance,boardConformance,hintConformance,idConformance,bandConformance}.test.ts`.
`conformance/README.md` documents the suites and their limits (curated hint cases
missed the #52 multi-star bug; the generated baselines below close that).

**Generated baselines (golden corpora, both sides).**

| Tool | Fixture | Engine test | App test |
| --- | --- | --- | --- |
| `tools/hint_baseline.py` | `engine/tests/fixtures/hint-baseline.json` (152 marks puzzles, 7,900 walked positions at this commit) | `test_hint_baseline.py` | `app/src/domain/hintBaseline.test.ts` |
| `tools/trio_baseline.py` | `engine/tests/fixtures/trio-baseline.json` (76 trio puzzles, 6,232 prefixes) | `test_trio_baseline.py` | `app/src/domain/trioBaseline.test.ts` |
| `tools/solution_baseline.py` | `engine/tests/fixtures/solution-hashes.json` (1,145 puzzles, SHA-256 of canonical solution payload; **Word Paths excluded** — the app has no exact-cover solver) | `test_solution_baseline.py` | `app/src/domain/solutionBaseline.test.ts` |
| `tools/trace_baseline.py` | `engine/tests/fixtures/queens-traces.json` (48 boards) | `test_trace_baseline.py` | — |

Each baseline tool has a `differences()` check that is itself tested against a
deliberately corrupted fixture, so a golden file that compares nothing fails.

**App-side hint/solver layer.** `app/src/domain/hints.ts` (`firstHint` :552 — a port of
`deduce.py`'s pure-rule half, same rule order, stops at first firing; `trialHint`
:682 for the hypothesis fallback), `checkedHints.ts` (`checkedHint` :110 wraps hints
with `solveMarks` exact counting up to 2 solutions for entry checking),
`hintLessons.ts` (hint→lesson routing), per-family `trackHints.ts` / `trioHints.ts` /
`tentsHints.ts` / `nurikabeHints.ts` / `sudokuHints.ts` / `killerSudokuHints.ts` /
`wordHints.ts`, plus per-family Check solvers (`tracksCheck.ts`, `trioCheck.ts`,
`tentsCheck.ts`, `nurikabeSolve.ts`, `sudoku.ts`, `killerSudokuHints.ts`) pinned by
`solutionBaseline.test.ts`. `games.ts:93 PUZZLE_TYPE_HAS_HINTS` — every family has
hints except enclosure.

---

## 1. Queens

- **Generator.** `generator.py:114 generate_puzzle` (v3: random region seeds, regions ≥3
  cells, `MIN_QUEENS_REGION_SIZE` :44; v1 frozen for replay :48). Uniqueness gate
  `has_unique_solution(board)` :161 inside a per-size attempt budget
  (`DEFAULT_ATTEMPTS` :80). Entry points: `tools/generate.py:85`, `tools/publish.py:296`
  via `MarkRulebook.generate` (`rulebook.py:399`). Ramp: `ramp.py:131 generate_ramped`
  — **logic-only certified at generation** (`deduce(allow_guesses=False).solved`,
  ramp.py:172) and band ≤ weekday target. CONFIRMED: `test_generator.py`, `test_ramp.py`,
  `test_rulebook.py`.
- **Exact solver / uniqueness at publish.** `solver.py:67 count_solutions(limit=2)`;
  publish writes the board only after the gate; archive-wide re-proof via
  `verify.py:223 _check_file → verify_replay` (`rulebook.py:1883`). CONFIRMED:
  `test_solver.py` (brute-force oracle), `test_verify_parallel.py`, audit parity run
  (1,125/1,125 uniqueness verdicts agree engine vs app).
- **Logical solver.** `deduce.py:694`; logic-only gate at generation (ramp) and at CLI
  (`tools/generate.py --logic-only`). CONFIRMED: `test_deduce.py`,
  `trace_baseline` fixture.
- **Hints.** Engine: `deduce.py:582 first_forced_move`. App: `hints.ts:552 firstHint`,
  `checkedHints.ts:110 checkedHint` (+`trialHint` fallback). Pinned by
  `conformance/hint-cases/` (both sides), the generated `hint-baseline.json` sweep
  (every solution prefix of every committed marks puzzle — so **the frontend hint
  engine is exercised to completion on every committed queens board**; 1,299 positions
  when the README was written, 7,900 rows now), and `hintConformance.test.ts` /
  `hintBaseline.test.ts`. CONFIRMED.
- **Difficulty.** `difficulty.py:82` score + band recorded in the file
  (`rulebook.py:171 rated=True`; publish `publish.py:256`); ramp check in
  `verify.py:151`. Player-facing display removed in PR #236 (`games.ts:144`) —
  **internal measurement only since then**. CONFIRMED as recorded/verified;
  UNMEASURED as a player-experience signal (the PR's own rationale: bands don't track
  experienced difficulty; 560-board measurement in `docs/engine.md` shows Nightmare
  is unreachable without guessing).
- **Benchmarks.** Ramp cost table (`docs/engine.md`, measured per weekday); archive
  verification perf (`docs/archive-verification-performance.md`). No queens-specific
  generation benchmark tool.
- **Unmeasured.** Human enjoyment; band validity vs players; distribution of rule mix
  per band beyond the trace baseline.

## 2. Star Battle

- **Generator.** Same `generator.py:114`, version 2 (`STAR_BATTLE_GENERATOR_VERSION`
  :52), feasible pairs `(8,2),(9,2)` only (`FEASIBLE_STAR_BATTLE` :75); published pinned
  at 9x9, 2 stars (`rulebook.py:117-121`). Uniqueness gate as Queens (:161). Publish
  bumps the seed while the solution layout repeats a board within
  `STAR_LAYOUT_WINDOW_DAYS = 14` (`publish.py:275-281`;
  archive-side `verify.py:69 _star_repeat_problem`).
- **Exact solver / uniqueness.** Same `solver.py` (multi-star capacities, column
  counting); `MarkRulebook.count_solutions` `rulebook.py:421`. Unique-solution
  certification at publish: generation gate + `verify_replay`. CONFIRMED.
- **Logical solver.** `deduce.py` runs on k=2 boards (same code, `stars_per_row` read
  from the board), but `logic_only=False` for star (`rulebook.py:176` comment:
  ~0.1% of 8x8 two-star boards finish without guessing; `tools/generate.py:107`
  refuses `--logic-only`). Instead, **publish gates on the app hint walk**:
  `star_hints_solve` → `app/scripts/verify-star-hints.mjs` must print `solved`
  (fail-closed on errors, 120 s timeout; `tools/star_hints.py:14-30`). CONFIRMED:
  `engine/tests/test_star_hints.py`, `app/src/domain/trackPublishCheck.test.ts`-style
  coverage via `checkedHints.test.ts`; archive replay `npm run check:star-hints`.
  So logical solvability of published star boards is certified **via the app engine**.
- **Hints.** App `hints.ts`/`checkedHints.ts` (shared with Queens; the #52 port bug
  was here); pinned by `hint-cases/` + `hint-baseline.json` (includes `-star.json`
  puzzles). Lessons: `tools/star_battle_lessons.py` certifies 12 frozen positions and
  `tools/star_battle_chains.py` 3 chains against exact solvers
  (`docs/measurements/star-battle-lessons.json`, `star-battle-chains.json`;
  `test_star_battle_lessons.py`, `test_star_battle_chains.py`).
- **Difficulty.** `rated=False` (`rulebook.py:171` comment + registry :1844): measured
  25 generated 9x9 two-star boards → 24 Nightmare + 1 Expert, all 25 needing a
  hypothesis (`docs/journal.md:95-110`, reproducible snippet) — the score measures
  work, not hardness, so no band is recorded. UNMEASURED as a difficulty signal.
- **Unmeasured.** Player-facing difficulty; how close boards come to stalling the app
  hint engine (only pass/fail is recorded); memory-replay beyond the 14-day window.

## 3. Train Tracks

- **Generator.** `tracks_gen.py:269 generate_grid` — self-avoiding route from the left
  edge, givens pinned one at a time until `count_solutions(limit=2) == 1`
  (`_pin_route` :231-266; v3 adds scattered givens, `_CHECK_STATES = 10_000` :74,
  `_SEED_STATES = 1_000_000` :75, `SearchBudget` `tracks.py:80`). Versions 1/2/3 replay
  (`rulebook.py:644`); sizes come from the id: legacy 7x7 or named
  small/medium/large (`track_sizes.py`, `TrackRulebook.daily_ids` `rulebook.py:558`).
  Entry: `tools/generate.py`/`publish.py` via `TrackRulebook.generate` :563.
- **Exact solver / uniqueness.** `tracks.py:458 count_solutions(limit=2)`,
  `iter_solutions` :446, `TrackSearchLimitError` :76. Uniqueness certified at
  generation (the pin loop) and re-proven at verify. CONFIRMED: `test_tracks.py`,
  `test_tracks_gen.py`, independent validator `tools/benchmark_tracks.py:45 obeys` /
  :84 `validate`.
- **Logical solver.** **None engine-side** — `TrackRulebook.deduce` returns `None`
  (`rulebook.py:623-641`, "plays without hints rather than with wrong ones").
  Logical solvability is certified **via the app's hint engine at publish**:
  `tracks_hints_solve` → `app/scripts/verify-track-hints.mjs` walks
  `findTrackHint` (`app/src/domain/trackHints.ts:5`, rules: edge, row-count,
  column-count, connection, line-connection, line-capacity, line-pattern, loop,
  contradiction) from the givens to `isTracksSolved`; stall → seed bump
  (`publish.py:286`). CONFIRMED: `test_track_hints.py`,
  `app/src/domain/trackPublishCheck.test.ts`, `npm run check:tracks-hints`.
- **Difficulty.** `rated=False`, off-ramp; the lever is board size
  (small/medium/large). Measured: `tools/benchmark_tracks.py` (sizes 8/10/12 × seeds
  0-99, 10 s per-seed timeout as a *measurement* outcome only) and
  `docs/measurements/train-tracks-daily-sizes.json` (per-day generation timings).
- **Unmeasured.** Hint-step counts / how deep the walk goes per board; givens-count
  distribution across sizes; human enjoyment per size. CONFIRMED only: unique +
  app-hint-completable + deterministic replay.

## 4. Word Paths

- **Generator.** `word_paths_gen.py:57` (v1), `word_paths_gen_v2.py:22` (v2),
  `word_paths_gen_v3.py:63` (v3: 6x6, lengths 3-7, 25 letters / 11 blockers,
  `MAX_LEGAL_PATHS = 50` cap :31). Gate: `count_solutions(grid, accepted) == 1` against
  the full acceptance vocabulary (v3 :94). Recipes frozen per `generatorVersion`;
  replay `rulebook.py:827`; budgets `SearchBudget(500_000)` (`rulebook.py:782-786`).
  Vocabularies pinned by SHA-256 digests in both languages
  (`conformance/word-paths/`, `docs/measurements/word-paths-v3.json`).
- **Exact solver / uniqueness.** `word_paths.py:305 count_solutions` over exhaustive
  covers (`iter_solutions` :275; `vocabulary_paths` :229 dedups by `(word, mask)` —
  the audit C7 fix, direction-safe: `count==1` still implies unique). Uniqueness
  certified at generation; CI checks 10 seeds per run against an independent solver,
  all 100 in the Monday `generator_sweep` (`docs/pipeline.md`; `test_word_paths.py`).
  CONFIRMED: `test_word_paths_contract.py`, `conformance/word-paths/` (10 v1 + 10 v2
  + 10 v3 replay files + invalid mutations, both sides).
- **Logical solver.** None — `WordPathRulebook.deduce` returns `None`
  (`rulebook.py:811`); `logic_only=False` :751. UNMEASURED: logical solvability.
- **Hints.** App-only: `wordHints.ts` `findWordHint` — finds one completion from the
  current words, never from a shipped answer; tests `wordHints.test.ts`. The app has
  **no exact-cover solver**, so `solution_baseline` excludes word paths
  (`solutionBaseline.test.ts` header; uniqueness pinned by `conformance/word-paths/`).
  No publish-time hint walk. UNMEASURED: whether the app hint engine finishes
  generated boards end-to-end.
- **Difficulty.** `rated=False`, off-ramp :749-750. Measurements:
  `tools/benchmark_word_paths.py` + `docs/measurements/word-paths-pilot.json` (v1:
  100/100 seeds, "experimental; not approved for daily publication"),
  `word-paths-vocabulary-v2.json` (99/100), `word-paths-v3.json` (v3 recipe summary +
  vocabulary digests).
- **Unmeasured.** Logical solvability; hint-walk completeness; word-frequency
  familiarity of answers (digests pin the lists, nothing measures player recognition);
  cover-count distribution beyond the 50-path cap.

## 5. Trio

- **Generator.** `trio_gen.py:26 generate` (v1 frozen, `GENERATOR_VERSION=1` :17, 9x9,
  24 initial relations). Clue removal keeps only removals that stay solvable by
  direct deduction (`:53-56`), and the final grid must satisfy
  `solve(grid).solutions == (solution,)` exactly (:60-64). `TrioRulebook.generate`
  :923 re-requires `deduce_trio(grid).solved` :940. Entry: publish/generate.
- **Exact solver / uniqueness.** `trio.py:114 count_solutions(limit=2)`,
  `solve` :109 (bounded `max_attempts=100_000`, `TrioSearchLimitError` :28).
  Unique-solution certified at generation + verify replay. CONFIRMED:
  `test_trio.py`, `test_trio_contract.py`.
- **Logical solver.** `trio.py:231 deduce` (row-count, column-count, no-three,
  same/different propagation to a fixpoint; `LogicResult` :217). **Logic-only certified
  at generation** — both the removal loop and the rulebook re-check
  (`logic_only=True`, `rulebook.py:917`). CONFIRMED: `test_trio_gen.py`.
- **Hints.** App `trioHints.ts` (`deduceTrio` port + `findTrioHint`). Pinned by the
  generated sweep: `tools/trio_baseline.py` → `fixtures/trio-baseline.json` (every
  solution prefix of every committed trio puzzle: candidate masks + full step
  sequences), `test_trio_baseline.py`, app `trioBaseline.test.ts`; plus
  `conformance/hint-cases/` for marks/sudoku positions. Because generation requires
  `deduce().solved` from givens alone, the frontend hint engine finishes every
  generated board by construction. CONFIRMED. Lessons: `tools/trio_lessons.py`
  (21 frozen exercises across six techniques — three beginner (line quotas,
  no-three runs, link clues; guided exercises are one direct named-rule step,
  practice chains the same family) then three combined/advanced —
  `docs/measurements/trio-lessons.json`, `test_trio_lessons.py`).
- **Difficulty.** `rated=False`; no score. Pilot probe `tools/trio_probe.py` →
  `docs/measurements/trio-pilot.json` recorded givens/relations/deduction counts for
  20 seeds (feasibility only).
- **Unmeasured.** Any difficulty signal; relation-count vs hardness correlation beyond
  the pilot sample; human enjoyment.

## 6. Tents

- **Generator.** `tents_gen.py:109 generate` (v1, `SIDE=10`, `TENT_COUNT=18` :15-16,
  `CONSTRUCTION_ATTEMPTS=10_000`). Gates: nonzero line clues, `has_easy_opening`
  rejection :25, **offline line-pattern fixpoint** `solves_by_line_patterns` :36
  (budget 100k) **and** exact `len(solutions(grid)) == 1` :118-120. Entry:
  `TentsRulebook.generate` `rulebook.py:1085`.
- **Exact solver / uniqueness.** `tents.py:85 solutions(limit=…)` (row-wise placement
  + matching `pairable` :67); `TentsRulebook.count_solutions` :1105. CONFIRMED:
  `test_tents_contract.py`, `test_tents_preview.py`.
- **Logical solver.** Engine-side there is no `Rulebook.deduce` (returns `None`,
  :1121) — but generation itself requires the offline line-pattern solver to finish the
  board, so **logical solvability under that rule set is certified at generation**.
  Note the deliberate split (`tents_gen.py:5-6`): the app's hint engine uses a
  smaller rule set, and `logic_only=False` :1079. CONFIRMED for the offline rule set;
  UNMEASURED for the app's smaller set on daily boards.
- **Hints.** App `tentsHints.ts` `findTentsHint`; tests `tentsHints.test.ts` (one
  committed daily + preview board), Check solver `tentsCheck.ts` pinned by
  `solutionBaseline.test.ts`. No publish-time hint-completion gate.
  UNMEASURED: app hint walk over the full daily archive.
- **Difficulty.** `rated=False`. Preview catalog: `tools/tents_preview.py` →
  `docs/measurements/tents-preview.json` (solutions + verify times).
- **Unmeasured.** Daily-board difficulty distribution; app-hint completeness on dailies;
  tent/clue distributions; human enjoyment.

## 7. Nurikabe

- **Generator.** `nurikabe_gen.py:101 generate` (v1, 7x7 `SIDE` :11,
  `CONSTRUCTION_ATTEMPTS=4_000`); geometry constraints (island count/size distribution
  :14-20) then exact check `solve(grid, max_nodes=EXACT_NODES)` has exactly one
  solution equal to the constructed layout :117-119 (`EXACT_NODES=200_000`,
  `EXACT_WORK` budget :23-24). Publish/verify skip layouts repeating within
  `LAYOUT_WINDOW_DAYS=14` (`publish.py:355`, `verify.py:109`, `canonical_layout`
  `nurikabe_gen.py:127` over 8 symmetries).
- **Exact solver / uniqueness.** `nurikabe.py:138 solve(max_nodes=200_000)` with
  island-shape enumeration; `NurikabeRulebook.count_solutions` :1254 (limit 1..2).
  Unique-solution certified at generation + verify; the repeat check itself re-solves
  and fails if uniqueness is not certified (`verify.py:114-116`). CONFIRMED:
  `test_nurikabe.py`, `test_nurikabe_daily.py`.
- **Logical solver.** None (`deduce` → `None`, `rulebook.py:1272`; `logic_only=False`
  :1228). Launch measurement states it outright: "No human difficulty rating, live
  hints or guarantee of solving without guessing" (`docs/measurements/daily-nurikabe-launch.json`).
  UNMEASURED: logical solvability of dailies.
- **Hints.** App-only: `nurikabeHints.ts` (`findNurikabeHint`, `nextNurikabeDeduction`,
  `checkNurikabeEntries`, mistake reveal; rules incl. sea-connection, island-shapes,
  connect-land — `gridLessons.ts`). Tests `nurikabeHints.test.ts` walks all completions
  of the launch batch and previews; Check solver `nurikabeSolve.ts` pinned by
  `solutionBaseline.test.ts`. No publish-time hint gate.
- **Difficulty.** `rated=False`. Measurements: `tools/nurikabe_preview.py` and
  `tools/nurikabe_launch.py` → `docs/measurements/nurikabe-preview.json`,
  `daily-nurikabe-launch.json` (18 launch boards, exhaustive uniqueness, seed replay,
  symmetry diversity).
- **Unmeasured.** Whether app hints finish each daily (only previews/launch batch
  walked); difficulty; island-size distribution of dailies beyond generation filters.

## 8. Sudoku

- **Generator.** `sudoku_gen.py:77 generate(seed, level)` — v1; `candidate` :52 removes
  clues while uniqueness holds, targeting 36/28/24 givens for easy/medium/hard :66;
  `certify` :21 proves **exact uniqueness** (`solve` unique :23-25), **logical
  completion at the advertised level** (`deduce(grid, level).solved` and equals the
  exact solution :26-30), **level minimality** (not solvable at the tier below :31-33),
  and trace well-formedness (strict restriction, dependencies earlier :34-40).
  `MAX_ATTEMPTS=256` is the `seed_batch_size` (`rulebook.py:1362`). Three daily slots
  per day (`SudokuRulebook.daily_ids` :1364; `sudoku_levels.py` variants). Replay:
  `max_attempts=1` (`rulebook.py:1428-1445`).
- **Exact solver / uniqueness.** `sudoku.py:66 solve(max_nodes=200_000)`;
  `SudokuRulebook.count_solutions` :1392. CONFIRMED: `test_sudoku.py`,
  `test_sudoku_contract.py`, `test_sudoku_preview.py`.
- **Logical solver.** `sudoku_deduce.py` — `next_step` :40 ordered deterministic scan
  (naked-single, peer elimination, hidden-single; then level-gated
  locked-candidates/pairs/triples/X-Wing etc.), `deduce` to fixpoint, `LEVELS` :16.
  `logic_only=True` (`rulebook.py:1360`) and the generation cert proves it. CONFIRMED:
  `test_sudoku_deduce.py`, `certify` in `test_sudoku_contract.py`.
- **Hints.** App `sudokuHints.ts` (`deduceSudoku`/`findSudokuHint` port) pinned by
  `conformance/sudoku-preview/techniques.json` + `sudokuHints.test.ts` (incl. a hard
  playtest fixture); lessons certified engine-side by `tools/sudoku_lessons.py` (15
  positions) and advanced lessons (6) → `docs/measurements/sudoku-lessons.json`,
  `sudoku-advanced-lessons.json`; preview rotation `dailyDeduction.ts`. Check solver
  `sudoku.ts solveSudoku` pinned by `solutionBaseline.test.ts`.
- **Difficulty.** `rated=False`, but the **level is a certified difficulty proxy**:
  tier-minimality in `certify` (`sudoku_gen.py:31-33`). Measurements:
  `tools/sudoku_preview.py` → `docs/measurements/sudoku-preview.json`,
  `daily-sudoku-launch.json`.
- **Unmeasured.** Within-level hardness spread (givens target is a blunt knob);
  human time/enjoyment per level.

## 9. Killer Sudoku

- **Generator.** `killer_sudoku_gen.py:166 generate(seed, level)` — v1; `candidate` :85
  builds cages from a random solution (cage sizes ≤5 `MAX_CAGE_SIZE` :16, givens caps
  20/12/8 by level :147); `certify` :152 proves exact uniqueness (`killer_sudoku.py:93
  solve`, `max_nodes=200_000`), that the logic engine's result equals the exact
  solution (:155-157), and the tier rule (medium: 1-2 hidden singles; hard: ≥3,
  :158-162). `logic_only=True` :1528; `seed_batch_size=256` :1530; three daily slots
  (`KillerRulebook.daily_ids` :1532; replay `max_attempts=1` :1615-1623).
- **Exact solver / uniqueness.** `killer_sudoku.py:93 solve`; `count_solutions`
  `rulebook.py:1579`. CONFIRMED: `test_killer_sudoku.py`.
- **Logical solver.** `killer_sudoku_gen.py:36 deduce` — cage permutation elimination +
  naked/hidden singles (`LogicResult` :21), `hidden_singles` disabled at easy. Certified
  at generation by `certify`. CONFIRMED: `test_killer_sudoku.py`.
- **Hints.** App `killerSudokuHints.ts` (`findKillerSudokuHint`, `solveKillerSudoku`);
  tests `killerSudokuHints.test.ts` (each preview: uniqueness + sound cage hint) and
  `killerDaily.test.ts`; independent offline verifier `app/scripts/verify_killer_previews.py`
  → `docs/measurements/killer-sudoku-preview.json`.
- **Difficulty.** Level-based, tier-certified (as sudoku). `rated=False`.
- **Unmeasured.** Daily-board hint walks beyond unit tests; within-tier spread; human
  enjoyment.

## 10. Enclosure (horse enclosure)

- **Generator.** `enclosure_gen.py:130 generate` / `:134 generate_with_report` — v1,
  8x8 (`SIDE` :13), `MAX_ATTEMPTS=64`, `MIN_SCORE=8` :15. Certification is
  **optimal-score, not unique-solution** (`EnclosureRulebook.certification =
  "optimal-score"`, `rulebook.py:143,1707`): CP-SAT `solve_optimal`
  (`enclosure_solver.py:39`) with `num_workers=1`, `random_seed=0`,
  `max_deterministic_time=5 s`, zero gap limits; only `OptimalResult` is accepted, and
  the witness is re-checked by independent `evaluate` (:86-88); `InconclusiveResult`
  rejects the candidate. The proved score is stored as `board.optimalScore` and
  replayed. Terrain repeat window 14 days (`LAYOUT_WINDOW_DAYS` :178;
  `publish.py:350`, `verify.py:129`). Residual risk: the 60 s *wall-clock* CP-SAT
  watchdog can fire before the 5 s deterministic budget (audit C3;
  `enclosure_solver.py:14,72-77`).
- **"Solutions".** `count_solutions` raises by design (`rulebook.py:1733`); any wall
  set reaching the optimal score is accepted. Immutable optimal witnesses live in
  `app/public/solutions/enclosure/*.json`, validated by
  `enclosure_solution.py validate_solution` / `tools/enclosure_solutions.py`;
  CONFIRMED: `test_enclosure_solutions.py`, `test_enclosure_publish.py`. The app-side
  "solution" hash is the optimal score, not walls (`solution_baseline.py` docstring).
- **Logical solver.** None (`deduce` → `None`, `rulebook.py:1750`). Hints: none —
  `PUZZLE_TYPE_HAS_HINTS enclosure: false` (`games.ts:93`). What is pinned instead is
  **evaluation parity**: `conformance/enclosure-cases/generated.json` (64 positions
  from `tools/enclosure_fixtures.py`) asserted by `test_enclosure_parity.py` and
  `app/src/domain/enclosureParity.test.ts`, plus `enclosureContract.test.ts`.
- **Difficulty.** `rated=False`; proxies are the `MIN_SCORE=8` floor and the
  greedy-gap/plateau/structure fields of `GenerationReport`
  (`enclosure_gen.py:26-38,155-174`). Measurements: `tools/enclosure_pilot.py` →
  `docs/measurements/enclosure-pilot.json` (1,000 certified boards: median 0.018 s,
  p95 0.17 s, 0 errors), `enclosure-launch.json` (799 puzzles verified in 289 s),
  browser proofs `app/scripts/verify-enclosure.mjs` → `docs/measurements/enclosure-*.json`.
- **Unmeasured.** How many distinct optimal wall sets a board has (only the score is
  pinned); human difficulty vs optimal score; wall-budget distribution.

---

## Cross-family summary

| Family | Gen version(s) | Unique solution at publish | Logical solvability certified | App hints finish the board | Player-facing difficulty | Family-specific measurements |
| --- | --- | --- | --- | --- | --- | --- |
| queens | v1 (replay), v3 | CONFIRMED (`solver.py:67` + `verify.py:223`) | CONFIRMED at generation (ramp logic-only, `ramp.py:172`) | CONFIRMED (`hint-baseline.json` sweep) | internal only since PR #236 (`games.ts:144`) | ramp costs `docs/engine.md`; archive-verify perf |
| star-battle | v2 | CONFIRMED | CONFIRMED via app-hint walk at publish (`publish.py:289`) | CONFIRMED (`verify-star-hints.mjs`) | none — score saturates (`journal.md:95`) | lessons/chains certs; 14-day layout window |
| train-tracks | v1/v2/v3 | CONFIRMED (`tracks.py:458`) | CONFIRMED via app-hint walk at publish (`publish.py:286`) | CONFIRMED (`verify-track-hints.mjs`) | size variants only | `benchmark_tracks.py`, `train-tracks-daily-sizes.json` |
| word-paths | v1/v2/v3 | CONFIRMED (`word_paths.py:305`; sweep in CI) | UNMEASURED (no deduce engine) | UNMEASURED (no walk test) | none | `benchmark_word_paths.py`, `word-paths-*.json` |
| trio | v1 | CONFIRMED (`trio.py:114`) | CONFIRMED at generation (`trio_gen.py:53-64`) | CONFIRMED by construction + `trio-baseline.json` | none | `trio_probe.py` → `trio-pilot.json`; lessons |
| tents | v1 | CONFIRMED (`tents.py:85`) | CONFIRMED by offline line-pattern solver at generation (`tents_gen.py:36,118`); app rule set UNMEASURED on dailies | UNMEASURED for dailies | none | `tents_preview.py` → `tents-preview.json` |
| nurikabe | v1 | CONFIRMED (`nurikabe.py:138`; repeat check re-proves) | UNMEASURED (stated in `daily-nurikabe-launch.json`) | UNMEASURED for dailies (launch batch walked) | none | `nurikabe_preview/launch.py` → 2 measurement JSONs |
| sudoku | v1 | CONFIRMED (`sudoku.py:66`) | CONFIRMED at generation (`sudoku_gen.py:21 certify`) | CONFIRMED via level-tier cert; app port pinned by `sudoku-preview` cases | level = certified tier (not a band) | `sudoku_preview.py` → 2 JSONs |
| killer-sudoku | v1 | CONFIRMED (`killer_sudoku.py:93`) | CONFIRMED at generation (`killer_sudoku_gen.py:152 certify`) | unit-tested per preview/daily | level = certified tier | `verify_killer_previews.py` → `killer-sudoku-preview.json` |
| enclosure | v1 | n/a — **optimal-score** certification (`enclosure_solver.py:39`) | UNMEASURED (no deduction engine, no hints) | n/a | none (score floor 8 internal) | `enclosure_pilot.py`, launch + browser JSONs |

## Quality dimensions still unmeasured everywhere

1. **Enjoyable human solving** — no family has a human-derived quality metric; only
   proxies (queens band internal, sizes/levels, score floors). UNMEASURED.
2. **App hint-engine completeness on dailies** for tents, nurikabe, word-paths (and
   enclosure has no hint engine at all) — publish gates exist only for tracks and
   star-battle. UNMEASURED.
3. **Difficulty signal validity** — the one measured score (marks) was judged not to
   track experienced difficulty (PR #236); star-battle scoring saturates
   (`journal.md:95`); all other families have no score at all. UNMEASURED.
4. **Distribution shape** — givens/relation/island/cover counts are recorded per
   board in pilots but never aggregated into a published distribution per family.
   UNMEASURED.
5. **Freshness** — only solution-layout repeat windows (star/nurikabe/enclosure, 14
   days) are enforced; clue-level similarity across days is UNMEASURED for all
   families.
