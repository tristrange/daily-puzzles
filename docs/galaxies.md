# Galaxies

## Rules and geometry

Partition all cells into orthogonally connected regions. Each region contains
exactly one centre and is invariant under a half-turn about that centre.
Centres may lie in a cell, on a shared edge, or at an interior vertex. All cells
incident to a centre belong to its region. Boundaries may not cross centres;
dangling boundary segments inside a connected region are invalid.

Use doubled integer coordinates: a cell at column c, row r has centre
(2c+1, 2r+1). Reflect a point p about centre k with 2k-p. Internal edges have
canonical IDs from their adjacent row-major cell indices. Outer borders are fixed.

## Playing the preview

From `app/`, run `npm run dev` and append `/#/preview/galaxies` to the server
origin. To play from another device on a trusted LAN use
`npm run dev -- --host` and the printed Network address. This is a development
route. Switching boards or leaving the page discards the attempt. The clock
is inactive. There are no daily assets, results, saves or shading notes.

Start with **Orbit** for edge centres and **Four corners** for vertices.
Try **7×7 · 02** for larger shapes, **7×7 · 08** for a longer chain of
deductions, then **9×9 · 06** and **9×9 · 08**. The last two contrast a
baseline completion with a stall. Record where a deduction felt unclear,
which targets felt cramped and any unintended marks. The numbers
identify boards and carry no difficulty rating.

- Draw with a tap, drag or a focused edge's Space or Enter key. The first
  edge sets draw or erase for the stroke. Undo reverses the whole stroke,
  including mirrors. Cancellation discards the draft.
- Hover, focus or tap a circle to see the half-turn rule. Tap to select a
  circle for mirrored drawing and erasure. Tap the filled circle again to
  stop. Edges through centres are unavailable. Mirrors outside the editable
  set are skipped.
- Selecting a circle also tints and outlines the largest cell-aligned
  rectangle whose cells all have in-board half-turn counterparts around that
  circle. This is a purely geometric visual aid derived only from the board
  size and the selected circle's position — it ignores walls, the solution
  and other circles. It is **not** a correctness signal: the tinted area
  does not establish which cells belong to the galaxy. The guide appears
  instantly on touch, follows selection changes, and disappears on deselect
  or solve. See the production-build iPhone-profile screenshots in
  [light](screenshots/galaxies/symmetry-guide-light.png) and
  [dark](screenshots/galaxies/symmetry-guide-dark.png) themes.
- The **board mode picker** below the toolbar switches between four explicit
  modes. **Walls** (the default) draws and erases walls as above. **Ownership**
  marks a cell as part of the selected circle's galaxy with a numbered,
  coloured dot; the cell's in-board half-turn partner is marked too, as one
  undoable move. Every circle shows a matching number badge in Ownership mode
  and whenever it owns notes, so dots map unambiguously to circles even when
  palette colours repeat. Unmarking a cell removes its partner only when the
  partner still belongs to the same circle. **Cross out** marks an edge as a
  known non-wall with a neutral diagonal × — a cross never removes a wall,
  crosses are not mirrored, and drawing a wall clears a contradictory cross
  in the same undo. **Erase notes** removes a note without touching walls.
  Notes are pure annotations: they never affect the solver, rules, shading,
  hints or completion, and never consult the solution. They persist with the
  attempt and clear on Reset.
- Keep the whole grid visible and editable. Diamond-shaped targets divide
  the available space between edges. A drag ignores ambiguous endpoints
  near grid vertices. Grid targets can be smaller than 44 CSS pixels on
  phones. Toolbar actions retain the normal minimum.
- A locally complete galaxy shades with a subdued green fill behind the
  walls: one wholly contained circle, half-turn symmetry and no wall ending
  inside it, derived only from the drawn walls and the public circle
  positions — never the solution, so it is **not** a correctness signal and
  a locally valid region that differs from the answer still shades.
  Enclosure is inherent to the connected component. The shading follows
  live drag drafts and clears the moment an edit opens or breaks the
  region. See [light](screenshots/galaxies/daily-7x7-complete-region-light.png)
  and [dark](screenshots/galaxies/daily-7x7-complete-region-dark.png).
- A wall inside a certified galaxy turns its circle red. Incomplete outlines
  alone never trigger a warning. Hint clears mirroring and highlights one
  incorrect wall to erase or one missing wall to add. It reveals a move from
  the unique answer without editing the board. The complete partition is
  checked automatically on commit. Undo remains available after completion.
- Verify short strokes, erasure and Undo on physical iPhone and iPad
  during playtesting. The [phone](screenshots/galaxies/phone.png) and
  [tablet](screenshots/galaxies/tablet.png) screenshots are emulations.

## Proof and deduction model

The [Python solver](../engine/src/queens_engine/galaxies.py) assigns each
row-major cell a centre index. It first fixes the cells incident to each
centre. A known owner forces the opposite cell (`mirror`). A candidate is
removed when its opposite is outside the board or cannot have that owner
(`rotation`), or when no orthogonal path through remaining candidate cells
can reach the centre (`connectivity`). These are necessary conditions. Repeat
until stable, exhausting rotation deductions before testing paths.

At a stall the solver branches on a cell with the fewest remaining owners,
breaking ties in row-major order. Branches have disjoint ownership assignments.
Each complete assignment implies exactly the walls separating unequal labels.
An independent checker floods from each centre across open edges, compares
half-turned point sets, checks every incident cell and full coverage, then
reconstructs the exact wall set to reject dangling or unknown edges. A mismatch
aborts certification. The small-board oracle enumerates owner assignments
directly for every 2×2 clue set of one to four centres and selected 3×3 cases.

