# Galaxies at 9×9 · offline quality study

**Recommendation — playtest the same size first.** On 32 held-out seeds the
experiment produced 32 unique boards that Hint could finish. All used a
bridge or competition in an actual draw proof, by design. Recipe 1 produced
29 boards, three with those deductions. The experiment removed singles and
dominoes but lost some size variety and increased explanation length. Keep
it offline. No human difficulty or learning outcome was measured.

## Protocol

Base `542606d4a1067ec67c4ac12f376bd696a77a1641`, 2026-12-29 to 30. The
[rulebook](../engine/src/queens_engine/rulebook.py) alternates 7×7 and 9×9
by date, with 7×7 every second day counting from 2027-01-04. Neither
size has a difficulty rating. The prospective proof gate is off.
[Recipe 1](galaxies.md#practice-recipe-1) grows symmetric
regions, fills gaps with singles and dominoes and requires all three centre
types, a strict majority of nonrectangles and exact uniqueness. Its reported
attempts, irregular counts, propagation rounds, unresolved cells and search
nodes describe different properties. None measures player difficulty.

The [offline packer](../engine/tools/galaxy_packing.py) enumerates placements
grown from each centre footprint by adding adjacent half-turn pairs up to
area 11. It covers the first free cell in reading order with a pseudorandom
compatible placement of area 4–11, backtracking and pruning free components
smaller than four. Each attempt visits at most 256 nonempty states. It
keeps only the centres and discards the construction witness.

The [study](../engine/tools/galaxy_quality.py) tries at most 384 packings per
9×9 seed in one SplitMix64 stream. It keeps both v1 geometry conditions,
requires at least ten shapes and six areas, and takes the first uniquely solvable
board where basic rotation and connectivity propagation stalls, the public
walk finishes, and a draw uses a bridge or competition. No fallback.
Shapes are connected cell sets modulo translation, rotation and reflection.
A repeated shape counts once for each occurrence after the first.

Both arms use a 2,000-node exact search from the clues. For every returned
v1 board, archived board and experimental candidate reaching the public
check, [Node](../app/scripts/galaxy-quality.mjs) receives only size and
centres. It runs the app's public deduction trace and repeatedly requests
one real Hint from blank walls, drawing each returned edge once. It checks
the final partition in the app. Python independently replays the trace,
checks domains against the exact witness, and compares drawn walls to its
boundaries. On a stall only a subset is allowed. A timeout (15 seconds per
Node invocation), invalid proof or disagreement aborts the run. TypeScript
discovers the deductions. Python checks the steps independently without
searching for a different deduction sequence.

## Evidence

Archive covers 2026-09-26 through 2027-01-01. Fixed seeds 0–15 include
development seeds 0–7 and overlap practice. Held-out seeds are the first 32
unsigned 32-bit draws from SplitMix64 seeded with 20261229, disjoint from
fixed. Selection rules were fixed before this run. Each arm gets the same
seed list with no date-based retries. The table counts **boards** with each
rule at least once. Columns overlap. Basic counts completions before exact
branching. Every returned board passed exact uniqueness, replay and Hint.

| Group | Side | Returned / inputs | Basic | Disconnected | Bridge | Competition | Draws |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive | 7 | 49/49 | 47 | 13 | 2 | 0 | 1,827 |
| Archive | 9 | 49/49 | 43 | 46 | 5 | 1 | 3,254 |
| Fixed v1 | 7 | 11/16 | 11 | 4 | 0 | 0 | 424 |
| Fixed v1 | 9 | 13/16 | 13 | 12 | 0 | 0 | 894 |
| Fixed experiment | 9 | 16/16 | 0 | 16 | 15 | 5 | 1,119 |
| Held-out v1 | 7 | 23/32 | 21 | 4 | 2 | 0 | 894 |
| Held-out v1 | 9 | 29/32 | 26 | 28 | 3 | 0 | 1,999 |
| Held-out experiment | 9 | 32/32 | 0 | 32 | 29 | 5 | 2,230 |

Means per returned board. Tiny means area one or two. Irregular shapes
count distinct nonrectangles. The last column counts cells fixed directly
by circle footprints.

| Group | Side | Regions | Tiny | Areas | Shapes | Irregular shapes | Repeats | Footprint cells |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive | 7 | 9.45 | 2.94 | 5.98 | 7.31 | 4.67 | 2.14 | 18.63 |
| Archive | 9 | 15.35 | 5.08 | 7.71 | 10.55 | 6.92 | 4.80 | 29.45 |
| Fixed v1 | 7 | 10.09 | 3.36 | 6.45 | 7.64 | 5.00 | 2.45 | 19.00 |
| Fixed v1 | 9 | 16.00 | 5.54 | 8.08 | 10.46 | 7.08 | 5.54 | 30.69 |
| Fixed experiment | 9 | 12.69 | 0 | 6.25 | 10.56 | 6.50 | 2.12 | 24.50 |
| Held-out v1 | 7 | 10.17 | 3.74 | 5.91 | 7.22 | 4.78 | 2.96 | 20.13 |
| Held-out v1 | 9 | 16.24 | 5.66 | 7.69 | 10.38 | 7.03 | 5.86 | 30.17 |
| Held-out experiment | 9 | 12.63 | 0 | 6.53 | 10.59 | 6.75 | 2.03 | 25.06 |

On the 29 matched held-out 9×9 successes, 26 had fewer repeats, 14 had
more distinct shapes, five tied and ten had fewer. The experiment
produced fewer distinct areas in 23 pairs. Four-cell regions account
for 126 of 404 experimental regions.
Reading-order packing may bias the layout. There were 99 centres in the top
third and 128 in the bottom third (excluding the dividing lines), versus
151 and 143 for v1. The sample cannot separate the effects of packing,
shape filters and the explicit requirement for an advanced deduction.

### What the hints explain

In held-out 9×9, v1 used four bridge steps and zero competitions. The
experiment used 41 and 11. A single premise can support many draws. Bridge
appeared in 109/1,999 v1 draw proofs and 941/2,230 experimental proofs.
Competition appeared in 278 experimental draws. These counts can overlap.

| Held-out 9×9 per draw | v1 median / p95 | Experiment median / p95 |
| --- | ---: | ---: |
| Individual proof steps | 72 / 239 | 114 / 273 |
| Expandable proof groups | 29 / 88 | 49 / 113 |
| Summary characters | 349 / 588 | 422 / 671 |

These are pooled draw distributions, with p95 at zero-based sorted index
floor(0.95 × (count − 1)). The median group count increased on 23 of 29
matched boards. More advanced deductions can burden the player.

Two useful playtest examples from fixed seeds, with circle numbers in
public clue order, are reproducible from the emitted centres.

- **Seed 1, attempt 52, draw 13.** R1C2 belongs to #1. The other exits
  at R1C1, R2C2 and R2C3 are excluded. Every path to #1 passes through
  R1C4 or R1C7. Half-turn symmetry requires both. R2C4 touches #2, so
  draw between R1C4 and R2C4. The full proof has 51 groups.
- **Seed 0, attempt 63, draw 23.** R5C4 has #7 or #9 and R7C2 has #7
  or #11. The two alternatives to #7 both need R9C9 for different
  circles. At least one cell belongs to #7, and they mirror each other
  around #7. Both belong to it. Separate R5C4 from #4 at R4C4. The
  summary mentions the clash, while the 45-group proof supplies the
  two alternatives. Test whether a player can explain the last inference
  and apply it unaided to a second board.

A separate local jsdom check mounted the daily `GalaxyStage` with
held-out public clues and the existing mock session. On
seed 1653200713, clicking Hint and Apply 74 times triggered automatic
completion. The rejected attempt 3 of seed 3977783418 stopped after 39
draws with no further charge or Apply button. Neither case fetched a
solution. This was a temporary component check. The committed Python
tests exercise the CLI's generator and Node Hint path. Physical devices,
browser layout, persistence and human comprehension remain untested here.

### Rejections and cost

Experimental counts are mutually exclusive in evaluation order.

| Group | Attempts | Packing failed | Centre types | Multiple | Layout | Basic complete | Proof stalled | Accepted |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed | 1,102 | 596 | 47 | 104 | 297 | 42 | 0 | 16 |
| Held-out | 2,126 | 1,212 | 102 | 176 | 543 | 60 | 1 | 32 |

The held-out uniquely solvable candidate at seed 3977783418 attempt 3 stalled
after 39 draws with 18 cells unresolved. The experiment rejected it and
accepted attempt 147. No other public stalls, timeouts, replay errors,
walk failures or missing advanced techniques occurred in the main study.
No experimental exact search returned none or inconclusive. Recipe 1
exposes aggregate attempts and exhaustion only. Its rejected intermediate
packings were not instrumented.

- Fixed v1 exhausted 2,500 attempts on 7×7 seeds 1, 4, 5, 8, 14 and
  9×9 seeds 0, 8, 13.
- Held-out v1 exhausted on 7×7 seeds 1221381270, 850885078, 2643876154,
  3909723984, 3162355660, 3349095107, 2684725269, 2349123637, 3038527521
  and 9×9 seeds 1754706518, 3162355660, 4031545.
- Held-out successful attempts (median / max) were 505 / 2,382 at 7×7,
  950 / 2,348 at 9×9 and 46 / 247 experimentally. Local total seconds
  including failures, Node and replay were 9.27, 15.40 and 9.67 respectively
  (Python 3.13.15, Node 26.15.1). Attempts do different work. These are
  single-run timings and provide no future publication guarantee.

Exploratory runs on seeds 0–7 informed the area limits. Without island
pruning only 25/320 packings completed. With pruning, 512 attempts per
range produced the following counts. Public traces here covered only unique
boards with all centre types, a majority of nonrectangles and a basic stall,
before applying area and shape diversity thresholds. These probes used
trace status alone. They are excluded from the main evidence.

| Area | Packing failed | Centre types | Multiple | Unique | Public complete / checked | Stalls (seed, one-based attempt) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 3–11 | 231 | 48 | 69 | 164 | 4/6 | (1, 28), (2, 2) |
| 4–11 | 282 | 18 | 46 | 166 | 10/11 | (0, 18) |
| 4–13 | 291 | 24 | 51 | 146 | 11/12 | (0, 61) |

The 4–11 pilot gave similar public completions to 4–13 at lower packing
cost and excluded three-cell gaps. Thresholds are exploratory. Use new seeds
for any further tuning. Compare blind, counterbalanced 9×9 pairs for
unaided progress, comprehension, repeated hints and enjoyment before
changing either size or publication.

## Reproducibility

A second run with `PYTHONHASHSEED=123` matched all 242 JSON records after
removing only the top-level `seconds` field. For each group separately,
serialize each remaining row in emission order with
`json.dumps(row, sort_keys=True, separators=(",", ":"))`, append one LF per
row, concatenate and take SHA-256 over UTF-8.

| Group | Records | Digest |
| --- | ---: | --- |
| Archive | 98 | `f70162a2518fd587b93a9f627f50a34c7157ffe8cc1ea64379ec99d8ca16b015` |
| Fixed | 48 | `624dec562afc75536f3fc70dfeb1fe55b029ddd8a78c8dada7f353f612bf910a` |
| Held-out | 96 | `c447c6a37ef631439e017eb8ad8addf7ff1ff94f38c0d4a09e9c4650abe8bd71` |

From `engine/` with the frozen environment and Node 22.12+ installed,
run the following offline. Output is one JSON record per input and arm.
Use the last check on success for board means. Keep earlier checks and
exhausted rows in the failure counts. To reproduce this archive sample
on a later checkout, restrict IDs to the dates above.

```sh
~/.local/bin/agent-heavy-queue sh -ec '
  for group in archive fixed held-out; do
    uv run python -m tools.galaxy_quality "$group"
  done
'
uv run pytest -q tests/test_galaxy_quality.py
```
