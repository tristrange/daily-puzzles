import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EnclosureGrid, enclosureFingerprint } from '../domain/enclosure'
import { isEnclosurePuzzle } from '../domain/puzzle'
import { enclosureSolutionUrl, loadEnclosureSolution, parseEnclosureSolution } from './enclosureSolution'
import { loadPuzzle, PuzzleCorruptError, puzzleUrl } from './puzzles'

// Integration tests for daily weighted (generatorVersion 4) enclosure boards,
// validated against the real shared schema, which admits version 4 boards
// whose optimalScore is omitted in favor of a signed optimalWeightedScore
// (daily bounds -7..206) with required mechanics (sizes 12/14/15/16,
// wallBudget 1-20).
//
// 12x12: land is the interior row-5 run [66, 67, 68], horse at 67.
// Positive board: one -5 penalty tile at 68, budget 2 — walling 68 encloses
// {66, 67} for the certified optimum 2 (leaving it reachable scores -2).
// Negative board: -5 penalty tiles at 66 and 68, budget 1 — walling either
// leaves the other reachable, so the certified optimum is 2 - 5 = -3.
const size = 12
const land = [66, 67, 68]
const water = Array.from({ length: size * size }, (_, cell) => cell).filter(cell => !land.includes(cell))

function daily(wallBudget: number, tiles: number[][], optimalWeightedScore: number) {
  return { id: '2026-12-01-enclosure', type: 'enclosure', seed: 42, generatorVersion: 4,
    board: { size, water, horse: 67, wallBudget, optimalWeightedScore,
      mechanics: { version: 2, tiles, portal: [] } } }
}

function witnessFor(puzzle: ReturnType<typeof daily>, walls: number[]) {
  const grid = new EnclosureGrid(size, water, 67, puzzle.board.wallBudget, puzzle.board.optimalWeightedScore, puzzle.board.mechanics)
  return { version: 1, id: puzzle.id, board: enclosureFingerprint(grid), walls }
}

const positive = daily(2, [[68, -5]], 2)
const positiveWitness = witnessFor(positive, [68])
const negative = daily(1, [[66, -5], [68, -5]], -3)
const negativeWitness = witnessFor(negative, [66])

const downloads = new Map<string, Map<string, Response>>()
beforeEach(() => {
  downloads.clear()
  vi.stubGlobal('caches', { open: async (name: string) => {
    const entries = downloads.get(name) ?? new Map<string, Response>()
    downloads.set(name, entries)
    return {
      put: async (url: string, response: Response) => { entries.set(url, response.clone()) },
      match: async (url: string) => entries.get(url)?.clone(),
    }
  } })
})
afterEach(() => vi.unstubAllGlobals())

const offline = async (): Promise<Response> => { throw new TypeError('Failed to fetch') }

function fetcherFor(puzzle: unknown, witness: unknown) {
  return async (url: string) => new Response(JSON.stringify(url.includes('/solutions/') ? witness : puzzle))
}

it('loads a weighted daily board, caches it, and reopens it offline with its mechanics', async () => {
  const puzzle = await loadPuzzle(positive.id, fetcherFor(positive, positiveWitness))
  if (!isEnclosurePuzzle(puzzle)) throw Error('enclosure expected')
  expect(puzzle.generatorVersion).toBe(4)
  expect(puzzle.board.size).toBe(12)
  expect(puzzle.board.optimalScore).toBe(2)
  expect(puzzle.board.mechanics).toEqual(positive.board.mechanics)
  expect(downloads.get('daily-puzzles.puzzles:/:v1')?.has(puzzleUrl(positive.id))).toBe(true)
  const reopened = await loadPuzzle(positive.id, offline)
  expect(reopened).toEqual(puzzle)
})

it('downloads the matching witness with the board and reveals it offline', async () => {
  const puzzle = await loadPuzzle(positive.id, fetcherFor(positive, positiveWitness))
  if (!isEnclosurePuzzle(puzzle)) throw Error('enclosure expected')
  await vi.waitFor(() => expect(downloads.get('daily-puzzles.enclosure-solutions:/:v1')?.has(enclosureSolutionUrl(positive.id))).toBe(true))
  const solution = await loadEnclosureSolution(positive.id, puzzle.board, offline)
  expect(solution).toEqual(positiveWitness)
  expect(parseEnclosureSolution(positiveWitness, positive.id, puzzle.board)).toEqual(positiveWitness)
})

it('carries a negative optimalWeightedScore through loading, caching, and witness validation', async () => {
  const puzzle = await loadPuzzle(negative.id, fetcherFor(negative, negativeWitness))
  if (!isEnclosurePuzzle(puzzle)) throw Error('enclosure expected')
  expect(puzzle.board.optimalScore).toBe(-3)
  await vi.waitFor(() => expect(downloads.get('daily-puzzles.enclosure-solutions:/:v1')?.has(enclosureSolutionUrl(negative.id))).toBe(true))
  const solution = await loadEnclosureSolution(negative.id, puzzle.board, offline)
  expect(solution).toEqual(negativeWitness)
  expect(await loadPuzzle(negative.id, offline)).toEqual(puzzle)
})

it.each([
  ['optimalScore instead of optimalWeightedScore', { ...positive, board: { size, water, horse: 67, wallBudget: 2, optimalScore: 2, mechanics: positive.board.mechanics } }],
  ['optimalScore alongside optimalWeightedScore', { ...positive, board: { ...positive.board, optimalScore: 2 } }],
  ['missing mechanics', { ...positive, board: { ...positive.board, mechanics: undefined } }],
  ['a classic size', { ...positive, board: { ...positive.board, size: 8 } }],
  ['a wall budget below the daily minimum', { ...positive, board: { ...positive.board, wallBudget: 0 } }],
  ['an optimalWeightedScore above the daily bound', { ...positive, board: { ...positive.board, optimalWeightedScore: 207 } }],
  ['an optimalWeightedScore below the daily bound', { ...positive, board: { ...positive.board, optimalWeightedScore: -8 } }],
])('rejects a weighted daily file with %s and caches nothing', async (_name, body) => {
  await expect(loadPuzzle(positive.id, async () => new Response(JSON.stringify(body)))).rejects.toBeInstanceOf(PuzzleCorruptError)
  expect(downloads.get('daily-puzzles.puzzles:/:v1')?.has(puzzleUrl(positive.id))).toBe(false)
})
