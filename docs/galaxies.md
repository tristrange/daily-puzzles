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

## First-entry walkthrough

On the first visit to a published Galaxies puzzle, the introduction shows
a 4×4 practice board using the same wall, circle, grid and completed-region
styles as the real board. Six steps build from an empty board to a solved
partition, teaching circle footprints, separating different circles, half-turn
partners and ruling out impossible partners. The player can rehearse drawing
one wall; Back and Next move between steps. Walls are required; Ownership,
Cross out and Erase notes are optional working aids. Start playing or
Skip walkthrough enters the daily puzzle; the existing first-entry focus,
pause and dismissal behavior stays in place. Returning players can replay
the walkthrough from How to play → Galaxies → Try the interactive walkthrough
without resetting onboarding or modifying daily marks, timers or scores.

The [fixture and steps](../app/src/domain/galaxyWalkthrough.ts) are certified
by the public-clue engine: each displayed wall is proved without consulting
a published answer, and the final partition satisfies the rules.

## Learn course

The Learn page offers a Galaxies course separate from the first-entry
walkthrough: four named techniques (circle footprint, half-turn partners,
forced ownership, blocked partners & connectivity), each with one guided and
two practice exercises on dedicated synthetic boards. Every displayed
explanation, cue and highlight is derived from the public-clue deduction
engine — the same engine that powers live hints — never from a hidden
solution. Each exercise accepts every undrawn edge whose public proof uses the
taught technique's rules; drawing one shows that edge's own proof. Publicly
forced edges proved by a different technique are acknowledged as valid with
guidance, not called wrong. Completion is stored separately from daily games
and travels with Stats backup export/import. See
[app.md](app.md#galaxies-learn-course) for the full design.

## Experimental 9×9 playtest

Open `#/preview/galaxies/experimental?board=galaxies-preview-v1-01`
directly. The selector updates the link. Omitting `board` opens the first
board. Each ID permanently identifies its ordered public clues. Assign a
new ID for any replacement. These unranked boards have no human difficulty
rating. The selection samples different proofs from the
[held-out experiment](galaxies-quality.md).

| Board ID | Seed | Accepted attempt | Public draws | Draw proofs using bridge / competition |
| --- | ---: | ---: | ---: | ---: |
| `galaxies-preview-v1-01` | 3046119329 | 51 | 64 | 40 / 0 |
| `galaxies-preview-v1-02` | 2885178201 | 30 | 72 | 0 / 57 |
| `galaxies-preview-v1-03` | 1653200713 | 102 | 74 | 52 / 46 |

The [catalog](../app/src/data/galaxies-previews.json) contains only IDs,
sizes and centres. The [regression](../engine/tests/test_galaxies_previews.py)
pins the clues, repeats exact certification and independent proof replay,
and compares repeated walks from blank walls. A stall disqualifies a board.
The [page](../app/src/pages/GalaxiesPlaytestPage.tsx) mounts the daily
`GalaxyStage` without a published puzzle. Hint works as in daily play.
Check derives and validates the complete partition locally on request.
Neither needs a solution asset.

Unfinished walls, notes, time and hint counts resume from `preview.<board ID>`
in local storage, outside daily progress and backups. History lasts one visit.
Solving clears that preview attempt and leaves stats, streaks and ranks alone.
Run the browser regression from `app/` with
`~/.local/bin/agent-heavy-queue sh -ec 'bash scripts/build-galaxies-e2e.sh && npx playwright test -c playwright.galaxies-daily.config.ts -g "unranked Galaxies playtest"'`.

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
  alone never trigger a warning; this certified feedback is separate from Hint.
  Hint clears mirroring and teaches a public-clue draw or erase with a target,
  supporting cells, numbered circles and expandable grouped proof steps. It
  never reads the certified ownership array or edits the board until Apply.
  Only a proven action costs one visit-local practice hint. Stalls and collective
  conflicts are free, offer no Apply button, and never choose an arbitrary wall.
  The complete partition is checked automatically on commit. Undo remains
  available after completion and does not refund the hint count.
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
includes the certified ownership array for independent verification and the
separate certified red-circle feedback, never for teaching hints.
Each step lists newly fixed zero-based cells by rule before branching. Look up
the owner in the solution at the same index. Rounds count batches with new
assignments, including the initial footprint. Candidate eliminations without a
new assignment are omitted. The unresolved list marks the baseline stall.
Neither a stall nor a search node count establishes a need to guess.

## Public-clue teaching proofs

Daily and practice Hint use the [deduction engine](../app/src/domain/galaxyLogic.ts),
which takes only size and doubled centre coordinates. One implementation emits
the actual app steps for both runtimes. The offline [transport](../app/scripts/galaxy-traces.mjs)
runs TypeScript directly under Node and passes JSON to an independent
[Python proof checker](../engine/src/queens_engine/galaxies_logic.py).
This keeps a prospective gate aligned with the moves a player can request.
The checker reconstructs domains, cuts and dependencies, checks every
settled edge and independently flood-validates completed partitions.
The [audit](../engine/tools/galaxy_logic.py) runs the existing bounded
exact solver separately for comparison. No solution is an input to a hint.
Check and its paid mistake reveal remain a separate answer-based path.

`deduceGalaxies(board)` starts with all owners possible. A step assigns one
cell, removes one candidate, or settles one edge. `because` points backwards
into `steps`. Cell indices are row-major, owners index the input circles,
and both start at zero. Explanations use one-based row, column and circle
numbers. The [shared traces](../conformance/galaxies/logic.json) include
a completion and a genuine stall.

- **Footprint and mirror.** All cells touching a circle belong to it. An
  owned cell forces its half-turn partner.
- **Outside, blocked and disconnected.** Exclude a circle when its partner
  is off-board or unavailable, or the cell has no path to the circle through
  remaining candidates. A path proof records the full frontier of the
  stranded component. One remaining owner is forced (`only`).
- **Bridge.** Every path from a proven cell to its circle crosses a particular
  cell or its opposite. Symmetry requires both. On Nov 1, R1C7 belongs to
  #5 and R2C7 cannot belong to it. The only exit is R1C6, so #5 also needs
  its partner R7C4.
- **Competition.** Record which squares an option needs by symmetry or
  a bridge cut. If both owners of a two-option cell need the same square,
  exclude any third owner there. For two such cells, two options needing the
  same square for different circles cannot both hold. At least one of the
  two remaining options must hold. If they both need a particular square,
  only their circles can take it. On Oct 7, R1C1 has #1 or #6 and R2C5 has
  #2 or #5. Options #6 and #5 compete for R6C5. Both remaining options need
  R2C3 as a mirror, excluding #6 there. This uses fixed graph cuts and
  pair comparisons, with no tentative assignments or recursive solving.
- **Edges.** Different proven owners or disjoint domains force a wall.
  Equal proven owners forbid a wall. Overlapping domains alone settle nothing.

The [selector](../app/src/domain/galaxyLogicHints.ts)
`findGalaxyLogicHint(board, walls)` prioritizes a proven erase, then a draw,
preferring the fewest transitive premises with board-order ties. On a
stall it also checks whether walls together block every possible route
to a cell's remaining circles before suggesting a draw. This limited
conflict check cannot detect all inconsistent combinations. It treats an
undrawn edge as a possible route only. Notes never enter the API.
`none` distinguishes a finished trace with matching walls, a stall, a
contradiction in the clues and unknown edges. A stall makes no uniqueness
claim.

The [presentation layer](../app/src/domain/galaxyHintPresentation.ts) turns the
selected dependency chain into a short explanation and navigable proof. It
orders premises before dependents, groups mutually independent equivalent
exclusions by cell and rule, and topologically sorts the resulting groups.
The shared [lesson panel](../app/src/components/GalaxyHintPanel.tsx) highlights
the target edge, supporting cells and numbered proof circles. Single-step
groups have one Highlight button; grouped exclusions retain distinct group and
individual controls. Unrelated trace steps are never shown. An action with no
supporting proof is treated as no move. The board status stays short while the
panel's summary remains its accessible description, rather than repeating the
whole lesson below the board. **Show hint target** prefers the proven
target/conflict edge even when note-mode cell buttons precede it in the DOM.
Only a highlighted cell button is a fallback; an arbitrary note cell is never
selected.

Highlight is an explicit inspection action: when the evidence fits, the page
scrolls it between the sticky header and bottom sheet without moving focus or
scrolling the lesson. Opening, reading and expanding a proof do not scroll the
page. When the evidence cannot fit, **View board** temporarily hides the site
navigation and collapses the lesson to a compact **Review proof** bar. The
proof stays mounted with its details, selection and panel scroll intact;
returning restores the lesson and sticky navigation. The
[geometry tests](../app/src/components/galaxyHintFocus.test.ts) cover fitting,
scroll clamping and sticky-header clearance. When a board-view toggle is
present, the panel disables scroll anchoring so WebKit cannot move the
explicitly restored proof position while the heading collapses. The dedicated
[WebKit runner](../app/playwright.galaxies-webkit.config.ts) checks pointer and
touch evidence, selection and scroll without assuming native button focus;
it separately verifies keyboard `focus` + Enter through highlighting and
board-view entry/return.

Daily and practice Hint both use this path without reading solution data.
The shared hover/keyboard-focus symmetry preview leaves an open lesson and its
hint count untouched. Circle activation and board edits invalidate stale
lessons separately; an outside click releases only the visual guide pin.
Only a proven draw or erase costs one hint and offers Apply. A `conflict`
highlights the whole blocked cut without selecting an arbitrary culprit; a
stall or other `none` result explains the limit honestly. Both are free and
have no Apply button. Edits, Undo, Redo and Reset invalidate stale lessons and
highlights without refunding shown hints. Daily progress and hint accounting
persist as before. Practice attempts and their hint counts remain visit-local
and are discarded when changing boards, with no daily result or save added.
See the [Dec 26 phone lesson](screenshots/galaxies/teaching-dec26-390-chromium.png),
[desktop proof](screenshots/galaxies/teaching-dec26-1280-chromium.png),
[Oct 7 competition proof](screenshots/galaxies/teaching-competition-chromium.png),
[practice lesson](screenshots/galaxies/teaching-practice-phone.png),
[320px board view](screenshots/galaxies/teaching-board-view-320-iphone.png), and
[390px board view](screenshots/galaxies/teaching-board-view-390-iphone.png).
Longer chains remain a human-playtesting question, not a claim that every
proof is equally easy to learn. Presentation grouping is separate from proof
size: the Oct 7 correction's 194 deductions render as 81 ordered groups, and
a sampled late Dec 26 proof's 296 deductions render as 96 groups. Only
mutually independent exclusions merge, and only while the quotient graph stays
acyclic; an unsafe candidate remains a chronological singleton group. If a
complete quotient sort is impossible, presentation keeps the validated
chronological trace rather than inventing an order. [Presentation
tests](../app/src/domain/galaxyHintPresentation.test.ts) cover the October 3
near-complete fixture and a synthetic cross-group cycle, check every dependency
precedes its dependent, and refuse unsupported conclusions.

### Read-only evidence, 2026-12-28

Reproduce with Node 22.12+ and the engine environment. The sweep is optional.

```sh
(cd engine && uv run python -m tools.galaxy_logic --sweep 50)
(cd app && node --experimental-strip-types scripts/walk-galaxy-hints.mjs)
(cd engine && uv run pytest -q tests/test_galaxies_logic.py tests/test_galaxies.py)
(cd app && npm test -- --maxWorkers=1 src/domain/galaxyLogic.test.ts src/domain/galaxies.test.ts)
(cd app && npm test -- --maxWorkers=1 src/domain/galaxyHintPresentation.test.ts src/components/galaxyHintFocus.test.ts src/components/GalaxyStage.test.tsx src/pages/GalaxiesPreviewPage.test.tsx)
```

| Public boards | Baseline complete | Teaching proofs complete |
| --- | ---: | ---: |
| Published 7×7 | 46/48 | 48/48 |
| Published 9×9 | 42/48 | 48/48 |
| Practice excluding introductions | 14/16 | 16/16 |

The archive spans Sep 26 through Dec 30. Seven baseline stalls needed
11 bridge steps in total. Oct 7 needed two competition deductions. Walking
from empty boards through one hint at a time produced 4,974 draws and
96 legal partitions. The median returned proof contained 44 steps including
the conclusion, the 95th percentile 219 and the maximum 389. These count
individual exclusions. Dec 26 took 67 draws. Its first wall separates
R2C1 (touching #3) and R3C1 (touching #5) because a galaxy can contain
only one circle.

### Prospective generation gate, inactive

Single-worker study of unchanged recipe 1, seeds 0–49 per size. Each seed
contributes at most its first qualifying unique board. The prospective
filter requires a complete replayable proof and rejects any unresolved
trace, even with an exact uniqueness certificate.

| Size | Unique seeds | Baseline passes | New passes | Attempts on success, min/mean/max | Irregular regions, min/mean/max | Generation / TS batch |
| --- | ---: | ---: | ---: | --- | --- | --- |
| 7×7 | 42/50 | 42 | 42 | 8 / 890 / 2351 | 4 / 5.40 / 7 | 28.34s / 1.01s |
| 9×9 | 42/50 | 38 | 42 | 27 / 737 / 2402 | 7 / 8.81 / 11 | 59.84s / 0.69s |

Eight seeds per size exhausted the 2,500-attempt cap before filtering.
The four additional 9×9 passes (19, 36, 37, 47) required five bridges
between them. Connectivity exclusions appeared on 11 of 42 small and
39 of 42 large boards. The practice set overlaps these seeds. Trace digests
matched across repeated sweeps. Times include exhausted seeds for generation,
and Node startup and JSON transfer for TS, excluding independent Python
replay and re-certification. Local timings vary under load.

This sample does not establish a reliable future publication rate. Before
activation, freeze a new recipe and deduction version, retain v1 replay,
and measure a wider dated seed range including retries, rejected stalls,
exhaustion and worst-case cost. Specify deterministic candidate order and
retry limits, fail closed on exhaustion, and pin replay fixtures including
a rejected unique candidate followed by an accepted one. Require independent
uniqueness, valid proof replay and a successful app hint walk. Verify CI and
publisher runtimes and agree on the acceptable failure rate and fallback
before enabling publication. Keep the historical archive unchanged.

### Prospective publisher gate, implemented not activated

The logical-solvability admission gate is implemented as a publisher-level
filter in [`tools/publish.py`](../engine/tools/publish.py), following the
existing Star Battle and Train Tracks hint-gate pattern. The gate
([`tools/galaxy_hints.py`](../engine/tools/galaxy_hints.py)) runs the app's
actual deduction engine (`deduceGalaxies`) over only the public clues — size
and doubled centre coordinates — via the existing
[`galaxy-traces.mjs`](../app/scripts/galaxy-traces.mjs) transport. The
resulting trace is validated by the independent Python checker
([`galaxies_logic.replay`](../engine/src/queens_engine/galaxies_logic.py)),
which reconstructs every domain, cut and dependency and flood-validates any
completed partition. A candidate is admitted only when the proof completes
and the reconstructed partition matches the exact solution certified by the
bounded search. The answer is never an input to the proof.

Activation is controlled by `GALAXIES_LOGIC_GATE_START` in
[`rulebook.py`](../engine/src/queens_engine/rulebook.py), currently `None`
(explicitly unactivated). The gate is **not active**: it applies only when
that constant is set to a date, and then only to puzzle dates on or after it.
Already-published boards replay under recipe v1 and are never regraded,
replaced or backfilled. Activation requires a coordinated release decision
after review; setting the date changes only which seeds the publisher accepts
for new dates.

The gate fails closed: a stalled proof returns False (seed bump); checker
errors, timeouts and trace validation failures raise RuntimeError (publisher
aborts). Budget exhaustion (generator finds no unique board within 2,500
attempts) is distinguished from invalidity (unique board whose proof stalls):
the former raises `GenerationExhaustedError`, the latter triggers a seed bump
within the publisher's `LOGIC_ONLY_TRIES` (32) retry budget.

Run the benchmark and tests with:

```sh
(cd engine && uv run python -m tools.galaxy_gate_benchmark --seeds 100)
(cd engine && uv run pytest -q tests/test_galaxy_hints.py)
```

## Practice recipe 1

The [offline 9×9 quality study](galaxies-quality.md) compares recipe 1 with
a bounded packing experiment and measures the hints players receive.
The [playtest](#experimental-99-playtest) freezes three examples separately.
The publisher and development practice catalog still use their original recipes.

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
under `solutions/galaxies/<id>.json` for Check and its paid mistake reveal.
Teaching hints use only public clues and work when that asset is blocked. The
app stage (`GalaxyStage`), progress persistence ([galaxyRepository.ts](../app/src/lib/galaxyRepository.ts)), solution
loading (`galaxySolution.ts`), stats, sharing and leaderboard submission are
implemented and tested.

Published play opens a visit before starting the clock or enabling input.
Each dated board has one IndexedDB row. A confirmed finish replaces it with
an empty generation. A fresh visit can replay from there. An explicit import
of supplied progress creates a new generation even for an already solved ID.

Moves, notes, Undo, Redo and Reset each change the revision within a generation.
A synchronous localStorage queue preserves pending edits and final clock
flushes across navigation. The transaction checks the generation and parent
revision and records acknowledgement alongside the board. The first accepted
edit wins. Other visits can only increase total time and hints within the
same generation. The attempt clock advances only on a matching revision.
The [browser tests](../app/e2e/README.md#galaxies-transactional-storage)
cover interruption and redelivery.

History stays in localStorage under the shared Web Lock. A failed save keeps
the pre-final board. Retry saving solve uses the frozen result. After a
confirmed history write, Retry cleanup only reconciles the recorded intent.
Recovery requires the same generation and revision plus exact first-solve
evidence. A replay also needs its own confirmation because its original
history entry already existed. An ambiguous finish leaves the board playable.

Walls and notes commit together. The saved board carries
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
  assets, drawing and reload, mirrored Undo/Redo, public-clue hints with blocked
  solution assets, separate Check availability and accounting, Dec 26 at phone
  and desktop sizes without duplicated lesson text, the Oct 7 competition
  correction, and deep-proof highlighting at 320/390 touch and desktop sizes in
  both themes with header/sheet clearance, focus/scroll preservation and saved
  hint counts, solving without an asset,
  local stats, genuinely offline cached board and solution, timer/cancelled-gesture
  persistence, and two-tab stale-blur and solved-removal regressions. External
  HTTP and WebSocket traffic is blocked; the offline case also sets the browser
  context offline. Browser workers are limited to one. This is not a physical
  iPhone or WebKit claim.
