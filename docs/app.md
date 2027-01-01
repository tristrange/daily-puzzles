# Browser architecture

[App.tsx](../app/src/App.tsx) maps hash routes to pages. Today uses
[useToday](../app/src/lib/useToday.ts) to recalculate the local day at
midnight, visibility changes, focus and pageshow, including time-zone changes.
The archive and deep links use [dated IDs](puzzle-model.md).
[PuzzleView](../app/src/components/PuzzleView.tsx) loads the requested board
and mounts a family stage keyed by ID. Keep the optional leaderboard client
behind its route gate. [Service worker and downloads](../app/README.md#offline-support)
have separate lifecycles.

### Prospective Word Paths V4

At `#/preview/word-paths`, the original ten boards keep their numeric
links and saves. Board 1 remains the default. Choose **Experimental · Unranked**
in the picker to try one of four full 6×6 boards. Each link uses
`#/preview/word-paths?board=` followed by its immutable ID.

| ID | Board | Words to find |
| --- | --- | --- |
| `v4-sixes` | All sixes | Six 6-letter words |
| `v4-pairs` | Long pairs | Two each of 5, 6 and 7 letters |
| `v4-shorts` | Short words | Four each of 4 and 5 letters |
| `v4-mix` | Mixed lengths | Two each of 4 and 5 letters, three of 6 |

The [frozen fixtures](../conformance/word-paths/v4/previews.json) contain
only IDs and public clues. Shares return to the same preview. Progress uses
`daily-puzzles.word-progress.preview.<id>.v4` and clears on completion.
Solves stay outside daily stats, streaks and leaderboards. Daily Word Paths
remains V3. See [fixture verification](../engine/README.md#word-paths-preview-fixtures).

Each length shows
how many words remain. Accepted words receive matching letter badges on
the board and in the word list, in submission order. Remove the selected
path independently of others of the same length. The walkthrough and Learn course keep their existing boards.

The [teaching rules](../app/src/domain/wordTeachHints.ts) count open words
per length and exclude spellings already used. If exactly as many paths
remain as words required for a length, and they use distinct spellings and
disjoint cells, all are necessary. The player can trace them in any order.

V4 also compares two uncovered cells after direct moves run out. A path
through the first cell must either cover the second itself or leave a
disjoint path to it. When only one path survives that test, the explanation
lists every way to reach the second cell, each excluded trace through the
first and a shared cell for each conflict. Different traces of the same
spelling over different cells stay separate. The comparison uses the full
unpruned candidate sets and skips pairs exceeding seven traces or six
lines. It never assumes that a surviving path has a complete continuation.

A stall is free and offers no reveal. Check separately tests whether the
accepted paths permit a complete cover, without returning a word. Both
searches treat exhaustion as inconclusive. Published V1–3 retain the
labelled reveal and have no Check.

### Word Paths fast gestures

The shared [WordPathsBoard](../app/src/components/WordPathsBoard.tsx) processes
coalesced pointer moves when available and fills missing straight-line cells
on release through the existing adjacent-cell selection reducer. An unobserved
diagonal turn is ambiguous and cancels rather than inventing a route or
submitting a different word. Blocked cells and accepted words remain barriers.

## First entry

[Onboarding](../app/src/lib/onboarding.ts) reads a versioned family record
and checks existing solves, unfinished progress and lesson evidence. Loading
or prefetching alone does not count. The published puzzle's
[overlay](../app/src/components/OnboardingOverlay.tsx) focuses Start (Skip walkthrough
for the walkthrough families), makes
background UI inert and pauses play via PlayClockPausedContext. Dismissal
(including Escape) or taking the offered lesson marks the family introduced.
Sizes and levels share the flag. Preview stages do not run this gate.
Galaxies, Train Tracks and Tents replace the illustrative example with a
six-step interactive practice walkthrough
([Galaxies](../app/src/components/GalaxyWalkthrough.tsx),
[Train Tracks](../app/src/components/TracksWalkthrough.tsx),
[Tents](../app/src/components/TentsWalkthrough.tsx)) that reuses the live
board's styles, glyphs and clue gutters, with every shown deduction certified
by the family's public-clue hint engine against a compact in-memory fixture
(`domain/galaxyWalkthrough.ts`, `domain/tracksWalkthrough.ts`,
`domain/tentsWalkthrough.ts`) — never revealed from the solution. The Tracks
and Tents walkthroughs share
[WalkthroughShell](../app/src/components/WalkthroughShell.tsx) for step chrome;
Galaxies keeps its own. Their fixtures are 5×5 so every rehearsal target meets
the 44px touch guideline on a 320px phone; the Tents fixture is constructed
directly and never parsed or persisted, so the 8×8/10×10 publish-time checks
in `domain/tents.ts` are untouched. Practice cells carry `data-wt-cell`
rather than the live boards' `data-cell`, so selectors never collide.

Queens and Star Battle follow the same pattern with seven-step walkthroughs
([Queens](../app/src/components/QueensWalkthrough.tsx),
[Star Battle](../app/src/components/StarBattleWalkthrough.tsx)) built on a
shared marks-family renderer
([MarksWalkthrough](../app/src/components/MarksWalkthrough.tsx)) that reuses
the live board's `.board`/`.cell`/`.marker` classes, region colour swatches,
region boundary outlines and mark inks. Every shown deduction is certified by
the same `firstHint` public-clue engine the live game uses, against dedicated
in-memory fixtures (`domain/queensWalkthrough.ts` — 5×5, unique solution;
`domain/starBattleWalkthrough.ts` — 8×8 two-star, region partition verified
non-equivalent to every published archive board under relabeling, rotations
and reflections). Each teaching stage's explanation, support cells (the
evidence — reserving regions or pinned lines, rendered with a dashed outline)
and highlight cells (the affected cells — crossed out or holding a piece,
rendered with a solid ring) are derived from actual engine metadata (rule,
sources, homes, targets, auto-mark eliminations), verified by domain tests
that walk the real hint chain. Piece rehearsals apply the real tap cycle
(empty → cross → piece) via `nextCellState`, so a piece placement from empty
takes two taps — the first shows the intermediate cross without revealing
auto-marks, the second places the piece and reveals the hidden cells. The
Queens 5×5 fixture fits inside a 320px phone panel with ≥44px cells; the
Star Battle 8×8 fixture cannot, so it renders at a fixed cell size inside a
scrollable frame (`tabIndex={0}`, `role="region"`) and scrolls the rehearsal
target into view — deliberate focus/target handling rather than shrinking
cells below the touch-target floor. Star Battle also shows live-style quota
markers (edge dot counters and region `n/k` badges) matching the live board.

Sudoku and Killer Sudoku follow the same pattern with eight-step and seven-step walkthroughs respectively
([Sudoku](../app/src/components/SudokuWalkthrough.tsx),
[Killer Sudoku](../app/src/components/KillerSudokuWalkthrough.tsx)) built on a
shared grid renderer
([SudokuWalkthroughBoard](../app/src/components/SudokuWalkthroughBoard.tsx))
that reuses the live board's `.sudoku-board`/`.sudoku-cell`/`.sudoku-value`/
`.sudoku-notes` classes, 3×3 box borders, and (for Killer) `.killer-cage`
dashed outlines with `.killer-sum` totals. Every shown placement is certified
by the same public-clue engines the live games use — `deduceSudoku` for
Sudoku, `findKillerSudokuHint` for Killer — against dedicated in-memory 9×9
fixtures (`domain/sudokuWalkthrough.ts` — 36 givens, unique solution;
`domain/killerWalkthrough.ts` — 31 cages, 3 givens, unique solution). Both
fixtures use the real 9×9 size because production Sudoku supports no smaller
variant. The Sudoku chain teaches naked singles (a cell whose row, column and
box leave one digit), hidden singles (a digit with only one position in a
unit) and notes (pencil marks); the Killer chain teaches one-cell cages,
cage combinations (a two-cell total of 17 can only be {8, 9}), remaining sums
(total minus placed digits) and the no-repeat rule. Rehearsals mirror the real
entry flow: the learner selects the target cell, then taps a digit on the
practice keypad — a notes rehearsal also toggles Notes on first. Since a 9×9
board cannot keep 44px cells inside a 320px panel, both render at a fixed cell
size inside a scrollable frame (`tabIndex={0}`, `role="region"`) and scroll
the rehearsal target into view. The practice board overrides the live board's
`touch-action: pinch-zoom` with `pan-x pan-y pinch-zoom` (scoped under
`.sudoku-walkthrough-scroll`) so one-finger drags pan the clipped frame on
touch devices; the live board keeps `pinch-zoom`. Practice cells carry
`data-wt-cell` rather
than the live board's `data-cell`, so selectors never collide.

Trio and Nurikabe follow the same pattern with their own walkthroughs
([Trio](../app/src/components/TrioWalkthrough.tsx),
[Nurikabe](../app/src/components/NurikabeWalkthrough.tsx)) that reuse the
live board's visual primitives — Trio's `.trio-board`/`.trio-row`/`.trio-cell`
classes, `TrioSymbol` glyphs, given corner-dots and `=`/`×` relation markers;
Nurikabe's `.nurikabe-board`/`.nurikabe-row`/`.nurikabe-cell` classes, clue
numbers, sea shading and land dots. Every shown deduction is certified by the
family's public-clue engine (`deduceTrio` in `domain/trioHints.ts` for Trio;
`nextNurikabeDeduction` in `domain/nurikabeHints.ts` for Nurikabe) against
dedicated in-memory fixtures (`domain/trioWalkthrough.ts` — 9×9 with 27 givens
and 4 link clues, unique solution, all five rule types exercised;
`domain/nurikabeWalkthrough.ts` — 4×4 with three island clues, unique
solution, five deduction rule types). Each teaching stage's body copy names
the specific evidence cells (givens, prior placements, linked pairs) that the
engine's own proof uses — domain tests walk the real deduction chain and
verify every `supportCells` entry appears in a relevant engine step's group
or dependency targets, and every `highlightCells` entry is a genuine new
placement at that step boundary. Practice cells carry `role="img"` with
accessible names matching the live board's cell naming (row, column, symbol
or mark state, given status, link-clue relations), so screen-reader users can
explore the practice board; rehearsal targets are buttons whose labels name
the specific symbol or mark being placed. The Trio 9×9 fixture cannot keep
44px cells inside a 320px phone panel, so it renders at a fixed cell size
inside a scrollable frame (`tabIndex={0}`, `role="region"`) and scrolls the
rehearsal target into view — the same deliberate focus/target handling Star
Battle uses. The Nurikabe 4×4 fixture fits inside the panel directly.
Rehearsals are single taps whose revealed symbols/marks are exactly what the
engine proves; they apply the real `editTrio`/`editNurikabeCell` transitions.
Practice cells carry `data-wt-cell` rather than the live boards' `data-cell`.

