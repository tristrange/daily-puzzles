import { describe, expect, it } from 'vitest'

import { Board } from '../domain/board'
import { regionBoundaryEdges } from './regionEdges'

/**
 * A 4×4 queens board in four 2×2 block regions: every internal boundary is
 * axis-aligned, so the expected edges can be written out by hand.
 */
function blockBoard(): Board {
  const regions = Array.from({ length: 16 }, (_, cell) => {
    const row = Math.floor(cell / 4)
    const col = cell % 4
    return Math.floor(row / 2) * 2 + Math.floor(col / 2)
  })
  return new Board(4, regions, [1, 1, 1, 1], 'queens')
}

/**
 * A 9×9 star-battle board in nine 3×3 block regions. The blocks are big enough
 * to have interior cells that touch no boundary at all.
 */
function largeBlockBoard(): Board {
  const regions = Array.from({ length: 81 }, (_, cell) => {
    const row = Math.floor(cell / 9)
    const col = cell % 9
    return Math.floor(row / 3) * 3 + Math.floor(col / 3)
  })
  return new Board(9, regions, Array.from({ length: 9 }, () => 2), 'star-battle')
}

describe('regionBoundaryEdges', () => {
  it('flags the outer frame on the border cells of a block board', () => {
    const edges = regionBoundaryEdges(blockBoard())
    // Cell 0 (top-left of region 0): outside above and left, same region right
    // and below.
    expect(edges[0]).toEqual({ top: true, right: false, bottom: false, left: true })
    // Cell 3 (top-right corner, region 1): outside above and right, same region
    // left and below.
    expect(edges[3]).toEqual({ top: true, right: true, bottom: false, left: false })
    // Cell 15 (bottom-right corner, region 3): outside below and right.
    expect(edges[15]).toEqual({ top: false, right: true, bottom: true, left: false })
  })

  it('flags both sides of every internal boundary', () => {
    const board = blockBoard()
    const edges = regionBoundaryEdges(board)
    for (let cell = 0; cell < board.cellCount; cell += 1) {
      const { row, col } = board.coords(cell)
      const edge = edges[cell]!
      if (col + 1 < board.size) {
        const right = board.index(row, col + 1)
        const crosses = board.regionAt(right) !== board.regionAt(cell)
        expect(edge.right, `cell ${cell} right`).toBe(crosses)
        expect(edges[right]!.left, `cell ${right} left`).toBe(crosses)
      }
      if (row + 1 < board.size) {
        const below = board.index(row + 1, col)
        const crosses = board.regionAt(below) !== board.regionAt(cell)
        expect(edge.bottom, `cell ${cell} bottom`).toBe(crosses)
        expect(edges[below]!.top, `cell ${below} top`).toBe(crosses)
      }
    }
  })

  it('leaves a region interior cell with no edges at all', () => {
    // The outline must not draw inside a region: the centre cell of a 3×3
    // block touches only its own region on all four sides.
    const board = largeBlockBoard()
    const edges = regionBoundaryEdges(board)
    // Cell 10 = row 1, col 1: centre of the top-left block.
    expect(edges[10]).toEqual({ top: false, right: false, bottom: false, left: false })
    // Cell 40 = row 4, col 4: centre of the middle block.
    expect(edges[40]).toEqual({ top: false, right: false, bottom: false, left: false })
    // Cell 0 = row 0, col 0: corner of the same block, outside above and left.
    expect(edges[0]).toEqual({ top: true, right: false, bottom: false, left: true })
  })

  it('closes every region into a complete outline', () => {
    // Every edge between two different regions is flagged on both sides, and
    // every outer edge on the one side that exists — so each region's cells
    // together form a closed loop with no gaps.
    for (const board of [blockBoard(), largeBlockBoard()]) {
      const edges = regionBoundaryEdges(board)
      for (let region = 0; region < board.regionCount; region += 1) {
        const cells = new Set(board.cellsOfRegion(region))
        for (const cell of cells) {
          const { row, col } = board.coords(cell)
          const edge = edges[cell]!
          const neighbours: [boolean, number | null][] = [
            [edge.top, row > 0 ? board.index(row - 1, col) : null],
            [edge.right, col + 1 < board.size ? board.index(row, col + 1) : null],
            [edge.bottom, row + 1 < board.size ? board.index(row + 1, col) : null],
            [edge.left, col > 0 ? board.index(row, col - 1) : null],
          ]
          for (const [flagged, neighbour] of neighbours) {
            if (neighbour === null) {
              expect(flagged, `cell ${cell} outer edge`).toBe(true)
            } else if (!cells.has(neighbour)) {
              expect(flagged, `cell ${cell} edge to region ${board.regionAt(neighbour)}`).toBe(true)
            } else {
              expect(flagged, `cell ${cell} interior edge`).toBe(false)
            }
          }
        }
      }
    }
  })
})
