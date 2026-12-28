import { describe, expect, it } from 'vitest'
import cases from '../../../conformance/enclosure-cases/weighted.json'
import { EnclosureGrid, escapeWitness, evaluate, isPortalHop } from './enclosure'

function assertValidWitness(grid: EnclosureGrid, walls: readonly number[], path: readonly number[]) {
  const blocked = new Set([...grid.water, ...walls])
  expect(path[0]).toBe(grid.horse)
  const last = path[path.length - 1]!
  const row = Math.floor(last / grid.size), col = last % grid.size
  expect(row === 0 || row === grid.size - 1 || col === 0 || col === grid.size - 1).toBe(true)
  for (const cell of path) expect(blocked.has(cell)).toBe(false)
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!
    const adjacent = Math.abs(Math.floor(a / grid.size) - Math.floor(b / grid.size))
      + Math.abs(a % grid.size - b % grid.size) === 1
    expect(adjacent || isPortalHop(grid, a, b)).toBe(true)
  }
  // Every cell on the witness is reachable under the same rules.
  const { reachable } = evaluate(grid, walls)
  for (const cell of path) expect(reachable).toContain(cell)
}

describe('escapeWitness', () => {
  it('returns null for every enclosed conformance case', () => {
    for (const { size, water, horse, wallBudget, mechanics, walls, escaped } of cases) {
      const grid = new EnclosureGrid(size, water, horse, wallBudget, null, mechanics)
      const witness = escapeWitness(grid, walls)
      if (escaped) {
        expect(witness).not.toBeNull()
        assertValidWitness(grid, walls, witness!)
      } else {
        expect(witness).toBeNull()
      }
    }
  })

  it('finds the shortest step on an open classic board', () => {
    const grid = new EnclosureGrid(3, [], 4, 4)
    // Centre horse; up (cell 1) is boundary and first in neighbour order.
    expect(escapeWitness(grid, [])).toEqual([4, 1])
  })

  it('routes around a wall to the next shortest exit', () => {
    const grid = new EnclosureGrid(3, [], 4, 4)
    expect(escapeWitness(grid, [1])).toEqual([4, 3])
    expect(escapeWitness(grid, [1, 3])).toEqual([4, 5])
    expect(escapeWitness(grid, [1, 3, 5])).toEqual([4, 7])
    expect(escapeWitness(grid, [1, 3, 5, 7])).toBeNull()
  })

  it('returns the horse alone when it starts on the boundary', () => {
    const grid = new EnclosureGrid(3, [], 0, 4)
    expect(escapeWitness(grid, [])).toEqual([0])
  })

  it('includes both portal endpoints when the route traverses the portal', () => {
    // 5x5: horse 6, land only 6,7,24; portal 7↔24; 24 is the boundary exit.
    const water = Array.from({ length: 25 }, (_, i) => i).filter(c => ![6, 7, 24].includes(c))
    const grid = new EnclosureGrid(5, water, 6, 1, null, { version: 2, tiles: [], portal: [7, 24] })
    const witness = escapeWitness(grid, [])
    expect(witness).toEqual([6, 7, 24])
    expect(isPortalHop(grid, 6, 7)).toBe(false)
    expect(isPortalHop(grid, 7, 24)).toBe(true)
    assertValidWitness(grid, [], witness!)
  })

  it('does not route through water or walls', () => {
    // 3x3: horse 4, water at 1 and 3, wall at 5. Only exit is down via 7.
    const grid = new EnclosureGrid(3, [1, 3], 4, 4)
    const witness = escapeWitness(grid, [5])
    expect(witness).toEqual([4, 7])
    assertValidWitness(grid, [5], witness!)
  })

  it('is deterministic across calls', () => {
    const grid = new EnclosureGrid(4, [], 5, 6)
    const first = escapeWitness(grid, [1, 4])
    const second = escapeWitness(grid, [1, 4])
    expect(first).toEqual(second)
    expect(first).not.toBeNull()
  })

  it('prefers the shorter walking route over a longer portal detour', () => {
    // 5x5 open board, horse 6, portal 7↔24. Walking up one step reaches
    // boundary cell 1; the portal would take two steps. Shortest wins.
    const grid = new EnclosureGrid(5, [], 6, 20, null, { version: 2, tiles: [], portal: [7, 24] })
    expect(escapeWitness(grid, [])).toEqual([6, 1])
  })

  it('uses the portal when it is the shortest escape', () => {
    // 5x5: horse 12 (centre), water blocks all orthogonal exits except the
    // cell 7 portal endpoint; the partner 24 sits on the boundary corner.
    const land = [7, 12, 24]
    const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
    const grid = new EnclosureGrid(5, water, 12, 1, null, { version: 2, tiles: [], portal: [7, 24] })
    // 12 is row 2 col 2; 7 is row 1 col 2 (adjacent). 12→7→24 via portal.
    const witness = escapeWitness(grid, [])
    expect(witness).toEqual([12, 7, 24])
    assertValidWitness(grid, [], witness!)
  })

  it('rejects invalid walls like evaluate does', () => {
    const grid = new EnclosureGrid(3, [], 4, 1)
    expect(() => escapeWitness(grid, [4])).toThrow()
    expect(() => escapeWitness(grid, [1, 1])).toThrow()
  })
})

describe('isPortalHop', () => {
  it('is false without mechanics or for adjacent cells', () => {
    const classic = new EnclosureGrid(3, [], 4, 1)
    expect(isPortalHop(classic, 4, 1)).toBe(false)
    const grid = new EnclosureGrid(5, [], 6, 1, null, { version: 2, tiles: [], portal: [7, 24] })
    expect(isPortalHop(grid, 6, 7)).toBe(false)
    expect(isPortalHop(grid, 7, 7)).toBe(false)
    expect(isPortalHop(grid, 7, 24)).toBe(true)
    expect(isPortalHop(grid, 24, 7)).toBe(true)
    expect(isPortalHop(grid, 6, 24)).toBe(false)
  })
})
