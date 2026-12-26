# Horse Enclosure v4 evaluation and release plan

**Owner playtested and approved the current collection on 2026-12-26.**
Activation is prepared for 2027-01-02, beyond the published archive through
2026-12-29 plus the three-day advance publication window. Deploy and verify
the signed-score migration and weighted client before merging activation.
Recheck the latest published date at merge time; move activation forward if
necessary. The benchmark dates identify seeds only.

## Playtest

From `app/` run `npm run dev` and open `#/preview/enclosure-experimental`.
Use `?recipe=3` after that path for the old collection. The 16 new previews
have separate March 2000 practice IDs. They never submit a daily result.
The dev-only page keeps both collections out of the production bundle.

Start with boards **1, 2, 4, 10, 5 and 16** in that order. Try each for up to
ten minutes before revealing a solution. Record time and score at the first
reasonable enclosure, at two minutes and at ten minutes. Note when a feature
changed your plan, which walls you moved, and whether the last improvement
felt discoverable. Check whether switching shores becomes repetitive.
Keep the gate closed if much of the time goes into tapping or finding the
last obvious leak, or if the first plausible plan routinely ends the puzzle.
The final board is deliberately a weaker comparison.

[Phone](measurements/enclosure-m44/webkit-375-start.png) ·
[Tablet](measurements/enclosure-m44/webkit-768-start.png) ·
[Desktop](measurements/enclosure-m44/chromium-1280-start.png)

## Why the generator changed

V3 sampled one boundary wall for a cherry. A tied maximum might already include
it, or reaching it might cost more than the bonus. Its bee picker sampled the
whole interior uniformly despite the comment about neighbor counts. Most deep
cells were expensive to exclude. A portal could bypass a single wall while
adding no new opportunity. Replaying a single neutral optimum conflated solver
tie-breaking with a change in incentives. Only five of sixteen feature boards
passed even that test in the [previous collection](enclosure-m43b-results.md).

V4 keeps the pinned PRNG, terrain primitives, weighted CP-SAT model and flood
fill. Each seed fixes a size. Up to 512 attempts draw a new terrain, budget
(size minus three through size plus one) and feature combination. Bars get
additional ponds. Jittered checkerboards favor more isolated obstacles.
A portal splits the terrain with a water row or column **before** placing
the horse and endpoints on opposite shores. Endpoints are interior, separated
by at least half the board width in Manhattan distance. The nearer endpoint
on the horse's shore is at least three moves away. The player can seal off the
horse without taking the portal.

For a signed tile we probe up to five shuffled cells on the neutral cut
(cherry) or just inside it (bee). This retains terrain-first placement where
the solver supplies useful information about marginal cost. One tile, optionally
with a portal, keeps the counterfactual interpretable. V4 does not generate
both signs together. The rules and schema allow two tiles for compatibility.

### What the influence tests prove

Let N be the optimum without the tile, keeping the portal, and W the weighted
optimum. A cherry passes if W − N is 3 or 4. Every neutral optimum must miss
the cherry, since otherwise W would be N + 5. Every weighted optimum must
take it, since W exceeds N. This costs one or two ordinary cells.
For a bee require W − (N − 5) to be 3 or 4. Every neutral optimum contains
the bee, since otherwise W would equal N. Every weighted optimum avoids it,
giving up one or two cells. The strict bounds eliminate free points and
tie-dependent regret. The three-point floor retains the v3 minimum incentive.

For portals, remove the connection and endpoint protection, retaining the
tile. Require an optimum increase of at least four points and at least four
extra reachable cells on the far shore under the returned walls. Without
traversal any layout would be legal at the same score under the simpler
rules. Thus every optimum uses the link. Removing the walls along the far
region must expose an escape. The four-cell floor excludes a token pocket.
The gain measures access compared with the best portal-free board. It does
not measure the difficulty of spotting the link.

### Search and quality gates

- Retain initial escape, at least 75% of land connected, at least 12 water
  components, 20–80% land enclosed and at least 75% of the budget spent.
  These inherited screens remove isolated starts, near-empty or near-complete
  captures and loose budgets. None establishes human difficulty.
- Require the tile and neutral witnesses to differ on at least six reachable
  cells. A one- or two-cell contraction alone cannot pass. This measures a
  demonstrated alternative, not a minimum distance over ties. Portal-only
  rows report remote cells instead. The raw `alternative` walls belong to the
  counterfactual rules and can be illegal under portal protection.
- Require an eight-point gap against greedy expansion in both row orders.
  In an initial diagnostic pass the wider search still solved 25 of the first
  86 such boards. V4 also requires a five-point gap, the value of one special
  tile, against a width-eight beam. It expands one cell at a time, closes
  forced portal edges, and favors points minus twice the current wall cost.
  It cannot cross an over-budget intermediate frontier. The gap measures
  headroom against these specific tactics and is biased by selection.
- Use one solver worker and 0.18 deterministic work units per candidate
  solve. Skip unproved candidates. Wall-clock watchdogs abort the run.
  Exhaustion reports failure to the publisher, which can advance the seed
  under its existing bounded policy. No lighter weekday or classic fallback.
  A second solve for the reveal witness must prove the same objective and
  bound. The independent evaluator checks walls, enclosure and score.

