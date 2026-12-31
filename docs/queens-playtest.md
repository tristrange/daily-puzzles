# Queens playtest · M4.2

From `app/`, run `npm run dev` and append `#/preview/queens?board=15` to the
printed URL. Select a board by number. Changing boards or reloading loses
the attempt. The development route uses the regular marks stage, including
Undo, Reset, Check and Hint. Completion skips daily storage, streaks,
sharing and leaderboard offers. This numbered catalog is development-only. See the separate
[challenge screen](queens-challenges.md) for the V4 comparison.

Try **15, 16, 17, 19** before reading the analysis. Record time to first queen,
where you got stuck again, hints used, accidental taps and whether you
would want another board like it tomorrow. Distinguish finding a deduction
from entering dozens of crosses.

## Playtest outcome

Boards 17 and 19 reached the intended challenge, 15 came close and 16
remained easy. The [daily v4 policy](engine.md#daily-queens-v4) uses these
examples as provisional regression cases. The sections below document
the earlier experiments.

## Second playtest · boards 15–26

An experienced player finished every first-round board in roughly 40 seconds
or less. Repeated subset depths alone failed as a selection criterion.
All twelve new boards stall under the pre-V4 daily pure rules. Each has one exact
solution and a complete deduction path with two additional preview rules.
How hard they feel still needs playtesting.

- 15, 16, 19, 21, 23 and 25 include a two-group deduction on the hint path.
- 17, 18, 20, 22, 24 and 26 combine subsets with single-group exclusions.
- Compare 9×9 boards 16 and 19 with 10×10 board 15 and 11×11 board 17.
  [Board 15 at phone width](screenshots/queens/round-two.png)

After the earlier deductions stall, exclude a cell if it clashes
with **every remaining option** of another required group. If that stalls,
look for two distinct rows, columns or regions outside the cell. Remove
options conflicting with the cell from both groups. If every remaining pair
conflicts, the cell cannot hold a queen. Only groups of the same kind are
paired, so a single queen cannot satisfy both. Neither proof branches into
a speculative solve. These rules now also apply to v4 daily boards. Hint assumes current entries
are correct. Only Check compares them with the solution.

The second generator plants queens and edits connected region boundaries
up to 600 times per seed. It favors eliminating competing placements,
compact boundaries and regions of at least four cells. A capped sample
of up to 24 placements guides edits. The regular exact counter decides
acceptance. The search explored seeds 0–1349 at size 9 and 0–3149 at
sizes 10 and 11, yielding 183, 148 and 42 unique candidates respectively
before logic and app checks. Very few required the pair rule. This is a
curated experiment without a guaranteed daily yield. The first new board
is rotated clockwise to fit the existing row-first app search budget.
The same write command below regenerates both sets from PICKS and ROUND_TWO.

All 699 new checked moves matched the Python traces and the independent app
solution. The 26-board walk measured 2.9 ms p95 on first Hint and 0.94 ms
p95 thereafter in Node. WebKit touch checks covered 15–17 and 26 at both
320 and 375 pixels, including a complete 59-hint solve of 15 at 375px.

## First playtest · boards 1–14

| Boards | Size | What to compare |
|---|---|---|
| 1–4 | 9×9 | Repeated reservations, including a late return on 1, a wide group on 2 and several distinct patterns on 3–4 |
| 5–6 | 9×9 | More balanced regions versus two dominant regions |
| 7–10 | 10×10 | Opening pressure on 7, later bottlenecks on 8–9, one recurring pattern on 10 |
| 11–12 | 11×11 | A pair deduction versus an intersection chain |
| 13–14 | 12×12 | Two large-board controls with staggered placements. Check scanning and reach |

## Why the current rating can mislead

At bb7dd03 the archive contains 34 date-only 9×9 boards through 2026-12-25,
including pre-generated dates. Version 1 planted a placement and grew regions
around it. Seven of its 11 boards opened with a single. Version 3 starts
from independent seeds and grows each region to at least three cells before
flooding. None of its 23 opened with a single. Version 2 belongs to Star Battle.

The exact row search memoizes column and region use and the previous row,
stopping at two solutions. Uniqueness alone says nothing about deduction.
For logic-only Queens the calibrated score is size + 2 per intersection +
4 per subset firing, with band ceilings 20/34/48/64 calibrated around 8×8.
The batch solver runs through rules before returning to singles. It can count
a subset even when a newly available single would have avoided it.

Replay one explained hint at a time, restarting at singles after each move.
A **subset depth** is the number of queens already placed when singles and
intersections have both run out and a subset is next. Count each depth once.
This collapses repeated crosses and can also collapse different deductions.
Zero means this path completes without subsets. A positive count describes
this rule order, without establishing necessity across all possible strategies.

| Archive | Zero / one / two subset depths | Ends with ≥7 singles |
|---|---|---|
| All 34 | 12 / 16 / 6 | 17 |
| v3 only | 8 / 10 / 5 | 12 |

On v3, Pearson r between score and batch subset count is 0.94, partly by
construction. On Dec 20 the batch score of 61 includes 12 subset firings,
yet the hint path uses only intersections and singles. Nov 6 scores 47 and
requires subsets on this path both before placement and after two queens.
The [earlier benchmark](quality-lab-baseline.md) samples across sizes.
Its historical guess finding cannot characterize this cohort. Existing
hint cases and archive prefixes are supplemented here by full checked walks.

## Bounded candidate experiment

One independent PRNG seed per **candidate**, unlike publication's stream
of retries per seed. The control calls v3 growth directly, bypassing only
the public generator's size ceiling of nine. Experimental growth gives each
region two round-robin extensions, then lets two or four frontiers compete
before reopening all frontiers to fill pockets. Every accepted board passes
the existing exact counter and pure deduction with guesses disabled.

| Size | Two frontiers, 9,000 starts | Unique | Pure solves by 3,000 starts | Seconds per batch | Median score | ≥2 subset depths |
|---|---:|---:|---|---|---:|---:|
| 9 | 8,428 built | 125 | 13 / 16 / 21 | 2.86 / 3.33 / 3.43 | 52 | 2/50 |
| 10 | 8,534 built | 41 | 10 / 8 / 8 | 4.93 / 5.77 / 5.16 | 57 | 1/26 |
| 11 | 8,626 built | 20 | 5 / 0 / 2 | 8.64 / 8.88 / 8.88 | 63 | 0/7 |
| 12 | 8,696 built | 13 | 2 / 2 / 3 | 18.49 / 19.13 / 20.93 | 76 | 0/7 |

The median largest region grows from 35 to 65 cells. All seven pure 12×12
boards solved without subsets on the hint path despite their high scores.
Two frontiers favor repeated three-cell shapes. At 9 and 10 only 34/50 and
17/26 sorted area lists were distinct. Four frontiers gave 53/57 and 29/29.

| Growth | Starts | Built | Unique | Pure | ≥2 depths | Seconds |
|---|---:|---:|---:|---:|---:|---|
| Four, 9 | 18,000 | 16,900 | 156 | 57 | 5 | 26.1 |
| Four, 10 | 18,000 | 17,078 | 76 | 29 | 5 | 51.4 |
| v3, 9 | 48,000 | 43,801 | 84 | 41 | 7 | 21.8–22.0 per 12,000 |

The initial v3 probe of 600 starts per size yielded zero unique boards at
each size in 0.89, 2.58, 8.40 and 27.57 seconds respectively. The 9×9 probe
overlaps the extended control. These small probes cannot establish infeasibility.
Times are local Apple Silicon, Python 3.13.15, concurrent batches, including
generation, exact and pure checks, excluding profiling. They are indicative
and do not guarantee nightly throughput.

## Selection and app gate

Hand-picked across geometry, depth, timing and repeated versus distinct
groups. All 14 sorted area lists differ, ruling out symmetry copies but
leaving visibly similar layouts among the large controls. Board 2 reaches
four depths with just two distinct source/home patterns, one six groups
wide. Board 3 reaches three depths with four patterns. Width can also reflect
an easier complementary pattern. No new rule was needed.

The app checks uniqueness independently within 100,000 work units. Seed 1337
at 11×11 with two frontiers hit that limit and was excluded. On the selected
boards 704 checked moves matched Python by cell and rule and agreed with
the independently verified solution. Node 26.15.1 median/p95 first Hint
was 1.06/3.33 ms (14 boards), then 0.014/0.224 ms (690 cached calls).
These are domain timings. They exclude rendering and physical phone latency.

WebKit touch emulation at 320×568 and 375×667 covered boards 1, 8, 11, 14,
including edge taps, Undo, applying a hint and Check. Chromium also covered
375px taps, Undo and Hint. Preview-only spacing lets navigation scroll away.
At 375px cells range from 37.7 to 27.8 CSS pixels. At 320px the largest
board has just 24.1px cells. Human comfort remains open.
[9×9 screenshot](screenshots/queens/9x9.png) · [12×12 screenshot](screenshots/queens/12x12.png)

## Reproduction

From `engine/`, after the usual frozen sync, run the following. Pool stderr
reports size, first seed, built, unique, pure and elapsed seconds. Profile
emits the ordered single-cell path (Q placement, I intersection, S subset),
depths, trailing singles, areas and score. Timings vary with load.

```sh
uv run python -m tools.queens_lab archive
for n in 9 10 11 12; do
  uv run python -m tools.queens_lab pool --size "$n" --wide 0 --budget 600
  for start in 0 3000 6000; do
    uv run python -m tools.queens_lab pool --size "$n" --start "$start"
  done
done
for n in 9 10; do
  uv run python -m tools.queens_lab pool --size "$n" --wide 4 --budget 18000
done
for start in 0 12000 24000 36000; do
  uv run python -m tools.queens_lab pool --wide 0 --start "$start" --budget 12000
done
```

Pipe any pool output to `uv run python -m tools.queens_lab profile`.
`uv run python -m tools.queens_lab write` rebuilds only the two playtest
fixtures from PICKS. Run `uv run pytest -q tests/test_queens_lab.py` and
from `app/` run `npm test -- src/domain/queensPlaytest.test.ts --silent=false`.

## First-round recommendation · superseded by playtesting

The original proposal was to start with a deterministic pool of 9×9 v3 and four-frontier 9×9/10×10.
Compare repeated subset bottlenecks with shorter single cascades, varied
areas and distinct patterns against player reports. Retain the exact,
pure and checked-app gates. Hold larger sizes for stronger evidence.
Select without weekday weighting, hide ratings and fail explicitly on
budget exhaustion. Precompute ahead given the zero-yield batch above.

Before V4 the ramp tried 7/8/8/8/9/9/9, accepted a lower band on exhaustion
and verified weekday size and band ceiling from 2026-10-05 with earlier
unbanded exceptions. A subsequent approved change needs a dated cutover,
versioned replay and future minimum of nine. This experiment leaves those
contracts, schemas, archive files and Star Battle untouched.
