import { expect, test } from 'vitest'
import { EnclosureGrid, enclosureFingerprint, evaluate } from '../domain/enclosure'
import { parseEnclosureBest, validatedEnclosureBest } from './enclosureResults'
import type { SolveRecord } from './stats'
const grid = new EnclosureGrid(3, [], 4, 4)
const best = { score: 1, walls: [1, 3, 5, 7], board: enclosureFingerprint(grid), achievedAt: 1 }
const record: SolveRecord = { id: '2026-11-11-enclosure', puzzleType: 'enclosure', size: 3, elapsedMs: 1, hints: 0, solvedAt: 1, enclosureBest: best }
test('checks board and recalculates score', () => {
  expect(validatedEnclosureBest(record, grid)).toEqual(best)
  expect(validatedEnclosureBest(record, new EnclosureGrid(3, [0], 4, 4))).toBeNull()
  expect(validatedEnclosureBest({ ...record, enclosureBest: { ...best, score: 2 } }, grid)).toBeNull()
})

test('validates the first result against its completion and board', async () => {
  const { validatedEnclosureFirst } = await import('./enclosureResults')
  expect(validatedEnclosureFirst({ ...record, enclosureFirst: best }, grid)).toEqual(best)
  expect(validatedEnclosureFirst({ ...record, enclosureFirst: { ...best, achievedAt: 2 } }, grid)).toBeNull()
  expect(validatedEnclosureFirst({ ...record, enclosureFirst: { ...best, walls: [] } }, grid)).toBeNull()
})

test('parses weighted board results with signed scores and mechanics fingerprint', () => {
  // 5x5 board: horse at 6, penalty -5 at 7, all others water.
  const land = [6, 7]
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
  const weighted = new EnclosureGrid(5, water, 6, 0, -3, {
    version: 2,
    tiles: [[7, -5]],
    portal: [],
  })
  const result = evaluate(weighted, [])
  expect(result.score).toBe(-3)
  expect(result.escaped).toBe(false)

  const weightedBest = {
    score: -3,
    walls: [],
    board: enclosureFingerprint(weighted),
    achievedAt: 1,
  }
  expect(parseEnclosureBest(weightedBest)).toEqual(weightedBest)

  // Zero score is also valid: area=3, penalty=-3, total=0.
  const zeroLand = [6, 7, 8]
  const zeroWater = Array.from({ length: 25 }, (_, i) => i).filter(c => !zeroLand.includes(c))
  const zeroWeighted = new EnclosureGrid(5, zeroWater, 6, 0, 0, {
    version: 2,
    tiles: [[7, -3]],
    portal: [],
  })
  const zeroResult = evaluate(zeroWeighted, [])
  expect(zeroResult.score).toBe(0) // area=3, penalty=-3, total=0
  const zeroBest = {
    score: 0,
    walls: [],
    board: enclosureFingerprint(zeroWeighted),
    achievedAt: 1,
  }
  expect(parseEnclosureBest(zeroBest)).toEqual(zeroBest)
})

test('rejects mismatched weighted fingerprints and invalid scores', () => {
  const land = [6, 7]
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
  const weighted = new EnclosureGrid(5, water, 6, 0, -3, {
    version: 2,
    tiles: [[7, -5]],
    portal: [],
  })
  const board = enclosureFingerprint(weighted)

  // Wrong score.
  expect(parseEnclosureBest({ score: 5, walls: [], board, achievedAt: 1 })).toBeNull()
  // Wrong walls.
  expect(parseEnclosureBest({ score: -3, walls: [7], board, achievedAt: 1 })).toBeNull()
  // Classic fingerprint (5 elements) should still work.
  const classic = new EnclosureGrid(3, [], 4, 4)
  const classicBest = { score: 1, walls: [1, 3, 5, 7], board: enclosureFingerprint(classic), achievedAt: 1 }
  expect(parseEnclosureBest(classicBest)).toEqual(classicBest)
})
