// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { EnclosureGrid, enclosureFingerprint, evaluate } from '../domain/enclosure'
import { exportBackup, importBackup } from './backup'
import { readEnclosureProgress, storeEnclosureProgress } from './enclosureProgress'
import { betterEnclosureBest, parseEnclosureBest, validatedEnclosureBest, validatedEnclosureFirst, type EnclosureBest } from './enclosureResults'
import { parseEnclosureSolution } from './enclosureSolution'
import { parseStats, readStoredStats, storeEnclosureResult, STATS_STORAGE_KEY, type SolveRecord } from './stats'

// Signed-score saves for daily weighted boards: first/best results, stats
// history, backup round trips, in-progress saves and solution witnesses.
//
// 5x5: horse at 6, -5 penalty tile at 7, everything else water. With no walls
// the horse reaches {6, 7} for a score of 2 - 5 = -3; walling 7 scores 1.
const land = [6, 7]
const water = Array.from({ length: 25 }, (_, cell) => cell).filter(cell => !land.includes(cell))
const mechanics = { version: 2, tiles: [[7, -5]], portal: [] }
const grid = new EnclosureGrid(5, water, 6, 1, 1, mechanics)
const board = enclosureFingerprint(grid)

const first: EnclosureBest = { score: -3, walls: [], board, achievedAt: 1000 }
const improved: EnclosureBest = { score: 1, walls: [7], board, achievedAt: 2000 }
const record: SolveRecord = { id: '2026-12-01-enclosure', puzzleType: 'enclosure', size: 5, elapsedMs: 60000, hints: 0, solvedAt: 1000,
  enclosureFirst: first, enclosureBest: first }

function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    get length() { return map.size },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  })
  return map
}

afterEach(() => vi.unstubAllGlobals())

it('round-trips a signed first and best through the stats history', () => {
  const stored = parseStats(JSON.stringify([record]))
  expect(stored).toHaveLength(1)
  expect(validatedEnclosureFirst(stored[0], grid)).toEqual(first)
  expect(validatedEnclosureBest(stored[0], grid)).toEqual(first)
  // An improvement keeps the first result and raises the best.
  const later = parseStats(JSON.stringify([record, { ...record, solvedAt: 2000, enclosureBest: improved }]))
  expect(validatedEnclosureFirst(later[0], grid)).toEqual(first)
  expect(validatedEnclosureBest(later[0], grid)).toEqual(improved)
  // A tampered signed score is recomputed and dropped.
  expect(parseStats(JSON.stringify([{ ...record, enclosureBest: { ...first, score: -2 } }]))[0]?.enclosureBest).toBeUndefined()
})

it('orders signed bests by score, then walls, then time', () => {
  const lower: EnclosureBest = { ...first, score: -5, achievedAt: 500 }
  expect(betterEnclosureBest(first, lower)).toEqual(first)
  expect(betterEnclosureBest(lower, first)).toEqual(first)
  const zero: EnclosureBest = { ...first, score: 0 }
  expect(betterEnclosureBest(zero, first)?.score).toBe(0)
  expect(betterEnclosureBest(first, improved)).toEqual(improved)
})

it('persists a signed result through the coordinated store', () => {
  stubStorage()
  const improvement: SolveRecord = { id: record.id, puzzleType: 'enclosure', size: 5, elapsedMs: 60000, hints: 0, solvedAt: 3000, enclosureBest: improved }
  const stored = storeEnclosureResult(improvement, grid)
  expect(validatedEnclosureBest(stored[0], grid)).toEqual(improved)
  expect(validatedEnclosureBest(readStoredStats()[0], grid)).toEqual(improved)
})

it('round-trips signed results and weighted progress through a backup', () => {
  const map = stubStorage({ [STATS_STORAGE_KEY]: JSON.stringify([record]) })
  storeEnclosureProgress(record.id, { grid, walls: [7] }, { elapsedMs: 1000 })
  const backup = exportBackup()
  map.clear()
  const restored = importBackup(backup)
  expect(restored.imported).toBe(1)
  expect(validatedEnclosureFirst(restored.records[0], grid)).toEqual(first)
  const progress = readEnclosureProgress(record.id, grid)
  expect(progress?.game.walls).toEqual([7])
  expect(progress?.elapsedMs).toBe(1000)
})

it('saves and reloads in-progress walls on a weighted board fingerprint', () => {
  stubStorage()
  expect(storeEnclosureProgress(record.id, { grid, walls: [] }, { elapsedMs: 500 })).toBe(true)
  const progress = readEnclosureProgress(record.id, grid)
  expect(progress?.game.walls).toEqual([])
  // A classic grid with the same geometry but no mechanics is a different board.
  const classic = new EnclosureGrid(5, water, 6, 1, 1)
  expect(enclosureFingerprint(classic)).not.toBe(board)
  expect(readEnclosureProgress(record.id, classic)).toBeNull()
})

it('validates a signed optimal witness against its weighted board', () => {
  const forced = new EnclosureGrid(5, water, 6, 0, -3, mechanics)
  const witness = { version: 1, id: record.id, board: enclosureFingerprint(forced), walls: [] }
  expect(evaluate(forced, [])).toEqual({ escaped: false, reachable: [6, 7], score: -3 })
  expect(parseEnclosureSolution(witness, record.id, forced)).toEqual(witness)
  expect(parseEnclosureSolution(witness, record.id, grid)).toBeNull()
  expect(parseEnclosureSolution({ ...witness, board }, record.id, grid)).toBeNull()
})

it('parses a signed best from its self-contained fingerprint', () => {
  expect(parseEnclosureBest(first)).toEqual(first)
  expect(parseEnclosureBest({ ...first, score: 0 })).toBeNull()
  expect(parseEnclosureBest({ ...first, board: JSON.stringify([5, water, 6, 1, -3]) })).toBeNull()
})
