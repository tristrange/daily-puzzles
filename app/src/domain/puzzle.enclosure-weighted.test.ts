import { expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020.js'
import dailyV1 from '../../public/puzzles/2026-11-11-enclosure.json'
import puzzleSchema from '@shared/schema/puzzle.schema.json'
import { EnclosureGrid, enclosureFingerprint } from './enclosure'
import { parsePuzzle, PuzzleParseError } from './puzzle'

// Daily weighted (generatorVersion 4) boards under the live shared schema:
// same daily fields as v1 except optimalScore is omitted in favor of a signed
// optimalWeightedScore (schema bounds -7..206), and mechanics is required in
// the weighted-preview shape. 12x12: land is the interior row-5 run
// [66, 67, 68], horse at 67, a -5 penalty tile at 68, budget 2. Walling 68
// encloses {66, 67} for a score of 2; leaving it reachable scores -2.
const size = 12
const land = [66, 67, 68]
const water = Array.from({ length: size * size }, (_, cell) => cell).filter(cell => !land.includes(cell))
const mechanics = { version: 2, tiles: [[68, -5]], portal: [] }
const weightedBoard = { size, water, horse: 67, wallBudget: 2, optimalWeightedScore: 2, mechanics }
const weightedDaily = { id: '2026-12-01-enclosure', type: 'enclosure', seed: 42, generatorVersion: 4, board: weightedBoard }

function readGrid(board: unknown, generatorVersion = 4) {
  const puzzle = parsePuzzle({ ...weightedDaily, board, generatorVersion })
  if (!(puzzle.board instanceof EnclosureGrid)) throw Error('enclosure grid expected')
  return puzzle.board
}

it('keeps the published version 1 fingerprint', () => {
  const grid = readGrid(dailyV1.board, 1)
  expect(grid.mechanics).toBeNull()
  expect(enclosureFingerprint(grid)).toBe(JSON.stringify([8, dailyV1.board.water, 19, 9, 17]))
})

it('parses a version 4 board into a weighted grid with the signed optimum in the optimal slot', () => {
  const grid = readGrid(weightedBoard)
  expect(grid.size).toBe(12)
  expect(grid.optimalScore).toBe(2)
  expect(grid.mechanics).toEqual(mechanics)
  // The fingerprint matches the engine witness convention: the weighted
  // optimum sits in the optimal-score slot and mechanics is appended.
  expect(enclosureFingerprint(grid)).toBe(JSON.stringify([size, water, 67, 2, 2, mechanics]))
})

it('accepts signed and zero optima within the constructor plausibility bounds', () => {
  // Two -5 penalties with budget 1: walling either leaves the other reachable,
  // so the optimum is 2 - 5 = -3. Constructor bounds for this board are
  // -7 (low) to 1 (high); the schema's daily bounds are the wider -7..206.
  const twoPenalties = { ...weightedBoard, wallBudget: 1, optimalWeightedScore: -3,
    mechanics: { version: 2, tiles: [[66, -5], [68, -5]], portal: [] } }
  expect(readGrid(twoPenalties, 4).optimalScore).toBe(-3)
  expect(readGrid({ ...twoPenalties, optimalWeightedScore: 0 }, 4).optimalScore).toBe(0)
  expect(() => readGrid({ ...twoPenalties, optimalWeightedScore: -8 }, 4)).toThrow()
  expect(() => readGrid({ ...twoPenalties, optimalWeightedScore: 2 }, 4)).toThrow()
})

it.each([12, 14, 15, 16])('accepts a size %i weighted daily file through the real schema', side => {
  const cells = side * side
  const horse = Math.floor(cells / 2) + 1
  const puzzle = parsePuzzle({ id: '2026-12-01-enclosure', type: 'enclosure', seed: 42, generatorVersion: 4,
    board: { size: side, horse, wallBudget: 1, optimalWeightedScore: 1,
      water: Array.from({ length: cells }, (_, cell) => cell).filter(cell => cell !== horse && cell !== horse + 1),
      mechanics: { version: 2, tiles: [], portal: [] } } })
  expect(puzzle.generatorVersion).toBe(4)
  if (!(puzzle.board instanceof EnclosureGrid)) throw Error('enclosure grid expected')
  expect(puzzle.board.size).toBe(side)
  expect(puzzle.board.mechanics).not.toBeNull()
})

it('forces old clients to reject a weighted daily file', () => {
  // A pre-v4 client applied the classic enclosure rules to every file. The
  // live schema still carries those rules as the classic branch of the
  // enclosure conditional, so deriving them from the shared schema (instead
  // of copying them here) proves old clients reject version 4 files on both
  // the pinned generatorVersion and the classic board shape.
  type Branch = { if?: { properties?: Record<string, unknown> }; then?: { else?: { properties?: Record<string, unknown> } } }
  const branches = (puzzleSchema as unknown as { allOf: Branch[] }).allOf
  const enclosure = branches.find(branch => (branch.if?.properties?.['type'] as { const?: string } | undefined)?.const === 'enclosure')
  const classic = enclosure?.then?.else?.properties
  if (!classic) throw new Error('classic enclosure rules not found in the shared schema')
  const validate = new Ajv2020({ allErrors: true, strict: true }).compile({
    type: 'object', required: ['generatorVersion', 'board'], properties: classic,
  })
  expect(validate(weightedDaily)).toBe(false)
  const keys = (validate.errors ?? []).map(error => {
    const params = error.params as { missingProperty?: string; additionalProperty?: string }
    return `${error.instancePath}:${error.keyword}:${params.missingProperty ?? params.additionalProperty ?? ''}`
  })
  expect(keys.some(key => key.includes('generatorVersion'))).toBe(true)
  expect(keys.some(key => key.includes('optimalScore'))).toBe(true)
  // Sanity: the same classic rules still accept a published version 1 file.
  expect(validate(dailyV1)).toBe(true)
})

it.each([
  ['missing mechanics', { ...weightedBoard, mechanics: undefined }],
  ['null mechanics', { ...weightedBoard, mechanics: null }],
  ['missing optimalWeightedScore', { size, water, horse: 67, wallBudget: 2, mechanics }],
])('rejects a version 4 board with %s', (_name, board) => {
  expect(() => readGrid(board, 4)).toThrow(PuzzleParseError)
})

it.each([0, 2, 3, 5])('rejects unsupported enclosure generator version %i', version => {
  expect(() => readGrid(weightedBoard, version)).toThrow(PuzzleParseError)
  expect(() => readGrid(dailyV1.board, version)).toThrow(PuzzleParseError)
})
