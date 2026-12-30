# Qualified Tents previews

Three opt-in, unranked 10×10 Tents boards now sit after the nine original
Tents previews on the existing `#/preview/tents` route. They come from the
held-out **deep** selection of the offline [Tents qualification study](measurements/tents-qualification/README.md):
each finished a blank-board public Hint/Apply replay in five waves, showed
the full surviving alternative list at every arrangement hint, and stalled
when line-pattern spacing and counts ran without the two pattern checks.
They are playtest material selected by solver deductions, not a human
difficulty rating or a daily publication guarantee.

## Direct links

- `#/preview/tents?board=tents-preview-10` (alias `?board=10`)
- `#/preview/tents?board=tents-preview-11` (alias `?board=11`)
- `#/preview/tents?board=tents-preview-12` (alias `?board=12`)

The nine earlier boards keep their IDs, positions and numeric values `1`–`9`
in the picker. The new boards append as `tents-preview-10`,
`tents-preview-11` and `tents-preview-12`, appear under **Qualified ·
Unranked** with their immutable IDs as option values, and show
`Unranked qualified preview N of 3 · Board X of 12 · 10×10`. Both an
immutable ID and its numeric position resolve to the same board; invalid or
out-of-range values still fall back to board 1.

## Provenance and evidence

Each appended entry in [tents-previews.json](../app/src/data/tents-previews.json)
carries an explicit `source` record pointing to
[held.csv](measurements/tents-qualification/held.csv) and
`tents-study-v1`. The board parser ignores that metadata and reads only the
geometry; the preview page uses its presence to label the qualified group.
The solutions remain only in the study measurements report
([tents-preview.json](measurements/tents-preview.json)), not in shipped app
assets.

| Preview | Held index | Seed | Attempt | Draw | Admission | Rows | Columns |
|---|---:|---:|---:|---:|---:|---|---|
| `tents-preview-10` | 10 | 217511158 | 57 | 2620493437 | 1 | `4,1,2,1,2,2,1,1,3,1` | `3,1,2,2,3,1,1,2,1,2` |
| `tents-preview-11` | 45 | 4087100164 | 136 | 1971268830 | 3 | `1,3,1,3,1,2,1,1,2,3` | `2,1,2,1,2,1,3,2,2,2` |
| `tents-preview-12` | 49 | 2298870483 | 259 | 3705054632 | 4 | `2,1,2,1,2,2,2,2,2,2` | `3,1,2,1,1,2,2,2,2,2` |

All three have 18 trees, five deduction waves and 82 public Hint/Apply
actions from empty. Selected waves, arrangement coverage and action mixes:

| Preview | Actions | Arrangement hints | Distinct lines | Multi-option | Omitted lists | Spacing stall | Matching stall | Reach stall | Arrangement sequence |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `tents-preview-10` | 82 | 8 | 5 | 7 | 0 | yes | no | yes | `C1/2 C1/2 R9/3 R8/2 R8/2 R8/2 C7/2 R3/1` |
| `tents-preview-11` | 82 | 8 | 5 | 7 | 0 | yes | yes | yes | `R2/4 R2/4 R9/2 R2/2 R4/4 R5/2 R5/2 R6/1` |
| `tents-preview-12` | 82 | 9 | 7 | 8 | 0 | yes | yes | no | `R9/4 C1/2 C1/2 R5/4 C3/2 R9/2 R10/2 R8/2 C10/1` |

Sequences name the line and the number of surviving arrangements (`C1/2`
is column 1 with two arrangements). Action mixes by public rule family:

| Preview | No adjacent tree | Touching tents | Line quota | Singleton tree | Arrangement |
|---|---:|---:|---:|---:|---:|
| `tents-preview-10` | 33 | 18 | 22 | 1 | 8 |
| `tents-preview-11` | 28 | 18 | 27 | 1 | 8 |
| `tents-preview-12` | 35 | 20 | 18 | 0 | 9 |

[tests/test_previews.py](measurements/tents-qualification/test_previews.py)
independently checks all three against the frozen held-out row: root and
seed derivation, draw occurrence in the seed stream, regeneration from
`draw` with `candidate(..., size=10)`, distinct geometry, exact uniqueness
via the engine and CP-SAT, the actual shipped public `replay.mjs` walk from
empty with no adjacent-line step and no stalls, independent proof/audit
verification, and agreement of every metric and sequence above. The engine
[preview test](../engine/tests/test_tents_preview.py) preserves the original
nine recipes and checks the appended source/geometry; app unit and browser
tests cover the route labels, public-only Check/Hint/Apply, separate saves,
keyboard and touch input, and layout without overflow at 320/390/desktop.

## Behaviour and limits

The route mounts the real `TentsStage` without a daily puzzle. Progress is
saved per immutable board ID under
`daily-puzzles.tents-preview.v1.<board.id>`; it never writes daily Tents
progress, solve history, streaks or leaderboard submissions, and Check,
Hint and Apply use the same public-rule engine as other previews. No daily
generator, archive, schema, publisher, score or ranking behaviour changed.

These measurements are a blank-board trace under one deterministic hint
order and the app's public rule set. They do not establish minimum proof
length, arbitrary solving-path coverage, explanation legibility, human
difficulty, enjoyment, or consecutive-day performance.

## Reproduce

From the repository root:

```sh
(cd engine && uv run --frozen pytest -q tests/test_tents_contract.py tests/test_tents_preview.py)
(cd docs/measurements/tents-qualification && ../../../engine/.venv/bin/python -m pytest -q test_previews.py)
(cd app && npm test -- src/pages/TentsPreviewPage.test.tsx src/pages/TentsQualifiedPreviews.test.tsx src/domain/tents.test.ts src/components/TentsStage.test.tsx src/lib/tentsProgress.test.ts)
(cd app && npm run typecheck && npm run lint)
~/.local/bin/agent-heavy-queue sh -ec 'cd app && npx playwright test e2e/tents-qualified-previews.spec.ts'
```
