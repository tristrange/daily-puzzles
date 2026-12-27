/**
 * Route drawing inference, asserted on hand-built boards whose solutions were
 * checked against the engine. The pure functions here are what the board and
 * stage layer on top of; these tests pin the geometry so the React integration
 * can stay thin.
 */

import { describe, expect, it } from 'vitest'
import { TrackGrid } from './tracks'
import {
  applyBrush,
  createTracksGame,
  CROSS,
  MAYBE,
  type TracksGame,
} from './tracksGame'
import {
  applyRouteStroke,
  directionBetween,
  extendRoutePath,
  interpolatePath,
  pieceForEnds,
  provisionalPiece,
} from './trackRoute'
import { EAST, NORTH, SOUTH, WEST } from './tracks'

/**
 * A 3x3 whose only line runs across the middle row. Same fixture as
 * `tracksGame.test.ts`: rows want 0,3,0, columns want 1 each, givens at the
 * middle row's ends. Cell indices are row-major: 0 1 2 / 3 4 5 / 6 7 8.
 */
function middleRow(): TrackGrid {
  return new TrackGrid(3, 3, [0, 3, 0], [1, 1, 1], [0, 0, 0, 1, 0, 1, 0, 0, 0])
}

/** A 4x4 open board with givens only at the two edge ends (cells 3 and 12). */
function openBoard(): TrackGrid {
  return new TrackGrid(4, 4, [1, 2, 2, 3], [1, 2, 2, 3], [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0])
}

function placed(grid: TrackGrid, pieces: readonly number[]): TracksGame {
  return { grid, pieces: [...pieces] }
}

describe('directionBetween', () => {
  const grid = middleRow()
  it('returns the compass direction for orthogonally adjacent cells', () => {
    expect(directionBetween(grid, 4, 1)).toBe(NORTH)
    expect(directionBetween(grid, 4, 5)).toBe(EAST)
    expect(directionBetween(grid, 4, 7)).toBe(SOUTH)
    expect(directionBetween(grid, 4, 3)).toBe(WEST)
  })
  it('returns null for non-adjacent and diagonal cells', () => {
    expect(directionBetween(grid, 0, 2)).toBeNull()
    expect(directionBetween(grid, 0, 4)).toBeNull()
    expect(directionBetween(grid, 0, 8)).toBeNull()
    expect(directionBetween(grid, 2, 3)).toBeNull() // wraps a row edge
  })
  it('returns null across the row boundary', () => {
    // Cell 2 (row 0, col 2) and cell 3 (row 1, col 0) differ by 1 but are not
    // horizontally adjacent — the row wraps.
    expect(directionBetween(grid, 2, 3)).toBeNull()
    expect(directionBetween(grid, 3, 2)).toBeNull()
  })
})

describe('pieceForEnds', () => {
  it('maps each direction pair to its unique piece', () => {
    expect(pieceForEnds(WEST, EAST)).toBe(1)
    expect(pieceForEnds(EAST, WEST)).toBe(1)
    expect(pieceForEnds(NORTH, SOUTH)).toBe(2)
    expect(pieceForEnds(SOUTH, NORTH)).toBe(2)
    expect(pieceForEnds(NORTH, EAST)).toBe(3)
    expect(pieceForEnds(EAST, NORTH)).toBe(3)
    expect(pieceForEnds(EAST, SOUTH)).toBe(4)
    expect(pieceForEnds(SOUTH, EAST)).toBe(4)
    expect(pieceForEnds(SOUTH, WEST)).toBe(5)
    expect(pieceForEnds(WEST, SOUTH)).toBe(5)
    expect(pieceForEnds(WEST, NORTH)).toBe(6)
    expect(pieceForEnds(NORTH, WEST)).toBe(6)
  })
  it('returns null for a repeated direction', () => {
    expect(pieceForEnds(NORTH, NORTH)).toBeNull()
    expect(pieceForEnds(EAST, EAST)).toBeNull()
  })
})

describe('provisionalPiece', () => {
  it('is horizontal for east/west and vertical for north/south', () => {
    expect(provisionalPiece(EAST)).toBe(1)
    expect(provisionalPiece(WEST)).toBe(1)
    expect(provisionalPiece(NORTH)).toBe(2)
    expect(provisionalPiece(SOUTH)).toBe(2)
  })
})

