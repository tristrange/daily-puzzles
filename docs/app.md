# The app

The player-facing half: routing, board interaction, hints, stats and sharing. React and TypeScript in [`app/src/`](../app/src), served as a static site with no server behind it.

Sections are prefixed with the milestone they came from (M5, M6, …); the table is in the [journal](journal.md#milestones).

## The app shell

The app is a static React SPA with no server, so it routes with `HashRouter` — a URL like
`#/archive/2026-09-30` works on any static host without rewrite rules. Three shapes of
route:

- `/` — today's puzzles, where "today" is the *player's* calendar day.
- `/archive` — the list of published puzzles, using a metadata index generated from
  `public/puzzles/` at build time. It defaults to seven dates, newest first; players can
  change the count, order and date range. The chosen view is in the URL, so refresh,
  Back and the puzzle page's All puzzles link keep it. The shown window's puzzles are
  still downloaded for offline play. If the index is unavailable, the app probes files.
- `/archive/:id` — a specific puzzle by id.

Route pages are lazy chunks; the landing page stays in the entry chunk so the first
choice appears without waiting for the play screens. The optional Supabase client is
further scoped to a pathless `LeaderboardGate` around the puzzle, Star Battle and
leaderboard routes. Home, Archive, Stats and Rules never mount the leaderboard provider,
and the SDK is not in their route chunks. The offline worker still precaches every
emitted chunk, so the SDK may arrive in the background after install; it is not parsed
until a gated route needs it, and an installed route still opens offline.

`puzzleOfToday(date, tz)` is the seam between the engine's date-keyed files and the
player's clock:

```ts
puzzleOfToday(new Date('2026-09-30T22:30:00Z'), 'Asia/Tokyo') // '2026-10-01'
puzzleOfToday(new Date('2026-09-30T22:30:00Z'), 'America/Los_Angeles') // '2026-09-30'
```

It is a pure function of an instant and an IANA zone, resolved through `Intl` rather than a
hand-rolled UTC offset, so a player near a date line never guesses which day they are owed.
Puzzle ids are validated as real calendar days (`2026-02-30` is rejected) before they are
even fetched, and every file the app reads is passed through the same JSON schema +
`Board` validation as the engine uses.

A page cannot call that pure function once and forget the clock: a tab open across
midnight would keep yesterday's puzzle. `lib/useToday.ts` seeds state from
`puzzleOfToday`, re-arms at the next local midnight, and rereads the clock on visibility,
focus and pageshow so a throttled background timer cannot leave a stale day. Each reread
resolves the browser's current time zone again, so a device that moves zones does not
advance the day at the old zone's midnight. Home, Archive, Stats, Leaderboards and the
Star Battle shortcut all use it; fetched results are tagged with the day they belong to,
so a rollover shows loading rather than yesterday's cards under the new date.

A week of sample puzzles (`2026-09-27`..`2026-10-03`) is committed so the archive had
content before the pipeline existed; `tools/publish.py` now keeps it filled from a cron.

## The landing page

With two puzzles a day, the site's first question is which one to play, and the old
answer — render today's Queens board at `/` — made that decision for the player. `/` is
now a chooser: one card per game, each linking straight to its board under `/archive/:id`,
so choosing costs one click and the daily `/star-battle` shortcut disappears from the nav
because the chooser is now what the nav's "Today" means.

Nothing about the chooser assumes today is complete. The publisher writes a companion
after the Queens board, so a day mid-publish has one file and not the other; `probePuzzles`
reports a miss per id instead of rejecting, and the absent card says *Not published yet*
with no link, rather than the whole page failing over one absent file. A solve already
recorded for today turns that card's action into *Play again*.

Valid unfinished daily attempts show *Resume · time*, including an independent
action for each Train Tracks size. Completed results keep replay priority. Home
loads the existing progress readers after showing the cards, preserving their
board fingerprints and validation without putting the Word Paths dictionary in
the entry bundle. A failed read leaves Play available. Preview saves are separate;
no storage format changes are needed. Cards use a minimum width to keep the
longer actions readable, with one column on phones.

The two family names lived in three copies — share text, archive and stats — which is
three places to forget a rename, so they now come from one table in `domain/games.ts`.

## How to play, and the counts it needed

Writing the rules page surfaced a display gap rather than a rules question. The engine has
always enforced region capacity — `solver.py` reads it off `Board.region_capacity` so the
solver and the validator cannot disagree — but `InteractiveBoard` never drew it. For Queens
that costs nothing, since every region holds exactly one. For Star Battle it hid the puzzle's
defining constraint, and it made an honest tutorial impossible: the page would have had to
describe a number that is not on the screen.

Each region's count is now drawn in its top-left cell, the first cell of the region in
row-major order, which is also where the genre puts it and where it does not collide with the
marker in the middle of the cell. Only counts above one are drawn. Printing `1` in all 64
regions of a Queens board would be 64 numbers saying nothing, so Queens renders exactly as
before, down to the byte in its cells' accessible names; Star Battle gains the digit and, in
each cell's label, the region it belongs to and what it owes.

The tutorial itself is at `/how-to-play`. Its one job is to correct an assumption rather than
recite a genre: **this app's Queens is not the puzzle most people meet under that name.** A
region holds exactly one piece *and* no two pieces touch, not even diagonally — the
no-touching rule is shared by both games and enforced by the same solver. A player arriving
from a familiar Queens loses to that second rule unless it is written down.

Every claim on the page was verified against a running board rather than assumed: the click
cycle, dragging, right-click, all eight keyboard bindings, auto-mark being off by default, a
drag counting as one undo step.

Auto-mark is off by default, and stays off until someone asks for it: auto-mark draws
conclusions, and a cross the player did not draw is an answer they were given rather than one
they reached. Once asked for, the choice is remembered — it is a preference about how someone
plays, not a decision about one board, and re-asking every day would be a small daily tax for
no reason. It is stored like the theme choice, in one namespaced key that parses to `false`
for anything unrecognised, so a value from a future version cannot quietly start drawing
conclusions nobody consented to.

## Gameplay layout and controls

Daily puzzles and playable previews share a stage. Use these conventions for new
games, including Galaxies. Keep the title and metadata directly above gameplay.
First-entry onboarding still owns focus and pauses the clock until dismissed.

- Size one column for the board and [GameplayToolbar](../app/src/components/GameplayToolbar.tsx).
  Count the outside clues in Tents and Train Tracks. Apply height limits to both
  elements together. The Word Paths answer list and desktop Sudoku keypad can
  sit alongside this column. Allow vertical scrolling on short screens.
- Show the tabular timer and applicable hint count, then Undo, Redo, Reset,
  Hint and Check in that order. Omit unavailable actions. Word Paths has Hint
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

## The board and the hint engine

M6 turns the static region poster from M5 into the playable board. `game.ts` holds the
player's state — which cells hold a queen and which are marked out — as pure transitions
(`toggleQueen`, `toggleMark`, `clearCell`), and computes `conflicts` between placed
queens. Rule precedence there is row > column > region > touch, so a pair is reported
under the most specific rule: two queens that share a region *and* a row are called a row
conflict first.

`hints.ts` is a port of the **pure-logic half** of `deduce.py` (the singles, intersections
and subsets passes, in that exactly order) with two differences:

- it stops at the **first** firing instead of running to a fixpoint, and
- it starts from the player's live queens and marks, so nothing about the puzzle's
  solution is ever sent to the browser.

The answer is pinned by the `hint-cases/` conformance suite, which both languages assert:
Python replays its own rules from the same player states and must agree with the app's
hint. Because the fixture cases cover every rule — including a mid-game state where the
**subset** pigeonhole is genuinely the next forced move, which no empty board can ever
produce — the app's hint cannot contradict the engine that rated the puzzle. A hint is
either `place a queen here` or `mark this cell dead`; a contradictory queen set is caught
by `conflicts()` *before* the rules run, because a poisoned candidate state would produce
nonsense.

Pure rules can still stall on a Star Battle board. `checkedHint` then calls the trial
fallback in `hints.ts`: with the independently verified unique solution in hand, it
assumes the opposite of one cell's true value, runs the forced rules from there, and
looks for a contradiction. When one is found the hint reports that chain — "if a star
were here, the region ... would run out of cells" — so the player can follow the proof.
When no single assumption refutes itself, a bounded depth-first search proves one dead by
exhausting its continuations. The fallback is Star Battle-only; Queens boards are
logic-gated at publication and cannot stall.

The board itself is a semantic ARIA grid: `role=grid` over `role=row`/`role=gridcell`,
with a roving tabindex (exactly one cell in the tab order) and full keyboard play —
arrows to move, Enter/Space to place or take back a queen, `X` to mark, Delete/Backspace
to clear, `H` for a hint. Screen readers get a per-cell label (`Row 3, column 4, marked`)
and a visually hidden `aria-live` region carries hint and conflict announcements, so a
keyboard-only player drives the board end to end. Hints outline the target and
supporting cells differently, with matching accessible labels. The rule that
finds the move also captures the explanation and remaining counts, so multi-star
reasoning describes the live position. Conflicting pieces glow red until resolved.

Queens, Star Battle, Trio and Train Tracks share `HintPanel`: requesting a hint changes no cells;
Apply move uses the ordinary history and solve path. Escape/Dismiss returns focus
to Hint, and the location button returns to the target. Stable explanation props
keep timer renders from stealing focus. Board edits and Undo/Redo dismiss stale
hints. Queens/Star Battle use `checkedHints.ts` before the pure deduction rules:
first check misplaced pieces, then crosses blocking required pieces. A contradiction
opens a generic warning without a cell location, highlight or hint charge.
Show the mistake reveals one correction and counts/persists one hint; Apply move
then clears that cell. Dismiss/Escape and board edits clear the warning.
The bounded row search independently proves a unique solution and caches it per
board in memory. A zero/multiple-solution board or exhausted budget produces no
hint or accusation. Revealed correction copy explicitly names this solution check;
Apply clears only that cell through normal history. Ordinary play still shows
only local conflicts, and the shared engine/app deduction contract is unchanged.
New Star Battle publication and manual generation require the app's hints to finish
the initial board, and `npm run check:star-hints` replays every committed star
board the same way.

Train Tracks uses `trackHints.ts` instead of the marks deduction port. A cell's
domain contains empty or one of six track shapes: a cross fixes empty, ? excludes
empty, and a shaped track fixes its ends. Only the two given endpoints may leave
the board. Row/column counts, reciprocal connections, line arrangements and
avoiding closed loops narrow domains to a fixed point. If these stall, a single
hypothetical occupancy or shape may be ruled out by an explained contradiction.
It does not search complete routes. A contradiction detected in the player's
entries suppresses hints.

Each restriction records its reason and earlier evidence. The first restriction
representable by a cross, ? or forced shape becomes a hint with its prerequisite
steps. Apply checks the original game identity and records one move. The panel
discloses that player tracks and crosses are assumptions. Shown hints persist
in the existing v1 progress object; absent counts from older saves mean zero.
They are retained through Undo/Redo and Reset and included in the first solve and
its share text. New Train Tracks publication and manual generation require the
actual app hints to finish the initial board; the low-level versioned generator
and replay still verify uniqueness independently.

## The game loop

M7 adds what makes the board a game. `placeQueenAutoMark` mounts X marks on everything
the placed queen rules out (using the *same* elimination set the hint engine simulates,
so the visible board and the engine never disagree); `Auto-mark on` makes that the
default placement. Win detection is reactive: the state is solved the moment it holds
`size` queens with no conflicts, which freezes the timer, locks the board and announces
the time.

Every placement, mark and clear is a pure state transition pushed onto a 100-entry undo
stack — a button and Ctrl/Command+Z pop it. Because the history stores whole states
rather than inverse actions, undo is exact even for an auto-mark sprawl. The timer is
zero-cost to the engine: it counts only while the puzzle page is visible and focused,
and freezes at the solve instant; there is no server to check with, so the only clock that matters is the
player's.

Unfinished Queens and Star Battle attempts are saved by `lib/marksProgress.ts` under
`daily-puzzles.marks-progress.<id>`. The snapshot holds the pieces, crosses, shown
hints and elapsed milliseconds behind a version and board fingerprint, so a board
republished under the same date cannot resume stale moves. A reload restores the
board, hint count and clock, but not the undo history. A solved snapshot is cleared,
and storage denial leaves the board playable with a warning.

## Local stats

M9 records what this browser has finished. There is no account and no server, so a solve
is written to `localStorage` the moment it happens and never revised afterwards — the
whole feature is a list of facts plus arithmetic over them, and the arithmetic is in
`app/src/lib/stats.ts` as pure functions that touch no globals, so the interesting part
is testable without a browser.

Two decisions are worth knowing:

- **The first solve of a puzzle is the one that counts.** Replaying a puzzle leaves the
  record alone rather than overwriting it, because "when did you first get this" is what
  a streak is answering -- and because a second attempt at a puzzle you have already
  solved is played knowing the answer, so its time would flatter the record. The banner
  says so when it happens ("your first solve still counts") rather than silently ignoring
  the attempt. A duplicated or hand-edited file cannot invent a longer streak either: a
  repeated id keeps its earliest `solvedAt`.
- **An unplayed today does not break the streak.** A streak counts back from yesterday
  when today is still unsolved, so the number does not read zero every morning and become
  something a player stops looking at.

The Stats page retains the all-games overview and uses its game picker for a
per-game summary and recent solves. Each summary shows solved count, average and
fastest time, hints used, and current/best streaks across all recorded first
solves, before the recent list is limited to ten. Sudoku's level filter and Train
Tracks' size filter narrow both the summary and recent solves. They default to all
levels/sizes; Original includes legacy Train Tracks boards without a size suffix.
The selection is kept in the URL, and changing games clears it. The all-games
overview and backup/clear controls always cover the entire history. Streaks count
consecutive puzzle dates for the selection, with each date counted once even when
several variants were solved.

`mostRecentSolves` orders by `solvedAt`, not by puzzle id. The records themselves are
sorted by day, which is what the arithmetic wants, but "recently solved" is a statement
about the player: finishing an older archive puzzle today is the most recent thing they
did, and sorting by its date would file it at the far end of the list.

Hints are counted when one is *shown*, not when one is asked for: a request with nothing
forced to say is not help, and counting it would make the stat a measure of nerves.

Stored data is treated as untrusted, like the theme's. Every field is checked rather than
cast, so a truncated write or a record from a future version drops that one record
instead of putting `undefined` in the middle of a streak calculation — and the rest of
the history survives.

**It can be deleted.** A feature that keeps a record of what you have played has to offer
a way to forget it — on a shared machine the history outlives the session, and a streak is
the sort of thing a player may simply want to start over. `clearStats` removes the key
rather than writing an empty list, so a cleared player leaves no artefact of having had
one, and it touches nothing else: the theme lives under its own key, and losing a
preference you set once because you cleared your solves would be its own small betrayal.
The control takes two clicks and says plainly that it cannot be undone, because it cannot
be — and the outcome is announced, since the page swaps to its empty state in the same
render that needs to say so.

The storage wrappers in that module are the only code in `lib/` that touches a player's
data, and they are covered directly: a `localStorage` stand-in exercises reading, writing,
a value that cannot be parsed, a store that throws on *access* as private browsing does,
and clearing.

## Share text

The last M9 item. Finishing a puzzle offers **Copy result** and **Copy with solution**.

**The default does not contain the board.** That is the whole design. A daily puzzle is
only worth sharing because a friend has not done it yet, and a share that prints where
the pieces went has already done their work for them — it is the opposite of a
challenge. Wordle gets away with a grid because the grid encodes *feedback*; ours encoded
the *answer*. So the plain share carries only what describes how the solve went: the
puzzle and its size, the time, the hint count, the streak, and a link. None of that gives
the puzzle away, and `share.test.ts` asserts the text contains no run of cell glyphs at
all — a grid is exactly the sort of thing that otherwise gets added back as a nice touch.

The board is still there, behind a button that says what it is, for showing a solution to
someone who has already finished it or who asked for one. It is a separate function taking
the board and the pieces rather than a flag on the first, so the spoiler has to be asked
for by name and the default cannot grow one by accident.

The text is built by pure functions in `app/src/lib/share.ts`, because the shape of the
output is the part worth testing: a time that reads the way the timer reads, a link that
opens the same puzzle, and a board that is `size` rows of `size` cells when — and only
when — a board was asked for.

Three decisions that are not obvious:

- **The link is built from where the app is actually served.** It puts the route after
  the `#` — the app routes on the hash, so `https://host/app/archive/2026-09-30` would
  be the site root and quietly show *today's* puzzle — and it takes the sub-path from
  Vite's `BASE_URL`, the same value `puzzleUrl` uses to find puzzle files, so a share
  link and a puzzle fetch cannot disagree about where the site lives. A project page on
  GitHub Pages is served from `/<repo>/`, where the origin alone would drop the
  repository. It links to the archive entry rather than the daily route because a share
  is most often read later, when "today" is a different puzzle.
- **Empty cells are black squares, not white.** Both cell glyphs are the same emoji
  family and the same advance width — measured, not assumed, since a mismatch shears
  the whole grid — but a white square is invisible on the light background chat
  clients default to, and a share that has lost its empty cells reads as scattered
  dots. The failure box in the app previews the text on a light background for the
  same reason.
- **A failed copy shows the text instead of pretending.** `navigator.clipboard` is
  absent outside a secure context and can be refused, so there is a fallback to
  `execCommand`, and if that fails too the text appears in a selected, read-only box
  to copy by hand. A copy that silently fails is the worst kind: the player walks
  away believing they have something to paste. Both outcomes are announced, not just
  shown on the button.

## Playing with a mouse

The keyboard was the first interface and it still is: every action has a key,
and a click is a convenience rather than a rule the keyboard has to pay for. A
left click therefore cycles a cell through **empty → mark → piece → empty**,
which is the shortest path to the two things a player does most — cross a cell
out, and commit to a cell — without ever needing a modifier. Right-click keeps
its old meaning of toggling the mark directly, so muscle memory from the first
build still works.

Pressing and dragging paints marks across every cell the pointer crosses, which
is how you cross out a row in one motion instead of eight clicks. The stroke
takes its direction from where it started: begin on a cell that is already
marked and it erases for its whole length, begin anywhere else and it marks.
Re-dragging along a stroke you did not mean is therefore the correction, rather
than hunting for Ctrl+Z. A press that never leaves its cell is a click and
cycles as above.

**A stroke never touches a piece**, in either direction. Dragging out a run of
exclusions should not un-place a queen on the way, and nothing about the gesture
says that it might, so `paintStroke` refuses both of its targets: the `mark` one
that paints a cross, and the `empty` one an erase stroke carries — guarding only
the first left an erase stroke sweeping pieces off the board just as
destructively. A stroke that crossed nothing but pieces therefore changes
nothing, and so adds no undo entry. Pieces are still removed by clicking one,
which cycles it away, or by the keyboard's clear: both are deliberate acts on a
cell the player aimed at, unlike passing over one.

Undo granularity is the part worth stating plainly. Painting a cell is live
feedback, but the board reports the whole *gesture* to the view rather than the
individual cells: the view snapshots on `onGestureStart` and pushes exactly one
history entry on `onGestureEnd`, with a click applying its cycle from the
pre-press snapshot. So one drag across eight cells is one Ctrl+Z, and eight
clicks are eight.

Pointer events do the work rather than mouse events, with
`document.elementFromPoint` to find the cell under the cursor — touch implicitly
captures the pointer to the first cell touched, so the event target is not the
one being painted. `touch-action: none` and `user-select: none` on the board keep
a stroke from turning into a scroll or a text selection.

## Theme

The app follows the operating system by default, which for anyone whose machine
switches at dusk is the behaviour they want and never have to think about. The
header adds a three-way control — **Auto**, **Light**, **Dark** — for anyone
who would rather pin it, and Auto stays the default rather than becoming a
"system" mode you have to opt back into.

What is stored is the *choice*, not a resolved light or dark value, and that one
decision removes most of the code. `data-theme` is set to `system`, `light` or
`dark` and the stylesheet does the rest: `color-scheme` on the root decides
which side of every `light-dark()` pair is used, so the app carries **one** set
of values rather than a light block, a dark media query and a dark override. The
alternative needs the dark values written twice, and two copies of a palette are
exactly the kind of thing that silently drifts apart. `color-scheme` also keeps
scrollbars and form controls in step, which swapping colours alone would not.

Nothing listens for OS changes, because nothing needs to: with the attribute
absent or set to `system`, the media-query behaviour of `color-scheme` keeps
tracking the OS on its own. A stored value that no longer parses falls back to
`system` rather than leaving the app in a theme it has no colours for, and
`localStorage` access is wrapped because private browsing throws on *read*, not
just on write.

A small inline script in `index.html` applies a pinned choice before the first
paint, so a player who has chosen dark does not get a flash of white while the
bundle loads. It only writes an explicit choice — with nothing stored the
attribute is left absent, which already means Auto.

Region colours are deliberately independent of all this. The board picks its
glyph ink per region rather than per theme, because the palette spans light sand
to near-black and neither theme's fixed marker colour is readable on all of it.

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

## Word Paths hints

`domain/wordHints.ts` enumerates adjoining dictionary paths, then finds one
non-overlapping cover of the remaining word lengths. Accepted words stay fixed;
an unfinished trace is ignored. It uses the board's frozen vocabulary version,
not just the familiar generation pool. Compact bit positions represent at most
18 active letters, including on blocked grids whose cell indices exceed 31.
A 50,000-state budget bounds path and cover search. Exhaustion is distinct from
an exhaustive dead end; only the latter recommends undoing an accepted word.

The shared HintPanel shows one starting cell, then one additional letter and
position per explicit request. It never changes or submits a trace. Accepted
words, Undo, Redo and Reset clear the panel; trace edits leave its still-valid
suggestion available. H opens it, its location focuses the start, and Escape
returns focus to Hint. Numbers identify the revealed continuation order.

Each revealed letter counts as a hint. The count survives Undo/Redo, Reset and
reload, flows into first-solve results and shares, and stays isolated between
preview and daily attempts. `wordProgress` retains its storage keys, version and
board fingerprint; old snapshots without a hint count read as zero. No stored
answers, published puzzle changes, new dependencies or network calls are needed.

## Tents hints

`tentsHints.ts` keeps the direct adjacency, non-touching, line-count and
single-tree deductions. It also enumerates one row or column's arrangements,
retaining only those that meet its count, keep tents apart, permit distinct-tree
pairings for placed tents and leave each tree a possible tent. Agreement across
all surviving arrangements proves a tent or grass cell. An impossible line
suppresses hints and produces the existing general contradiction warning.

Parsed boards have at most ten cells per line, bounding this comparison without
searching full-board solutions. The shared `hasTentsMatching` helper checks
partial pairings; the frozen generator, published boards and saved formats are
unchanged. Explanations list small sets of remaining positions in separate steps,
and highlight the line plus tree/tent evidence used to reject arrangements.
Player tents and grass remain assumptions. Apply, Undo/Redo and hint counting
use the existing stage flow; a stall still reports no deduction without guessing.

## Daily Train Tracks sizes and saved boards

From October 14, 2026 the daily chooser groups Small 8×8, Medium 10×10 and Large
12×12 under one Train Tracks card. Each link has its own published/solved state.
The full ID names the route, archive entry, result share and first solve; the
family remains `train-tracks`. A response carrying another ID is rejected.

`lib/trackProgress.ts` saves unfinished pieces, Cross/Maybe notes and elapsed
milliseconds under the full ID. A version and board fingerprint protect against
stale or malformed snapshots; givens cannot change. Saves occur on edits, timer
updates and page exit. Revisiting resumes only active play time. Undo remains
visit-local. Solving clears the unfinished snapshot; replay starts fresh and
never replaces the first-solve record. Storage failures leave play usable and
show a warning after an actual failed save.

## Sudoku preview

`/preview/sudoku?board=1` lazily loads three original 9×9 boards, with Easy,
Medium and Hard selected below the board. The dedicated Sudoku domain validates
givens and completions by rows, columns and boxes. Its bounded exact checker is
independent of logical hints; shared candidate fixtures verify the Python and
TypeScript deduction rules. No answers are imported into the runtime bundle.

Cell-first keypad/keyboard input, notes, Clear notes, visit-local Undo/Redo and
confirmed Reset reuse existing controls and history. Preview saves use
`daily-puzzles.sudoku-preview.v1.<id>` plus a board fingerprint; malformed saves
are ignored and completed saves removed. Time counts active play. Reset and
history preserve hint counts. Sudoku never writes daily Stats or leaderboards.

Hints ignore manual notes as evidence. They show a dependency chain and supporting
cells, then optionally apply a number or candidate restriction. Incorrect entries
first produce a free general warning; revealing one mistake counts a hint and
offers an undoable erase. Search exhaustion produces no accusation or guessed
hint. Controls sit beside the board on desktop and above/below it on phones.

Sudoku hints lead with the final deduction and remaining candidates. Earlier
dependencies are available in Supporting deductions, with consecutive peer
checks grouped into one candidate summary. The full proof still ignores manual
notes. Entering a number removes that digit from peer notes through the shared
`editSudoku` path, including hint placements; history saves the combined move.
Erasing does not recreate notes. Selecting a filled digit highlights all matches
and their rows/columns below the selected cell's visual emphasis. Save keys and
fingerprints are unchanged, so existing preview attempts resume normally.


## Daily Nurikabe and practice boards

`/archive/YYYY-MM-DD-nurikabe` loads one original 7×7 board per date from October 12,
2026. The family registry supplies Today, Archive, Stats and leaderboard choices.
The stage reuses the preview's sea shading, optional land dots, direct rule-based
completion, focus timer, latest-attempt timer, history and confirmed Reset.
No browser solver or hidden answer is used. Nurikabe currently has no hints or
human difficulty label.

Daily attempts use `daily-puzzles.nurikabe.v1.<id>`. The original preview prefix
`daily-puzzles.nurikabe-preview.v1.<id>` and `[size,clues]` fingerprint remain
unchanged. A first daily solve clears its unfinished save, records Stats and
optionally offers that result to its leaderboard. Replays retain the first result.
Result sharing omits the board; the explicit solution share includes the sea/land
grid. Preview solves never enter those daily paths.

The first 18 daily files cover October 12–29. The offline Python launch certificate
checks their exact unique solutions, replay and symmetry diversity. Domain tests
map Python `sea=0, land=1` answers to browser `sea=1, land=2` marks.
Unmarked land cells can remain without explicit dots.

## Technique lessons by game

`/learn` lists Sudoku and Star Battle with separate completed exercise counts.
`/learn/sudoku` groups the existing 15 exercises into five techniques, ordered from
medium to hard teaching patterns. `/learn/star-battle` groups 12 exercises into
last space, fill remaining spaces, locked spaces and group reservation. The order
moves from introductory to more involved ideas, without rating individual puzzles.
Each technique has three exercise links and its own completion count.
`/learn/sudoku/:lessonId` and `/learn/star-battle/:lessonId` open exercises directly.
Exercises link to their own course, and courses link to All games. Existing Sudoku
exercise URLs, prepared notes, IDs and certificates are unchanged.
Learn is also linked from Today and the Sudoku rules. These are prepared positions
for practising one deduction, rather than full timed puzzles.

Each original board in `app/src/data/sudoku-lessons.json` has an independent Python
certificate in `docs/measurements/sudoku-lessons.json`. The app replays its existing
deduction engine until the teaching step, preserving the notes established before
it. The JSON groups exercise IDs, seeds, givens and clues under each technique.
The first exercise retains its original board and ID, with a solid target and
dashed pattern cells. Exercises two and three initially show only the target.
Show a clue reveals their pattern cells and cue. A correct answer or Show
explanation also reveals the pattern. Only a correct answer marks completion.
Try again hides a practice clue, and navigating between exercises resets temporary
state. Next exercise stays within the technique. Sibling links let players choose
any exercise directly.

Hidden pairs highlight the two cells reserved for the retained digits. The target
belongs to that pair and keeps the solid outline. Naked pairs and triples highlight
every pattern cell, including a cell that shares no removed digit with the target.
The original triple exercise uses three different two-digit note sets in one column.

From `engine/`, run `uv run python -m tools.sudoku_lessons` to recompute all 15
certificates and compare them with the committed report. `--write-report` refreshes
the report after every position passes exact uniqueness, deduction replay and
pattern checks. The command uses committed givens and performs no seed search.

Completion uses the separate `daily-puzzles:sudoku-lessons:v1` browser key. Stored
values are restricted to known exercise IDs. Original completions remain valid,
and each added exercise has its own ID. Blocked storage leaves the exercise
usable and reports that completion was not saved. Daily progress, Stats, clocks
and leaderboard submission are outside the lesson flow. The lazy lesson chunk and
its embedded boards join the existing offline shell cache during production builds.

### Star Battle positions and proof

`app/src/data/star-battle-lessons.json` owns the ordered techniques and their frozen
exercise positions. Each descriptor includes source puzzle ID, fixed hint-baseline
index, geometry, placed stars, crosses, exact target action and rule, clue, and a
capacity witness. Basic unavailable spaces already have crosses, including spaces
that touch a prepared star or belong to a full group. The app reruns `firstHint`
and rejects a changed target instead of silently selecting a different move.

The locked `InteractiveBoard` permits keyboard inspection while refusing edits,
hints, history and pointer painting. A learner chooses Place a star or Mark X for
the outlined target. Check answer starts disabled. Only a correct Check saves
completion. Reveal shows the deduced move without completion. Try again clears the
answer and optional clue, and sibling navigation resets temporary state.

Guided examples show source groups and their remaining demand. Reservation clues
also name the home groups and their summed remaining capacity. A disclosure lists
candidate coordinates and individual group counts. These values come from the
frozen witness, independently checked against the displayed state. The explanation
counts remaining stars rather than equating stars with the number of groups.

From `engine/`, run `.venv/bin/python -m tools.star_battle_lessons` to compare the
fixed catalog with `docs/measurements/star-battle-lessons.json`. The certifier checks
exact uniqueness, source provenance, every star and cross, the exact first forced
move, and an independently reconstructed capacity witness. It counts at most two
solutions before reading the single solution. Full answers remain in the offline
review report, outside runtime imports. Neither verification nor tests search for
seeds, scan the archive for examples or regenerate hint baselines. `--write-report`
refreshes the report only after all twelve exercises pass.

Star Battle completion uses `daily-puzzles:star-battle-lessons:v1`. Sudoku keeps
`daily-puzzles:sudoku-lessons:v1` and its original flow. Both course summaries count
only known, distinct IDs. Storage failures leave the exercise usable. No lesson
changes daily puzzle progress, stats, clocks or leaderboard state.

## Shared focused-play clock

All daily games and their previews use `usePlayClock`, including daily Nurikabe and its previews. It
accumulates monotonic time only while the document is visible and has focus.
Blur, focus, visibility and page lifecycle events settle the interval immediately;
a periodic tick updates the display and existing saves. Losing focus pauses time
even when the puzzle remains visible beside another application. Returning to
focus resumes the same attempt; completion freezes the exact duration.

Display, saved progress, solve records, shares and leaderboard submissions all use
that accumulated duration. A confirmed Reset establishes a private baseline for
the secondary Since reset timer. Both times pause and freeze together. Undo/Redo
restore the board without changing either timer. Progress keeps its keys and
version, with optional `attemptElapsedMs` metadata that also travels through the
first solve and publication queue. Leaderboards display known attempt times in
parentheses and still rank by hints, then total time. Earlier totals and solved
records remain as recorded; historical reset times cannot be reconstructed.