A complete search with zero or one witnesses returns `none` or `unique`.
Two witnesses suffice for `multiple`. Running out of nodes, even after one
witness, returns `inconclusive`. Malformed geometry raises a validation error
at the solver entry point. Shared [cases](../conformance/galaxies/cases.json)
exercise both languages.

The [certificates](../conformance/galaxies/certificates.json) record the proof and
deductions. The development-only [catalog](../app/src/domain/galaxyPractice.json)
includes the certified ownership array for hints and feedback.
Each step lists newly fixed zero-based cells by rule before branching. Look up
the owner in the solution at the same index. Rounds count batches with new
assignments, including the initial footprint. Candidate eliminations without a
new assignment are omitted. The unresolved list marks the baseline stall.
Neither a stall nor a search node count establishes a need to guess.

## Practice recipe 1

Independent random clues often compete for the same cells. Rectangular
tilings or a fixed library of shapes would limit interlocking layouts.
Instead [the generator](../engine/src/queens_engine/galaxies_gen.py) constructs
a witness, discards its ownership information and solves the clues from scratch.
It shuffles possible centre locations with the engine's SplitMix64, grows
connected shapes by adding free reflected pairs from a sorted frontier, and
fills gaps with dominoes and single cells. This can leave trivial small
galaxies. Require a strict majority of nonrectangular regions and all three
centre types. Tests also reject repeated collection layouts under rotations
and reflections.

Replay uses size and an unsigned 32-bit seed. Each attempt uses the next draws
from the same stream. Accept the first qualifying unique board within 2,500
attempts and 2,000 search nodes per candidate. An inconclusive candidate is
discarded. Failure to find a board raises an error. No elapsed-time cutoff
selects a board. Preserve this recipe when versioning selection changes.
The two original introductions have null seeds and separate hand-authored clues.

From `engine/` run

```sh
uv run python -m tools.galaxies             # replay and compare both files
uv run python -m tools.galaxies --sweep 50  # seeds 0 through 49 per size
uv run pytest -q tests/test_galaxies.py
```

Use `--write` only for an intentional catalog update. The fixed sweep yielded
42 certified boards per size and eight failed seeds per size. The baseline
completed all 42 accepted 7×7 boards and 38 of the 42 accepted 9×9 boards.
The curated collection contains eight of each size. Fourteen complete by
deduction. On 9×9 boards 07 and 08 the baseline assigns 75 and 71 of 81 cells.
These are playtesting samples. Human difficulty and future sizes remain open.

From `app/` run

```sh
npm test -- galaxies GalaxiesPreviewPage
npx playwright test -c playwright.galaxies.config.ts
```

The separate development-server suite covers Chromium phone and WebKit
tablet emulation. Both exercise taps, pointer strokes, cancellation, mirrored
history, keyboard completion and error feedback. Chromium also injects a
touch stroke. Set `GALAXY_SCREENSHOTS=1` to refresh the screenshots.

## Daily integration

The daily Galaxies slot is live from 2026-09-26 (the universal archive start).
Boards alternate 7×7 and 9×9 by day parity (2026-09-26 is 7×7, 2026-09-27 is
9×9, and so on). The id suffix is `-galaxies`, the schema carries `board.size`
and `board.centres`, and the publisher writes a separate bound solution asset
under `solutions/galaxies/<id>.json` for hints and check. The app stage
(`GalaxyStage`), progress persistence (`galaxyProgress.ts`), solution
loading (`galaxySolution.ts`), stats, sharing and leaderboard submission are
implemented and tested.

Each restored or committed wall set carries a board revision. Real wall, note
and Reset edits write a new revision; clock-only and hint-only flushes preserve
the stored walls, notes, revision and `savedAt`, merge elapsed time and hints,
and advance the attempt clock only for the same revision. A stale tab therefore
cannot replace newer walls or notes, or resurrect progress removed by a solve.
Walls and notes commit as one coherent snapshot: the scoped progress key stores
an optional `notes` field alongside `walls` — cell ownership pairs and edge
cross IDs, each validated against the board; malformed note entries are ignored
individually without losing valid walls, wall-only legacy saves load with empty
notes, and a cross contradicting a drawn wall is dropped on both load and write
(the wall always wins). Reset clears notes and walls together. Galaxies
leaderboard submissions use the ordinary `submit_result` RPC with no score
fields; the backend catalog migration `20261227120000_daily_galaxies.sql`
registers the family with null size label and null score bounds.

Verification evidence (all local, disposable outputs only):

- From `engine/`, `uv run python -m tools.publish --out ../app/public/puzzles`
  backfilled 96 Galaxies puzzles (2026-09-26 through 2026-12-30) with paired
  solution assets. `uv run python -m tools.publish --check` confirms the archive
  is complete through the lead horizon. `uv run python -m tools.verify` passed
  all 1637 committed puzzles. Rerunning the publisher is idempotent (zero new
  files).
- From `app/`, `bash scripts/build-galaxies-e2e.sh` and then
  `npx playwright test -c playwright.galaxies-daily.config.ts` build a
  production output served under `/daily-puzzles/`. Coverage includes prefixed
  assets, drawing and reload, mirrored Undo/Redo, hints and Check, missing/
  corrupt assets without hint counts, solving without an asset, local stats,
  genuinely offline cached board and solution, timer/cancelled-gesture
  persistence, and two-tab stale-blur and solved-removal regressions. External
  HTTP and WebSocket traffic is blocked; the offline case also sets the browser
  context offline. This is not a physical iPhone or WebKit claim.
