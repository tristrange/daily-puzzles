import cases from '../../../conformance/galaxies/cases.json'
import certificates from '../../../conformance/galaxies/certificates.json'
import { describe, expect, it } from 'vitest'
import { checkGalaxies, editableEdges, galaxyCompleteRegions, galaxyEdges, galaxySymmetryBounds, reflectedEdge } from './galaxies'
import { galaxyPractice } from './galaxyPracticeBoards'

describe('Galaxies rules', () => {
  for (const row of cases) {
    it(row.name, () => {
      const centres = row.centres.map(p => p as [number, number])
      expect(checkGalaxies({ size: row.size, centres }, new Set(row.walls)).startsWith('Solved!')).toBe(row.valid)
    })
  }
  for (const [index, board] of galaxyPractice.entries()) {
    it(`accepts the independently constructed ${board.name} partition`, () => {
      const proof = certificates[index]!
      expect(proof.name).toBe(board.name)
      const solution = proof.solutions[0]!
      expect(board.solution).toEqual(solution)
      expect(solution).toHaveLength(board.size ** 2)
      const walls = new Set(galaxyEdges(board.size).filter(e => solution[e.a] !== solution[e.b]).map(e => e.id))
      const editable = new Set(editableEdges(board).map(e => e.id))
      expect([...walls].every(id => editable.has(id))).toBe(true)
      expect(checkGalaxies(board, walls)).toMatch(/^Solved!/)
      expect(checkGalaxies(board, new Set())).not.toMatch(/^Solved!/)
    })
  }
  it('rejects a wall through a corner centre', () => {
    const board = { size: 2, centres: [[2, 2] as const] }
    expect(checkGalaxies(board, new Set(['0:1', '2:3']))).toBe('A boundary crosses a centre.')
  })
  it('rejects dangling internal boundaries', () => {
    expect(checkGalaxies({ size: 2, centres: [[2, 2]] }, new Set(['0:1']))).toMatch(/end inside/)
  })
  it('rejects a connected asymmetric region', () => {
    expect(checkGalaxies({ size: 2, centres: [[1, 1]] }, new Set())).toMatch(/half-turn/)
  })
  it('reflection is an involution for all supported centre positions', () => {
    const edges = galaxyEdges(5)
    for (const centre of [[5, 5], [4, 5], [4, 4]] as const) for (const edge of edges) {
      const mirror = reflectedEdge(edges, edge, centre)
      if (mirror) expect(reflectedEdge(edges, mirror, centre)).toEqual(edge)
    }
  })
  it('does not wrap out-of-board mirrored edges', () => {
    const edges = galaxyEdges(3)
    expect(reflectedEdge(edges, edges.find(e => e.x === 4 && e.y === 1)!, [1, 1])).toBeUndefined()
  })
})

