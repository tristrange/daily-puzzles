# Horse Enclosure V5 study · 2026-12-29

**Research and development preview only.** Keep the [approved V4 schedule](enclosure-m44.md)
for 2027-01-02. The [fixed playtest](enclosure.md#unranked-v5-terrain-playtest)
uses the existing experimental client route. Daily dispatch, publication,
schema, scoring and database behavior are unchanged. The earlier conclusion that ten successes established
production reliability was premature. **Seed replay differs across platforms.**
The December 29 timing, board mix and example seeds below describe the
Mac ARM64 run only. See [the reproduction investigation](#cross-platform-replay).

## What to playtest

Playtest the staged recipe. All 100 fixed seeds certified, but only 39 boards
delivered a cherry and a bee together. Of those, 26 also used a winding portal.
The remaining 61 boards were portal-only. If every board must include both signs,
neither fixed mixed recipe is reliable enough. Portal frequency is high (87%).
Check whether crossing water feels repetitive and whether avoiding a bee
becomes an obvious single-wall move. Keep V5 inactive.

For a matched example, seed 1388818775 timed out twice with a mandatory
non-portal pair. The staged stream found a different board on attempt 93,
scoring 115 (110 cells plus the cherry). Without the cherry the optimum was
111, without the bee 117, and without the portal 51. Thus the tile incentives
are four and three points, and the portal changes the optimum by 64. Try
2997993934 for a mixed board without a portal and 3147769262 for a portal
alone. These are illustrative rows from the complete log.

## Matched screens

The original [December 28 log](measurements/enclosure-v5-reliability.jsonl)
remains intact. Its V4 comparison sampled the whole recipe. Timing stopped
before ablations and a successful generation could count even if an ablation
was inconclusive. The ten mixed attempts included six timeouts under reported
high load. That run does not isolate a cause or support a speedup for winding
geometry. The combined same-sign run also included a solver watchdog error,
distinct from attempt exhaustion.

On December 29 the queue initially reported idle and the one-minute load was
1.62 across ten logical CPUs. Each run held one foreground queue slot with
up to four concurrent child processes, one solver worker each. This is a
low-contention reproduction, not a dedicated machine. Starting loads for the
first screen ranged from 2.49 to 4.20 including the study itself. Successful
mixed jobs received at least 99% as much process CPU time as internal wall
time. Python 3.13.15, OR-Tools 9.15.6755.

| Recipe, same first ten seeds | Certified | Timeout | Exhausted | Median s | Max s | Median optimum | Median greedy / beam gaps |
|---|---:|---:|---:|---:|---:|---:|---:|
| V4 as scheduled | 10 | 0 | 0 | 4.27 | 40.72 | 76 | 20.5 / 13 |
| Original V5 winding only | 10 | 0 | 0 | 0.98 | 1.58 | 60.5 | 14.5 / 9.5 |
| Original mixed, no portal | 9 | 1 | 0 | 24.99 | 60.01 | 71 | 15 / 13 |
| Revised mixed, no portal | 9 | 1 | 0 | 17.58 | 60.01 | 71 | 15 / 13 |
| Revised mixed with winding portal | 8 | 0 | 2 | 9.51 | 28.49 | 91.5 | 16.5 / 14 |

Times use parent elapsed seconds per job, including interpreter startup, generation,
fresh certification, ablations and failures. Quality statistics use certified boards
only. V4 produced eight single tiles and two portal-only boards, with seven portals
in total. Comparisons are between recipes, with the same seed and size but different
terrain and mechanics. A higher optimum need not indicate a harder board.

### Bottleneck and change

On the nine original mixed completions, 99.2% of generation time was in the exact
solver. The generator ignored its existing proof when removing the first tile
from a single-tile board or the second tile from a pair. It also solved the reverse
ablation before rejecting small changes. Reuse those two exact proofs and defer
the new reverse solve until the cell-change checks pass. Keep the pinned random
stream, solver, probe limits, and every acceptance threshold. Return regrets in
sorted tile order even when the bee has the lower cell index.

The [before](measurements/enclosure-v5-idle.jsonl) and
[after](measurements/enclosure-v5-screen.jsonl) logs agree on every completed
mixed board, wall witness, attempt count, score and ablation. Calls fell from
2,777 to 1,608 across those same nine jobs. Their summed elapsed time fell from
237.83 to 170.08 seconds. Seed 1388818775 still timed out in both runs. Seeds
3147769262 and 909090909 exhausted the combined recipe, and two successes
needed 503 and 506 attempts. Neither fixed mixed configuration earned a
larger reliability run.

### Staged search

The [isolated generator](../engine/src/queens_engine/enclosure_gen_v5.py)
offers fixed configurations for measurement and a separate `generate_staged`
experiment. It keeps one seed, size, random stream and 512-attempt ceiling.

| Attempts | Required features |
|---|---|
| 1–32 | One +5 cherry and one −5 bee, no portal |
| 33–128 | Both signs and a winding portal |
| 129–512 | Winding portal without tiles |

These provisional windows limit expensive probes and leave three quarters of
the terrain budget for the more reliable configuration. They do not guarantee
a frequency. Neither an interrupted solve nor a seed timeout starts another
stage. A fixed-variant failure stays a failure in its own log. The winding
generator now rejects even a bent path if existing water fills an entire
interior line in its direction.

### Expanded comparison

[All 200 rows](measurements/enclosure-v5-matched.jsonl) include the grid,
walls, score, proof bound, per-tile removal scores in cell order, portal
gain, rejection counts and timings. The two variants share 100 seeds and
sizes. V4 was measured only on the ten-seed screen. All 200 finished before
either deadline. Starting load ranged from 3.21 to 7.17 including the run.

| Variant | Certified | Median / p95 / max seconds | Max attempts | Median optimum (range) | Median greedy / beam gaps |
|---|---:|---:|---:|---:|---:|
| Winding portal only | 100/100 | 1.10 / 4.15 / 8.78 | 269 | 79 (27–120) | 19.5 / 15 |
| Staged | 100/100 | 9.46 / 20.39 / 25.90 | 290 | 83 (41–123) | 19.5 / 14 |

P95 uses nearest rank. On the original ten seeds the staged median was
9.16 seconds versus V4's 4.27. On the other 90 seeds all staged jobs passed,
37 had both signs (24 also had portals), and 53 were portal-only. These
are observed proportions on a deterministic set. They do not establish
a production failure rate or guarantee a daily mix.

- Each variant yielded 100 distinct water-and-horse layouts after rotation
  and reflection using the engine's terrain comparison. The staged recipe
  used 72 jittered checkerboards and 28 scattered-bar terrains.
- Across staged 12, 14, 15 and 16 square sizes, mixed counts were 6/26,
  5/12, 12/31 and 16/31 respectively. The size distribution may influence
  the mix. No size was rerolled.
- Using four-neighbour water paths, the shortest crossing of either axis
  exceeded the straight width by 1–6 cells on all 87 staged portal boards
  (nine by just one cell). The winding-only range was 1–7. Portal gains
  were 4–83 and 4–84 respectively. A short bend can still look nearly straight.
- The 39 mixed boards changed 6–18 cells (median 8) and had median greedy
  and beam gaps of 22 and 14. Of their 78 tile incentives, 65 were four
  points and 13 were three. These changes establish strategic influence,
  but similar marginal prices could make repeated play predictable.

## What the proof covers

For each candidate, use up to five probes per tile and 0.18 deterministic
work units per exact solve. Require CP-SAT optimal status, equal objective and
bound, legal walls and independent flood-fill replay. An inconclusive solve
cannot certify a candidate. The benchmark repeats the normal solution maker
with a fresh model and its standard 5-unit limit, then independently re-solves
each removal at 0.18. It clears the stored optimum on counterfactual boards.
The fresh model uses the same optimizer. A small exhaustive test also compares
all legal wall layouts. Horse Enclosure accepts tied maxima.

For each tile of value d, compare the full optimum W with the best score N
after removing just that tile. Require W − N − min(d, 0) to be 3 or 4.
All optimal layouts must collect the cherry and avoid the bee. Removing either
tile reverses that decision across all optima with the other features retained.
A pair must demonstrate at least three changed reachable cells at each addition
and six overall against its neutral witness. These distances depend on witness
selection. They do not lower-bound the distance across ties.

A portal must improve the optimum by at least four points over removing
traversal and protection, add at least four remote cells under the chosen
walls, and expose an escape when far-shore walls are removed. A portal-only
row reports remote cells in the change field. The greedy and width-eight
beam gaps are selection criteria, not evidence of human difficulty.

## Two cherries and two bees

The [four-tile diagnostic](../engine/tools/v5_four_tiles.py) took all 20
fixed mixed screen rows. It kept the three upstream failures, re-solved
the 17 available boards, then drew one extra cherry from the optimal cut
and one extra bee just inside it using the original seed. Existing tiles
were excluded. For each draw it requested the full optimum, all four
leave-one-out scores and any portal removal. Nine draws had a weak or free
tile and eight lacked a complete proof at the existing work limit.
[No draw passed](measurements/enclosure-v5-four.jsonl). This measures one
placement heuristic, not all possible four-tile boards. The diagnostic
times are additional to source generation. The schema allows two tiles,
and no four-tile output enters the generator.

## Fixed four-tile playtest

The [unranked collection](enclosure.md#unranked-v5-terrain-playtest) pairs
the terrain, horse, wall budget and portal in the
[screen](measurements/enclosure-v5-screen.jsonl) with the **entire** tile
list in the matching [four-tile draw](measurements/enclosure-v5-four.jsonl).
Rows below are one-based in both logs at `ea98094`, variant `both`.
The original four-tile log has scores but no wall lists. We obtained fresh
optimal walls for those exact grids with the standard five-unit solver.
The [fixture](../conformance/enclosure-cases/v5-playtest.json) records the
source and certification runtimes, attempts, seeds and board-bound solutions.
Both runs used macOS ARM64, Python 3.13.15 and OR-Tools 9.15.6755.

| Board | Row | Area + bonus | Far-shore cells | Portal gain | Tile incentives in cell order |
|---|---:|---:|---:|---:|---|
| Switchback | 14 | 44 + 10 | 29 | 30 | 4, 2, 5, 4 |
| Marsh | 12 | 58 + 10 | 31 | 28 | 4, 4, 5, 4 |
| Narrows | 10 | 74 + 10 | 13 | 12 | 4, 3, 2, 3 |
| Fork | 8 | 108 + 10 | 22 | 23 | 4, 4, 4, 5 |

We chose four fully measured draws spanning 12–16 cells per side, two
terrain styles and different costs for giving up the portal. Each has a
bent water crossing, two +5 cherries and two −5 bees. All four retain
the study verdict **`weak_tile`**. Narrows has one incentive of two,
and each other board has a cherry worth the full five points even after
the cost of changing walls. The strict target was three or four per tile.
These are playtest comparisons. They establish neither human difficulty
nor a qualified generator. Four tiles exceed the daily schema's two-tile
limit. Keep them out of the publisher, catalog and public puzzle assets.

From `engine/` run `uv run --frozen pytest -q tests/test_enclosure_v5_playtest.py`.
The test checks the source rows, replays the stored walls and requires a
fresh optimal score equal to its bound with the stored optimum cleared.
A second CP-SAT formulation uses decreasing parent depths instead of flow
and must prove a higher score infeasible. Both use the same solver library.
The checks also re-solve each tile removal and portal removal, and confirm
that dropping far-shore walls opens an escape. Tied optima are valid.
From `app/` run `npm test -- EnclosureExperimentalPage` to exercise the
same fixtures through browser rules, local saves and reveal. Never rebuild a
fixture from its seed. The cross-platform replay limits below still apply.

## Cross-platform replay

On December 30 we reproduced the [Linux CI failures](https://github.com/tristrange/daily-puzzles/actions/runs/52627449285/job/162858995534)
from `ea98094` in local Docker Linux AMD64 emulation. We also traced native
macOS ARM64 (CPython 3.13.15) and Docker Linux ARM64 (CPython 3.13.18).
Both Linux images used CPython 3.13.18 from `python:3.13-slim-trixie`.
All three used locked OR-Tools 9.15.6755, one solver worker, seed zero and
the unchanged 0.18 work limit. Linux ARM64 and the Mac selected the same
two final boards even though some intermediate witnesses differed.

| Entry point and seed | Runtime | Attempt | Cherry / bee cells | Optimum | Without cherry / without bee |
|---|---|---:|---|---:|---|
| Mixed portal 2469274202 | Both ARM64 | 21 | 13 / 128 | 53 | 49 / 55 |
| Mixed portal 2469274202 | Linux AMD64 | 21 | 13 / 126 | 53 | 49 / 55 |
| Staged 2997993934 | Both ARM64 | 20 | 61 / 15 | 63 | 59 / 65 |
| Staged 2997993934 | Linux AMD64 | 13 | 106 / 85 | 65 | 62 / 67 |

We compared each solver input, proof status, score and wall tuple in call
order. We then substituted the first relevant AMD64 outcomes on the Mac
in a local diagnostic, checking each tied witness against the proved optimum.

- **Mixed portal.** Call 3 on attempt 21 proved the same neutral optimum
  of 51 with two different cuts. Seven interior walls were eligible for
  cherry placement on the Mac, six on AMD64. Shuffling different lengths
  consumes different numbers of PRNG draws. Substituting just the AMD64
  neutral cut reproduced bee 126 on the Mac. Both portal-free optima are 17.
- **Staged.** The first 15 calls agreed on inputs, statuses and witnesses.
  On call 16 (attempt 7) the Mac proved the neutral score 60 in about 0.1243
  work units. AMD64 returned inconclusive at about 0.1800 and skipped the
  probes and their shuffles. This was deterministic work exhaustion, not a
  wall-clock timeout. A separate diagnostic solve on AMD64 with the
  standard certification limit proved score and bound 60 at about 0.2773
  units with exactly the Mac walls. The generator limit stayed at 0.18.
  Substituting the inconclusive outcome alone moved the Mac to attempt 77.
  Also substituting the AMD64 tied neutral cut with score 45
  at attempt 11 reproduced its attempt 13 board. Increasing the work limit
  would not resolve the tied-cut dependency.

These interventions isolate how solver choices propagate into V5. They do
not identify a particular compiler or CPU instruction inside CP-SAT. The
two seeds give no estimate of drift frequency across the 100-seed study.

To check the contract from `engine/`, run
`uv run --frozen pytest -q tests/test_enclosure_v5.py`. To locate the
first divergence on another build, trace the calls to `solve_optimal`
inside the V5 module for `generate_v5_with_report(2469274202)` and
`generate_staged(2997993934)`. Compare grids before comparing results.
Branch counts and fractional work telemetry can differ before a change in
status or witness influences the search.

### Research contract

Within a tested runtime, rerunning each case must reproduce its board,
attempt count, rejections, wall witness and tile regrets. Across builds,
a given **fixed board** must retain its optimum and exact ablation scores.
The [fixed cases](../engine/tests/fixtures/enclosure_v5/platform_cases.json)
and [tests](../engine/tests/test_enclosure_v5.py) verify all four outcomes,
including the two neutral cuts, without requiring the solver to choose one
particular tied witness. The injected failure targets the actual selected
board with its cherry removed. A later fully proved candidate may succeed.

Allow new seeds and runtimes for offline investigation only. Preserve the
entire grid and walls and require fresh certificates before counting a
success. New benchmark rows record OS, machine, Python and OR-Tools versions.
Do not use a seed alone to reconstruct a board on another build. Reject V5
for daily use on **every** platform, including the ones tested here. A
regression test exercises the existing unsupported-version rejection.
Before any future activation, address both tied cut selection and
work-dependent branching, then verify byte-for-byte replay across supported
builds. Exact scores alone cannot satisfy that gate.

## Reproduction and limits

The [runner](../engine/tools/v5_reliability.py) preserves the original ten seeds
in order and appends the first 90 distinct additional daily ID hashes starting
2027-01-01. Dates select seeds only. The first ten informed the design, so the
other 90 give a separate check. Jobs interleave variants by seed. The 60-second
child limit includes certification. The parent kills and reaps a timed-out
child, retaining the last available checkpoint every 25 completed calls.
Timeout call counts are lower bounds. The aggregate cap records interrupted
and unstarted jobs separately. Output paths must be new.

From `engine/` with frozen dependencies, run the first command at local commit
`ab1e238` for the original generator and the others at the revised study head.
Each line is a separate bounded foreground job. The four-tile diagnostic reads
the committed screen log. Measured run times were 101.29, 95.21, 305.88 and
9.51 seconds respectively. The three generation caps sum to 875 seconds, plus
60 seconds for the diagnostic, excluding time waiting for the queue.

```sh
~/.local/bin/agent-heavy-queue .venv/bin/python -m tools.v5_reliability /tmp/enclosure-before.jsonl v4 winding mixed --total 245
~/.local/bin/agent-heavy-queue .venv/bin/python -m tools.v5_reliability /tmp/enclosure-screen.jsonl mixed both --total 210
~/.local/bin/agent-heavy-queue .venv/bin/python -m tools.v5_reliability /tmp/enclosure-matched.jsonl winding staged --count 100 --total 420
~/.local/bin/agent-heavy-queue .venv/bin/python -m tools.v5_four_tiles
```

The [earlier sample boards](../engine/tests/fixtures/enclosure_v5/) remain
historical study fixtures. Their witnesses and ablations are checked separately.
Do not regenerate the archive. Before any activation, playtest a spread of
sizes and mechanics, verify longer held-out runs under publisher load with
the 14-day terrain exclusion and deterministic replay, and review client,
schema, offline, score bounds and catalog compatibility. Only after explicit
approval add versioned dispatch and exercise publication in disposable output.
Choose a future activation date beyond the published horizon and advance window
in a separate reviewed change. Preserve all prior readers, IDs and witnesses.
