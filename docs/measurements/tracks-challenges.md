# Train Tracks challenge selection

Keep the board at 8×8. All three samples exceed the 90th percentile for
the share of moves beyond basic deductions in **every** archived size.
Some individual dailies still exceed the samples. These measurements describe
the app's move order, with no player timing or human difficulty calibration.

## What counts

Start with the givens. Ask the actual [Hint engine](../../app/src/domain/trackHints.ts)
for one move, Apply it, and repeat until the shared completion check passes.
A question mark and its eventual orientation are separate moves. Before
counting a move as beyond basic, check whether *any* playable move follows
from the edges, simple row and column quotas and matching arms propagated
until stable. A basic proof already answers yes. For stronger proofs rerun
that restricted solver on exactly the same position. Count only positions
where it stalls. Group consecutive such positions into runs, since several
crosses can express one observation.

Three deductions distinguish the samples.

- **C** — A line needs one more track. A cell whose every shape needs an
  additional uncounted neighbour on that line must stay empty.
- **J** — A line can spare just one more empty cell. If every track in
  one cell must join its neighbour, leaving the neighbour empty would
  make both empty. The neighbour must contain track.
- **L** — Two adjacent cells already joined by a forced path cannot
  connect directly. That would seal a loop.

The study records all stronger rule families in each hint's supporting
proof once. A mixed proof counts as one move and earns no single-family
credit. Archived play keeps whole-line arrangements (P) and contradiction
proofs (X). The challenge solver stops before either. No search for a
complete route, hypothetical placements or answer files enter the challenge replay.

## Baseline and sampling

At `c8c5e6a6` the archive from 2026-09-26 through 2027-01-03 contained
321 boards. All solved with the default Hint. Percentiles use nearest rank.

| Archive | Boards | Median moves | Beyond basic, median / p90 | Runs, median / p90 | Beyond basic share, median / p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Legacy 7×7 | 21 | 61 | 1 / 3 | 1 / 3 | 1.8% / 4.9% |
| Small 8×8 | 100 | 83 | 2 / 10 | 2 / 5 | 2.3% / 11.6% |
| Medium 10×10 | 100 | 120 | 1 / 14 | 1 / 5 | 0.9% / 11.0% |
| Large 12×12 | 100 | 168 | 1 / 9 | 1 / 5 | 0.6% / 5.0% |

The [offline sampler](../../engine/tools/tracks_preview.py) uses the existing
walk and scattered-given helpers, keeping both ends and two to five interior
pieces. It never calls the publisher. Candidates are raw clue sets and may
be ambiguous. On pilot seeds 81000–81499, 256/500 solved directly. Set the
screen at 12 or more beyond-basic moves, at least five runs and at least
two moves each of C, J and L. Four pilot boards passed.

The first held-out 500 seeds yielded two matches. Extended the same screen
through seed 92999 without relaxing it. Across 91000–92999, 1,037/2,000
solved directly and 963 stalled. Among direct solves, median moves were 82,
median beyond basic was one and p90 was six. Six non-archive boards passed
the screen. From these, take the highest C, J and L counts respectively.
The other matches were 91298, 91962 and 92671. This is a curated selection
from held-out seeds. The unfiltered generator offers no general uplift.

| Challenge | Seed | Moves | Beyond basic | Runs | C / J / L | One-based move numbers beyond basic |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 91216 | 84 | 18 (21.4%) | 5 | 13 / 3 / 2 | 15–22 C, 28–32 C, 33 J, 50–51 J, 78 and 81 L |
| 2 | 92747 | 93 | 17 (18.3%) | 8 | 9 / 4 / 4 | 26 and 29 J, 30–32 C, 33 J, 37–42 C, 44 J, 78, 81, 83 and 90 L |
| 3 | 91837 | 91 | 13 (14.3%) | 10 | 6 / 2 / 5 | 27–29 C, 30 J, 42, 44 and 46 C, 60 J, 77, 81, 83, 85 and 88 L |

Examples from the actual Hint sequence show how the boards differ.

- On board 1, move 15 rules out row 3, column 1. The row has two of
  three tracks, and using that cell would force another uncounted track.
- On board 2, move 26 uses row 2's single available gap. Leaving column 2
  empty would also empty column 3, so column 2 takes the east–south turn.
- On board 3, move 77 forbids the vertical join between rows 6 and 7 in
  column 2. A path already links them, forcing a horizontal piece there.

The [engine test](../../engine/tests/test_tracks_preview.py) reconstructs the
public fixtures from the three seeds and independently counts up to two
routes per board. Each search exhausted with one solution. Hitting the
work limit fails the test. The [app test](../../app/src/domain/tracksPreview.test.ts)
replays every deduction before running the separate bounded Check solver
and comparing every mark with its unique route.

## Reproduce from the repository root

The archive command includes all committed dates in the checkout. Use the
original archive snapshot for the numbers above.

```sh
(cd app && node scripts/tracks-study.mjs)
for pool in pilot held; do
  (cd engine && uv run python -m tools.tracks_preview "$pool") > "/tmp/tracks-$pool.json"
  (cd app && node scripts/tracks-study.mjs "/tmp/tracks-$pool.json")
done
(cd engine && uv run pytest -q tests/test_tracks_preview.py)
(cd app && npx vitest run src/domain/tracksPreview.test.ts)
(cd app && npx playwright test tracks-preview.spec.ts)
```
