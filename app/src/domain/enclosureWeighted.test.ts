import { expect, it } from 'vitest'
import witness from '../../../conformance/enclosure-cases/weighted-witness.json'
import { parseEnclosureSolution } from '../lib/enclosureSolution'
import cases from '../../../conformance/enclosure-cases/weighted.json'
import { createEnclosureGame, EnclosureGrid, enclosureFingerprint, evaluate, toggleWall } from './enclosure'

it.each(cases)('replays $name', ({ size, water, horse, wallBudget, mechanics, walls, escaped, reachable, score }) => {
  const grid = new EnclosureGrid(size, water, horse, wallBudget, null, mechanics)
  expect(evaluate(grid, walls)).toEqual({ escaped, reachable, score })
  const game = createEnclosureGame(grid)
  for (const cell of mechanics.portal) {
    expect(toggleWall(game, cell)).toBe(game)
    expect(() => evaluate(grid, [cell])).toThrow()
  }
  expect(walls.reduce(toggleWall, game).walls).toEqual(walls)
})

it('keeps classic fingerprints and signed score bounds separate', () => {
  const mechanics = { version: 2, tiles: [[7, -5]], portal: [] }
  const classic = new EnclosureGrid(5, [], 6, 1)
  expect(enclosureFingerprint(classic)).toBe('[5,[],6,1,null]')
  expect(enclosureFingerprint(new EnclosureGrid(5, [], 6, 1, null, mechanics))).not.toBe(enclosureFingerprint(classic))
  expect(() => new EnclosureGrid(5, [], 6, 1, -3)).toThrow()
  expect(new EnclosureGrid(5, [], 6, 1, -3, mechanics).optimalScore).toBe(-3)
})

it.each([
  { version: 3 }, { tiles: [[7, 4]] }, { tiles: [[7, 3], [7, -5]] }, { tiles: [[6, 3]] },
  { portal: [7, 8] }, { portal: [7, 17, 18] }, { portal: [7, 17], tiles: [[17, 5]] },
])('rejects invalid mechanics %j', override => {
  expect(() => new EnclosureGrid(5, [], 6, 1, null, { version: 2, tiles: [], portal: [], ...override })).toThrow()
})

it('accepts a certified score above land count and copies feature inputs', () => {
  const tiles = [[7, 5]]
  const portal = [11, 18]
  const water = Array.from({ length: 25 }, (_, cell) => cell).filter(cell => ![6, 7, 11, 18].includes(cell))
  const grid = new EnclosureGrid(5, water, 6, 0, 9, { version: 2, tiles, portal })
  tiles.pop()
  portal.pop()
  expect(evaluate(grid, [])).toEqual({ escaped: false, reachable: [6, 7, 11, 18], score: 9 })
})

it('accepts the engine witness only for matching mechanics', () => {
  const water = Array.from({ length: 25 }, (_, cell) => cell).filter(cell => ![6, 7, 8, 17, 18].includes(cell))
  const grid = (cost: number) => new EnclosureGrid(5, water, 6, 1, 9, {
    version: 2, tiles: [[8, cost], [18, 5]], portal: [7, 17],
  })
  expect(parseEnclosureSolution(witness, witness.id, grid(-5))).toEqual(witness)
  expect(parseEnclosureSolution(witness, witness.id, grid(-3))).toBeNull()
})
