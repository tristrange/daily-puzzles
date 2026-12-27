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

  it('appends an adjacent cell', () => {
    expect(extendRoutePath(grid, [4], 5)).toEqual([4, 5])
    expect(extendRoutePath(grid, [4, 5], 6)).toEqual([4, 5, 6])
    expect(extendRoutePath(grid, [4, 5], 9)).toEqual([4, 5, 9])
  })

  it('ignores a move to the same cell', () => {
    expect(extendRoutePath(grid, [4, 5], 5)).toEqual([4, 5])
  })

  it('retracts the last cell when the pointer moves back', () => {
    expect(extendRoutePath(grid, [4, 5, 6], 5)).toEqual([4, 5])
    expect(extendRoutePath(grid, [4, 5], 4)).toEqual([4])
  })

  it('ignores a move to a cell already on the path (self-crossing)', () => {
    expect(extendRoutePath(grid, [4, 5, 6], 4)).toEqual([4, 5, 6])
    expect(extendRoutePath(grid, [4, 5, 9, 8], 5)).toEqual([4, 5, 9, 8])
  })

  it('interpolates a fast two-cell jump', () => {
    expect(extendRoutePath(grid, [4], 6)).toEqual([4, 5, 6])
    expect(extendRoutePath(grid, [4], 12)).toEqual([4, 8, 12])
  })

  it('ignores an ambiguous diagonal jump', () => {
    // Cell 4=(1,0), cell 8=(2,0) are vertically adjacent.
    expect(extendRoutePath(grid, [4], 8)).toEqual([4, 8])
    // Cell 4=(1,0), cell 9=(2,1) are diagonal — not adjacent, not interpolable.
    expect(extendRoutePath(grid, [4], 9)).toEqual([4])
    // Cell 0=(0,0), cell 5=(1,1) are diagonal.
    expect(extendRoutePath(grid, [0], 5)).toEqual([0])
    // Cell 4=(1,0), cell 10=(2,2) are a knight's move apart.
    expect(extendRoutePath(grid, [4], 10)).toEqual([4])
  })

  it('ignores a jump that would interpolate onto the existing path', () => {
    // Path is [4, 5]. Jump from 5 to 3 would interpolate through 4, which is
    // already on the path — a self-crossing.
    expect(extendRoutePath(grid, [4, 5], 3)).toEqual([4, 5])
  })

  it('handles retraction after interpolation', () => {
    // Fast jump created [4, 5, 6]. Moving back to 5 retracts 6.
    const path = extendRoutePath(grid, [4], 6)
    expect(path).toEqual([4, 5, 6])
    expect(extendRoutePath(grid, path, 5)).toEqual([4, 5])
    // Moving back again to 4 retracts 5.
    expect(extendRoutePath(grid, [4, 5], 4)).toEqual([4])
  })
})
