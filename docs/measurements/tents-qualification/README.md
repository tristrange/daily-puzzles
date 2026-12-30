# Tents qualification study

**Keep 10×10 for the next playtest.** The current public hints already finish
every v1 admission tested. Selecting for repeated deductions and fully listed
alternatives found boards for 62 of 64 unseen seeds. It removed single-wave
solves in those pairs, but median depth stayed at two waves. Treat this as a
way to select playtest material, not a daily publication guarantee or a
human difficulty rating. A separate adjacent-line hint recovered 51 of 64
sampled rejects. It was never used to qualify a board.

Everything here is offline. No publisher, recipe, schema, archive, score,
app, infrastructure or economy changes. Later admissions cannot be published
as the original seed's v1 output. Any adoption needs independent review,
versioned replay, a reliable generation budget and explicit activation.

## What was measured

[Protocol](protocol.md) and development evidence were committed at
`023a88ae5d3babc0238649c4b153b18804e2d419` before running the holdout.
The 24 fixed roots (1–24) and archive informed the criteria. The 64 held-out
roots were derived separately and run once for evaluation, then replayed for
reproducibility. All 1,242 measured boards had distinct tree layouts even
under rotation and reflection. The paired comparisons reuse a board when
the first one passes. Candidates within a seed share a stream.

- [Daily contract](../../../schema/puzzle.schema.json), [app parser](../../../app/src/domain/tents.ts)
  and [engine](../../../engine/src/queens_engine/tents.py) fix daily boards
  to 10×10 with 18 trees and positive clues. Preview parsing also allows 8×8.
  The engine caps the side at 10 and has no 12×12 target. A larger-board
  study would require changing the tested contract. No 12×12 feasibility
  or usability claim follows.
- [v1](../../../engine/src/queens_engine/tents_gen.py) draws candidate seeds
  with SplitMix64. It greedily packs separated tents, assigns adjacent trees
  and derives counts. It excludes zero clues and immediate singleton-tree
  or filled-line openings. It requires offline line-pattern completion and
  exact uniqueness. We followed up to 10,000 attempts or 12 v1 admissions
  per root. Every first admission equalled the real generator result.
- The engine searches row patterns with column, contact and partial matching
  pruning, stopping at two **placements**. Each supplied tent needs its own
  tree. With 18 tents this gives a bijection. Multiple pairings of the same
  sites are fine. The offline filter and exact counter each allow 100,000 work units.
  We additionally counted placements on offline failures to identify probes.
