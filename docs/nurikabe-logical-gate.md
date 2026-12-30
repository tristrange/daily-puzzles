# Nurikabe logical publication certification

The prospective gate in `engine/tools/nurikabe_gate.py` is inactive:
`GATE_ACTIVE = False` and `GATE_ACTIVATION_DAY = None`. Existing daily
generation and archived seeds stay unchanged. A future release must choose
an explicit cutover beyond the published archive horizon.

The publisher's normal seed-bump loop will reject a candidate if the app's
public-only hint walk stalls. Completing the legal sea/land partition is
sufficient: land dots are optional. Only after completion does the checker
normalize blank land and compare with the separately certified unique solution.
A checker error or timeout aborts publication rather than accepting an
uncertified candidate.

Reproduce the archive audit from `app/`:

```sh
node scripts/verify-nurikabe-hints.mjs --archive
```

The initial study completed 85 of 96 archive boards and accepted 93 of 100
prospective candidates. After integrating the reviewed hint engine on Dec 28,
2026, the checker completed all 97 archived boards and all 40 prospective
candidates (seeds 0–39 for 2027-01-15). The former stall on 2026-10-25 now
completes. This finite benchmark does not prove that every possible board
completes; rejection and failure paths remain independently tested with
controlled fixtures. Check the current archive, latency and seed-bump
reliability before setting a cutover. Archived boards must not be replaced.

## Offline study of more varied 7×7 proofs

This experiment sits outside the gate, publisher, app bundle and score paths.
It screens the first board returned by the frozen v1 generator for each seed.
There are no retries at the study level and no easier substitute. The reference
is the archive through 2027-01-01 on `ea8d4e1`. The two prospective ranges
are 1000–1047 (fixed) and 50000–50047 (held out). Both use the same rules.

### What qualifies

* Both exact solvers must finish with one answer at their usual 200,000-node
  limit. The Python rules must accept it and the client partition must agree
  cell by cell. Both solvers enumerate islands, with different search orders.
  These are separate implementations of a related algorithm.
* The shipping hint walk must finish. The experimental walk must also finish
  **without a trial**. A trial is a bounded assumption followed by named
  deductions and a visible contradiction. One trial can include many steps.
  The first trial marks where the corresponding direct-only walk stalls.
* Require at least one forced sea connection and at least two moves from
  island reach, shape, halo, cross-island or square coverage. Count separately
  the subset using all three families (sea connection, existing island
  reasoning and square coverage). Exclude previously seen answer layouts
  under rotations and reflections. Count distinct sets of rule names as one
  limited measure of variety, ignoring order and repetition.

This is a way to find boards for comparative playtesting. A particular hint
order can use a technique that another solve avoids. The thresholds are
provisional. Neither step counts nor acceptance establish human difficulty.

### Why the new deduction works

At a direct stall, find a 2×2 square with no marked land. Some island must
cover at least one of its cells or all four become sea. Grow each numbered
island separately to its full size. Avoid sea, other numbers and their edge
neighbors. Reject shapes touching marked land outside the shape, since it
would join the island. Every island that could save the square in a valid
completion survives these tests. The list may still contain impossible
alternatives, which can only hide deductions.

A cell in every covering shape is land. A cell outside but edge-adjacent to
every covering shape is sea. The hint names the square and lists the shapes.
Skip the rule if enumeration exceeds 20,000 visited partial or full shapes.
Skip a square with zero or more than six covers, without truncating its list.
If no rule applies, the existing what-if proof can still run for comparison.

For example, on 2026-10-19, all four shapes that can put land in the square
starting at R5C2 pass through R5C3. Mark it land. Later the three shapes
reaching the square at R4C4 all touch R6C3 without including it. Mark R6C3
sea, since adding land would exceed the clue. Those two deductions replace
two trials in this walk.

The Node process receives only size and clues. Each walk starts with just
the numbers and uses the app's hint, apply and legal-completion functions.
The client exact search runs after both walks. Python independently rebuilds
each new witness set from the preceding marks, using depth-first growth with
the adjacency check deferred to the finished shape. It rejects missing,
duplicate or extra witnesses and checks unanimity. For existing rules it
checks each action against the independent answer, including stalled
prefixes. It does not independently rederive every existing rule or trial
chain. Blank cells count as land only for the final partition check.

### Results on 2026-12-30

Both full walks completed all 194 tested 7×7 boards. Direct counts exclude
any walk that needed a what-if proof. Trials count moves across the entire
sample. "Selected" applies the screen above, including the archive as a
retrospective comparison only. The [measurement report](measurements/nurikabe-study.json)
lists selected seeds, stalls and trial regressions.

| 7×7 sample | Unique | Direct, current → study | Trials, current → study | Selected | All three families | Distinct selected rule sets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive | 98 | 22 → 38 | 251 → 152 | 19 | 11 | 8 |
| Fixed | 48 | 23 → 29 | 104 → 64 | 9 | 5 | 7 |
| Held out | 48 | 10 → 17 | 158 → 106 | 11 | 7 | 9 |

The additional rule helped on both prospective sets, but direct-only
progress still stalled on 19 fixed and 31 held-out boards. Of the 20 selected
7×7 candidates, 12 needed trials with today's engine. No answer layouts
repeated. The selected held-out boards averaged 4.1 island or square steps
and 4.4 sea connections, versus 3.8 and 3.8 across all 48. These are modest
differences on the same measures used for selection. Selected held-out
proofs used an average of 7.8 distinct rule names compared with 6.5 for
the six other direct solves. The two samples also have very different
baseline direct completion rates.

Start a blind playtest with 1009 (six trials replaced, including a square
reachable by two different islands), 1014 (cross-island reasoning without
the new rule) and 50022 (twelve sea connections). Compare to unfiltered v1
boards. Record unaided solves, time, stalls and whether players can explain
the next move. Avoid treating every new application as a benefit. The trial
count rose from two to three on 2026-11-09 and seed 50036, and the longest
fixed-set trial chain rose from 17 deductions to 18. The study has no player
data, mobile readability evaluation or publication reliability estimate.

### 9×9 feasibility

The daily engine rulebook and client grid require 7×7. The generic Python
grid and app preview parser support sizes 2–10. For each of the same seeds
a separate constructor visits shuffled 2×2 squares, adding a random land
cell to each uncovered square. Retain the first legal layout with islands
of at most four cells, within 256 attempts. Place one clue per island. Check
uniqueness once, with no rescue after a rejection. This pilot allows many
singletons and uses a different construction from v1.

| 9×9 sample | Multiple | Exact limit | Unique | Direct, current → study | Trials, current → study | Selected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed | 34 | 0 | 14 | 6 → 10 | 14 → 6 | 3 |
| Held out | 28 | 1 | 19 | 14 → 19 | 8 → 0 | 6 |

All 96 constructions found a legal layout. Rejecting the 62 ambiguous
boards and one inconclusive search left 33 boards. Both full walks finished
all 33. Only nine passed the mixed reasoning screen. Prioritize testing
the 7×7 candidates before considering a larger daily contract.

### Reproduce

Install the app and engine dependencies as in the repository README. From
`engine/` run the following commands. The full study includes the archive.
Omit `--details` to reproduce the compact measurement report at this revision.
Use `--split archive`, `--split fixed` or `--split held-out` for smaller runs.
The prospective splits include the archive for layout comparisons. The
single-seed command shows the clues and a complete public trace in isolation,
so it does not check for archive repeats.

```sh
~/.local/bin/agent-heavy-queue uv run python -m tools.nurikabe_study --details
uv run python -m tools.nurikabe_study --seed 1009
uv run pytest -q tests/test_nurikabe_study.py
```
