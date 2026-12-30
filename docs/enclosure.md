# Horse Enclosure

Daily generation uses v1 before 2027-01-02 and the approved v4 recipe thereafter. The [v4 evaluation and rollout plan](enclosure-m44.md)
records the approval gate, benchmark, preview and deployment sequence.

The horse moves through orthogonally adjacent grass. Water and player walls block
movement. Reaching a geometric edge cell means escape and a score of zero.
On classic boards the enclosed score is the horse's reachable grass component, including its own
cell. Walls and disconnected pockets never score. Players may use fewer walls
than their budget; different optimal layouts are equally valid.

The pure Python and TypeScript rules share fixtures in
`conformance/enclosure-cases/`. The exhaustive Python oracle is bounded and is
intended for small test boards, not daily generation.

## Unranked V5 terrain playtest

Run `npm run dev` in `app/` and open one of these paths after the local
origin. The experimental route is development-only. Its default remains V4
and `?recipe=3` still opens the earlier set. V5 has no daily dispatch.

| Board | Size | Walls | Maximum | Direct link |
|---|---:|---:|---:|---|
| Switchback | 12×12 | 11 | 54 | `#/preview/enclosure-experimental?recipe=5&board=switchback-v1` |
| Marsh | 14×14 | 12 | 68 | `#/preview/enclosure-experimental?recipe=5&board=marsh-v1` |
| Narrows | 15×15 | 12 | 84 | `#/preview/enclosure-experimental?recipe=5&board=narrows-v1` |
| Fork | 16×16 | 17 | 118 | `#/preview/enclosure-experimental?recipe=5&board=fork-v1` |

Try a first enclosure before looking at the optimum. Which walls would you
move to reach a second cherry or keep a bee out? Does the far shore justify
the walls it takes to secure? **Save best** stores a local practice best and
unlocks a read-only comparison. Switching boards updates the link and
restores each attempt separately. No daily result, streak or rank is recorded.

