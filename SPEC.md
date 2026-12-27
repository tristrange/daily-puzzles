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

## Galaxies practice

The development-only [Galaxies preview](docs/galaxies.md) at
`#/preview/galaxies` includes two introductions and certified 7×7 and 9×9
practice boards. Draw boundaries around connected galaxies with one centre
and half-turn symmetry. Keep the whole board editable, allowing smaller grid
targets on narrow screens. Tapping a circle explains symmetry and toggles
mirroring. Mark circles red for walls within their certified galaxies. Hint
highlights one correction or missing wall. Finish automatically on a valid
partition. Shading, persistence, the clock and
daily results remain out of scope for this preview.

A daily integration exists behind `galaxies.enabled = false` in
`conformance/id-cases/manifest.json`: a `-galaxies` id suffix, a schema
(`board.size` + `board.centres`), a candidate activation day of 2027-01-04,
alternating 7×7/9×9 boards, and separate bound solution assets under
`solutions/galaxies/` for hints and check. The publisher, verifier, app
stage, progress persistence, stats and sharing are implemented and tested;
the daily route is gated by the published flag and the chooser/archive
exclude the family while disabled. Owner playtesting decides challenge
criteria and activation. No release date is promised.
