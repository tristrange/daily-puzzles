# Star Battle public-logic admission

**Inactive.** [The policy](../engine/tools/star_public_gate.py) has a single
cutover, `GATE_ACTIVATION_DAY = None`. No puzzle date triggers it. A reviewed
date would apply inclusively to missing canonical `YYYY-MM-DD-star` slots.
The date comes from the puzzle ID, including during backfill.

## What completion establishes

The [publisher](../engine/tools/publish.py) keeps version 2 generation and its
independent uniqueness requirement. For a covered date it would run one
[public walk](../app/src/domain/starPublicProof.ts) in place of the historical
`checkedHint` walk. The verifier receives a puzzle with public regions and
quotas. It creates an empty game, calls the same `publicMarksHintFor` as
the player's Hint action and applies one explained placement or cross at
a time with automatic neighbour marks. Every hint must consume a new cell.

[Direct rules and single-assumption refutations](star-battle-joint-pair.md)
use public constraints. A trial tries a star first, then a cross in board
order, stopping on a proved contradiction. It shares a limit of 1,000
direct-rule passes per trial hint. It cannot branch into another trial.
A capped enumeration provides no evidence. The exact solver never chooses
a hint, its order or an assumption.

Only after `isSolved` confirms legal completion does `solveMarks` count
solutions from the original board, with no givens from the walk. It must
certify exactly one answer and match every placed star. The publisher then
checks the existing 14-day layout exclusion. This establishes one supported
path from empty. It does not certify ease, human comprehension or progress
after arbitrary player entries.

## Failure and replay

- An unsolved `none` is an honest stall. The checker returns exit 1 with
  `stalled`. The publisher increments the seed modulo 2³², as for a repeated
  layout. At most 32 attempts are allowed. A stall says only that the
  supported rules ran out of proof.
- Exit 0 with `solved` is the only success. A malformed move, conflict,
  non-unique or inconclusive result, disagreement, transport failure or
  timeout stops publication. The publisher leaves the slot unwritten.
  The clock never determines which seed wins.
- A prospective slot has a 120-second admission deadline starting before
  generation. Each Node invocation gets at most 30 seconds or the remaining
  time, whichever is shorter. The in-process Python generator retains its
  attempt limit. Deadline checks occur between calls, so a slow draw can
  overrun the deadline but cannot be admitted late.
- Existing files are skipped. Earlier dates and manual samples retain
  `verify-star-hints.mjs`. Archive verification continues to replay seeds,
  check canonical bytes and enforce the layout window. The gate covers
  admission through the daily publisher. A separately submitted puzzle
  needs the public check during review.

## Reproduce

Install the app and engine dependencies per the [development guide](../README.md#local-development).
From `engine/`, run the two commands sequentially in a single heavy queue
job on the shared Mac.

```sh
uv run python -m tools.star_public_gate_benchmark --seeds 100 --size 9 --seed-start 900001
uv run python -m tools.star_public_gate_benchmark --seeds 100 --size 8 --seed-start 800001 --skip-archive
```

The sample uses consecutive seeds, no layout filter and no replacement of
failed draws. Generation is timed per board. Walk times exclude Vite startup
and exact verification. Checker wall time includes both. Percentiles use
nearest rank. For per-board archive details run
`node scripts/verify-star-public-hints.mjs --archive --stats` from `app/`.

## Local audit on 2026-12-29

The archive at `542606d` contains eleven 8×8 and 87 9×9 boards. The archive
and both fresh samples had 298 distinct region maps. All 298 completed
with legal boards and certified unique solutions. No stalls or checker
errors occurred in these samples.

| Sample | Accepted | Direct moves | Refutations | Boards needing a refutation | Walk ms, median / p95 / max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Archive | 98/98 | 4,494 | 99 | 33 | 3.4 / 44.1 / 274.0 |
| Fresh 9×9 | 100/100 | 4,807 | 157 | 44 | 4.3 / 110.3 / 430.5 |
| Fresh 8×8 | 100/100 | 3,846 | 62 | 33 | 2.1 / 13.7 / 20.0 |

The 9×9 sample took 362.8 seconds to generate serially and 2.77 seconds
to check in one batch. Per-seed generation took 2.74 seconds at the median,
8.32 at p95 and 19.63 at the maximum (900089). The slowest walk was
900027. The slowest individual hint took 99.7 ms on 900053, which needed
12 refutations. Exact verification took at most 1.4 ms on the fresh 9×9
sample. The 8×8 generator took at most 4.4 ms per draw and is unsuitable
for estimating production costs.

These are observed maxima on a Mac with Node 26 and Python 3.13, with
the heavy queue idle at entry and 86% CPU idle at the start. Timing is
machine-dependent. The runs do not establish an upper bound or a future
acceptance rate.

### Publisher and proof checks

For a separate comparison, the same Vite harness walked each board with
the hint module from `542606d` and with the optimized module. The 13,465
steps matched in cell, action, rule, source groups and target groups.
Summed walk time fell from 43.01 to 3.99 seconds. The comparison excludes
startup, generation and certification. Explanations changed where a
shared star was counted twice in prose or a placement conflict was
described as an empty group.

With the future policy simulated in memory, two cold publisher runs for
900027 took 6.87 and 6.92 seconds. Both runs for 900089 took 19.95
seconds. These include generation, a new Node process, public walk,
exact check and layout extraction. The slowest archived walk was on
2026-10-30. Its stored seed 867193579 took 5.39 and 5.43 seconds in the
same test.

A separate temporary 14-day simulation began with the last 14 archived
Star Battle files. For January 2–15, 2027 it used the usual ID-derived
seed, two-week layout check and real publisher generation, adding each
accepted file to that temporary window. All slots filled. Median elapsed
time including the window scan was 6.57 seconds and maximum was 17.07.
Four dates needed a total of seven seed increments. Replaying all seven
skipped draws through the public checker confirmed each passed, leaving
layout repetition as the reason for the increments. The first two drew
the layouts from December 27 and 31. No simulated file entered the archive.

A synthetic ambiguous board with row-shaped regions exercised a real
stall and a successful next draw. Tests also cover wraparound, retry
exhaustion, timeout, late success, malformed responses, solver limits,
answer disagreement and idempotent publication to a temporary directory.
The striped control is outside the unique generator sample.

## Activation recommendation

Keep the cutover unset pending review. The evidence supports requiring
a public proof for future dailies. The public check rejected none of the sampled boards. In the 9×9 sample 56 boards finished by direct
rules alone, while 44 used refutations. Review the longer explanations
with players before making claims about difficulty or setting a trial cap.

1. Recheck the latest committed Star Battle date and the
   [publication horizon](pipeline.md#daily-publication) at review time.
   Choose a fixed puzzle date strictly after both that date and UTC today
   plus three days. January 2 was a simulation input only. Never infer the
   cutover dynamically or regenerate existing slots.
2. Before activation, rehearse the slow draws and a multi-day catch-up on
   the publishing runner. Check that the 120-second slot budget leaves
   time for the other families, replay and baselines within the 60-minute
   job. Publication starts at 00:17 UTC, so a scheduled run starting on
   time must finish by 01:17. The 06:17 monitor checks for missing slots.
3. On a stall, keep the deterministic retry. On exhaustion or checker
   failure, investigate the missing slot and rerun after fixing the cause.
   Do not substitute an answer-directed proof or relax uniqueness.
