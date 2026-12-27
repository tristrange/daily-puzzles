import { afterEach, describe, expect, it, vi } from 'vitest'
import { GalaxyGrid, galaxySolutionWalls } from '../domain/galaxies'
import {
  clearGalaxyProgress,
  readGalaxyAttempt,
  readGalaxyProgress,
  storeGalaxyHints,
  storeGalaxyProgress,
  storeGalaxyTime,
} from './galaxyProgress'

const id = '2026-09-26-galaxies'
const centres = [[11, 1], [6, 3], [10, 3], [2, 6], [13, 6], [7, 10], [5, 11], [11, 11], [1, 12]] as const
const board = new GalaxyGrid(id, 7, centres)
const other = new GalaxyGrid('2027-01-05-galaxies', 7, [[9, 1], ...centres.slice(1)])
const solution = [3, 1, 1, 1, 2, 0, 4, 3, 3, 1, 1, 2, 2, 4, 3, 3, 1, 1, 1, 2, 4, 3, 3, 5, 5, 5, 5, 4, 3, 3, 5, 5, 7, 7, 4, 8, 3, 6, 5, 5, 7, 4, 8, 5, 5, 5, 5, 7, 7]
const key = `daily-puzzles.galaxies.v1.${id}`

function storage() {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => { values.set(name, value) },
    removeItem: (name: string) => { values.delete(name) },
  })
  return values
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Galaxies progress snapshots', () => {
  it('stores sorted editable walls with time and hints, and reloads them', () => {
    storage()
    expect(storeGalaxyProgress(board, new Set(['5:6', '0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 2)).toBe(true)
    expect(readGalaxyProgress(board)).toEqual({
      walls: ['0:1', '5:6'],
      elapsedMs: 1000,
      attemptElapsedMs: 400,
      hints: 2,
    })
    expect(readGalaxyProgress(other)).toBeNull()
  })

  it('rejects malformed, unsorted, duplicate, non-editable or solved snapshots on read', () => {
    const values = storage()
    storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 10 }, 0)
    const raw = JSON.parse(values.get(key)!)
    expect(readGalaxyProgress(board)?.walls).toEqual(['0:1'])
    for (const bad of [
      { ...raw, board: JSON.stringify([7, other.centres]) },
      { ...raw, walls: ['5:6', '0:1'] },
      { ...raw, walls: ['0:1', '0:1'] },
      { ...raw, walls: ['9:10'] },
      { ...raw, walls: ['0:1'], elapsedMs: -1 },
      { ...raw, walls: ['0:1'], hints: -1 },
      { ...raw, walls: ['0:1'], version: 2 },
      { ...raw, walls: [...galaxySolutionWalls(board, solution)] },
      'not json',
    ]) {
      values.set(key, typeof bad === 'string' ? bad : JSON.stringify(bad))
      expect(readGalaxyProgress(board), JSON.stringify(bad)).toBeNull()
    }
  })

  it('rejects invalid writes and clears a solved snapshot', () => {
    const values = storage()
    expect(storeGalaxyProgress(board, new Set(['9:10']), { elapsedMs: 0 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, ['0:1', '0:1'], { elapsedMs: 0 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, new Set(['5:6']), { elapsedMs: -1 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, new Set(['5:6']), { elapsedMs: 0 }, -1)).toBe(false)
    expect(values.has(key)).toBe(false)
    expect(storeGalaxyProgress(board, new Set(['5:6']), { elapsedMs: 0 }, 0)).toBe(true)
    expect(storeGalaxyProgress(board, galaxySolutionWalls(board, solution), { elapsedMs: 0 }, 0)).toBe(true)
    expect(values.has(key)).toBe(false)
  })

  it('reports storage refusal and clears explicitly', () => {
    storage()
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('quota') }, getItem: () => null, removeItem: () => {} })
    expect(storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 0 }, 0)).toBe(false)
    const values = storage()
    values.set(key, '{}')
    clearGalaxyProgress(board)
    expect(values.has(key)).toBe(false)
  })

  it('merges concurrent tab writes without losing elapsed time or hints', () => {
    const values = storage()
    let now = 100
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    expect(storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000 }, 1)).toBe(true)
    now = 200
    // A second tab with an older clock but more hints keeps both maximums.
    values.set(key, JSON.stringify({ ...JSON.parse(values.get(key)!), savedAt: 50 }))
    expect(storeGalaxyProgress(board, new Set(['5:6']), { elapsedMs: 700 }, 3)).toBe(true)
    expect(readGalaxyProgress(board)).toMatchObject({ walls: ['5:6'], elapsedMs: 1000, hints: 3 })
  })

  it('keeps newer walls, revision, attempt clock and hints when a stale tab flushes time', () => {
    const values = storage()
    storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const newerWalls = new Set([...staleTab.walls, '5:6'])
    storeGalaxyProgress(board, newerWalls, { elapsedMs: 1200, attemptElapsedMs: 500 }, 2)
    const committed = JSON.parse(values.get(key)!)

    expect(storeGalaxyTime(board, staleTab.walls, { elapsedMs: 1800, attemptElapsedMs: 1200 })).toBe(true)
    expect(readGalaxyProgress(board)).toMatchObject({
      walls: ['0:1', '5:6'],
      elapsedMs: 1800,
      attemptElapsedMs: 500,
      hints: 2,
    })
    const after = JSON.parse(values.get(key)!)
    expect(after.revision).toBe(committed.revision)
    expect(after.savedAt).toBe(committed.savedAt)
  })

  it('advances the attempt clock only for the wall revision the tab resumed', () => {
    const values = storage()
    storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const oldTab = readGalaxyAttempt(board)!
    // A reset followed by replaying the same wall is a new attempt, not a clock update.
    const replay = new Set(oldTab.walls)
    storeGalaxyProgress(board, replay, { elapsedMs: 1200, attemptElapsedMs: 50 }, 1)
    const committed = JSON.parse(values.get(key)!)

    storeGalaxyTime(board, oldTab.walls, { elapsedMs: 1800, attemptElapsedMs: 1200 })
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1800, attemptElapsedMs: 50 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
    storeGalaxyTime(board, replay, { elapsedMs: 1300, attemptElapsedMs: 150 })
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1800, attemptElapsedMs: 150 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
  })

  it('does not resurrect progress removed by a solve when a stale tab flushes time', () => {
    const values = storage()
    storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    storeGalaxyProgress(board, galaxySolutionWalls(board, solution), { elapsedMs: 1400, attemptElapsedMs: 500 }, 1)
    expect(values.has(key)).toBe(false)

    expect(storeGalaxyTime(board, staleTab.walls, { elapsedMs: 1800, attemptElapsedMs: 1200 })).toBe(true)
    expect(values.has(key)).toBe(false)
  })

  it('counts hints without replacing newer walls, revision or attempt clock', () => {
    const values = storage()
    storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const newerWalls = new Set([...staleTab.walls, '5:6'])
    storeGalaxyProgress(board, newerWalls, { elapsedMs: 1200, attemptElapsedMs: 500 }, 1)
    const committed = JSON.parse(values.get(key)!)

    expect(storeGalaxyHints(board, staleTab.walls, { elapsedMs: 1800, attemptElapsedMs: 1200 }, 3)).toBe(true)
    expect(readGalaxyProgress(board)).toMatchObject({
      walls: ['0:1', '5:6'], elapsedMs: 1800, attemptElapsedMs: 500, hints: 3,
    })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)

    const currentTab = readGalaxyAttempt(board)!
    storeGalaxyHints(board, currentTab.walls, { elapsedMs: 1900, attemptElapsedMs: 600 }, 4)
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1900, attemptElapsedMs: 600, hints: 4 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
  })
})