Completing or skipping a walkthrough dismisses the modal; the guided-lesson
link stays offered where a course exists. How to play offers the same
walkthroughs for repeat practice, with no daily progress, timer, score or
introduction-record changes. See [Galaxies](galaxies.md#first-entry-walkthrough).

Word Paths and Horse Enclosure follow the same pattern with their own
renderers ([WordPathsWalkthrough](../app/src/components/WordPathsWalkthrough.tsx),
[EnclosureWalkthrough](../app/src/components/EnclosureWalkthrough.tsx)) built on
dedicated in-memory fixtures (`domain/wordPathsWalkthrough.ts` — synthetic 4×4,
one blocker, lengths 4/5/6 on the version-3 vocabulary; `domain/enclosureWalkthrough.ts`
— classic 4×4 plus a weighted 5×5 with cherry, bee and portal). Both reuse the
live boards' visual primitives (`.word-cell`/`.word-slots` and the
`Enclosure.css` terrain/tile/portal/escape treatments) with `data-wt-cell`
practice cells. Word Paths rehearsals trace and submit through the real
`traceCell`/`submitWord` rules — taps, keyboard (arrows, Space, Enter,
Backspace, Escape) and drag with release-to-submit — and every taught word is
proven forced by the same `findWordTeachHint` public-clue engine the live game
uses, including one engine-certified mistake what-if (BACK strands the U). The
practice board mirrors the live board's fast-gesture handling (PR #310):
coalesced pointer moves are processed when available, and a release that lands
on an unobserved straight-line gap fills the intermediate cells through the
same taught-path-clamped selection; an unobserved diagonal turn stays ambiguous
and cancels rather than inventing a bend.
Horse Enclosure rehearsals toggle walls through the real `toggleWall`, and
every reachable tint, score, breakdown and escape route comes from the real
`evaluate`/`escapeWitness`; the weighted mechanics (cherries, bees, portal) are
staged only on the second board, and the optimization objective is taught as
"any valid enclosure submits; higher scores rank first" with the shown plan as
one certified example. Domain tests certify every quoted number (plus
brute-force optima) and prove the fixtures match no published board. Both
Learn courses are now live, so the `PUZZLE_LESSON_PATHS` entries are
`/learn/word-paths` and `/learn/enclosure` and the onboarding lesson links
render for both families.


## Experimental harder previews

### Challenge library