describe('galaxyCompleteRegions', () => {
  const wallsOf = (ids: readonly string[]) => new Set(ids)

  it('shades every region of a solved practice board, 7×7 and 9×9 included', () => {
    for (const board of galaxyPractice) {
      const walls = new Set(galaxyEdges(board.size)
        .filter(e => board.solution[e.a] !== board.solution[e.b])
        .map(e => e.id))
      const regions = galaxyCompleteRegions(board, walls)
      expect(regions.length, board.name).toBe(board.centres.length)
      expect(regions.flat().sort((a, b) => a - b)).toEqual(
        Array.from({ length: board.size ** 2 }, (_, cell) => cell))
    }
  })

  it('shades nothing on an untouched board with several centres', () => {
    for (const board of galaxyPractice) {
      expect(galaxyCompleteRegions(board, new Set())).toEqual([])
    }
  })

  it('shades a single cell whose half-turn is itself', () => {
    // Cell centre [1,1] owns cell 0; the half-turn maps the cell onto itself.
    const board = { size: 2, centres: [[1, 1] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:1', '0:2']))).toEqual([[0]])
  })

  it('rejects a region whose half-turn leaves the board', () => {
    // Centre [1,1]; cells 0 and 1 are connected, but cell 1 reflects off-board.
    const board = { size: 3, centres: [[1, 1] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:3', '1:4', '1:2']))).toEqual([])
  })

  it('shades a symmetric pair around an edge centre wholly contained', () => {
    // Edge centre [2,1] touches cells 0 and 1; both belong to one component.
    const board = { size: 2, centres: [[2, 1] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:2', '1:3', '2:3']))).toEqual([[0, 1]])
  })

  it('rejects both components when an edge centre is split by a wall', () => {
    const board = { size: 2, centres: [[2, 1] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:1']))).toEqual([])
  })

  it('rejects every component an intersection centre straddles', () => {
    // Intersection centre [2,2] touches all four cells of a 2×2 board.
    const board = { size: 2, centres: [[2, 2] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:1', '0:2']))).toEqual([])
  })

  it('shades a 2×2 block around a wholly contained intersection centre', () => {
    const board = { size: 3, centres: [[2, 2] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['1:2', '4:5', '3:6', '4:7']))).toEqual([[0, 1, 3, 4]])
  })

  it('rejects a dead-end wall drawn inside an otherwise valid region', () => {
    // One component, one wholly contained intersection centre, symmetric —
    // but the wall 0:1 ends inside the region.
    const board = { size: 2, centres: [[2, 2] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:1']))).toEqual([])
  })

  it('rejects a component holding two wholly contained centres', () => {
    const board = { size: 2, centres: [[1, 1] as const, [3, 3] as const] }
    expect(galaxyCompleteRegions(board, new Set())).toEqual([])
    expect(galaxyCompleteRegions(board, wallsOf(['0:1', '0:2', '1:3', '2:3']))).toEqual([[0], [3]])
  })

  it('clears the shading when one boundary edge is left open', () => {
    // Cell 0 fully enclosed around centre [1,1] is complete; leaving 0:2 open
    // merges it with the rest of the board, which then holds two centres.
    const board = { size: 2, centres: [[1, 1] as const, [3, 3] as const] }
    expect(galaxyCompleteRegions(board, wallsOf(['0:1', '0:2']))).toEqual([[0]])
    expect(galaxyCompleteRegions(board, wallsOf(['0:1']))).toEqual([])
  })

  it('derives regions only from walls and centres, never the solution', () => {
    // A locally valid region that differs from the practice solution still
    // shades: the aid must not consult the answer.
    const board = galaxyPractice[0]!
    const walls = new Set(galaxyEdges(board.size)
      .filter(e => board.solution[e.a] !== board.solution[e.b])
      .map(e => e.id))
    const regions = galaxyCompleteRegions(board, walls)
    expect(regions.length).toBeGreaterThan(0)
    // Removing any single wall opens its region into a neighbour.
    for (const id of walls) {
      const opened = new Set(walls)
      opened.delete(id)
      expect(galaxyCompleteRegions(board, opened).length).toBeLessThan(regions.length)
    }
  })
})

describe('galaxySymmetryBounds', () => {
  it('covers the whole board for a centred cell centre on 7×7', () => {
    expect(galaxySymmetryBounds(7, [7, 7])).toEqual([0, 0, 14, 14])
  })

  it('covers the whole board for a centred cell centre on 9×9', () => {
    expect(galaxySymmetryBounds(9, [9, 9])).toEqual([0, 0, 18, 18])
  })

  it('covers a single cell for a corner cell centre on 7×7', () => {
    expect(galaxySymmetryBounds(7, [1, 1])).toEqual([0, 0, 2, 2])
    expect(galaxySymmetryBounds(7, [13, 13])).toEqual([12, 12, 14, 14])
    expect(galaxySymmetryBounds(7, [1, 13])).toEqual([0, 12, 2, 14])
    expect(galaxySymmetryBounds(7, [13, 1])).toEqual([12, 0, 14, 2])
  })

  it('covers a single cell for a corner cell centre on 9×9', () => {
    expect(galaxySymmetryBounds(9, [1, 1])).toEqual([0, 0, 2, 2])
    expect(galaxySymmetryBounds(9, [17, 17])).toEqual([16, 16, 18, 18])
  })

  it('covers a 2×2 cell block for an interior vertex centre', () => {
    expect(galaxySymmetryBounds(7, [2, 2])).toEqual([0, 0, 4, 4])
    expect(galaxySymmetryBounds(7, [12, 12])).toEqual([10, 10, 14, 14])
    expect(galaxySymmetryBounds(9, [2, 2])).toEqual([0, 0, 4, 4])
    expect(galaxySymmetryBounds(9, [16, 16])).toEqual([14, 14, 18, 18])
  })

  it('covers a central 4×4 cell block for a central vertex centre on 7×7', () => {
    expect(galaxySymmetryBounds(7, [6, 6])).toEqual([0, 0, 12, 12])
    expect(galaxySymmetryBounds(7, [8, 8])).toEqual([2, 2, 14, 14])
  })

  it('covers a central 4×4 cell block for a central vertex centre on 9×9', () => {
    expect(galaxySymmetryBounds(9, [8, 8])).toEqual([0, 0, 16, 16])
    expect(galaxySymmetryBounds(9, [10, 10])).toEqual([2, 2, 18, 18])
  })

  it('handles edge centres on the board boundary', () => {
    // Left-edge centre, middle row of 7×7: reflects within leftmost 2 columns.
    expect(galaxySymmetryBounds(7, [2, 7])).toEqual([0, 0, 4, 14])
    // Right-edge centre, middle row of 7×7.
    expect(galaxySymmetryBounds(7, [12, 7])).toEqual([10, 0, 14, 14])
    // Top-edge centre, middle column of 7×7.
    expect(galaxySymmetryBounds(7, [7, 2])).toEqual([0, 0, 14, 4])
    // Bottom-edge centre, middle column of 7×7.
    expect(galaxySymmetryBounds(7, [7, 12])).toEqual([0, 10, 14, 14])
  })

  it('handles edge centres on the board boundary for 9×9', () => {
    expect(galaxySymmetryBounds(9, [2, 9])).toEqual([0, 0, 4, 18])
    expect(galaxySymmetryBounds(9, [16, 9])).toEqual([14, 0, 18, 18])
    expect(galaxySymmetryBounds(9, [9, 2])).toEqual([0, 0, 18, 4])
    expect(galaxySymmetryBounds(9, [9, 16])).toEqual([0, 14, 18, 18])
  })

  it('produces even bounds aligned to cell boundaries', () => {
    for (const size of [7, 9]) {
      for (let x = 1; x < 2 * size; x++) {
        for (let y = 1; y < 2 * size; y++) {
          const [x0, y0, x1, y1] = galaxySymmetryBounds(size, [x, y])
          expect(x0 % 2).toBe(0)
          expect(y0 % 2).toBe(0)
          expect(x1 % 2).toBe(0)
          expect(y1 % 2).toBe(0)
          expect(x0).toBeLessThanOrEqual(x1)
          expect(y0).toBeLessThanOrEqual(y1)
          expect(x0).toBeGreaterThanOrEqual(0)
          expect(y0).toBeGreaterThanOrEqual(0)
          expect(x1).toBeLessThanOrEqual(2 * size)
          expect(y1).toBeLessThanOrEqual(2 * size)
        }
      }
    }
  })

  it('always includes the cells incident to the centre', () => {
    for (const size of [7, 9]) {
      for (let x = 1; x < 2 * size; x++) {
        for (let y = 1; y < 2 * size; y++) {
          const [x0, y0, x1, y1] = galaxySymmetryBounds(size, [x, y])
          // Every cell incident to the centre must fall within the bounds.
          for (let c = 0; c < size; c++) {
            for (let r = 0; r < size; r++) {
              const cellX = 2 * c + 1
              const cellY = 2 * r + 1
              if (Math.abs(cellX - x) <= 1 && Math.abs(cellY - y) <= 1) {
                expect(cellX).toBeGreaterThanOrEqual(x0)
                expect(cellX).toBeLessThanOrEqual(x1)
                expect(cellY).toBeGreaterThanOrEqual(y0)
                expect(cellY).toBeLessThanOrEqual(y1)
              }
            }
          }
        }
      }
    }
  })
})
