# Daily Puzzles product requirements

## Play and publication

- Offer original daily puzzles and an archive on the web without requiring an
  account, server session or leaderboard participation. Keep optional rankings
  separate from local play. Client-reported results are for casual competition.
- Use the player's local calendar day. Refresh Today at midnight and on return
  without replacing an open dated puzzle. Publish ahead for time zones. Give
  each daily variant a stable ID, independent progress and a distinct result.
  Keep old links, layouts and versioned recipes replayable. See the
  [puzzle contract](docs/puzzle-model.md) and [pipeline](docs/pipeline.md).
- Prove a unique answer for each daily constraint puzzle, including a unique
  complete cover under the board's frozen vocabulary for Word Paths. For
  [Horse Enclosure](docs/enclosure.md), certify the maximum enclosed score
  and accept tied layouts. Classic scores count reachable cells. Weighted boards
  add reachable tile values and traverse paired, protected portals. Owner playtesting approved v4 on 2026-12-26; activation is scheduled
  for 2027-01-02 after backend and client rollout checks. Players can submit below optimum and improve later.
  Inconclusive search cannot certify a puzzle or justify a forced move.
- From 2026-12-26 require logic-only daily Queens at 9×9 or larger, with
  the same challenge criteria every day and no easier fallback. Require
  completion by the app's explained hints. Keep previous weekday rules for
  historical verification. Require direct deduction completion for Trio and
  level-specific solves for both Sudoku families. Keep the offline Tents
  solve and the new-board Star Battle and Tracks app hint gates. See
  [family recipes](engine/README.md).
- Separate uniqueness, supported logical techniques and human difficulty.
  Keep historical Queens bands hidden. Train Tracks sizes describe
  dimensions. Sudoku and Killer Sudoku levels are provisional and specific to
  each solver. Leave unrated boards unlabelled. See [engine evidence](docs/engine.md).

## Interaction

- Introduce an unfamiliar family on first published play across sizes and
  levels. Respect prior play or lesson evidence. Keep background controls
  inert and time paused until dismissal or lesson navigation. Preserve the
  attempt and provide keyboard dismissal, focus restoration and later Rules access.
- Use the shared GameplayToolbar for daily and preview boards. Keep Undo,
  Redo, confirmed Reset and supported Hint and Check actions in stable order.
  Keep the board and toolbar aligned, tools distinct and help below play.
  Support touch, keyboard, visible focus, accessible names and selection states,
  44 CSS pixel minimum action targets and narrow screens without horizontal
  overflow. Follow the [layout conventions](docs/app.md#gameplay-layout-and-controls).
  Board-integrated clue buttons (the met-line clues in the Tracks and Tents
  gutters) are a documented grid-density exception: a row clue stretches to
  the full row height at gutter width, and a column clue is one cell pitch
  wide and clamp(24px, pitch, 44px) tall, rather than meeting 44×44 in both
  dimensions — enlarging further would overlap neighbouring clues or shrink
  the board. Readout and button share identical geometry, with visible focus,
  and native pinch/browser zoom remains the accessibility path — see
  [the exception note](docs/app.md#board-integrated-clue-targets-and-clue-focused-history).
- Where a game supports completed-line marking, tapping a satisfied row or
  column clue marks the remaining cells; do not add a separate completed-lines
  button.
- Give honest, optional help. A free Check reports status. Revealing a specific
  mistake costs a hint. Explain deductions and allow undo of applied moves.
  A stall is acceptable. Keep [family exceptions](docs/app.md#help) explicit.

## Continuity

- Resume local attempts across visits. Keep Undo/Redo visit-local. Never refund
  total time or shown hints on Undo, Reset or reload. Reset starts a separate
  attempt clock. Pause inactive play and freeze completion time according to
  the [clock rules](docs/app.md#play-clock).
- Retain first solves for history and challenges. Count a streak day once
  across variants. Keep lessons and previews separate from daily results.
  Preserve existing saves and backup imports. Explain storage failure and
  [backup scope](docs/app.md#persistence-and-backup).
- Keep downloaded boards playable after online setup. Validate cached data,
  distinguish unavailable and corrupt content, and keep updates from
  interrupting play or discarding saves. Follow the [offline lifecycle](app/README.md#offline-support).
  Storage can be evicted. There is no automatic cross-device sync.

## Galaxies

The [Galaxies preview](docs/galaxies.md) at `#/preview/galaxies` includes two
introductions and certified 7×7 and 9×9 practice boards. Draw boundaries around
connected galaxies with one centre and half-turn symmetry. Keep the whole board
editable, allowing smaller grid targets on narrow screens. Tapping a circle
explains symmetry, toggles mirroring, and tints the largest cell-aligned
rectangle with in-board half-turn counterparts around that circle — a geometric
visual aid, not a correctness signal. A locally complete galaxy — one wholly
contained circle, half-turn symmetry, no wall ending inside it — shades
subtly from the drawn walls and public circle positions alone, never the
answer, and the shading clears on edit. Mark circles red for walls within their
certified galaxies. Hint derives a draw or erase from public clues, highlights
its target and supporting evidence, and offers an expandable, grouped proof.
Only a proven action costs a hint; stalls and collective conflicts are free,
offer no Apply button, and never select an arbitrary wall. Finish automatically
on a valid partition. Optional working notes — cell ownership
marks and edge crosses for known non-walls — are explicit mode-picker
annotations that never affect the solver, rules, shading, hints or completion.

The daily integration is live from 2026-09-26 (the universal archive start):
a `-galaxies` id suffix, a schema (`board.size` + `board.centres`), alternating
7×7/9×9 boards by date parity, and separate bound solution assets under
`solutions/galaxies/` for Check and its paid mistake reveal. Teaching hints use
only public board clues and remain available when that asset is blocked. The publisher, verifier, app stage,
progress persistence, stats, sharing and leaderboard catalog are implemented
and tested. Leaderboard submission uses the ordinary `submit_result` RPC with
no score fields.

A prospective logical-solvability publisher gate is implemented but not
activated (`GALAXIES_LOGIC_GATE_START` is `None`). When set to a date, the
publisher additionally requires the app's public-clue deduction engine to
complete a proof — validated by the independent Python checker — before
admitting a board for puzzle dates on or after that date. Earlier dates are
unaffected; published puzzles are never regraded or replaced. See
[docs/galaxies.md](docs/galaxies.md#prospective-publisher-gate-implemented-not-activated)
for the activation policy and benchmark evidence.