Open the [challenge library](https://tristrange.github.io/daily-puzzles/#/preview/challenges)
to browse 32 boards across ten families, including the three
[Queens challenges](#queens-challenge-preview) (two 10×10 and one 11×11).
The library is opt-in and available only by direct link. It stays out of
the main navigation and daily rotation.
Select a game card to open its first board, then use that game's board picker
to try the other listed challenges. Each board retains its existing immutable
ID and separate preview save; playing or completing it does not affect daily
scores, streaks or rankings.

### Killer Sudoku and Nurikabe previews

Use **Choose a board** below either preview to try the first three unranked candidates.
The original boards keep their numeric links (1–3), order and saves. Each
candidate uses its full versioned ID for both the `board` parameter and
preview progress. Completing one clears that attempt without recording a
daily solve, streak or leaderboard result.

| Candidate | Killer Sudoku · 9×9 | Nurikabe · 7×7 |
| --- | --- | --- |
| 1 | [50014](https://tristrange.github.io/daily-puzzles/#/preview/killer-sudoku?board=killer-preview-v1-50014) | [50014](https://tristrange.github.io/daily-puzzles/#/preview/nurikabe?board=nurikabe-preview-v1-50014) |
| 2 | [50025](https://tristrange.github.io/daily-puzzles/#/preview/killer-sudoku?board=killer-preview-v1-50025) | [50026](https://tristrange.github.io/daily-puzzles/#/preview/nurikabe?board=nurikabe-preview-v1-50026) |
| 3 | [50027](https://tristrange.github.io/daily-puzzles/#/preview/killer-sudoku?board=killer-preview-v1-50027) | [50035](https://tristrange.github.io/daily-puzzles/#/preview/nurikabe?board=nurikabe-preview-v1-50035) |

These are held-out seeds selected for the deductions seen in one complete
walk from the initial clues. One playtester found the 7×7 set easy. Players can
find other paths, and Hint may stall on other positions.

- [Killer adaptive study](killer45-qualification.md) — The three walks use
  3, 2 and 6 Rule-of-45 placements respectively. Each reaches a stall on
  singles, uses multiple units and combines two cages with several open
  cells. The export freezes the final given positions. The internal `hard`
  field follows the preview format.
- [Nurikabe study](nurikabe-logical-gate.md) — Only four of the 11 selected
  held-out 7×7 boards finished without trials in the shipping app. These
  three use 3, 4 and 5 sea connections respectively, plus repeated island
  deductions. The experimental square rule contributes no steps.

### Nurikabe challenges

Open **How to play → Nurikabe → Try the Nurikabe preview**, then select a
9×9 challenge below the grid. The three new boards follow the earlier choices.
Their links use `#/preview/nurikabe?board=nurikabe-preview-v2-1` through
`nurikabe-preview-v2-3`. Each has its own preview save. The
[proof comparison](nurikabe-logical-gate.md#unranked-99-challenges) explains
the selection and how to verify the frozen clue file.

### Reproduce the frozen v1 boards

With app and engine dependencies installed, run the following from `engine/`.

```sh
uv run --frozen python -m tools.harder_previews          # certify and compare
uv run --frozen python -m tools.harder_previews --write  # rebuild the two files
```

The [exporter](../engine/tools/harder_previews.py) checks the current public
Hint and Apply walks using the study workers. Python independently replays
each deduction from earlier marks and clues, then checks the final answers.
Killer requires agreement between engine search and CP-SAT with the first
solution excluded on a second solve. Nurikabe requires unique, matching
partitions from the Python and app solvers. Only the worker's `current`
trace qualifies. A stall, trial, unsupported proof, inconclusive search
or changed batch digest stops export. Only public board fields go into
`app/src/data/*-harder-v1.json`. Use new IDs and files for future boards.

## Gameplay layout and controls

Daily puzzles and playable previews share a stage. Use these conventions for new
games, including Galaxies. Keep the title and metadata directly above gameplay.
First-entry onboarding still owns focus and pauses the clock until dismissed.

- Size one column for the board and [GameplayToolbar](../app/src/components/GameplayToolbar.tsx).
  Count the outside clues in Tents and Train Tracks. Apply height limits to both
  elements together. The Word Paths answer list and desktop Sudoku keypad can
  sit alongside this column. Allow vertical scrolling on short screens.
- Show the tabular timer and applicable hint count, then Undo, Redo, Reset,
  Hint and Check in that order. Omit unavailable actions. Published Word Paths has Hint
  alone after Reset, and Horse Enclosure ends at Reset. The stage supplies
  time, history flags, handlers and optional action buttons. Keep confirmation
  in ResetButton and keep solving, clock and persistence logic in their owners.
- Keep buttons on one line. The toolbar's container query moves status above
  them when space is tight, including when both reset clocks are visible.
  Put toggles in GameTools and exclusive choices in the native radio
  [ToolPicker](../app/src/components/ToolPicker.tsx). Keep dedicated inputs such
  as digits and word submission near the board. A tool change must leave
  common actions in place.
- Show selected states, dynamic explanations, mistakes, saving and offline
  warnings, and completion feedback. Keep repeated instructions in onboarding,
  expandable help or Rules. Place Rules and any Learn link below play, alongside
  the separate copy action and its live feedback when sharing is available.
- Use theme tokens, visible keyboard focus, accessible icon names and tooltips,
  pressed or checked states and at least 44 CSS pixels per control in each
  dimension. Retain board descriptions and keyboard shortcuts. Check Light,
  Dark and Auto, including narrow phones and desktop. Extend the
  [browser matrix](../app/e2e/gameplay-layout.spec.ts) with each new family.

### Learn catalog and course cards

The Learn catalog uses icon-and-copy grid cards with consistent text links.
Course technique cards use a vertical layout with full-width exercise links;
keep the catalog-specific grid styles scoped to the catalog. The responsive
[browser regression](../app/e2e/learn-course-layout.spec.ts) covers all eleven
courses at phone, tablet and desktop widths.

### Sudoku Learn course

The [Sudoku Learn course](../app/src/domain/sudokuLessons.ts) offers nine
named techniques — naked singles, hidden singles, locked candidates, naked
pairs, hidden pairs, naked triples, X-Wing, XY-Wing and Swordfish — each with
one guided and two practice exercises (27 total) on dedicated synthetic boards
(never daily or archive puzzles). The first seven techniques use
[nextSudokuStep](../app/src/domain/sudokuHints.ts). The
[advanced lessons](../app/src/domain/sudokuAdvancedLessons.ts) replay Hard
to the prepared position and explain a specific certified XY-Wing or
Swordfish there.

Daily Sudoku and the three existing previews still stop at their original
rule limits. An [offline experiment](measurements/sudoku-expert.md) passes
[additional rules](../app/src/domain/sudokuExpert.ts) explicitly to Hard
deduction and Hint, then uses ordinary Apply. Only one board qualified for
the planned three-board set. There is no Expert option, new save format or
change to publication.

Two interaction kinds are supported. **Elimination** lessons (locked
candidates through Swordfish) ask which candidates can remain in a target
cell; the learner toggles candidate digits. **Placement** lessons (naked
singles and hidden singles, taught first) ask which digit must go in a target
cell; the learner taps a digit to place it. Placement digit pads always offer
all nine digits like the production number picker — never only the target's
candidates, which would leak the answer by elimination of offered choices.
The board is explicitly inspection-only (clicking another cell never moves the
outlined target): the chosen digit previews in the target cell before
checking, incorrect checks save nothing, and a correct or revealed board shows
the placed digit. Practice clues reveal only the generic cue and pattern
support, never the target digit or the explanation.

Naked-single boards show givens only — the learner scans peers for placed
digits; the explanation names the actual placed peer for each of the eight
excluded digits. Hidden-single boards show prepared candidate notes so the
learner can scan a unit for a digit's unique position; the target cell really
holds other candidates while the digit occurs in no other cell of its unit,
and the explanation names the unit, target cell and target's other notes. The
status text is derived from that public board state, not from a solution
lookup or a last mask delta.

Every fixture is independently certified by the Python engine
([tools/sudoku_beginner_lessons.py](../engine/tools/sudoku_beginner_lessons.py)
for placement lessons, [tools/sudoku_lessons.py](../engine/tools/sudoku_lessons.py)
for elimination lessons): each board has a unique exact solution, the
advertised rule is reproducible by deterministic deduction replay, and no
candidate mask is guessed from the solution. Placement certification also
checks the public-state proof: a naked single's placed peers exclude exactly
eight distinct digits, and a hidden single's unit shows visible notes or
placed digits that exclude the answer everywhere except the target.
Certificates live in
[docs/measurements/sudoku-beginner-lessons.json](measurements/sudoku-beginner-lessons.json)
and [docs/measurements/sudoku-lessons.json](measurements/sudoku-lessons.json).

Lesson completion is stored under `daily-puzzles:sudoku-lessons:v1` and
travels with Stats backup export/import like every other `daily-puzzles*` key.
Existing completion IDs are preserved; new technique IDs are prepended without
renumbering advanced techniques.

### Killer Sudoku Learn course

The [Killer Sudoku Learn course](../app/src/domain/killerBeginnerLessons.ts)
offers 13 exercises in four techniques: two **Beginner** groups, one **Core**
and one **Advanced**. *Last digit in a cage* has three exercises where a cage
with one empty cell is solved by subtracting the placed digits from the
published cage total. *Only one digit fits* has three exercises on two-cell
cages with both cells empty: row, column and box givens leave multiple
candidates for the target cell, and the cage total plus the partner cell's
peer constraints eliminate all but one digit. Both beginner groups use the
shared [cage feasibility enumeration](../app/src/domain/killerSudoku.ts)
rather than a hand-rolled solver or solution lookup; a shape invariant
requires exactly one empty cage cell for last-digit exercises and exactly two
empty cells for single-feasible exercises, and the enumeration rejects a
partner needing the same digit (cage no-repeat). Domain tests certify each
fixture with an independent complete 81-cell witness, verify every narrated
peer/cage numeric claim against the public givens, and cover a synthetic
repeated-pair regression. Guided exercises show supporting evidence by
default; practice exercises hide it until *Show a clue*, and practice cues are
evidence-only rather than naming candidate pairs or the answer.

Each exercise uses the production Sudoku board and number picker. The picked
digit previews on the target cell, accepted and revealed answers show the
correct digit on the board, and *Try again* clears the numeral and restores
the picker. Reveal never saves; correct answers persist separately from daily
progress under `daily-puzzles:killer-sudoku-lessons:v1`, with no daily key
written. Existing combination-crossing and 45-rule exercise ids, routes and
progress remain unchanged. See
[browser regression](../app/e2e/killer-beginner-learn.spec.ts) and
[unit tests](../app/src/domain/killerBeginnerLessons.test.ts).

### Queens Learn course

The [Queens Learn course](../app/src/domain/queensLessons.ts) offers five
named techniques in two stages. Two **Beginner** techniques teach the public
rules directly on synthetic 5×5 boards (never daily or archive puzzles):
*Cross out cells a queen rules out* practices one named rule per exercise —
same row, same region, or no-touch — and accepts **every** cell satisfying
that named rule (including cells also forbidden by other rules), while cells
satisfying only a different rule are not accepted here but remain valid
deductions under that rule; *Last cell in a group forces a queen* covers one
unit per exercise — row, column, region — where public rules leave exactly
one available cell. Three **Combine deductions** techniques (reserve lines
with two regions, turn a reservation into a queen, combine reservations with
no-touch) build on them. Every exercise has one guided and two practice steps
(15 total). Each accepted answer is verified in
[unit tests](../app/src/domain/queensLessons.test.ts) against the pre-step
public rules — the exact rule type, unit and support geometry — never against
solution lookup; every prepared board has a unique verified completion
consistent with its marks and placed queens. Technique cards label the stage
in their eyebrow (Beginner vs Combine deductions), and incorrect-answer
feedback distinguishes the two stages. Existing advanced exercise ids, routes,
storage keys and progress are unchanged; the two Beginner techniques insert
before them in the catalog.

### Nurikabe, Tents and Train Tracks Learn courses

The three grid courses share [gridLessons.ts](../app/src/domain/gridLessons.ts)
and [GridLessonPages.tsx](../app/src/pages/GridLessonPages.tsx). Each technique
has one guided and two practice exercises on published preview or daily boards
(never synthetic fixtures); every prepared mark is verified against the board's
unique solution at module load.

Nurikabe teaches five techniques in order: surround a finished island
(`completed-island` hint rule), prevent a 2×2 sea pool (`sea-square`), keep the
sea connected, overlap island shapes, and connect isolated land. Tents teaches
seven: place a tree's only tent, grass a completed line, protect a tree's
options, reserve space for trees, compare line arrangements, pair competing
trees, and combine pairings with counts. Train Tracks teaches eight: connect a
placed piece, cross out a full line, find a necessary route, combine counts and
connections, avoid closing a loop, combine edges with counts, compare line
arrangements, and rule out a possibility.

Each exercise accepts every cell in its target line that the named rule forces
— verified by an independent test that re-enumerates all rule targets from the
public clues and placed marks ([gridBeginnerLessons.test.ts](../app/src/domain/gridBeginnerLessons.test.ts)),
including proof that each Nurikabe answer is adjacent to the specific island
named in the prompt and that each Train Tracks connection explanation's source
cell and directions match the accepted target. In Beginner exercises, a cell provably forced to the requested mark but
outside the named deduction is acknowledged without saving completion. An
opposite or unforced mark is rejected. Guided exercises highlight the answer cell as a
visual example; practice exercises hide all highlights until a clue is
requested, and a clue reveals only the supporting evidence cells — never the
target highlight and never any accepted answer cell. Technique cards carry a
stage label (Beginner, Core, Advanced). Completion is stored under
`daily-puzzles:{kind}-lessons:v1` and travels with Stats backup export/import.
Browser coverage lives in
[grid-beginner-learn.spec.ts](../app/e2e/grid-beginner-learn.spec.ts) at mobile
and desktop widths.

### Trio Learn course

The [Trio Learn course](../app/src/domain/trioLessons.ts) offers six named
techniques: three **Beginner** techniques (line quotas, no-three runs, link
clues; three exercises each) followed by three combined/advanced techniques
(quota and no-three, relation propagation, candidate chains; four exercises
each). Every beginner guided exercise demonstrates one direct named-rule step
with its supporting cells and names that rule; practice exercises ramp to
two-step same-family chains. Practice clues outline only the evidence cells and
neither mark nor name the answer cell, unlike the guided pattern and the full
worked example shown by Show explanation. Check answer accepts every certified
scoped exclusion from the prepared public position; a sound deduction outside
the exercise is acknowledged as valid without completing it. Frozen witnesses
are certified independently by `engine/tools/trio_lessons.py` (unique solution,
every accepted answer, named rule family), with focused app tests and
[browser regressions](../app/e2e/trio-beginner-learn.spec.ts). Existing
advanced ids, routes and progress storage are unchanged.

### Galaxies Learn course

The [Galaxies Learn course](../app/src/domain/galaxyLessons.ts) offers four
named techniques — circle footprint, half-turn partners, forced ownership, and
blocked partners & connectivity — each with one guided and two practice
exercises (12 total) on dedicated synthetic boards (3×3 to 6×6, never daily or
archive puzzles). Every displayed explanation, cue, evidence highlight and
target cell is derived at module load from the same public-clue deduction
engine the live game uses for hints
([enumerateGalaxyDrawProofs](../app/src/domain/galaxyLogicHints.ts),
[presentGalaxyLogicHint](../app/src/domain/galaxyHintPresentation.ts)); no
prose about specific cells or circles is hand-written. The module is imported
only by the lazy Learn routes, so daily game startup never pays the proof
generation cost (~27ms for all 40 edge proofs, measured against Star Battle's
~36ms for its catalog).

Each exercise accepts **every** undrawn boundary edge whose public proof uses
the taught technique's characteristic rules — not just the shortest-proof
edge. When the learner draws one, the explanation and highlights shown are for
**that edge's own proof**, looked up via `galaxyLessonEdgeFor`. Edges that are
publicly forced but proved by a different technique are acknowledged as valid
with guidance toward the taught technique, never called wrong and not saved as
completion. Edges with no public proof are rejected as not yet forced. Show
explanation discards any wrong draw and reveals the shortest-proof technique
edge. Guided exercises additionally highlight one technique edge as a visual
guide; practice exercises hide all highlights until a clue is requested, and a
clue reveals evidence but never the target edge.

Lesson completion is stored under `daily-puzzles:galaxies-lessons:v1` and
travels with Stats backup export/import like every other `daily-puzzles*` key.
Completion writes use only freshly-read stored IDs — never a captured React
state array — so a cross-tab clear is not resurrected and a cross-tab
completion is preserved. The lesson board exposes a concise `.sr-only`
description (referenced via `aria-describedby`) listing every numbered circle
with its cell, edge or corner position in row/column coordinates, plus every
pre-drawn boundary — so screen-reader players can learn the public clues
before selecting a wall. Only editable edges are tab stops; circles and
pre-drawn walls are decorative spans hidden from the accessibility tree, with
their information carried by the description. The description never reveals
proof, target or highlight content. See
[browser regression tests](../app/e2e/galaxies-learn.spec.ts) and
[unit tests](../app/src/domain/galaxyLessons.test.ts).

### Word Paths Learn course

The Word Paths course ([lessons](../app/src/domain/wordLessons.ts), [browser
regression](../app/e2e/word-paths-learn.spec.ts)) teaches four techniques —
corridors and blockers (Beginner), competing words and combining prepared
words (Advanced) — each with one guided and two practice exercises on
synthetic small boards. Every accepted answer is verified at load by exact
enumeration of all full covers under the frozen v1 vocabulary, and no cell set
in a prepared domain may carry two spellings, so a forced occupancy always
forces one exact word. Explanations come from verified domain enumeration or
the teaching hint module's propagated conclusion when its word and cells match
exactly. Each exercise is one deduction judged only against the fixed prepared
position: a wrong attempt stays an editable trace and is never committed to
accepted words, so guessing cannot manufacture a later "forced" move; reveal
resets the attempt and shows the true answer on board and slot. Practice
accepts every verified forced word and explains the actual choice, prepared
words stay fixed, and bounded searches report a limit instead of claiming
forcedness. Completion storage is written from a fresh read and re-read on
cross-tab storage events; a failed save keeps an ephemeral Completed marker
until the player leaves or retries, never claims a save, and announces no
achievement. Select and submit read a synchronous trace ref (the pattern the
production WordPathsStage uses), so closely spaced pointer moves are each
processed against the latest trace rather than a stale render.

### Horse Enclosure Learn course

The Horse Enclosure course ([lessons](../app/src/domain/enclosureLessons.ts),
[browser regression](../app/e2e/enclosure-learn.spec.ts), [family
reference](enclosure.md#learn-course)) teaches four techniques — escape routes
and bottlenecks, wall efficiency, weighted cherries and bees, and portals —
each with one guided and two practice exercises on dedicated synthetic 5×5 and
6×6 boards. Objectives are checked against the player's actual walls with the
production evaluator, so every layout fulfilling the posed goal is accepted;
each board's declared optimum, attainability and accepted-solution counts are
certified by independent exhaustive enumeration in the domain test. Guided
aids show the current escape route, suggest one legal wall on it (showing the
route the notice refers to), compare live-evaluated sample plans, and reveal
one read-only example that never completes the exercise. Completion feedback
reports the achieved score, never the board optimum, and says so plainly when
the browser could not save; the Completed badge then stays until the player
leaves. Progress saves read the latest stored ids, so a clear or older backup
import is never overwritten by a stale tab.

### Train Tracks challenges

How to play links to three unranked 8×8 boards at
`#/preview/train-tracks`. The picker accepts stable links such as
`?board=tracks-preview-v1-2`. Keep the [clues](../app/src/data/tracks-previews.json)
immutable under each ID. The shared stage stores unfinished attempts under
`daily-puzzles.tracks-preview.v1.<id>`, including time and shown hints.
Completion clears that attempt for replay and offers no daily record,
streak, sharing or leaderboard entry. Lessons return to the selected board.

Hint uses direct deductions through line capacity, forced neighbours and
loop avoidance. It stops before whole-line arrangements and hypothetical
contradictions. Check retains its separate local route verification.
See the [selection study](measurements/tracks-challenges.md),
[desktop](images/tracks-challenge-desktop.png) and
[320px phone](images/tracks-challenge-phone.png).

### Train Tracks route drawing

The [Tracks stage](../app/src/components/TracksStage.tsx) holds a single
selected tool — a `TrackTool`, which is a brush number or `'draw'` (the
pencil). The pencil is the tenth radio in the [piece
picker](../app/src/components/TrackPicker.tsx)'s single radiogroup, not a
separate toggle: exactly one of the ten entries is checked at any time, so
the pencil and a brush can never both appear active. Selecting the pencil
unselects the brush and vice versa. A tap with the pencil places the
omnidirectional `?` (MAYBE); a drag through orthogonally adjacent cells
traces a route: [route transitions](../app/src/domain/trackRoute.ts) infer
straight and corner pieces from the path, without consulting the answer. A
straight jump over one cell is interpolated; diagonal and longer jumps are
ignored. Endpoints retain compatible pieces or bend to preserve a unique
existing reciprocal connection; otherwise they use an editable provisional
straight. An incompatible fixed clue stops extension at the last valid path.
Givens are immutable. Brush and route mode are both derived from the one
selected tool and frozen at stroke start, so a mid-gesture tool change
cannot mix behaviours within a stroke.

The board previews each path from the pre-stroke snapshot. Dragging back
retracts the last segment, restoring the original cells; releasing commits
one move, and cancelling or fully retracting commits none. Keyboard and
right-click editing remain available with every tool. The original piece
array and progress format are unchanged — the pencil is never persisted as
a cell value.

The undecided note (`?`) is drawn as four short rail stubs around a central
question mark — the same SVG glyph in the picker face and on the board — so
it reads as "track, direction unknown" rather than as a seventh oriented
piece. It counts as occupied for row and column quotas exactly as the plain
`?` did; no fixed track path changed.

Row and column clues keep their target numbers: a solid underline marks
an exactly met nonzero count and a bold dashed underline marks an excess.
Givens and question marks count; crosses and blanks do not. This feedback
does not verify the solution. See the [12×12 desktop route example](screenshots/tracks/draw-route-desktop-light.png)
and [browser regression tests](../app/e2e/tracks-draw.spec.ts).

### Train Tracks met-clue marking

While a line holds exactly its clue, its clue in the gutter becomes a
button: activating it (click, tap, Enter or Space) crosses out every
still-empty cell of that line as one undoable move, because no further cell
of a met line can join the track. The count is the same rule the conflict
highlighting uses — pieces, givens and `?` occupy, crosses and blanks do
not — so the action fires exactly when the underline says the line is met,
and a zero clue with nothing placed counts as genuinely met. Below or over
the clue the clue stays the inert readout it always was, and a met line with
nothing left to cross is a no-op: no history entry, no progress write, no
clock movement. Placed pieces, givens, `?` and existing crosses are
preserved, as is every cell outside the line. The button keeps the
readout's exact footprint — block-level, no padding, inside a `rowheader`
wrapper when it sits in the grid's row so the row still holds only headers
and cells — so a line becoming met never shifts the board. An actionable
clue always reads as met, including a zero clue with nothing placed (shipped
legacy dailies have zero clues), where the inert readout stays plain, and a
faint accent wash marks it on touch where there is no hover; the gesture is
also documented in the stage's in-game help. Drawing mode,
pointer strokes, keyboard editing, hints and lessons are unaffected; lessons
render the board without the action and keep inert clues. The gutter clue
buttons are the only path to this transition — there is no duplicate control
below the board. See the
[phone example](screenshots/tracks/met-clue-marking-390-light.png) and
[browser regression tests](../app/e2e/clue-actions.spec.ts).

### Tents met-clue grassing and local conflict marking

Tents uses the same met-clue gesture: while a row or column holds exactly
its clue of tents, the clue becomes a button that grasses over the line's
remaining unknown non-tree cells as one undoable move through the ordinary
stroke transaction. Placed tents, existing grass, trees and cells outside
the line are preserved; a zero clue with no tents placed is genuinely met
(preview boards can have zero clues, daily boards cannot); below or over
the clue the clue stays inert. The click never reaches the board's painting
gestures, and the brush, highlight selection and stroke snapshot are
untouched. The gesture is documented in the stage's in-game help, and the
actionable clue carries a faint accent wash so it is visibly distinct from
an inert readout on touch. As in Tracks, the gutter clue buttons are the
only path — no duplicate chooser below the board.

Conflict marking is local rather than global.
[tentsConflicts](../app/src/domain/tents.ts) builds the bipartite graph of
the placed tents and the fixed trees orthogonally adjacent to them, splits
it into connected components, and tests each component independently for
whether its own tents can each take a distinct tree — the same
augmenting-path matching as the global check, restricted to the component.
Only tents in an unsaturable component are marked, including an isolated
tent with no adjacent tree; a disconnected cluster that can be paired, how
ever ambiguous its pairing, is left alone, and no specific pairing is ever
asserted. Touching tents and over-quota lines keep their existing marks.
Previously one global matching failure marked every tent on the board,
including unrelated legitimate clusters. See the
[phone example](screenshots/tents/met-clue-grassing-390-light.png) and
[browser regression tests](../app/e2e/clue-actions.spec.ts).

### Board-integrated clue targets and clue-focused history

The met-clue gutter buttons in Tracks and Tents keep the readout's exact
footprint, which on a narrow phone leaves them under the 44 CSS pixel
minimum action targets [SPEC.md](../SPEC.md) asks for. This is a documented
**grid-density exception**: the clue sits inside the board's own row or
column grid, aligned cell-for-cell with the line it describes, and enlarging
it to 44×44 in both dimensions would either overlap the neighbouring clues
or shrink the board itself. The target is the clue's whole gutter cell, and
the readout span and the action button share every geometry rule, so the
number sits at the identical spot before and after a line becomes met:

- A **row clue** stretches to the full row height (the `rowheader` wrapper
  and the readout span both stretch; the button fills the wrapper). Its
  width is the fixed gutter column. On desktop boards whose cells are 44px
  or taller this is a 44px-tall target; on a 320px 12×12 the row is under
  19px.
- A **column clue** is one cell pitch wide and as tall as that pitch,
  clamped to a 24px floor and a 44px cap: at least 24px tall at every
  width, 44px wherever the board's own geometry provides it, and never
  wide enough to force the `1fr` columns past the board (the clue carries
  `min-width: 0` so the ratio cannot transfer its minimum into the column).

Both carry a visible focus ring and a faint accent wash that deepens on
hover. Toolbar controls elsewhere in the same stages keep the full 44 CSS
pixel minimum. The board keeps `touch-action: pinch-zoom` and the viewport
allows native browser zoom, so a player who needs larger targets can zoom
without any additional control; this is verified in desktop and emulated
browser projects, not on physical iOS devices. Star Battle uses the same
direct-clue pattern on its live quota counters (see
[Star Battle direct group marking](#star-battle-direct-group-marking)).

History keys are handled once, on the board's root container rather than
the grid: Ctrl/Command+Z, Ctrl/Command+Shift+Z and Ctrl+Y undo and redo
immediately while a cell, a row clue or a column clue holds focus —
including straight after Enter or Space activated that clue — without
painting and without needing cell focus first. Editing keys (arrows,
Enter/Space to paint, `x`, `?`, digits, Delete) stay restricted to cells,
and a locked board (lessons, a solved puzzle) ignores history keys exactly
as before. One press is one move: the browser tests assert that the
placements which met the line survive a single undo.

### Galaxies symmetry guide preview

The [Galaxies stage](../app/src/components/GalaxyStage.tsx) and the practice
preview share one interaction for the tinted symmetry guide, implemented once
in [useGalaxySymmetryPreview](../app/src/lib/useGalaxySymmetryPreview.ts) so
the two never drift. Three concerns stay separate:

- **Selection** (functional) drives wall mirroring and ownership notes. Board
  edits and outside clicks never clear it, so marking several cells as one
  circle's galaxy across consecutive taps keeps working; it is withdrawn only
  by activating the still-pinned circle again (or either Hint button).
- **Pin** (visual) holds the guide on screen. Activating a circle pins its
  guide (activating the same circle again releases it, activating a different
  circle pins that one); any pointer click outside the circles — board
  background, mode picker, controls, whitespace — releases the pin via a
  container-level click handler while the selection survives, so a mirrored
  wall stroke still draws both walls after the guide disappears. Activating
  the still-selected circle after such a dismissal re-pins the guide in one
  click; activating the still-pinned circle toggles selection and pin off
  together.
  Keyboard-originated activation (detail 0) keeps its existing semantics and
  does not dismiss.
- **Preview** (transient) shows a circle's guide while a mouse pointer rests
  on it or keyboard focus sits on it, and clears the moment the pointer leaves
  or focus moves away. The guide on screen follows preview-then-pin, so
  previewing another circle while pinned shows that circle and the pinned
  guide resumes on leave.

A transient hover or keyboard-focus preview also leaves an open public-clue
teaching proof mounted and does not spend another hint. Circle activation and
board edits remain separate actions that invalidate stale proof state; an
outside click releases only the visual pin. Daily browser tests cover this
distinction with the solution asset blocked; practice tests cover the same
shared interaction and its visit-local hint count.

Touch taps only toggle the pin: touch `pointerenter` is ignored, and
pointer-induced focus (mouse click, touch tap) never previews because it does
not match `:focus-visible` — keyboard focus does, which keeps the preview
reachable without a mouse without leaving a sticky synthetic hover after a
tap. The guide itself is pure public geometry
([galaxySymmetryBounds](../app/src/domain/galaxies.ts)), never solution data.
No contextual rule paragraph appears under the board on hover or click; the
rotational-symmetry explanation lives in the how-to-play details and the
onboarding, and the normal mode hint ("Tap or drag along edges…") is
unchanged. Covered by the unit tests in
[GalaxyStage.test.tsx](../app/src/components/GalaxyStage.test.tsx), the
practice browser tests in [galaxies.preview.ts](../app/e2e/galaxies.preview.ts)
and the daily desktop/mobile tests in
[galaxies.daily.spec.ts](../app/e2e/galaxies.daily.spec.ts).

### Galaxies completed-region shading

The [Galaxies stage](../app/src/components/GalaxyStage.tsx) and the practice
preview shade a locally complete galaxy with a subdued green fill behind the
walls and centres. A connected component across non-wall edges counts as
locally complete when exactly one centre is wholly contained in it — every
cell the centre touches belongs to the component, for cell, edge and
intersection centres alike — no centre is split across its boundary, every
cell's half-turn image around that centre is an in-board cell of the same
component, and no drawn wall ends inside it. Enclosure needs no separate
check: a component is maximal across non-wall edges, so every in-board edge
leaving it is a wall by construction. [galaxyCompleteRegions](../app/src/domain/galaxies.ts)
derives all of this from the drawn walls and the public centre coordinates
only, never the solution, so the shading is a visual aid and not a correctness
signal — a locally valid region that differs from the answer still shades.
It updates live during drag drafts and clears as soon as an edit opens or
breaks the region. The fill stays distinct from the orange symmetry guide and
legible on light and dark. See the [7×7 daily example](screenshots/galaxies/daily-7x7-complete-region-light.png)
and [browser regression tests](../app/e2e/live-feedback.spec.ts).

### Galaxies working notes

The [Galaxies stage](../app/src/components/GalaxyStage.tsx) and the practice
preview offer a **board mode picker** (a native radio
[ToolPicker](../app/src/components/ToolPicker.tsx) below the toolbar, styled
as a board-width tiled surface matching the gameplay toolbar) with four
explicit modes: **Walls** (the default; tap or drag edges to draw or erase
walls, unchanged), **Ownership**, **Cross out** and **Erase notes**.
The last three add optional working notes inspired by puzzle-galaxies.com:

- **Ownership** marks a cell as part of the selected circle's galaxy. A
  centre must be selected first; the mark is a numbered dot coloured by the
  centre's palette entry, and the cell's in-board half-turn partner around
  that centre is marked too, as one undoable move. Every circle shows a
  matching number badge in Ownership mode and whenever it owns at least one
  note, so the dot-to-circle mapping stays unambiguous even when palette
  colours repeat on larger boards. Tapping a marked cell again unmarks it;
  the partner is unmarked only when its stored owner also matches the
  selected circle — a partner reassigned to a different circle is preserved.
- **Cross out** marks an edge as a known non-wall with a diagonal × in a
  neutral ink — visually distinct from the solid wall bar, the orange
  symmetry guide, the green complete-region shading and the red error tone.
  A cross never removes a wall: crossing an edge that holds a wall is
  refused with an explanation. Drawing a wall on a crossed edge clears the
  contradictory cross in the same undoable action. Crosses are not mirrored.
- **Erase notes** removes a cell ownership mark or an edge cross without
  touching walls.

Notes are pure annotations: they never affect the solver, rules, complete-
region shading, hints, Check or completion, and never consult the hidden
solution. Walls and notes commit as one coherent immutable snapshot through
history and persistence — one action or gesture is one undo/redo, and every
drag draft is a fresh deep copy so complete-region shading recomputes on
every pointermove. Notes persist in the same Galaxies snapshot as walls
(an optional `notes` field alongside `walls`; malformed note entries are
ignored individually without losing valid walls, wall-only legacy saves load
with empty notes, and a cross that contradicts a drawn wall is dropped on
both load and write — the wall always wins). Clock- and hint-only flushes
merge counters without replacing the most recent committed walls and notes
across tabs. Reset clears notes and walls together. A confirmed solve
starts a new, empty generation. In Ownership mode edge pointer events are disabled so
cells receive every tap outside the centres; cell targets sit below edges
and centres in DOM order. The mode picker renders as a board-width tiled
surface matching the gameplay toolbar's surface, border and radius, with
equal-width single-line buttons: four across whenever every label fits at
its natural size without wrapping, falling back to a 2×2 grid below the
container-query breakpoint (23rem) where four across would be too tight.
Container queries (not viewport media queries) drive the fallback because
the workspace width also depends on viewport height. Options meet the 44 CSS
pixel minimum at every width without shifting the board, and on-board number
badges scale with the cell but never below 8px for legibility at 320px on a
9×9 board. Mode-specific status messages take priority over the mirroring
hint for Cross out and Erase notes, since crosses are not mirrored. See the
[light](screenshots/galaxies/phone-working-notes-light.png) and
[dark](screenshots/galaxies/phone-working-notes-dark.png) phone examples,
[desktop](screenshots/galaxies/picker-desktop-light.png) and
[320px](screenshots/galaxies/picker-phone-320-light.png) picker layouts,
[browser regression tests](../app/e2e/galaxies.preview.ts) and
[daily persistence tests](../app/e2e/galaxies.daily.spec.ts).

### Nurikabe island inspection

Tapping a fixed number clue — pointer, Enter or Space on the focused clue, or
a screen-reader click — toggles a read-only inspection of its orthogonally
connected explicitly marked land in [Nurikabe](../app/src/components/NurikabeStage.tsx).
The island's cells gain an outline and a faint tint, and a count line below
the board shows marked against target; unknown cells are never counted, and
the count updates live through brush moves and undo/redo.
[inspectNurikabeIsland](../app/src/domain/nurikabe.ts) derives everything from
the player's own marks: a component holding two fixed clues reports a conflict
(double outline), exceeding the target shows a dashed error outline, an island
sealed below its target — every neighbour decided, so it cannot grow — shows a
dotted outline and reads "sealed too small", and an island at its target size
counts as genuinely complete only when no in-board orthogonal neighbour is
unmarked — at-size but still open reads "not sealed yet". Outline shape and
the count chip's border carry the state, not colour
alone, and the clue's accessible label announces the live count. Inspection
mutates no move, time, hint, history or saved progress; tapping the same clue
again stops it, another clue switches it, and Reset clears it. Brush dragging,
clue immutability and the locked lesson cell-selection inspection are
unchanged. On the interactive grid, touch gestures are reserved for game
input: browser panning is disabled and a board-local non-passive touchmove
listener prevents native movement when the browser still dispatches it.
Page scrolling and browser zoom remain available outside the board.
See the [phone example](screenshots/nurikabe/island-inspection-light.png).

### Queens challenge preview

Open `#/preview/queens/challenges` directly and use the Challenge picker.
A link such as `#/preview/queens/challenges?board=queens-challenge-v1-2`
opens a specific board. Missing and unknown IDs open the first.
The separate development-only `#/preview/queens?board=15` catalog retains
its numbering, V4 hints and unsaved visits.

The three [screened challenges](queens-challenges.md) use the regular marks
stage. Only here, after V4 runs out of moves, Hint can exclude a cell
that leaves three rows, columns or regions with no compatible triple.
Expand **Supporting deductions** for the remaining cells and conflicts.
Hint assumes the current entries are right. Check uses the local exact
solver separately. Unfinished progress, timers and hints live under
`daily-puzzles.queens-challenge.v1.<id>`, outside daily backups. History
lasts one visit. A solve clears the attempt without a daily result,
streak, share or leaderboard submission.

### Star Battle challenge preview

Go to **How to play → Star Battle → Try three 10×10 Star Battle challenges**,
or open `#/preview/star-battle`. Choose a board below the grid. A shared
link such as `#/preview/star-battle?board=star-preview-v1-2` opens that
challenge. Missing and unknown IDs open the first board.

All three boards use the regular marks stage, including live quotas and
group marking. Hint uses the public rules. Expand **Supporting deductions**
to see the cells that make a placement necessary or impossible. Check is
separate and uses the app's local exact solver. See the [phone layout](screenshots/star-battle/challenge-phone.png),
[expanded desktop proof](screenshots/star-battle/challenge-proof.png) and
[challenge evidence](star-battle-joint-pair.md#unranked-star-battle-challenges).

These versioned Star Battle IDs opt into preview saves in the marks
stage. Unfinished progress, elapsed time and shown hints resume under
`daily-puzzles.star-preview.v1.<id>`. Undo and Redo last for one visit.
Completion clears that attempt without recording a solve, streak or leaderboard
entry. Auto-mark starts from the player's preference and changes in a preview
do not update it.

### Star Battle live quotas

Star Battle boards in [PuzzleStage](../app/src/components/PuzzleView.tsx) opt
into live quotas on the [marks board](../app/src/components/InteractiveBoard.tsx):
dot counters along the top and left edges count placed stars per column and
row, and every region's anchor-cell label becomes a live `n/k` readout
(0/2 → 1/2 → 2/2; one-star boards label every region 0/1 → 1/1). Counts derive
from placed pieces only — marks never count and the answer is never consulted.
A met group fills every dot and gains a heavy solid underline; an over-quota
group shows one rotated-square marker in a slot that is always reserved, so an
overfull line never widens the strip or resizes the board, and the exact count
stays in the counter's accessible label ("Row 3: 9 of 2 stars placed, over
quota"). Each live label sits on a small opaque theme-surface backing, so the
count and its met/over underline keep measured contrast (WCAG-checked in the
browser suite) on every region colour — dark navy and pale sand alike — in
both themes, since region colours are theme-independent. State reads by shape
and typography rather than colour alone. The
counters sit in a frame that repeats the board's track sizing so each aligns
with its line; the frame is the column element that stays aligned with the
toolbar, the counters are readouts rather than tap targets, and the board keeps
its square geometry on narrow screens — an extremely overfilled row or column
leaves cell size, board box and strip width unchanged at 320px. Inside quota
frames the piece and the corner label scale with the cell (container queries),
and tight cells align pieces bottom-right so the anchor label never collides
with the marker on the smallest 9×9. Queens and the locked lesson boards never
pass the prop and keep their exact previous UI, and both published variants
(8×8 and 9×9) are covered. See the [phone example](screenshots/star-battle/quotas-met-light.png)
and [browser regression tests](../app/e2e/live-feedback.spec.ts).

### Star Battle direct group marking

Star Battle boards in [PuzzleStage](../app/src/components/PuzzleView.tsx) use
the same direct-clue pattern as Tracks and Tents. When a row or column holds
exactly its quota of placed stars and still has empty cells left, its edge
quota counter on the [marks board](../app/src/components/InteractiveBoard.tsx)
becomes a button — tap it, or focus it and press Enter, to mark the group's
remaining empty cells as one undoable move through
[markStarBattleGroup](../app/src/domain/game.ts). The button keeps the
readout's exact footprint (same dots, same strip width), so a group becoming
actionable never moves the board; the affordance is a faint accent wash that
deepens on hover, plus a focus ring. Below-quota groups still need their
unknowns and over-quota groups are already wrong, so their counters stay inert
readouts; a met group with no empty cells left also stays a readout. Eligibility
is decided by the transition itself — the same function the stage runs — so the
board can never offer an action that does nothing. The transition preserves
every manual mark, placed star and fixed cell, and returns the same state object
for a no-op so no history entry or progress write occurs. Counts derive from
placed stars only, never marks and never the answer.

Regions work differently because a region's quota badge sits inside a gridcell:
nesting a button there would intercept cell clicks, and making the cell itself
do double duty would break normal editing. Instead, when a region is met with
empty cells left, its anchor-cell badge gains a subtle accent ring and the
cell's accessible label advertises the shortcut — focus the anchor cell and
press **M** to mark the region's remaining empty cells. This is the compact
accessible equivalent; pointer-only players can still mark cells individually.

After a counter action empties the group's remaining cells, the counter reverts
from a button to a readout and focus returns to the grid's roving cell, so
Ctrl/Command+Z and redo work immediately from either the counter or the grid.
A narrow key handler on the marks-board wrapper catches history keys that the
InteractiveBoard grid never sees (the counters sit outside the grid), and stays
out of the way when the event originated inside the grid. Queens never receives
the `onMarkGroup` prop and keeps its exact previous UI; auto-mark still covers
only touching neighbours. On a narrow phone the counter strip is smaller than
the 44 CSS pixel toolbar target — the documented grid-density exception — and
browser zoom remains available. See the
[browser regression tests](../app/e2e/solving-aids.spec.ts).

### Trio challenges

At `#/preview/trio`, **Choose a board** offers three unranked challenges
after the five original boards. Challenges use versioned IDs and keep
progress and hint totals separate. Only these boards extend stalled
direct deductions by counting an equal pair as two slots or none.
See [Trio challenge qualification](trio-challenges.md) for proof,
measurements and replay commands.

### Trio line-counts inspection

[TrioStage](../app/src/components/TrioStage.tsx) renders a **Line counts**
toggle below the board that opens a deliberately restrained panel: a Row/Column
segmented selector, a compact responsive grid of bare line numbers (R1–R9 or C1–C9,
44px targets wrapped according to available width), and a single
status strip that shows the three symbol/count chips for the selected line
only. Chips never appear on the line-number buttons, so the panel stays quiet
next to the board. A small badge dot on a line button hints at its worst state
— a filled dot when any symbol is exactly met, a ring when any is over — so
attention can be directed without opening every line. Counts derive from
entered symbols and fixed givens only; notes are candidates and never count,
and the answer is never consulted. [trioLineSymbolCounts](../app/src/domain/trio.ts)
is the pure read behind every button and chip. In the status strip, a symbol at
exactly three shows a met chip with a heavy solid outline; more than three shows
an over chip with a dashed error outline and a strikethrough count — state reads
by shape and typography, not colour alone. Every control is a ≥44×44 touch
target. Selecting a line highlights its cells on the board with an outline;
selecting the same line again, pressing Escape, or closing the panel clears the
inspection. The panel is purely informational: it never edits the board, moves
the brush, toggles notes, commits a double-tap or writes history, and opening
or closing it writes no progress. When the board becomes solved the panel reads
as closed and the toggle disables, so an open panel never lingers over a
finished puzzle. Browser tests prove no overflow or button overlap at 320, 390,
768 and 1280px widths. See the
[phone example](screenshots/trio/line-counts-light.png).

### Deferred follow-ups

Two optional aids were scoped out of this batch and remain as follow-up tasks:

- **Trio opt-in candidate fill.** An explicit, undoable action that fills
  plausible candidates from public rules and current entries — never the
  solution, never guessing, never silently removing manual notes. Deferred
  because `editTrio`'s note-restriction logic is deeply coupled to placement
  gestures; a safe explicit fill needs its own scoped design rather than
  reusing the gesture path.
- **Star Battle scratch capacity shading.** A separate optional scratch layer
  that counts capacity without touching persisted game state. Deferred because
  it would require broadening the shared persisted marks state, which is out
  of scope for a game-specific aid.

### Sudoku digit-first entry and candidate filling

The shared [Sudoku stage](../app/src/components/SudokuStage.tsx) (Sudoku and
Killer Sudoku alike) offers two explicit opt-ins alongside the unchanged
cell-first default.

**Digit-first mode** is a `Digit first` toggle in GameTools, persisted as a
versioned preference record (`daily-puzzles:sudoku-preferences`, read
defensively, cell-first when absent or unrecognised, inside the backup
envelope). While on, the keypad digits arm a digit (`aria-pressed`, announced
in the mode status line) instead of entering it: tapping a cell places the
armed digit as one undoable move per tap, tapping a cell already holding it
erases it again, and a cell holding a different digit is left untouched with
an explanation — group entry never overwrites an existing entry. With Notes
on, taps toggle that digit's note instead. Givens, solved boards and the
Erase key keep their cell-first meaning, and the double-tap note confirmation
is cell-first only. Every placed or given digit equal to the armed digit
keeps the existing match wash and row/column line highlight (the board's
optional `scanDigit` prop overrides the selected-cell digit; lessons never
pass it). Keyboard: digits arm and disarm, Enter or Space places the armed
digit in the focused cell, Escape puts it down, Delete erases, and
Ctrl/Cmd+Z undoes as always. The armed digit itself is transient; only the
mode persists.

**Fill candidates** is a separate explicit GameTools action backed by
[fillSudokuCandidates](../app/src/domain/sudokuFill.ts). It writes candidate
notes into empty, editable, still-unnoted cells only — manual notes, givens,
placed values and excluded cage combinations are preserved verbatim — as one
undoable history entry, and a no-op (nothing to fill) returns the same game
object, so it records no history and writes no progress. Every elimination
derives from public information only: placed digits in the shared
row/column/box peers, and for Killer the cage rules the existing code already
supports — no repeated digit in a cage plus the published combination lists
(`killerCombinations`) filtered by the digits already placed in that cage.
The hidden solution is never consulted; domain tests assert the certified
solution digit survives in every filled mask on fresh and mid-game boards.
**Bounded limitation, deliberate:** cage feasibility is evaluated per cage
against placed digits only — constraints are not propagated between cages or
through empty cells, so filled notes can be wider than a full solver's
candidates — and a cage whose placed digits are already contradictory (a
repeat, or no published combination contains them) contributes only the
always-safe no-repeat rule rather than eliminating everything. A cell with no
public candidates stays unnoted rather than gaining an empty note set.

All four tools in both Sudoku families live in the existing GameTools row (no
new action bar). Tool labels never wrap inside their buttons
(`white-space: nowrap`) and rows break by container width, never by font
metrics. Below the container-query breakpoint (24rem) explicit percentage
flex bases produce balanced 2+2 rows that each fill the board width, never an
orphaned lone button. Above it the content-based auto basis fits every label
across on one row — safe because 384px carries headroom over the widest
measured four-label sets across common fallback fonts (Verdana-metric 341.3px,
Courier-metric 369.7px), so the sum of every label's min-content always fits
and no greedy-wrap orphan band exists at any common font. Percentage bases
floored at 44px keep every target at the minimum, and min-content floors keep
long labels unclipped. The browser suite asserts computed label scrollWidth
against content width, single line boxes, balanced row structure (no orphan
rows), target sizes and page overflow at 320/390/iPad/short-desktop/wide-
desktop widths for both families in both themes, plus dedicated font-override
passes (Verdana, DejaVu Sans, Courier New) that simulate wide Linux CI fallback
metrics across boundary widths, alongside the light/dark theme checks. Notes
ride the existing progress format, so saves, reloads, undo/redo, the timer and
offline play are unchanged. See the
[light](screenshots/sudoku/digit-first-390-light.png) and
[dark](screenshots/sudoku/digit-first-390-dark.png) digit-first examples, the
[filled Killer candidates](screenshots/sudoku/fill-candidates-killer-390-light.png),
and [browser regression tests](../app/e2e/sudoku-digit-first.spec.ts).

### Killer cage inspection

Selecting a cell inside a Killer cage shows one compact, board-width
[KillerCageInspector](../app/src/components/KillerCageInspector.tsx) tile
between the board and the keypad on phones, and above the keypad in the
controls column on larger screens. The closed one-line summary names the cage
total, the remaining sum, the empty-cell count and the number of actually
feasible digit combinations; a native `<details>` disclosure expands to the
feasible combination list and per-cell candidates. A nested Full sets
disclosure inside the same tile opens the complete published combination
list (reusing the lesson [KillerCombinations](../app/src/components/KillerCombinations.tsx)
component) for crossing out sets and resetting them. There is no separate
toolbar toggle or second panel. The selected cage's cells carry a clear accent
highlight (`data-cage-selected`) whenever a single cage is selected.

Every number derives from public information only: the cage's published
total, the player's placed digits, and the shared row/column/box peer rule,
using the same enumeration math as the hint engine
([killerCageFeasibility](../app/src/domain/killerSudoku.ts)). Notes are
optional hypotheses and never constrain the result; the hidden solution is
never consulted. Contradictory entries (a repeated digit, an exceeded or
mis-totalled cage sum, or no feasible combination given peer constraints)
are named inline in the summary rather than hidden. Contradictory and
complete cages keep the Full sets disclosure available; its cross-out
controls are disabled only when the whole puzzle is solved.

Cross-outs are stored as full original combination masks in
`excludedCageCombinations`, never as remaining/feasible masks, and use the
existing per-cage reset and undo/redo history. The inspector is keyed by cage
so switching cages resets its disclosures, and a multi-cage selection removes
the tile entirely rather than showing stale readouts or acting on the wrong
cage. A cross-cage sum inspector was evaluated and deferred as not obvious
enough to justify the complexity.

Inspection is purely derived state: selecting cells, expanding the readout
and reading combinations record no history, spend no hint and write no
progress. Undo/redo of actual entries updates the inspection to match the
restored position. See the
[collapsed](screenshots/sudoku/cage-inspection-390-light.png) and
[expanded](screenshots/sudoku/cage-inspection-expanded-390-light.png)
examples and [browser regression tests](../app/e2e/killer-cage-inspection.spec.ts).

### Killer Rule-of-45 hints

After visible conflicts, cage feasibility and direct placements, Killer
[Hint](../app/src/domain/killerFortyFiveHints.ts) can use the fact that each
row, column and box totals 45. Subtract the cages wholly inside the unit to
find the total of the crossing cells inside it (innies). Add all touching
cages and subtract 45 to find the total outside (outies). Hint names the
unit and crossing cages, shows the arithmetic including placed digits, and
highlights one target separately from the evidence. Supporting deductions
explain how the subtotals limit the target's candidates.

The scan considers up to two crossing cages per unit. It discards capped
enumerations. It prefers a forced placement, then a proven notes reduction,
then the usual cage candidates. Notes can suppress redundant advice but
never prove a digit. A demonstrated impossible subtotal reports a free
conflict. If nothing useful remains, Hint stalls without charge. Only Check
verifies entries against the solution.

Current daily generation requires direct-logic completion. The new hint
did not fire on the recorded correct-play prefixes. Consistent use on
harder dailies would require a separately reviewed generator change.
See the [proof checks and benchmark](killer45-prototype-results.md) and
[production page regression](../app/e2e/killer45-hint.spec.ts). The harder
sample is served only by the test.

## Help

[Layout tests](../app/e2e/gameplay-layout.spec.ts) pin action availability.
Ten families offer Hint; nine also offer free Check. Check reports whether
committed entries agree with the verified answer. Showing a specific mistake
spends a hint. Working notes and transient selections are excluded.

| Family | What to expect |
| --- | --- |
| Queens and Star Battle | [Public-rule hints](../app/src/domain/checkedHints.ts) use only placements, crosses and published rules. Visible contradictions identify the rule and supporting cells, without charging a hint or revealing which entry is wrong; a stall also costs nothing. Check alone verifies entries against the unique solution and offers a separately labelled, paid correction. [Queens v4](../app/src/domain/queensPressure.ts) adds single-group and paired exclusions after earlier deductions stall. [Star Battle reasoning](star-battle-joint-pair.md) includes arrangement exclusions and bounded contradiction proofs. |
| Train Tracks | Counts, connections and line arrangements. Check treats `?` as committed track with shape undecided. Legacy and sized boards remain playable. |
| Trio | Balance, runs and adjacent relations. Notes are candidates. When entries violate a visible rule, Hint names the specific row, column, run or clue and highlights the evidence cells; deduction-chain contradictions trace back to the entries responsible. Contradictions are uncharged. |
| Tents | Tree options, line counts and matching. Check tents and grass, ignore highlights. When marks violate a visible rule, Hint names the touching pair, over-full line, stranded tree or blocked arrangement and highlights the evidence cells. Contradictions are uncharged. |
| Sudoku and Killer Sudoku | Check digits, ignore notes. Hint is pure deduction from visible clues and committed entries — it never consults the solution. A visible row, column, box or cage conflict reports the specific cells involved, uncharged. Check owns solution verification; its explicit Show-mistake reveal is labelled as verification, not logical proof. Candidate explanations and supporting steps, with cage deductions for Killer. Selecting a cage cell opens one inspection tile for remaining sum, empty cells, feasible combinations and per-cell candidates (public entries only, notes ignored), with Full sets inside the same tile for cross-outs that save with the puzzle. Optional digit-first entry and an explicit, undoable Fill candidates action (public peers and cage totals only) — see above. |
| Nurikabe | Check land and sea against the verified answer (answer-directed, separate from Hint). [Hints](../app/src/domain/nurikabeHints.ts) are public-only: visible contradiction evidence (2×2 sea pools, merged clues, over-size or sealed islands, area bounds, disconnected sea and clue-less land beyond all clue area budgets) with exact named kinds and highlighted support cells, then connectivity, island shapes, halos, reachable-area and cross-island arc-consistency deductions, then bounded what-if proofs whose named contradiction chains expand under Supporting deductions. No exact solver is consulted; residual positions return an honest uncharged stall. |
| Galaxies | Check compares walls with the verified solution; its paid mistake reveal stays separate. [Teaching hints](../app/src/domain/galaxyLogicHints.ts) use public clues only, with target/support highlights and grouped expandable proofs. Only proven draw/erase actions cost a hint; stalls and conflicts are free and have no Apply action. |
| Published Word Paths | [Explained hints](../app/src/domain/wordTeachHints.ts) enumerate bounded local candidate sets from public board state: a forced word when only one path fits a remaining length slot, a forced cell when a letter appears in only one candidate path, or disjoint elimination when every rival path blocks all candidates of another required length. Dead-ends — including unreachable letter cells and mutually exclusive slot candidates — are explained without charge. When no teachable conclusion exists, the hint stalls uncharged and offers a clearly-labelled word reveal (not an explained hint) as a separate action. No Check. A valid word can block completion. |
| Horse Enclosure | Neither action. [Submit and optimal reveal](enclosure.md#optimal-solution-reveal-and-rankings) are separate. |

Applying an offered deduction is undoable. Hint coverage varies by family
and position. [Measured hint walks](hint-quality-lab.md) describe their
sample. A matching lesson can open from a hint. On return, restore the same
hint without another charge only if the saved position and hint still match.
[Return state](../app/src/lib/hintReturn.ts) uses memory and sessionStorage.
Lesson completion and achievements are separate from puzzle stats.

## Play clock

[usePlayClock](../app/src/lib/usePlayClock.ts) accumulates monotonic intervals.
Visibility, blur/focus and pagehide/pageshow settle play without waiting for
the periodic save tick. Normally the page must be visible and focused. On
iPhone/iPod visibility governs because focus can remain lost after Safari tab
overview. Time in that overview may count. Onboarding pauses the clock.
Leaving for a lesson unmounts play and clears visit-local history.

Total time and shown hints survive Reset. The optional Since reset value
(`attemptElapsedMs`) follows the current attempt and pauses with the total.
Completion freezes time. Shares and ordinary rankings use total time, with
hints ranked first. [Enclosure](enclosure.md) ranks the first submission by
area then time, independently of later personal improvements.

## Qualified Tents previews

The existing `#/preview/tents` route appends three held-out deep-qualified
10×10 boards ([tents-preview-qualification.md](tents-preview-qualification.md))
after the original nine previews. Immutable IDs `tents-preview-10`–`12`
and numeric aliases `?board=10`–`12` resolve to the same boards; original
numeric options `1`–`9` keep their order and values, and the new boards sit
under **Qualified · Unranked** with an explicit solver-only qualification
note. Each entry carries its study provenance in shipped JSON while the
parser reads only board fields; answers stay in the measurements report.
The real Tents stage runs without a daily puzzle, saves separately under
`daily-puzzles.tents-preview.v1.<board.id>`, and does not write daily stats,
streaks or leaderboard submissions.

## Persistence and backup

Family progress readers in [lib](../app/src/lib) validate snapshots against
their board. Preview saves use separate identities. Where
[progressMerge](../app/src/lib/progressMerge.ts) applies, concurrent writes
keep maximum total time and hints, with board and attempt time together from
the latest snapshot. This does not merge move sequences.

[Published Galaxies](galaxies.md#daily-integration) stores each attempt in
IndexedDB and queues edits and final clock saves in localStorage. The first
visit adopts a valid legacy board once. If an older tab later changes its
copy, the player can keep the current board or download the older copy and
import it in Stats. A stale or unsaved tab pauses and offers a download before
reload. Restoring a moves file replaces just that attempt. If storage is
unavailable, restore access before reloading. Saving a Galaxies solve and
importing solve history require Web Locks.

[Stats](../app/src/lib/stats.ts) keeps first solves by ID. Passport and
[optional challenges](../app/src/lib/challenges.ts) derive from history.
Challenges use local solve dates, including archive solves. Weeks start
Monday. Replaying a puzzle adds no credit.
[Personal progress](../app/src/lib/personalProgress.ts) derives from the same
history, on the stats page only: a recent median per game, level and board
size (minimum sample, sample count shown, most recent solves only).
Comparisons never mix families, levels or sizes; a record whose id names no
known variant is excluded rather than merged into a known mode, and Horse
Enclosure is excluded because its score is enclosed area, not time.
Everything is read locally; nothing is sent anywhere and rankings are
untouched.

**Treat a Stats export like a credential.** [Backup v1](../app/src/lib/backup.ts)
captures portable `daily-puzzles` data, including
unfinished games, solves, lessons, onboarding, preferences and any stored
anonymous leaderboard session and participation. Transfer privately and
import only trusted files. Downloads, sessionStorage and server data are
outside the envelope. A customization-only file transfers preferences separately.

Export reconciles pending Galaxies work and writes current attempts under
their existing v1 keys. Unclaimed archive saves remain in the file. Internal
receipts, queued commands, generations and obsolete copies stay local. An
unreadable store prevents a full export. Galaxies import validates each board
against its download or the published puzzle. A missing puzzle offline leaves
that attempt unchanged and the import reports a partial restore.

Import merges solve history, preserving existing first solves. Other supplied
keys overwrite matching keys, even newer ones. Omitted keys remain. A legacy
array imports stats alone. Storage refusal can leave a partial restore.
This is a manual transfer, with no background synchronization.

## Region colours

Regions used to be coloured `regionId % palette.length`, which knew nothing
about where the regions were. Two near-identical swatches could end up sharing
an edge — `#219ebc` and `#2a9d8f` are 0.068 apart in OKLab, `#f4a261` and
`#eaac8b` 0.046 — and against a shared border they read as one shape.

`lib/colours.ts` keeps the palette exactly as it shipped and only changes the
assignment. Distance is Euclidean in OKLab, which tracks human judgement far
better than RGB does, and neighbours include diagonals, because two regions
meeting at a corner point are as easy to misread as two sharing an edge. The
assignment is then *climbed* rather than guessed: the old mapping plus one
greedy pass per palette rotation are each improved by trying every colour for
every region until nothing helps, and the best result wins. A single greedy pass
is not enough — how many colours a region must avoid depends on how many
*distinct* colours its neighbours hold, and three neighbours on three swatches
can rule out nearly the whole palette.

Candidates are ranked on three things in order: clearing a minimum distance of
0.2 (over four times the worst pair the old mapping could place side by side),
then using more distinct colours, then the narrowest border. The second term is
why a solved board still gets eight colours for eight regions rather than the
three that a pure contrast objective settles for. Reuse survives on denser
boards, where it is free: a player identifies a region by the cells around it.

**When the climb cannot clear the floor, an exact search does.** Climbing is a local
search: it recolours one region at a time and keeps only changes that improve the score,
so it cannot step past a configuration where every single-region change makes something
else worse. The first day that proved it was `2026-10-04`, published by the nightly
pipeline — the climb settled on a touching pair 0.19988 apart against a floor of 0.2,
which failed the suite and blocked every deploy. A backtracking search, assigning
most-constrained region first and preferring an unused colour, found a valid assignment
in nineteen steps, so the floor was never the problem: the search was.

It only runs when the climb has already failed, and that is deliberate. Handing it a
board the climb handles would repaint days people have already played, for no gain — the
colours exist only to tell touching regions apart, and where that already holds there is
nothing to improve. A step budget bounds it regardless, so a board pathological enough to
exhaust the search costs time rather than hanging the page; `colours.test.ts` measures
the densest board the app can build (8×8 in 2×2 blocks, 16 regions) at about 11ms.

`colours.test.ts` asserts the floor against **every committed puzzle** rather
than a fixture, so a palette edit that quietly reintroduces two look-alike
swatches side by side fails there instead of in front of a player. That is also
what caught the `2026-10-04` board, and both that day's assignment and an older
one are pinned, so neither can drift.

The *piece* is not coloured per region, though the palette would justify it: the same
span that stops `#1a1a1a` working on `#023047` means a piece that adapts to its cell
looks, to a player, like a piece that is somehow in a different state — and the first
time one appeared light, it read as a mistake. So the piece is one fixed white with a
thin dark outline, identical in both themes and on every region. The outline is load-
bearing rather than decorative: a flat white reaches only 1.37:1 on the pale sand
`#e9c46a`, and the dark edge carries it there at 13.85:1, while the fill carries the
dark end. Worst case across all sixteen regions, one or the other clears 4.6:1, and
`colours.test.ts` asserts that for every colour in the palette — plus that the outline
really is applied, since without that check the two tokens could pass every test while
the stylesheet stopped using one of them.

The cross-out mark does still take its colour per region, because unlike the piece it has
no outline to fall back on. Choosing by a luminance threshold is what used to pick it,
and that failed on half the palette: a mid-red cannot clear 3:1 against a mid-tone region
however it is chosen, and against `#b56576` a red has to be at or below luminance 0.033 or
at or above 0.7, with every comfortable red in between. So `#b3261e`/`#f87171` left 8 of
the 16 regions short, as low as 1.58:1.

The two inks are now a near-black red and a pale one, and the choice is made by
*measuring* — whichever contrasts higher against this background — so the guarantee is
simply that the better of the two clears 3:1, which `colours.test.ts` asserts for every
region in the palette. Worst case 4.08:1. The cross is therefore darker than it was on
most cells; that is the cost of the guarantee, and the × glyph still carries the meaning.

### Region outlines (opt-in)

Region fills are chosen so touching regions never share a look-alike colour
(see above), but colour is still the only thing marking a boundary. The
Customization page therefore offers **Region outlines**, a single compact
checkbox — "Outline regions on Queens and Star Battle boards" — that draws a
contrasting line on every cell edge bordering a different region or the outside
of the board, so adjacent regions stay distinct even for a player who cannot
tell two fills apart. The distinction stops depending on colour alone: each
region reads as a closed shape.

The option lives in the existing customization store
(`lib/customization.ts`, key `daily-puzzles:customization`) as an optional
`regionOutlines` boolean, default off. The version stays 1: a save that
predates the field parses as off, and a parser that predates it ignores the
field, so old backups and old builds stay compatible in both directions.
Customization export/import carries it (a non-boolean value is rejected), the
full Backup v1 envelope captures it with every other `daily-puzzles*` key, and
`applyStoredAppearance` re-applies it after an import. It is a preference, not
puzzle state: progress, undo, timers and scores never read it.

The rendering shares the marks board rather than forking it. Queens and Star
Battle both play on [InteractiveBoard](../app/src/components/InteractiveBoard.tsx),
so one code path covers both games (and their lesson and preview boards):

- `lib/regionEdges.ts` derives, once per board, which of each cell's four edges
  border another region or the outside. Both sides of an internal boundary are
  flagged, because each cell draws its own edges in an ink chosen against its
  own fill — a line that contrasts with one region cannot be guaranteed to
  contrast with its neighbour.
- The board renders `region-edge-top/right/bottom/left` classes on the cells
  **always**; whether any line is drawn is decided by the stylesheet alone,
  gated on the root `data-region-outlines` attribute that
  `applyCustomization` sets at boot, on every save, and after a backup import.
  Toggling the option therefore never re-renders or re-lays-out a mounted
  board, and the classes let the browser tests assert boundary geometry
  independently of the option.
- The lines are 2px inset `box-shadow` layers in `App.css`, composed with the
  existing selection/hint ring through custom properties so a cell that is both
  a boundary and selected or a hint target keeps every layer (the transient
  ring paints first, over the lines, as its own shadow did before). Inset
  shadows cost no layout: cell boxes, board box and quota strips are
  pixel-identical with the option on or off, which the browser suite asserts at
  320px, 390px and desktop.
- The ink is `regionEdgeInk` in `lib/colours.ts`: the same near-black and white
  the placed piece uses (`--piece-outline` / `--piece`), chosen per region fill
  by measured contrast — the better of the two always clears 4:1 on every
  palette colour, asserted in `colours.test.ts`. Region colours are
  theme-independent, so the guarantee holds in light and dark alike; the
  browser suite re-measures it in the real browser in both themes.

Star Battle's live quota labels sit on their opaque theme-surface backing and
paint above the lines, so counts, met/over underlines and edge counters keep
their measured contrast with outlines on; the browser suite asserts the backing
stays opaque, the text contrast, and that the anchor label never overlaps the
piece marker. Conflict, hint and focus outlines paint above the region lines,
and the click-cycle, drag-paint, keyboard and undo interactions are unchanged.

See the [desktop light](screenshots/queens/region-outlines-desktop-light.png)
and [dark](screenshots/queens/region-outlines-desktop-dark.png) examples,
the [390px comparison](screenshots/queens/region-outlines-mobile-light.png)
against [outlines off](screenshots/queens/region-outlines-off-mobile-light.png),
the [Star Battle quota example](screenshots/star-battle/region-outlines-quotas-light.png),
and the [browser regression tests](../app/e2e/region-outlines.spec.ts)
(`playwright.region-outlines.config.ts` runs them on preview port 4201 with one
worker).