The [fixed boards and witnesses](../conformance/enclosure-cases/v5-playtest.json)
use the existing preview storage format with reserved IDs
`2000-05-01-enclosure` through `2000-05-04-enclosure`. Keep each versioned
link, ID, grid and wall list together. Assign a new link and unused ID to any
revision. The app reads these bytes directly. Seeds are provenance only.
See the [study and proof limits](enclosure-vnext-study.md#fixed-four-tile-playtest).

## Exact optimization

`enclosure_solver.solve_optimal` builds a CP-SAT model over land cells. Binary
inside/wall labels enforce the budget, protect the horse, and exclude boundary
cells from the inside. Every neighbor of an inside cell is inside or a wall.
A flow sends one unit from the horse to every other inside cell, preventing the
objective from counting disconnected enclosures. These constraints make the
inside region exactly the horse's reachable component.

Only `OPTIMAL` with an equal objective bound certifies an area. A separate flood
fill checks the returned wall witness, budget, and score. Deterministic work
exhaustion returns inconclusive; the wall-clock watchdog raises and aborts the
run. It must never cause generation to choose a different seed. Infeasibility
is distinct from a limited search. There is no uniqueness claim.

OR-Tools is pinned in the Python engine only. Browser scoring is a flood fill;
no solver or generation dependency is shipped to the app.

## Version one generation

The published recipe is 8x8, with 6–10 walls. The project's pinned SplitMix64 PRNG
generates short water channels and an interior horse. The deterministic search
tries at most 64 candidates, rejects initially enclosed layouts, and accepts only
a proved optimum of at least eight cells. Every accepted puzzle records its
optimal score, with a separate public reveal witness outside the puzzle definition. Published recipes must remain replayable when a new version is added.

The quality report measures a deterministic greedy expansion, the gap to the
optimum, feasible scores encountered by that expansion, tied expansion choices,
water components, and low-degree land cells. These are diagnostics, not calibrated
human difficulty ratings. No difficulty band is shown initially.

Run the pilot from `engine/`:

```sh
uv run python -m tools.enclosure_pilot --seeds 200 --output /tmp/enclosure-pilot.json
```

The report counts successful certifications, rejected candidates, and errors. A
watchdog failure terminates the pilot and returns a nonzero exit status.
[The recorded pilot](measurements/enclosure-pilot.json) contains five runs over
200 seeds. All 1,000 generations certified a board. Timing varies with concurrent
work on this host; it is not a portable performance promise. Seed-zero geometry
and optimum are pinned by a golden test.

## Completion and saves

A valid explicit submission records the first completion. The board remains
editable, the completion clock freezes, and later submissions may improve the
saved best score. Undo and Reset change the editable board without erasing
completion or the best result. The optimal target remains visible.

Classic daily JSON follows the existing date/seed/version envelope. The board fields are
`size`, `water`, `horse`, `wallBudget`, and `optimalScore`; cells are row-major.
Current progress is fingerprinted separately from first-completion history.
Best results retain their wall layout so loading and backup import can recompute
the score. See [backup compatibility](app.md#persistence-and-backup).

See [daily activation](#daily-activation) for launch and backfill.
The game has no hints, bonuses, portals, or editor in this version.
Its inspiration is [enclose.horse](https://enclose.horse/); artwork and copy are
original, and submissions remain improvable here.

## Optimal solution reveal and rankings

Submit and the optimal-solution toggle sit above the board. After a valid
submission, **Show optimal solution** displays a read-only solution in the same
board space, without adding a second grid or moving focus. Editing and history
controls pause while it is visible. Hiding it restores the player's attempt and
move history; revealing never submits a score or restarts the completion clock.
Players can keep improving their personal best afterward.

The grid uses the remaining viewport height on shorter screens, including when
the offline notice is visible. Controls retain 44px touch targets. The board keeps
a 224px minimum width so very short windows and larger text can still scroll.

The first submitted layout and area are preserved in `enclosureFirst`, alongside
the original completion time. The optional leaderboard uses only this result:
descending area, then ascending total active time. Equal area and time share a
rank. Improvements never replace a ranked result. Late opt-in and offline retries
use the same original area and time. Older completion records that lack the first
area remain personal history and cannot be used to invent a ranked first score.

Daily witnesses live in `app/public/solutions/enclosure/`, separately from the
immutable puzzle files. Preview witnesses are bundled in
`app/src/domain/enclosurePreviewSolutions.json`. Each version-one witness carries
the exact puzzle ID, compact board fingerprint, and sorted wall indices. Python
certifies the optimum with CP-SAT; the browser checks the board binding, wall
legality, enclosure, and target score before showing it.

From `engine/`, run `uv run python -m tools.enclosure_solutions` to fill missing
witnesses, or add `--check` for read-only corpus verification. Existing valid files
are preserved. The nightly publisher runs this step and commits its output; CI
checks completeness, canonical bytes, and certification. Puzzle downloads start a
background download of the matching witness, keeping puzzle play responsive.
The reveal control reports when its solution is available offline and warns if
the copy could not be saved. An older download needs an online visit to acquire
its witness; an unavailable witness does not prevent puzzle play.

The leaderboard database migration described in
[the setup guide](leaderboard-setup.md#upgrade-an-existing-project-for-horse-enclosure)
must be applied before deploying this feature's client and catalog sync.

[The reveal browser report](measurements/enclosure-reveal-browser.json) covers
Chromium and WebKit at 320, 375, 768, and 1280 pixels. Each scenario checks both
preview witnesses offline, daily submission followed by offline reveal, read-only
keyboard behavior, improvement to the optimum, and retention of the first area
through improvement and offline reload. Physical devices and screen readers were
not tested.

[The in-place solution report](measurements/enclosure-in-place-browser.json) checks
five viewport sizes in each browser, including 375×667. It verifies controls above
the board, online and offline viewport fit, one grid with unchanged bounds across
show/hide, keyboard focus during cached and uncached reveals, and restoration of
the player's walls. These are browser-emulated checks; physical devices and
screen readers remain untested.

## Browser verification

After [browser setup](../app/e2e/README.md), run `npm run build` and
`npm run preview -- --port 4178 --strictPort` from `app/`. In another
terminal from the repository root run:

```sh
node app/scripts/verify-enclosure.mjs http://127.0.0.1:4178 /tmp/enclosure-proof
```

The script requires `uv` and the locked engine environment to compute an independent
expected optimum. It checks native Enter/Space activation, undo/redo, fixed terrain,
preview isolation, overflow, four viewport widths, both appearances, and all palettes.
Add `--published` to check real daily JSON, submission,
improvement, frozen completion time, saved walls and offline reload as well.
The production server must use the built service worker for offline checks.

[Recorded browser results](measurements/enclosure-browser.json) cover Chromium and
WebKit emulation at 320, 375, 768, and 1280 pixels. Physical phones and screen
readers have not been tested. The first completion remains separate from the best
result; imports retain candidates for different board fingerprints until the actual
puzzle is loaded, so a stale result cannot discard the player's matching best.

## Daily activation

The family launched on November 11, 2026, with an initial corpus covering November
11–14. Thirty archived puzzles backfill October 12–November 10, making October 12
the shared availability start for the app, publisher, and verifier. Daily
publication keeps the existing three-day horizon. Terrain and horse
positions cannot repeat under rotations or reflections within fourteen days,
regardless of wall budget. Both the publisher and archive verifier enforce this.
The backfill preserves all 811 previously published puzzle files byte-for-byte,
including the four original Horse Enclosure boards.

The original launch check replayed all 799 puzzles with two workers; the recorded
end-to-end run took about 289 seconds on this host. This is an operational
measurement of one full archive run, not a speed comparison. See
[the launch report](measurements/enclosure-launch.json).
Chromium and WebKit also checked actual published JSON, submission, improvement
to the proved optimum, fixed first-completion time, current-wall reload and
offline reload. Physical devices and screen readers remain untested.

## Weighted rules (M4.3B and v4)

Experimental grids and staged v4 dailies supply `mechanics` as the sixth grid argument.
Omission or null preserves classic rules and the existing browser fingerprint.
The rules version is independent of the generator recipe and daily schema.

```json
{"version":2,"tiles":[[8,-5],[18,5]],"portal":[7,17]}
```

- Both arrays are required. Use empty arrays for unused features. Indices
  are zero-based, row-major, unique, increasing within each array, on land
  and distinct from the horse. No features overlap.
- Each tile is a permanent `[cell, delta]` with delta −5, −3, +3 or +5.
  Players can wall a tile. The horse and both portal endpoints are protected.
- A portal pair adds one undirected edge between two cells that are
  nonadjacent by ordinary movement. Ordinary exits remain available. Visiting
  either reaches both, including any boundary endpoint, exactly once.
- Escape still yields `escaped=true, score=0` and cannot be submitted.
  Otherwise score equals reachable cell count (horse and endpoints included)
  plus all reachable deltas. A −5 tile contributes −4 net. Zero and negative
  totals are valid, comparable scores. Missing optimum is null.
- CP-SAT uses the extended graph for both closure and flow. Closure forces
  reachable penalties into the objective. Unit flow remains independent of
  weight and excludes disconnected rewards. The same proof and witness
  checks apply to signed scores. Constructor bounds only check plausibility.

See [Mistral implementation handoff](enclosure-m43b-handoff.md) for the
remaining preview work and publication gate.

## Experimental v3 generation (M4.3B)

The v3 recipe (`enclosure_gen_v3.py`, `GENERATOR_VERSION = 3`) builds on v2
terrain and adds deliberately placed mechanics verified to change optimal
strategy. It supports 12×12, 14×14, 15×15 and 16×16 boards.

### Mechanic placement

Mechanics are placed using heuristics guided by the base optimal solution:

- **Bonuses** (+3/+5): placed on land cells adjacent to but outside the base
  optimal reachable region, encouraging worthwhile detours.
- **Penalties** (−3/−5): placed on cells inside the base optimal reachable
  region, creating exclusion trade-offs between area and score.
- **Portals**: placed between an interior cell in the base reachable region
  and a distant interior cell outside it, introducing remote opportunities.

### Influence verification

Each mechanic's influence is verified by solving alternate-rules variants:

- **Bonus influence**: solve without positive tiles; replay the without-bonus
  witness under full rules. Regret ≥ 3 required.
- **Penalty influence**: solve without negative tiles; replay the
  without-penalty witness under full rules. Regret ≥ 3 required.
- **Portal influence**: solve without the portal pair. Reachable count delta
  ≥ 4 required.

A mechanic with insufficient influence is rejected as decorative. For combined
categories, each mechanic is verified individually.

### Portal-aware greedy

`weighted_greedy_diagnostics` extends the classic greedy frontier:

- Portal endpoints are protected (never wallable) and forced traversal
  (reaching one reaches both).
- Boundary escape is detected during expansion.
- Missing greedy solutions return `None`, distinct from a valid score of zero.
- Area (reachable count) and weighted score are reported separately.

### Generation categories

Six categories are supported: `classic` (no mechanics), `bonus`, `penalty`,
`bonus_penalty`, `portal`, and `all`. The collection tool
(`tools/enclosure_collect_v3.py`) generates 20 boards across categories and
sizes. Larger boards (14+) use `scattered_bars` and `checkerboard` strategies
which certify faster than `fragmented_grid` at those sizes.

### Quality filters

Inherited from v2 with adjusted score range for weighted boards:

| Filter | Threshold |
| --- | --- |
| Initial reachable | ≥ 75% of land |
| Budget utilization | ≥ 75% |
| Greedy gap | ≥ 8 |
| Water components | ≥ 12 |
| Optimal area | 20–80% of land |

See [M4.3B results](enclosure-m43b-results.md) for benchmark data, the board
collection, and the production migration recommendation.

## Gameplay-polish aids (reachability feedback)

Three read-only inspection aids help players read the board without changing
game state, score, history, or the active clock. None of them persist across
reloads; all are cleared by wall edits, undo, redo, or reset.

### Reachable vs unreachable weighted tiles

On boards with mechanics, each cherry (+) and bee (−) tile carries a
non-colour reachability cue in addition to its shape mark (circle for bonus,
dashed square for penalty):

- **Reachable** tiles show a filled dot beneath the signed value.
- **Unreachable** tiles (disconnected by walls or water, not walled) are
  dimmed with a diagonal strikethrough across the mark.
- **Walled** tiles keep the wall treatment, which already hides the mark.

The accessible name states the same thing explicitly: "cherry tile +5,
reachable" versus "bee tile −3, unreachable" or "walled off". The score
breakdown (Area / Bonus / Penalty) counts only reachable tiles, so it stays
honest regardless of which cues are visible.

### Portal endpoint highlight

Tap, click, or keyboard-activate (Enter/Space) a protected portal endpoint to
highlight its matching endpoint on the board. The activated endpoint fills its
shape mark; the partner receives a double-ring outline. Activating the same
endpoint again, pressing Escape inside the board, or any wall edit clears the
highlight. The interaction is read-only: it never places a wall, records
history, or stops the clock. It works on both the interactive board and the
read-only optimal overlay.

### Escape path witness

While the horse is escaping, a **Show path** toggle (accessible name "Show
escape path") appears in the existing action row (44px touch target, no
below-board buttons, single-line label at 320px). Opting in derives one
shortest deterministic witness from the current public graph — water, walls,
horse, and portal edges — using the same neighbour order as the rules
evaluator (portal partner, then up/left/right/down). The route:

- Tints every visited cell with an accent border and subtle background wash
  (under centre marks; focus outline and portal rings are unaffected).
- Numbers each visited cell with a step badge (1 at the horse).
- Marks the actual boundary exit cell with a square badge (▸).
- Rings badges on both endpoints when the route crosses the portal.
- Carries the disclaimer "One possible escape route, not a solution."

The witness recomputes on every wall edit, hides automatically when the horse
becomes enclosed or the optimal overlay opens, and is not persisted — reload
returns to the hidden opt-in state. It never changes reachability, zoom,
undo/redo, or the score. `escapeWitness` in `app/src/domain/enclosure.ts`
implements the derivation; `isPortalHop` identifies portal crossings between
consecutive path cells. Domain tests cover blocked/water/portal validity and
escaping-versus-enclosed outcomes; browser tests cover mobile 320/390, both
themes, keyboard, touch, and the no-history/no-write guarantees.

Screenshots: [escape path 320 light](screenshots/enclosure/escape-path-320-light.png),
[escape path 320 dark](screenshots/enclosure/escape-path-320-dark.png),
[escape path 390 light](screenshots/enclosure/escape-path-390-light.png),
[escape path 390 dark](screenshots/enclosure/escape-path-390-dark.png),
[escape path desktop light](screenshots/enclosure/escape-path-desktop-light.png),
[escape path desktop dark](screenshots/enclosure/escape-path-desktop-dark.png),
[weighted tiles light](screenshots/enclosure/weighted-tiles-light.png),
[weighted tiles dark](screenshots/enclosure/weighted-tiles-dark.png),
[portal highlight light](screenshots/enclosure/portal-highlight-light.png),
[portal highlight dark](screenshots/enclosure/portal-highlight-dark.png).

## First-run walkthrough: interactive practice boards

The first-run onboarding panel for Horse Enclosure is the interactive
**EnclosureWalkthrough** (`app/src/components/EnclosureWalkthrough.tsx`), which
replaced the earlier static decorative examples. It steps through two compact
certified practice boards — a classic 4×4 and a weighted 5×5 — from the
starting position to valid, engine-scored enclosures:

1. Meet the board (horse, water, wall budget, goal).
2. Escape route — with no walls the certified witness `[5, 1]` reaches the
   top edge; any open route to an edge means escape and score zero.
3. Place walls — rehearsal placing `[1, 2, 4]`; the reachable tint shrinks
   live (14 → 9 cells) but the horse still escapes.
4. Complete the enclosure — rehearsal finishing the plan `[1, 2, 4, 11, 13, 14]`;
   the water covers two sides for free; enclosed, score 4.
5. The score objective — any valid enclosure can be submitted; the alternative
   `[1, 4, 6, 9]` validates at score 1; the taught plan reaches the optimal 4
   as one certified example, never a mandatory optimum.
6. Special boards — cherries, bees and the portal, staged only here.
7. Portal escape — the witness `[12, 7, 6, 18, 19]` exits through the portal
   (hop 6→18 marked); neither endpoint can be walled.
8. Wall the exit — rehearsal walling 19; enclosed, score 7
   (5 area + 5 cherry − 3 bee) with the live-style breakdown.
9. Cover the bee — rehearsal walling 11; the wall covers the tile and cancels
   its penalty; score 9 (4 area + 5 cherry), the board's optimal.
10. Solved — the finished plan with the tools reference.

Both fixtures are synthetic, live entirely in
`app/src/domain/enclosureWalkthrough.ts`, and are never parsed, persisted or
fetched. `enclosureWalkthrough.test.ts` certifies every quoted number against
the real engine (`evaluate`, `escapeWitness`, `toggleWall`) plus a brute-force
optimum over every wall set within budget, and proves the fixtures match no
published daily or preview board. Rehearsals place walls through the real
`toggleWall`; every tint, score and breakdown comes from the real `evaluate`.
The board reuses the live `Enclosure.css` visual language with `data-wt-cell`
practice cells so selectors never collide with the live board. All state is
in-memory: no progress, stats, ranked attempts or scores are written.

The earlier static examples (classic 4×4 and the **Special boards** 5×5 with
its explicit 5 area + 5 cherry − 3 bee = 7 caption) remain as structured data
in `app/src/domain/onboardingContent.ts`, validated against `evaluate` in
`onboardingContent.test.ts` — the walkthrough preserves that arithmetic on its
own certified weighted fixture, and a test guards that the two stay distinct
boards. The walkthrough is also replayable from How to play
(`#enclosure-walkthrough`). The once-per-family dismissal, focus management
and play-evidence suppression are unchanged.

Browser coverage: `app/e2e/word-enclosure-walkthrough.spec.ts` (first entry,
steps, rehearsals, keyboard, skip, replay, responsive 320/390/768/1440,
light/dark, 44px targets, no storage writes, no external fetches) and
`app/e2e/enclosure-tutorial.spec.ts` (walkthrough entry, weighted arithmetic,
mobile reachability, ranked-vs-best comparison).

## Ranked first result vs personal best comparison

The ranking status line below the board distinguishes the **ranked first
result** (the first submitted score and time, which is what the optional
leaderboard uses) from the **personal best** (the highest score achieved,
which improvements update). When they differ, both are shown compactly:
"Ranked: first 45 · Best: 52." When they are equal, only the ranked score is
shown. The message always states that only the first score and time count for
the leaderboard and that equal scores and times share rank — no misleading
claim about improvements affecting ranked position.

Before the first submission, the message explains what will happen: "Your
first submitted score and time become your ranked result. Later improvements
are personal best only; equal scores and times share rank." All values come
from local storage (`enclosureFirst` and `enclosureBest` in the solve record);
no external requests are made and no score semantics change.

An unused-walls warning was evaluated and rejected: the rules explicitly
permit using fewer walls than the budget, fewer walls often scores higher
(more reachable cells), and the existing "Walls left: X/Y" readout already
informs without judgment. A warning would be rule-inappropriate and
misleading.

Screenshot: [comparison after submit](screenshots/enclosure/comparison-after-submit-mobile-390.png).

## Learn course

The Learn tab hosts a Horse Enclosure course at `#/learn/enclosure` with four
techniques — read escape routes and close bottlenecks, spend walls to maximize
safe area, weigh cherries and bees, and plan around portals — each with one
guided exercise and two practices on small dedicated boards (5×5 and 6×6).
The gameplay Learn link and the first-run onboarding lesson link appear for
Horse Enclosure through the shared `PUZZLE_LESSON_PATHS` table.

Exercises pose an objective (enclose the horse; reach a score target; reach a
target within a wall limit) and accept **every** wall layout that fulfils it,
checked against the player's actual walls with the production `evaluate` —
never a matched answer key. Each board's declared optimum, objective
attainability and accepted-solution count are certified by independent
exhaustive enumeration over all legal wall subsets in
`app/src/domain/enclosureLessons.test.ts`; the efficiency exercise's wall
limit is certified exactly tight (the target is unreachable with fewer walls).
Guided exercises can show the current escape route (`escapeWitness`), suggest
one legal wall on that route (requesting a suggestion also shows the route it
refers to), compare sample plans evaluated live, and reveal one example
solution — clearly labelled as one example, read-only, and never marking the
exercise complete. Practice clues report real evidence (escape route length
and exit cell, or the score breakdown against the goal) without revealing a
solution. Completion feedback reports the score actually achieved (never the
board optimum) and says so plainly when the browser could not save it; the
completion badge then stays on the exercise until the player leaves. No move
is claimed to be uniquely forced, and prompt prose (move counts, exit edges,
portal-hop direction, tile coordinates) is verified against the derived
witness and fixture facts in the domain test.

Lesson progress persists locally under `daily-puzzles:enclosure-lessons:v1`
and travels with portable backups like other lesson keys. Saves read the
latest stored ids and add only the completed lesson, so a clear or an older
backup import is never overwritten by a stale tab. Lessons never touch daily
scores, stats or leaderboards. Browser coverage lives in
`app/e2e/enclosure-learn.spec.ts` (Chromium and WebKit at 320, 390, 768 and
1280 pixels).