describe('interpolatePath', () => {
  const grid = openBoard()
  it('returns just the target for adjacent cells', () => {
    expect(interpolatePath(grid, 0, 1)).toEqual([1])
    expect(interpolatePath(grid, 0, 4)).toEqual([4])
  })
  it('fills a single skipped cell in a straight horizontal line', () => {
    expect(interpolatePath(grid, 0, 2)).toEqual([1, 2])
    expect(interpolatePath(grid, 2, 0)).toEqual([1, 0])
  })
  it('fills a single skipped cell in a straight vertical line', () => {
    expect(interpolatePath(grid, 0, 8)).toEqual([4, 8])
    expect(interpolatePath(grid, 8, 0)).toEqual([4, 0])
  })
  it('returns empty for diagonal jumps', () => {
    expect(interpolatePath(grid, 0, 5)).toEqual([])
    expect(interpolatePath(grid, 1, 4)).toEqual([])
  })
  it('returns empty for jumps longer than one skipped cell', () => {
    expect(interpolatePath(grid, 0, 3)).toEqual([])
    expect(interpolatePath(grid, 0, 12)).toEqual([])
  })
})

describe('applyRouteStroke', () => {
  it('returns the same object for a path shorter than two cells', () => {
    const game = createTracksGame(middleRow())
    expect(applyRouteStroke(game, [])).toBe(game)
    expect(applyRouteStroke(game, [0])).toBe(game)
  })

  it('lays a straight horizontal route across empty cells', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // Drag from cell 4 east through 5 to 6.
    const next = applyRouteStroke(game, [4, 5, 6])
    expect(next.pieces[4]).toBe(1) // start: provisional horizontal (E arm)
    expect(next.pieces[5]).toBe(1) // interior: W+E
    expect(next.pieces[6]).toBe(1) // end: provisional horizontal (W arm)
  })

  it('lays a straight vertical route across empty cells', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    const next = applyRouteStroke(game, [1, 5, 9])
    expect(next.pieces[1]).toBe(2)
    expect(next.pieces[5]).toBe(2)
    expect(next.pieces[9]).toBe(2)
  })

  it('infers a corner turn from the gesture directions', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // Drag east from 4 to 5, then south from 5 to 9.
    // Cell 5 (1,1): prev=4 is west, next=9 is south.
    // inArm=WEST, outArm=SOUTH → piece 5 [SOUTH, WEST] (┐).
    const next = applyRouteStroke(game, [4, 5, 9])
    expect(next.pieces[4]).toBe(1) // start, going east: provisional horizontal
    expect(next.pieces[5]).toBe(5) // interior: W+S arms → ┐
    expect(next.pieces[9]).toBe(2) // end, coming from N: provisional vertical
  })

  it('infers all four corner orientations', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // Cell 5 is at (1,1). Neighbours: 1=N, 6=E, 9=S, 4=W.

    // Piece 3 [NORTH, EAST] (└): prev north (1), next east (6).
    let next = applyRouteStroke(game, [1, 5, 6])
    expect(next.pieces[5]).toBe(3)

    // Piece 4 [EAST, SOUTH] (┌): prev east (6), next south (9).
    next = applyRouteStroke(game, [6, 5, 9])
    expect(next.pieces[5]).toBe(4)

    // Piece 5 [SOUTH, WEST] (┐): prev south (9), next west (4).
    next = applyRouteStroke(game, [9, 5, 4])
    expect(next.pieces[5]).toBe(5)

    // Piece 6 [WEST, NORTH] (┘): prev west (4), next north (1).
    next = applyRouteStroke(game, [4, 5, 1])
    expect(next.pieces[5]).toBe(6)
  })

  it('never overwrites a given', () => {
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Cell 3 is a given horizontal piece. Draw through it.
    const next = applyRouteStroke(game, [3, 4, 5])
    expect(next.pieces[3]).toBe(1) // given unchanged
    expect(next.pieces[4]).toBe(1) // interior: W+E
    expect(next.pieces[5]).toBe(1) // given unchanged (cell 5 is also a given)
  })

  it('extends an existing player piece that faces the stroke direction', () => {
    const grid = openBoard()
    // Cell 5 already holds a horizontal piece (arms E+W).
    const game = placed(grid, [0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0])
    // Draw east from cell 5 to cell 6.
    const next = applyRouteStroke(game, [5, 6])
    expect(next.pieces[5]).toBe(1) // kept: already has an E arm
    expect(next.pieces[6]).toBe(1) // end: provisional horizontal
  })

  it('replaces a player piece that does not face the stroke direction', () => {
    const grid = openBoard()
    // Cell 5 holds a vertical piece (arms N+S). Draw east from it.
    const game = placed(grid, [0, 0, 0, 2, 0, 2, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0])
    const next = applyRouteStroke(game, [5, 6])
    // Cell 5 is the start, going east. Vertical piece has no E arm, so it is
    // replaced by the provisional horizontal.
    expect(next.pieces[5]).toBe(1)
    expect(next.pieces[6]).toBe(1)
  })

  it('replaces a cross or maybe note on the path', () => {
    const grid = openBoard()
    let game = createTracksGame(grid)
    game = applyBrush(game, 5, CROSS)
    game = applyBrush(game, 6, MAYBE)
    const next = applyRouteStroke(game, [4, 5, 6])
    expect(next.pieces[5]).toBe(1) // was CROSS, now horizontal
    expect(next.pieces[6]).toBe(1) // was MAYBE, now horizontal
  })

  it('returns the same object when the stroke changes nothing', () => {
    const grid = openBoard()
    // Cells 4,5,6 already hold exactly what the stroke would place.
    const game = placed(grid, [0, 0, 0, 2, 1, 1, 1, 0, 0, 0, 0, 0, 6, 0, 0, 0])
    const next = applyRouteStroke(game, [4, 5, 6])
    expect(next).toBe(game)
  })

  it('leaves cells off the path untouched', () => {
    const grid = openBoard()
    const game = applyBrush(createTracksGame(grid), 0, CROSS)
    const next = applyRouteStroke(game, [4, 5, 6])
    expect(next.pieces[0]).toBe(CROSS)
  })

  it('skips cells where the path jumps non-adjacently', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // Path jumps from 4 to 6 (skipping 5) without interpolation.
    const next = applyRouteStroke(game, [4, 6])
    // Cell 4: outArm to 6 is null (not adjacent), so the cell is skipped.
    // Cell 6: inArm from 4 is null, so skipped too.
    expect(next).toBe(game)
  })

  it('handles a two-cell stroke (start and end only)', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    const next = applyRouteStroke(game, [4, 5])
    expect(next.pieces[4]).toBe(1) // start, going E: provisional horizontal
    expect(next.pieces[5]).toBe(1) // end, coming from W: provisional horizontal
  })

  it('handles a longer winding route', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // 4(1,0) → 5(1,1) → 6(1,2) → 10(2,2) → 9(2,1) → 8(2,0)
    // east, east, south, west, west
    const next = applyRouteStroke(game, [4, 5, 6, 10, 9, 8])
    expect(next.pieces[4]).toBe(1) // start, E: provisional horizontal
    expect(next.pieces[5]).toBe(1) // W+E: horizontal
    expect(next.pieces[6]).toBe(5) // W+S: ┐
    expect(next.pieces[10]).toBe(6) // N+W: ┘
    expect(next.pieces[9]).toBe(1) // E+W: horizontal
    expect(next.pieces[8]).toBe(1) // end, from E: provisional horizontal
  })
})

