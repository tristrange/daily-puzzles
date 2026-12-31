# Queens and Star Battle internals

This reference covers the shared region engine. See [engine tools and recipes](../engine/README.md)
for other families and [the contract](puzzle-model.md) for dispatch and replay.
See the [Queens playtest](queens-playtest.md) for development-only experiments.

## The solution counter

`engine/src/queens_engine/solver.py` counts solutions exactly: no heuristics, no sampling,
no time cutoff. A state is the row, how many stars each column holds, how many stars each
region holds, and which columns the previous row used — that last one only because the
no-touching rule needs it.

Three decisions worth knowing before building on it:

- **Region counts are packed into one integer in mixed radix**, as are column counts, so a
  state is four small ints and the memo stays cheap. With one star per row the radix is 2
  and the packed values *are* the bitmasks, so Queens costs nothing for the generality.
  Completing every row means the total is exactly `sum(capacity)` with no region or column
  ever over-filled, so both are exactly full — there is no final check to forget.
- **Columns are counted, not marked.** A column holds `stars_per_row` stars, so on a
  multi-star board it must be reusable. Tracking that as a boolean was correct for Queens
  and silently reported *every* Star Battle board as unsolvable. Columns now pack the same
  way regions do.
- **`count_solutions(board, limit=2)` returns `min(actual, 2)`** and stops early. The
  generator only needs to know zero, one, or more-than-one, and bailing out keeps hopeless
  boards cheap. Because a cached value is a *truncated* count, the memo is built per call
  and never shared between different limits.

Capacity comes from `Board.region_capacity` rather than a separate argument, so the capacity
the solver honours is the same one `Board` validated. Queens and Star Battle run the same
code; only the number of stars per row differs.

## Daily Queens v4

From 2026-12-26, [publication](pipeline.md) and the date CLI start at the
date hash, advancing up to 2,500 consecutive unsigned 32-bit seeds. Each
seed chooses 9, 10, 10 or 11 by remainder modulo four. This weights attempts,
not accepted boards. Weekdays and legacy bands play no role.

[The recipe](../engine/src/queens_engine/queens_pressure.py) plants queens
with the legacy SplitMix placement routine. Seeded CPython Random supplies
boundary edits with explicit rejection sampling for indices. Each attempt
allows 600 edits, requires four cells per connected region and checks
uniqueness with the exact counter. Replay uses only the accepted seed and
rechecks the selection criteria. Preserve both streams and the golden fixture.

Require a stall under the old batch rules and a complete one-move walk.
After exhausting singles, intersections and subsets, exclude a cell if
every option for a required group conflicts with it. Also exclude a cell
when it leaves two disjoint groups of the same kind with no compatible pair.
These proofs use only current candidates. In play, Hint uses public rules
and current entries. Check compares entries with the unique solution.
Publication runs the checked app walk and skips stalled candidates. Checker errors stop the job.

The provisional selection requires at least twice the side length in crosses
before the first queen, including a subset, and at least four exclusions
from the two new rules across the solve. This retained playtest boards 15,
17 and 19 and rejected 16. Counts include multiple crosses from one idea.
Four examples cannot establish human difficulty or expected solve time.

A local seven-day run from the cutover used 26–486 attempts per date.
All seven passed replay and app completion in about 3–33 seconds each
with concurrent local jobs. Five were 9×9 and two were 10×10. No daily
size quota applies. Version 4 carries no difficulty field.

## Historical marks generator

`engine/src/queens_engine/generator.py` is deterministic end to end. Given a seed it:

1. Picks the starting arrangement. Queens version 1 places a random queens solution by
   backtracking over rows with a random column order; the main-diagonal and anti-diagonal
   invariants are kept in **separate sets** — a value from one can equal a value from the
   other for cells that do not attack, so a shared set would reject valid placements (a
   subtle bug the prototype actually had). Queens version 3 instead picks random region
   seeds, because growing outward from the queens almost never produced a unique board
   once every region had to reach three cells.
2. Grows regions outward, one cell at a time, from a random frontier. Each region stays
   4-connected by construction, and the grid is fully claimed because the frontier is
   connected. Version 3 grows the regions below three cells first, so no coloured area is
   a single cell or a pair; version 1 has no floor and is frozen for replay.
3. Runs the exact counter as a **uniqueness gate**: boards with more than one solution are
   discarded and the stream moves on (rejection sampling).