- [Replay](replay.mjs) creates the daily grid from geometry only, then calls
  [findTentsHint](../../../app/src/domain/tentsHints.ts), editTent and
  isTentsSolved from blank, the [stage's](../../../app/src/components/TentsStage.tsx)
  actual domain path. Each Apply must change precisely one empty cell.
  [Check](../../../app/src/domain/tentsCheck.ts) runs separately **after**
  replay with its default 2,000,000-unit bound. No solution is passed to Hint.
- [Independent verification](proof.py) reconstructs neighbours, candidates,
  quotas, singleton trees, line subsets and distinct assignments. It checks
  the move in its pre-state, arrangement counts, listed alternatives and
  agreement even when marks outside the arrangement highlight are forgotten.
  A separate OR-Tools CP-SAT edge model finds a witness, blocks its entire
  site set and requires infeasibility (one deterministic time unit per solve).
  It must agree with both counters and every move, including incomplete probe
  prefixes. Unsupported steps, incomplete qualifying traces, contradictory
  states, unverifiable counts or independent disagreements stop the run.
  An exhausted engine search is skipped and counted. No such limits occurred.

### Evidence audit

After freezing selection, [audit.py](audit.py) ran the real Hint path without
the prototype on **all** sampled rejects, then checked that the experimental
path preserved the exact prefix up to each first stall. For each deduction
it removed all prior marks outside the indicated support while retaining
the public clues and trees. It rechecked the move and arrangement counts
and lists, plus references such as tree coordinates, remaining quotas and
the prototype’s blocked positions, run lengths and sums. All 94,156 public
actions and 6,544 probe actions passed, including 339 adjacent-line steps.
These checks concern returned data. They do not measure whether the
highlights are legible or explanations understandable. The component tests
exercise real Hint and Apply buttons on fixtures, not the entire sample.

## Challenge and teaching criteria

A **wave** starts after exhausting static exclusions, touching exclusions,
line quotas and singleton trees. Compare all patterns of each line against
the same state, take every unanimous placement or exclusion simultaneously,
then close the basics again. A new wave requires new evidence. This reduces
sensitivity to scan order and repeated clicks on the same line. It is
specific to this rule set and schedule, not minimum proof length.

**Broad** requires at least two waves, at least three distinct lines used
for actual arrangement hints, and a stall if line patterns enforce spacing
and counts alone. That ablation keeps all basic rules but removes both
checks on hypothetical patterns (distinct tree assignment and leaving each
tree at least one reachable site). **Primary** also requires every arrangement
hint to show the full list of surviving options. The app lists up to four,
then gives only their count and conclusion. **Deep** raises primary to three
waves. These filters select the first qualifying board in order. A miss
remains a miss. No generated reserves or easier replacements.

## Results

All 98 archived dailies from 2026-09-26 through 2027-01-01 are v1, 10×10,
18 tents. All finished in the app replay. Forty took one wave, 38 two,
17 three, two four and one five. Spacing alone stalled on 73. On 46 boards
at least one arrangement hint omitted the list. Broad, primary and deep
matched 46, 16 and 9 respectively. Historical boards remain unchanged.

| Stream | Raw draws | Construction/opening rejects | Nonunique | Unique offline stalls | v1 admissions | Limits |
|---|---:|---:|---:|---:|---:|---:|
| Fixed | 14,492 | 13,563 | 355 | 286 | 288 | 0 |
| Held out | 39,922 | 37,236 | 1,036 | 882 | 768 | 0 |

All 1,056 admissions completed the current public replay. Together with
the archive that is 94,156 independently checked actions, of which 5,914
were arrangement hints. Grass is optional for completion. Of these actions,
39,061 excluded sites without an orthogonally adjacent tree and 21,819
excluded neighbours of tents. Line quotas contributed 25,915 actions and single-site trees 1,447.
Total actions alone barely distinguish the selections.

| Sample and selection | Passing boards | Roots served after 1 / 4 / 8 / 12 admissions | Raw draws to first hit or cap, total / median / max |
|---|---:|---:|---:|
| Fixed v1 | 288/288 | 24 / 24 / 24 / 24 | 1,149 / 37.5 / 164 |
| Fixed broad | 135/288 | 11 / 22 / 23 / 24 | 2,338 / 70 / 741 |
| Fixed primary | 62/288 | 6 / 16 / 20 / 23 | 4,753 / 117 / 771 |
| Fixed deep | 22/288 | 0 / 5 / 12 / 14 | 10,109 / 480.5 / 786 |
| Held v1 | 768/768 | 64 / 64 / 64 / 64 | 3,860 / 40.5 / 282 |
| Held broad | 345/768 | 27 / 59 / 64 / 64 | 7,715 / 90.5 / 672 |
| Held primary | 174/768 | 19 / 42 / 57 / 62 | 13,239 / 136 / 980 |
| Held deep | 68/768 | 8 / 24 / 35 / 41 | 24,957 / 394 / 980 |

Draw counts include misses and measure construction effort, not CPU time.
Primary took 3.43 times the held-out baseline draws. Roots 3223234813 and
978537483 missed primary (fixed miss 3). Broad served every held root but
25/64 picks omitted some lists. Deep missed 23/64. None proves future yield.

| Paired successes | One wave | Three or more | Median arrangement hints | Median distinct lines | Both axes | Any omitted lists |
|---|---:|---:|---:|---:|---:|---:|
| Fixed first, n=23 | 10 | 2 | 4 | 4 | 15 | 10 |
| Fixed primary | 0 | 6 | 6 | 5 | 15 | 0 |
| Held first, n=62 | 26 | 12 | 5 | 4 | 34 | 23 |
| Held primary | 0 | 25 | 6 | 4.5 | 45 | 0 |

Fixed primary increased waves in 13 pairs, tied 9 and decreased 1. Held
primary increased 31, tied 28 and decreased 3 (19 first boards already
qualified). Median actions stayed 82 in all four groups. For held root
3433147625 the first admission needed one wave and two arrangement lines.
Admission five needed three waves and four lines with 4, 2, 3 and 2 options.
Both took 82 actions. This illustrates the selection effect, not a prediction
of player performance.

On the 62 held primary boards, removing **only** the distinct assignment
check stalled 36 proofs, removing **only** tree reachability stalled 38.
Those sets overlap on 17. Another five stalled only when both were removed.
This gives a mix of dependencies. It cannot establish how players reason,
whether they notice variety, or whether the app sufficiently explains why
each discarded pattern fails. The alternative lists show survivors only.
These are blank-board traces in one order, not claims about arbitrary notes,
every solving path, phone layout or consecutive days.

## Separate offline deduction

For each root, sample the **first** exact-unique offline stall in its window.
All 88 also stalled in current Hint. Only then try a grass exclusion in the
adjacent line. A tent would block up to three neighbouring positions.
For each remaining open run of length L, at most ceil(L/2) tents fit, since
each consecutive pair holds at most one. If the total capacity falls short
of the remaining clue, mark grass and return to normal Hint. The prototype
supplies a target, source-line support, blocked positions and the arithmetic.
The Python verifier enumerates independent subsets and checks every spacing
pattern intersects the blocked set. No guessing or answer-based fallback.

For example, on fixed root 1, draw 1510419565, row 3 needs three more.
A tent at row 2 column 2 blocks columns 1 and 3 in row 3. The two remaining
isolated sites fit just two tents. Mark row 2 column 2 grass.

| Sample | Current Hint finishes | With prototype | Still stalled | Prototype steps including prefixes |
|---|---:|---:|---:|---:|
| Fixed | 0/24 | 20/24 | 4 | 96 |
| Held out | 0/64 | 51/64 | 13 | 243 |

Twelve held stalls made progress and one had no such move. Reject all
unfinished traces. The 51 completions used both ordinary and prototype
deductions and would still fail the original offline requirement. This
sample is conditional on rejection, not representative of the archive or
all rejects. Test the explanation with players before considering integration.
The existing app path already suffices for the primary selection.

## Verification

The three regenerated CSVs matched byte for byte on repeat runs. Targeted checks passed
with 109 app tests across 11 files, 33 engine tests and five study tests.
The controls include deliberately wrong displayed numbers, missing support,
ambiguous and impossible boards, search exhaustion, multiple pairings of
one placement and a stalled public trace. No full app build, full project
suite, browser suite or human playtest was run for this offline study.

## Shipped qualified previews

Three held-out deep-qualified boards (held indexes 10, 45 and 49) are playable
as opt-in, unranked previews on the existing Tents preview route. Their
provenance, links, metrics and limits are recorded in
[tents-preview-qualification.md](../../tents-preview-qualification.md).
[test_previews.py](test_previews.py) independently replays and verifies all
three against this study's frozen held-out evidence and the shipped app data.

## Reproduce

From the repository root with Node 26, Python 3.13 and the locked dependencies,
run the following. The study script streams its CSV to standard output.

```sh
(cd app && npm ci --no-fund --no-audit)
(cd engine && uv sync --frozen)
(cd app && npm test -- src/domain/tents src/components/Tents src/lib/tentsProgress.test.ts src/pages/TentsPreviewPage.test.tsx)
(cd engine && uv run --frozen pytest -q tests/test_tents_contract.py tests/test_tents_preview.py)
cd docs/measurements/tents-qualification
../../../engine/.venv/bin/python -m pytest -q test_study.py test_previews.py
~/.local/bin/agent-heavy-queue sh -ec '
  py=../../../engine/.venv/bin/python
  tmp=$(mktemp -d)
  export PYTHONHASHSEED=107
  for group in archive fixed held; do
    "$py" study.py "$group" > "$tmp/$group.csv"
    cmp "$tmp/$group.csv" "$group.csv"
  done
  "$py" summarize.py
  "$py" audit.py
'
```

[Archive](archive.csv) records published IDs, seeds and metrics. The
[fixed](fixed.csv) and [held](held.csv) rows additionally record raw
attempt, candidate seed (`draw`) and admission rank where applicable.
[Study](study.py) emits one total row per generated root. A probe is never
an admission. `spacing`, `matching` and `reach` flag a stall after removing
both pattern checks, assignment alone or reachability alone respectively.
`sequence` records line and survivor count in hint order (`C6/4` means
column 6 with four alternatives). `overlap` counts multi-option hints and
`omitted` counts lists over four. Probe examples use zero-based row-major
cell IDs. [Summary](summarize.py) recomputes selections and checks layout
separation. [Controls](test_study.py) include ambiguity, exhaustion, pairing,
a real stall, tampered capacity and leakage between groups.