## Benchmark

From `engine/` with the locked environment run

```sh
uv run python -m tools.enclosure_m44 > /tmp/enclosure-v4.jsonl
uv run python -m tools.enclosure_m44_analysis /tmp/enclosure-v4.jsonl 70 10 3 49 15 27 1 77 57 29 86 82 59 42 17 34
```

The second command regenerates the [measurements](measurements/enclosure-m44.jsonl)
and the two preview files. Arguments are one-based run positions. Timings
include generation and independent solution certification with five concurrent
processes on an Apple Silicon Mac under other load. Seeds use the publisher's
hash of daily IDs from 2027-01-01 through 2027-04-10. No seed bumps or retries
outside the recipe. All 100 were also serialized as daily files in a disposable directory and
passed a separate four-worker archive replay. Catalog parsing accepted all
100 with per-board minimums from −3 to 1. No corpus was published.

| Measurement | Result |
| --- | --- |
| Generated / exact optimum / validated witness | 100 / 100 / 100 of 100 |
| Seconds per seed, mean / median / p95 / max | 10.194 / 6.628 / 31.673 / 61.865 |
| Terrain attempts, total / median / max | 6,868 / 50 / 401 |
| Slowest and most attempts | Jan 4, seed 445718731 |
| Sides 12 / 14 / 15 / 16 | 25 / 12 / 30 / 33 |
| Checkerboard / bars | 68 / 32 |
| Cherry / bee / portal alone | 16 / 17 / 50 |
| Portal with cherry / bee | 5 / 12 |
| Tile regret 3 / 4 | 24 / 26 of 50 |
| Portal gain min / median / max | 9 / 34 / 73 across 67 |
| Optimum mean and range | 82.15, 41–137 |
| Area range / minimum budget used | 41–137 / 90% |
| Mean greedy / reversed / beam scores | 52.18 / 52.60 / 63.42 |
| Mean gaps for those tactics | 29.97 / 29.55 / 18.73 |
| Best heuristic gap min / median / max | 5 / 14 / 62 |

The 6,768 rejected terrains comprise 4,265 terrain screens, 1,091 unproved
base solves, 1,017 without a qualifying tile trade-off, 175 greedy, 106 area,
74 beam, 27 budget, 12 weak portal and one placement failure. Separately,
tile probes rejected 2,263 local changes, 693 free or weak incentives and
292 unproved solves. Probe counts overlap terrain attempts.

Board 4 (Feb 18) has a 43-cell change between bee and neutral strategies for
one cell of lost area. Board 10 (Jan 29) puts the cherry across the water.
Board 5 (Jan 15) has the largest heuristic miss at 62 points. Board 16
(Feb 3) beats the strongest heuristic by only five despite gaining 20 through
the portal. Half the sample is portal-only. Review variety and the repeated
straight divide before approval. The run is a development sample, not a
holdout or a ten-minute solve-time prediction.

## Activation

1. Obtain owner feedback and explicit approval. If the recipe changes, repeat
   certification, the benchmark and playtesting. Keep published recipes fixed.
2. Apply the [signed score migration](leaderboard-setup.md#weighted-horse-enclosure)
   after the classic migration. Verify preservation, negative and zero scores,
   first-write behavior and ranking on a disposable deployment.
3. Deploy weighted client and catalog support while still publishing v1.
   Check the installed offline shell and a stale client. V4 requires
   `generatorVersion: 4`, `mechanics` and `optimalWeightedScore` in place of
   `optimalScore`. Old schema validators reject it. Old builds may report
   corrupt content until updated. Their UI cannot be retroactively changed.
4. In a separate reviewed activation change set `ENCLOSURE_V4_START` in
   `rulebook.py` beyond the last published date, including the advance window.
   Exercise the publisher in a disposable output directory. Verify replay,
   14-day terrain exclusion, witness generation and catalog bounds. Publish
   only missing dates and synchronize the catalog. Check the first daily
   submission, offline reveal, improvement and ranked first score.
5. If needed, pause new v4 generation and schedule v1 for future missing dates.
   Keep the signed backend, v4 reader and version-based replay. Never replace
   published IDs, boards, targets, witnesses, results or saved progress.

From the repository root, run `node app/scripts/verify-enclosure-v4.mjs`
against the development app on localhost port 5187. After building and
serving the production preview on port 4187, run
`node app/scripts/verify-enclosure-v4-offline.mjs`. Both accept a base URL.
Chromium and WebKit emulation covered 320×568, 375×667, 812×375, 768×1024,
1024×768 and 1280×900. Zoom provides 44px cells with local scrolling.
Short displays require page scrolling in overview. An isolated synthetic
daily on the production build retained first score 1 and improved best 110
across offline reloads in both engines. Physical devices, screen readers and
the hosted backend remain unverified.

## Approved follow-up direction

After this release, vary portal terrain beyond a straight water row or column.
Allow multiple cherries and multiple bees, including both signs on the same
board. These improvements do not block release of the playtested v4 recipe.
Use a new recipe version to preserve v4 replay. Expand schema and catalog score
bounds as needed; retain independent optimal-score certification and meaningful
mechanic influence checks for combinations.
