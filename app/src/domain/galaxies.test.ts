import cases from '../../../conformance/galaxies/cases.json'
import certificates from '../../../conformance/galaxies/certificates.json'
import { describe, expect, it } from 'vitest'
import { checkGalaxies, editableEdges, galaxyEdges,  reflectedEdge } from './galaxies'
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
