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

## Current practice preview

Run the app development server and open `#/preview/galaxies`. The route is
excluded from production. Two original, small hand-authored boards exercise
cell, edge and vertex centres. Their supplied partitions are validated in tests;
uniqueness has not been certified and they are not daily puzzle assets.

Tap edges or drag over edge controls to draw or erase. A gesture uses the initial
edge's draw/erase mode and is one undo operation. Pointer cancellation discards
its draft. Keyboard users can focus an edge and press Space or Enter.

Symmetry assistance mirrors edits around an explicitly selected centre, including
erasure. Counterparts outside the editable grid are omitted. Assistance does not
claim the selected centre owns either adjacent cell or guarantee a legal move.
The Check action validates the whole partition without revealing a solution.

This first interaction prototype has no persistence, active timer, daily results,
shading notes, hints or onboarding modal. Rules are visible below the board.
Small screens can scroll the board locally. Physical-device usability remains
unverified. Preview scope and assistance behavior are implementation choices
pending owner feedback.

## Next implementation stages

1. Playtest edge targets, dragging and explicit-centre assistance on iPhone/iPad.
   Add browser regression coverage for gestures, mirrored erasure and undo.
2. Add an exact solver with independent region validation. Count solutions up to
   two, distinguishing proven uniqueness from search exhaustion. Cross-check
   small boards with an exhaustive oracle and shared Python/TypeScript fixtures.
3. Generate original boards deterministically, certify uniqueness, and measure
   variety and explained logical solving before assigning difficulty.
4. Integrate the established timer, persistence, onboarding, optional shading,
   offline lifecycle and daily publication after the practice interaction works.

No production date, daily schema or leaderboard slot is assigned yet. Avoid
shipping the generator or solver in the browser merely to support daily play.
