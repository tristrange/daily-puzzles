# Puzzle quality lab — baseline report (workstream B2/B4, initial)

First reproducible baseline over the published archive, produced by
`engine/tools/benchmark.py` (see `docs/quality-lab-inventory.md` for what each
family can already prove). Raw machine-readable output:
`docs/measurements/benchmark-baseline-2026-12.json`.

## Reproducible configuration

- Command (from `engine/`):
  `uv run python -m tools.benchmark --all --source archive --sample 12 --sample-seed 11 --timeout-s 20 --solver-time-s 15 --out ../docs/measurements/benchmark-baseline-2026-12.json`
- Commit recorded in the output's `meta.commit`; Python/platform recorded too.
- Measurement definitions are embedded in every output under `meta.definitions`.
- Not in CI by design: this is a lab tool. Re-run on demand; commit selected
  outputs under `docs/measurements/`.

## Aggregate results (n = 12 sampled committed puzzles per family)

| Family | Exact verdict | Pure-logic outcome | Full (bounded trial) | Duplicates | Replay mismatches |
| --- | --- | --- | --- | --- | --- |
| queens | 12 unique | 11 solved, 1 needs-guessing | 12 solved | 0 (+0 symmetry) | 0 |
| star-battle | 12 unique | 12 needs-guessing | 12 solved | 0 | 0 |
| train-tracks | 12 unique | no engine-side logical engine | — | 0 | 0 |
| word-paths | 12 unique | no engine-side logical engine | — | 0 | 0 |
| trio | 12 unique | 12 solved | 12 solved | 0 | 0 |
| tents | 12 unique | no engine-side logical engine | — | 0 | 0 |
| sudoku | 12 unique | 12 solved | 12 solved | 0 | 0 |
| nurikabe | 12 unique | no engine-side logical engine | — | 0 | 0 |
| killer-sudoku | 12 unique | 12 solved | 12 solved | 0 | 0 |
| enclosure | optimal-score certified (CP-SAT); **published witness file validated against the certified optimum, 12/12** | n/a (optimization game) | — | 0 | 0 |

## What this confirms

- Uniqueness certification holds over the sampled archive for all nine
  unique-solution families; enclosure's optimal-score certification holds.
- Deterministic replay: 0 mismatches in 120 sampled files.
- No exact or symmetry-equivalent duplicates within the sample.
- Engine-side pure deduction finishes sampled trio/sudoku/killer boards; star
  battle needs bounded trial (consistent with the rulebook's note that ~0.1%
  of two-star boards finish pure — its publish gate is the app hint walk).

## What this flags for B3 investigation (evidence, not yet defects)

1. **Queens: 1/12 sampled archive boards needs guessing under pure engine
   deduction.** Which band is that board in, and is the ramp's logic-only gate
   being applied at every band? Candidate B3-queens question: deduction
   diversity vs. band.
2. **Star Battle: 12/12 pure-logic failures.** Expected by design, but the
   *quantity* of trial-and-contradiction the app hint walk needs per board is
   unmeasured — that is the B3 Star Battle question (hint reliance on
   trial vs direct deduction).
3. **Tracks / Word Paths / Tents / Nurikabe have no engine-side logical
   engine**, so "frontend hint engine can finish the board" is gated only at
   publish time on specific walks (verify-star-hints / verify-track-hints /
   killer previews). The benchmark cannot measure hint latency/completeness
   for these from Python — a browser-side or app-side (vitest) hint-walk
   benchmark over the archive is the missing measurement (B2 gap, B3
   Nurikabe/Tracks/WordPaths/Tents).
4. **Hint latency, repetition and "meaningful deduction" quality are
   unmeasured everywhere** — the framework measures solver behavior, not the
   hint UX. Needs app-side instrumentation (Playwright suite from PR #240 can
   drive it).

## Known limitations of this baseline

- n=12 per family is a smoke sample, not a distribution; expand where a
  finding justifies it.
- `--timeout-s` uses SIGALRM, which cannot interrupt a C-level CP-SAT call
  mid-solve; enclosure is capped separately via `--solver-time-s`.
- Per-puzzle wall time is recorded; `over_budget` flags slow-but-finished runs.
- Word Paths vocabulary versions are honored via each file's
  `generatorVersion`; historical vocabularies are preserved by the existing
  replay checks.