describe('extendRoutePath', () => {
  const grid = openBoard()
  const game = createTracksGame(grid)

  it('appends an adjacent cell', () => {
    expect(extendRoutePath(game, [4], 5)).toEqual([4, 5])
    expect(extendRoutePath(game, [4, 5], 6)).toEqual([4, 5, 6])
    expect(extendRoutePath(game, [4, 5], 9)).toEqual([4, 5, 9])
  })

  it('ignores a move to the same cell', () => {
    expect(extendRoutePath(game, [4, 5], 5)).toEqual([4, 5])
  })

  it('retracts the last cell when the pointer moves back', () => {
    expect(extendRoutePath(game, [4, 5, 6], 5)).toEqual([4, 5])
    expect(extendRoutePath(game, [4, 5], 4)).toEqual([4])
  })

  it('ignores a move to a cell already on the path (self-crossing)', () => {
    expect(extendRoutePath(game, [4, 5, 6], 4)).toEqual([4, 5, 6])
    expect(extendRoutePath(game, [4, 5, 9, 8], 5)).toEqual([4, 5, 9, 8])
  })

  it('interpolates a fast two-cell jump', () => {
    expect(extendRoutePath(game, [4], 6)).toEqual([4, 5, 6])
    expect(extendRoutePath(game, [4], 12)).toEqual([4, 8, 12])
  })

  it('ignores an ambiguous diagonal jump', () => {
    // Cell 4=(1,0), cell 8=(2,0) are vertically adjacent.
    expect(extendRoutePath(game, [4], 8)).toEqual([4, 8])
    // Cell 4=(1,0), cell 9=(2,1) are diagonal — not adjacent, not interpolable.
    expect(extendRoutePath(game, [4], 9)).toEqual([4])
    // Cell 0=(0,0), cell 5=(1,1) are diagonal.
    expect(extendRoutePath(game, [0], 5)).toEqual([0])
    // Cell 4=(1,0), cell 10=(2,2) are a knight's move apart.
    expect(extendRoutePath(game, [4], 10)).toEqual([4])
  })

  it('ignores a jump that would interpolate onto the existing path', () => {
    // Path is [4, 5]. Jump from 5 to 3 would interpolate through 4, which is
    // already on the path — a self-crossing.
    expect(extendRoutePath(game, [4, 5], 3)).toEqual([4, 5])
  })

  it('handles retraction after interpolation', () => {
    // Fast jump created [4, 5, 6]. Moving back to 5 retracts 6.
    const path = extendRoutePath(game, [4], 6)
    expect(path).toEqual([4, 5, 6])
    expect(extendRoutePath(game, path, 5)).toEqual([4, 5])
    // Moving back again to 4 retracts 5.
    expect(extendRoutePath(game, [4, 5], 4)).toEqual([4])
  })

  it('rejects appending a given whose arms are incompatible with the approach', () => {
    // Cell 3 is a given vertical piece (arms N+S) at (0,3) on the 4x4 board.
    // Approaching from the west (cell 2 → cell 3) needs an E arm on the given.
    expect(extendRoutePath(game, [2], 3)).toEqual([2])
  })

  it('accepts appending a given whose arms are compatible with the approach', () => {
    // Cell 3 is a given vertical piece (arms N+S) at (0,3). Cell 7 is at (1,3),
    // directly south. Approaching cell 3 from cell 7 means the direction from
    // cell 3 to cell 7 is SOUTH. The given has an S arm. Compatible.
    expect(extendRoutePath(game, [7], 3)).toEqual([7, 3])
  })

  it('keeps the last valid path when exiting a compatible given incompatibly', () => {
    // middleRow: cell 3 is a given horizontal (E+W) at (1,0), cell 4 is free
    // at (1,1), cell 0 is free at (0,0) directly north of cell 3.
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Step 1: free cell 4 → given cell 3. Approach from cell 3 to cell 4 is
    // EAST. Given has E arm. Compatible. Path = [4, 3].
    const path = extendRoutePath(game, [4], 3)
    expect(path).toEqual([4, 3])
    // Step 2: try to exit cell 3 northward to cell 0. Cell 3 becomes interior:
    // inArm=EAST (to cell 4), outArm=NORTH (to cell 0). Given has E+W, not N.
    // The full candidate [4, 3, 0] fails pathRespectsGivens, so the last valid
    // path [4, 3] is kept — the preview does not disappear.
    expect(extendRoutePath(game, path, 0)).toEqual([4, 3])
  })

  it('validates a given traversed inside an interpolated skip', () => {
    // Build a 3x3 where the middle cell of a horizontal skip is a given
    // vertical piece — incompatible with a horizontal pass-through.
    const grid = new TrackGrid(3, 3, [0, 3, 0], [1, 1, 1], [0, 0, 0, 1, 2, 1, 0, 0, 0])
    const game = createTracksGame(grid)
    // Cell 3 (1,0) is given horizontal (E+W). Cell 4 (1,1) is given vertical
    // (N+S). Cell 5 (1,2) is given horizontal (E+W).
    // Skip from cell 3 to cell 5 interpolates through cell 4.
    // Candidate [3, 4, 5]: cell 4 is interior with inArm=WEST, outArm=EAST.
    // The vertical given has neither arm. pathRespectsGivens rejects it.
    expect(extendRoutePath(game, [3], 5)).toEqual([3])
  })

  it('accepts an interpolated skip when the traversed given is compatible', () => {
    // Same grid but cell 4 is a given horizontal piece — compatible with a
    // horizontal pass-through.
    const grid = new TrackGrid(3, 3, [0, 3, 0], [1, 1, 1], [0, 0, 0, 1, 1, 1, 0, 0, 0])
    const game = createTracksGame(grid)
    // Skip from cell 3 to cell 5 through cell 4 (given horizontal E+W).
    // Cell 4 interior: inArm=WEST, outArm=EAST. Given has both. Compatible.
    expect(extendRoutePath(game, [3], 5)).toEqual([3, 4, 5])
  })

  it('rejects starting on a given and moving in an incompatible direction', () => {
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Cell 3 is a given horizontal (E+W) at (1,0). Start the path on it and
    // try to move north to cell 0. The given has no N arm.
    // Candidate [3, 0]: cell 3 at position 0 has outArm=NORTH. Incompatible.
    expect(extendRoutePath(game, [3], 0)).toEqual([3])
    // Moving east to cell 4 is compatible (given has E arm).
    expect(extendRoutePath(game, [3], 4)).toEqual([3, 4])
  })
})

