# Trio challenge qualification

Open `#/preview/trio` and choose **Unranked challenges** below the board.
The three fixed 9×9 boards also have direct links of the form
`#/preview/trio?board=trio-challenge-v1-1` (last digit 1–3). They use
the same TrioStage, controls, rules and local Check as the five original
previews. Numeric links still select only the originals. Unfinished progress
and hint totals use separate preview keys by full ID and board fingerprint.
Solving clears the attempt. There is no daily result, streak, backup entry
or leaderboard submission.

## What changes in a solve

The normal Trio engine stops when counts, runs and links can no longer
remove a candidate. Only on the three challenges, Hint can then combine
an unresolved **=** with the quota of three in the pair's shared line.

- Two suns elsewhere leave one place. The pair would add two suns or
  none, so neither cell can hold a sun.
- If only two cells outside the pair can still hold a sun, the pair
  must take two. Otherwise there would be at most two suns in the line.

Hint names the line, both linked cells and the two outside positions.
The first case uses the fixed symbols as evidence. The second includes
the deductions excluding the other five cells. One end changes, then
ordinary equality can carry the result to the other. Notes can affect
which deduction is worth showing, never its premises. Conflicts use the
same rule with entry tracking. Check's exact solve stays separate.

The [local proof test](../app/src/domain/trioChallenges.test.ts) starts
each displayed hint from the visible symbols alone. For every step it
enumerates assignments allowed by the cited rule and highlighted evidence,
replaying only earlier reasons in that hint. Every removed symbol has
zero support and at least one assignment remains. The test blocks the
Check module. The [Python test](../engine/tests/test_trio_challenges.py)
pins the public clues, confirms the old solver stalls and counts solutions
by independent line-pattern search. A limit or a second answer fails.

## Evidence at c8c5e6a6

The archive snapshot includes all 100 committed boards from 2026-09-26
through 2027-01-03, including three published ahead. The recent subset
ends on 2026-12-31. All baseline boards and all 64 final holdout boards
had exactly one completion and finished through repeated app Hint and
Apply from empty progress. The original direct rules alone finished
100/100 dailies and 5/5 legacy previews but stalled on 64/64 holdouts.

| Cohort | Boards | Depth | Mixed hints | Mixed share | Applies | Unresolved with direct rules |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Daily archive | 100 | 22 (13–29) | 19 (11–28) | 17.8% | 106.5 | 0 |
| Dec 18–31 | 14 | 23.5 (16–29) | 18.5 (14–27) | 18.1% | 107 | 0 |
| Original previews | 5 | 22 (16–23) | 19 (13–23) | 19.6% | 97 | 0 |
| Final holdout | 64 | 31 (20–44) | 38 (26–50) | 29.3% | 127 | 60 |
| Qualified subset | 12 | 34 (30–44) | 39 (32–42) | 29.7% | 129 | 61 |

Values are per-board medians, with ranges in parentheses. Depth counts
steps on the longest dependency chain in the initial app deduction trace.
It depends on rule order and may include redundant dependencies. Mixed
hints cite at least two rule families in a single displayed explanation.
Row and column quotas count together. The other families are no-three,
same, different and pair quota. Applies include note changes. Mixed
share divides mixed hints by Applies on each board. The 2026-12-31
daily alone had depth 20 and 18 mixed hints in 98 Applies.

| Challenge | Seed | Givens / links | Depth | Mixed / Applies | Pair hints / distinct targets | Direct unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 54003 | 12 / 18 | 44 | 40 / 133 | 11 / 9 | 60 |
| 2 | 54019 | 13 / 17 | 38 | 39 / 133 | 12 / 9 | 65 |
| 3 | 54048 | 14 / 17 | 37 | 36 / 115 | 9 / 8 | 61 |

These are solver-path measurements. Fewer givens and more links can
increase bookkeeping. Players may spot shortcuts, and no human timing,
enjoyment or difficulty study has been run. The candidates are curated
examples from one deterministic recipe. No daily policy changes follow.

## Selection and reproduction

The [offline study](../app/scripts/trio-challenges.mjs) starts with
the frozen v1 generator. During construction only, direct deductions
identify adjacent equal symbols. In cell order, right before down, take
every other unused equality starting with the first. Try removing givens
in cell order, then links in endpoint order, retaining each removal only
when challenge deductions finish. No seed, answer or trace ships with
the [boards](../app/src/data/trio-challenges.json). Replays compare
the selected clues to that file and never rewrite it.

- Development seeds 52000–52023 compared removing givens alone (9/24
  used a pair hint, at most one distinct target) with adding every
  equality (median 25 links) and alternating equalities (16.5 links).
- The first evaluation, 53000–53063, finished 64/64 but qualified **zero**
  under an inconsistent threshold. The initial benchmark distinguished
  row and column counts. After combining them, requiring more than 45
  mixed hints and at least 38% mixed share no longer reflected the
  archive. This batch became calibration data and supplied no boards.
- Before evaluating 54000–54063, the gate was fixed at depth above 29,
  more than 28 mixed hints and at least 26% mixed share (archive maxima
  29, 28 and 25.23%). Require all five families as final actions, at
  least four distinct pair targets, at least 40 cells left unresolved
  by direct rules, at most 18 links and at most seven displayed reasons
  per hint. Rank passes by depth, then mixed share, then ascending seed.
  **12/64** passed. The first three were frozen.

From the repository root with engine and app dependencies installed,
run the following inside the Mac heavy-job queue when applicable.

```sh
(cd engine && uv run python - <<'PY'
import json
from dataclasses import asdict
from queens_engine.trio_gen import generate
for seed in [*range(52000, 52024), *range(53000, 53064), *range(54000, 54064)]:
    print(json.dumps(dict(seed=seed, **asdict(generate(seed)))))
PY
) | (cd app && node scripts/trio-challenges.mjs)
(cd engine && uv run pytest -q tests/test_trio_challenges.py)
(cd app && npm test -- trio && npm run build && node scripts/verify-trio-challenges.mjs)
```

The [WebKit walk](../app/scripts/verify-trio-challenges.mjs) uses a
local production preview on port 4198. It drives rendered Hint and Apply
buttons for all three boards at 1280×900, 390×844 and 320×568. It uses
pointer or touch for opening, applying pair hints and finishing, with
DOM clicks for intervening moves. It checks support and target markers,
Undo/Redo, reload, legacy saves, solve cleanup, overflow and daily stats.
It blocks external requests, non-GET traffic, fetch/XHR and solution or
submission paths. Phone runs use emulation. Service workers are disabled
for network observation. Pass a directory argument for screenshots.

All nine production walks completed (1,143 Applies) with no blocked
requests or page errors. The first pair hint in each walk also exposed
the start of the explanation and brought its target clear of the
panel via Show target. On short screens, scroll within the panel for
the rest of a long explanation. See [desktop](screenshots/trio/challenge-1280.png),
[phone](screenshots/trio/challenge-390.png) and
[320px](screenshots/trio/challenge-320.png).