For a fixed version, size and capacity, the seed reproduces the board. Sizes 5–9 are supported; the default is 8. The attempt
budget grows with size (a 9x9 board is a genuinely rare arrangement), and if it is
exhausted a `GenerationError` is raised rather than shipping a puzzle with a second
solution.

The stream is a pinned SplitMix64 PRNG ([`prng.py`](../engine/src/queens_engine/prng.py)) —
**not** Python's `random`, whose streams are not guaranteed stable across versions. The
first outputs are pinned by golden vectors in `tests/test_prng.py`; changing the stream is a
breaking change, not a refactor. `verify_replay(puzzle)` regenerates a puzzle from its seed
and confirms the board is identical. See [archive verification](pipeline.md).

## The deduction engine

`solver.py` counts solutions; `deduce.py` asks how a person would *reach* one. It replays
the rules against the candidate cells until nothing fires, recording each step:

- **Singles** (region, row, column): a group with one candidate left must place its queen.
- **Intersections**: if a region's candidates all sit in one line, the two share a queen
  and the line's other cells are dead (and the mirrored region/line claim).
- **Subsets**: pigeonhole across regions, rows and columns in all six directions. If k
  regions can only place in k rows, those rows are exactly consumed; the k rows k columns
  case is the X-wing players know. A set that cannot fit in its cells is a contradiction.

- **Star Battle arrangements** reason about legal placements within a group.
  The [hint lab](hint-quality-lab.md) measures their effect on trial use.

[Difficulty scoring](../engine/src/queens_engine/difficulty.py) weights the
trace and accounts for hypotheses. The optional Queens `difficulty` field
is a one-based internal band. [Display policy](../app/src/domain/games.ts)
suppresses it even when present. Star Battle publication uses the
[app hint walk](../engine/README.md#star-battle) instead.

Historical calibration counts for logic-only boards. The earlier report
listed sample sizes of 400, 130 and 30 respectively. The rows do not sum
to those totals, so avoid inferring rates without reconstructing the sample.

| Size | Easy | Medium | Hard | Expert | Nightmare |
| ---- | ---- | ------ | ---- | ------ | --------- |
| 7x7  | 41   | 119    | 31   | 0      | 0         |
| 8x8  | 6    | 29     | 21   | 1      | 0         |
| 9x9  | 0    | 1      | 5    | 2      | 0         |

No logic-only Nightmare appears in this sample. The later
[version 3 measurements](../engine/src/queens_engine/ramp.py) include such
boards. The historical weekly target stopped at Expert.

## The weekly ramp

Applies to Queens from 2026-10-05 through 2026-12-25 only.

The table records targets and historical generation costs. A budgeted search
can land below target. Neither order nor elapsed human solve time is guaranteed.

| Day   | Size | Band   | Measured cost |
| ----- | ---- | ------ | ------------- |
| Monday | 7x7 | Medium | 0.4s |
| Tuesday | 8x8 | Medium | 1.1s |
| Wednesday | 8x8 | Hard | 17s |
| Thursday | 8x8 | Hard | 17s |
| Friday | 9x9 | Hard | 31–46s |
| Saturday | 9x9 | Expert | 78–163s |
| Sunday | 9x9 | Expert | 78–163s |

`generate_ramped` aims at the target and keeps the **hardest board the budget turned up**
rather than walking a fallback ladder, so a rare target still ships something hard instead
of nothing. It will never accept a board *harder* than the target: an Expert Tuesday would
break the ramp as surely as a Nightmare Monday.

Expert is reached far more cheaply at 9x9 than at 8x8 — 1 board in 12 against 1 in 130,
because 9x9 boards are more constrained to begin with. That measurement is why the ramp
peaks at 9x9. Forcing Expert at 8x8 instead was tried and abandoned: 400 attempts failed to
find one for a real date, and a flaky band is worse than a slightly smaller board.

The budget counts *attempts*, not boards produced. A seed that cannot generate at all has
to count against it, or a size the generator cannot satisfy would loop forever.

## Which Star Battle sizes exist, and why version 2

**Not every size admits a star count**: two non-touching stars per row need a row span
of three columns, and each row shadows its neighbour, so within the generator's 5–9 range
only 8x8 and 9x9 admit two stars per row. Three stars need at least 12x12, beyond the
range.

The generator records these feasible combinations and rejects impossible
requests before search. Star Battle version 2 uses a separate placement
function, preserving both Queens streams. Replay detects changed boards.
Independent correctness checks are covered in the [inventory](verification-gaps.md).
