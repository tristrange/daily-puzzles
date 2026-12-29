# Published puzzle contract

## Identity and schedule

The [ID manifest](../conformance/id-cases/manifest.json) owns suffixes,
activation dates and archive starts. A filename is the complete ID plus
`.json`. A bare calendar date denotes Queens. Parse and construct IDs with
[dates.ts](../app/src/domain/dates.ts) and the engine
[rulebooks](../engine/src/queens_engine/rulebook.py). Family suffixes alone
cannot construct every variant. For example, use `2026-10-21-killer-sudoku-hard`.

The [app registry](../app/src/domain/games.ts) and engine enable every
[listed family](../README.md#games). The current schedule has 17 boards per
day. Train Tracks, Sudoku and Killer Sudoku each have three independent slots.
The other eight families have one each. Discover historical slots by date.
Backfills can precede launch. The archive begins 2026-09-26, with Horse
Enclosure available from 2026-10-12 and Galaxies from 2026-09-26. Preserve
legacy unsized 7×7 Tracks alongside named sizes where both exist.

## Validation and replay

1. The [JSON schema](../schema/puzzle.schema.json) requires `id`, `type`,
   `seed`, `generatorVersion` and `board`. It constrains shape and fields
   per family. The generated ID pattern cannot validate a calendar date.
2. [Python](../engine/src/queens_engine/puzzle.py) and
   [TypeScript](../app/src/domain/puzzle.ts) check semantics such as board
   dimensions, clues and identity. Browser downloads must match the requested ID.
   [Conformance cases](../conformance/README.md) pin shared expectations.
3. The registered rulebook owns the recipe, verification and daily IDs.
   Replay with the recorded version and seed, retaining old algorithms and
   vocabulary. Matching bytes or matching implementations alone cannot prove
   [solution guarantees](../SPEC.md#play-and-publication).
4. Puzzle definitions omit solution arrays. Enclosure stores an optimal score.
   Its [separate witnesses](enclosure.md#optimal-solution-reveal-and-rankings)
   bind to the exact board. Protect published definitions and witnesses together.

Queens v4 uses the same date IDs and marks envelope. It admits sizes
9–11 and omits the historical difficulty band. Archive verification checks
the [version boundary](engine.md#daily-queens-v4) separately from parsing.

Word Paths V1–3 require distinct lengths. The [inactive V4 recipe](../engine/README.md#prospective-word-paths-v4-inactive)
uses the same fields and V3 acceptance vocabulary. V4 permits up to 12
length entries with repetitions. Each entry consumes one distinct spelling.
A choice is identified by its spelling and cell set. Reordering equal-length
words or tracing the same spelling over the same cells leaves the cover
unchanged. All active cells must be covered exactly once. The general grid
model supports small test boards, while V4 generation requires all 36 cells
of a 6×6 board.

Keep family-specific rules in their own validators and solvers. Queens and
Star Battle share region constraints. Routes, word covers, cage sums and
area optimization require different reasoning. When changing a contract,
update both readers, the manifest and relevant fixtures together, check the
schema pattern and [verify replay](pipeline.md). Keep preview IDs and progress
outside the daily namespace. See [design history](history.md) for alternatives.