describe('given compatibility in applyRouteStroke', () => {
  it('rejects a stroke that passes through an incompatible given', () => {
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Cell 3 is a given horizontal piece (arms E+W). Cell 4 is empty.
    // Path [3, 4, 1]: cell 3's outArm is NORTH (toward cell 1), but the given
    // only has E+W arms. This should be rejected.
    // Wait, cell 3 is at (1,0), cell 4 is at (1,1), cell 1 is at (0,1).
    // Cell 3 → cell 4 is EAST. Cell 4 → cell 1 is NORTH.
    // At cell 3: inArm=null (start), outArm=EAST. Given has E arm. OK.
    // At cell 4: inArm=WEST, outArm=NORTH. No given. pieceForEnds(W,N)=6.
    // At cell 1: inArm=SOUTH, outArm=null. No given.
    // This path is actually compatible. Let me find an incompatible one.
    // Path [0, 3, 4]: cell 0 is at (0,0), cell 3 is at (1,0), cell 4 is at (1,1).
    // Cell 0 → cell 3 is SOUTH. Cell 3 → cell 4 is EAST.
    // At cell 3: inArm=NORTH (from cell 0), outArm=EAST (to cell 4).
    // Given at cell 3 is horizontal (E+W). It has E but not N. Incompatible!
    const next = applyRouteStroke(game, [0, 3, 4])
    expect(next).toBe(game) // rejected atomically
  })

  it('accepts a stroke through a compatible given', () => {
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Cell 3 is a given horizontal (E+W). Path [3, 4, 5] goes east through it.
    // At cell 3: inArm=null, outArm=EAST. Given has E. Compatible.
    // At cell 5: inArm=WEST, outArm=null. Given at cell 5 is horizontal (E+W).
    // Has W. Compatible.
    const next = applyRouteStroke(game, [3, 4, 5])
    expect(next).not.toBe(game)
    expect(next.pieces[3]).toBe(1) // given unchanged
    expect(next.pieces[4]).toBe(1) // interior: W+E
    expect(next.pieces[5]).toBe(1) // given unchanged
  })

  it('rejects a stroke ending on a given with an incompatible approach', () => {
    const grid = middleRow()
    const game = createTracksGame(grid)
    // Cell 5 is a given horizontal (E+W) at (1,2). Path [2, 5]: cell 2 is at
    // (0,2), cell 5 is at (1,2). Cell 2 → cell 5 is SOUTH.
    // At cell 5: inArm=NORTH (from cell 2). Given has E+W, not N. Incompatible.
    const next = applyRouteStroke(game, [2, 5])
    expect(next).toBe(game)
  })

  it('existing board mistakes elsewhere do not prevent route drawing', () => {
    const grid = middleRow()
    // Place a wrong piece somewhere off the path.
    let game = createTracksGame(grid)
    game = applyBrush(game, 0, 5) // wrong piece at cell 0
    // Now draw a valid route on the middle row.
    const next = applyRouteStroke(game, [3, 4, 5])
    expect(next).not.toBe(game)
    expect(next.pieces[4]).toBe(1)
    // The wrong piece at cell 0 is untouched.
    expect(next.pieces[0]).toBe(5)
  })
})

describe('bend to preserve existing connections', () => {
  it('bends an endpoint to preserve a connected neighbour arm', () => {
    const grid = openBoard()
    // Cell 5 has a horizontal piece (E+W). Cell 4 (west) has a piece with an
    // E arm, connected to cell 5's W arm.
    const pieces = grid.givens.map((p, i) => {
      if (i === 4) return 1 // horizontal, E arm reaches cell 5
      if (i === 5) return 1 // horizontal, W arm reaches cell 4
      return p
    })
    const game: TracksGame = { grid, pieces }
    // Draw south from cell 5. The existing piece (horizontal) has no S arm.
    // But cell 5's W arm is connected to cell 4. We should bend to a piece
    // with W+S arms (piece 5, ┐) to preserve the connection.
    const next = applyRouteStroke(game, [5, 9])
    expect(next.pieces[5]).toBe(5) // bent: W (preserved) + S (stroke)
    expect(next.pieces[9]).toBe(2) // end: provisional vertical
  })

  it('keeps an existing piece that already faces the stroke direction', () => {
    const grid = openBoard()
    const pieces = grid.givens.map((p, i) => (i === 5 ? 1 : p))
    const game: TracksGame = { grid, pieces }
    // Cell 5 has horizontal (E+W). Draw east from cell 5.
    const next = applyRouteStroke(game, [5, 6])
    expect(next.pieces[5]).toBe(1) // kept: already has E arm
  })

  it('falls back to provisional when no unique bend preserves the connection', () => {
    const grid = openBoard()
    // Cell 5 has a vertical piece (N+S). Cell 1 (north) has an S arm connected
    // to cell 5's N arm. Cell 9 (south) also has an N arm connected to cell
    // 5's S arm. Two connected arms — no unique bend.
    const pieces = grid.givens.map((p, i) => {
      if (i === 1) return 2 // vertical, S arm reaches cell 5
      if (i === 5) return 2 // vertical, N+S arms
      if (i === 9) return 2 // vertical, N arm reaches cell 5
      return p
    })
    const game: TracksGame = { grid, pieces }
    // Draw east from cell 5. Two connected arms (N and S), so no unique bend.
    // Falls back to provisional horizontal.
    const next = applyRouteStroke(game, [5, 6])
    expect(next.pieces[5]).toBe(1) // provisional horizontal (fallback)
  })

  it('preserves continuity across two strokes sharing an endpoint', () => {
    const grid = openBoard()
    const game = createTracksGame(grid)
    // First stroke: draw east from cell 4 to cell 5.
    let next = applyRouteStroke(game, [4, 5])
    expect(next.pieces[4]).toBe(1) // start: provisional horizontal
    expect(next.pieces[5]).toBe(1) // end: provisional horizontal

    // Second stroke: start from cell 5 (which now has a horizontal piece with
    // a W arm connected to cell 4's E arm) and draw south to cell 9.
    // Cell 5's existing piece has a connected W arm. Drawing south needs an S
    // arm. Bend to W+S = piece 5 (┐).
    next = applyRouteStroke(next, [5, 9])
    expect(next.pieces[5]).toBe(5) // bent: W (preserved from stroke 1) + S
    expect(next.pieces[9]).toBe(2) // end: provisional vertical
    // Cell 4 is untouched by the second stroke.
    expect(next.pieces[4]).toBe(1)
  })
})
