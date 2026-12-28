import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, importBackup } from './backup'
import { emptyGalaxyNotes, GalaxyGrid, galaxySolutionWalls, type GalaxySnapshot } from '../domain/galaxies'
import {
  clearGalaxyProgress,
  readGalaxyAttempt,
  readGalaxyProgress,
  storeGalaxyHints,
  storeGalaxyProgress,
  storeGalaxyTime,
} from './legacyGalaxyProgress.fixture'

const id = '2026-09-26-galaxies'
const centres = [[11, 1], [6, 3], [10, 3], [2, 6], [13, 6], [7, 10], [5, 11], [11, 11], [1, 12]] as const
const board = new GalaxyGrid(id, 7, centres)
const other = new GalaxyGrid('2027-01-05-galaxies', 7, [[9, 1], ...centres.slice(1)])
const solution = [3, 1, 1, 1, 2, 0, 4, 3, 3, 1, 1, 2, 2, 4, 3, 3, 1, 1, 1, 2, 4, 3, 3, 5, 5, 5, 5, 4, 3, 3, 5, 5, 7, 7, 4, 8, 3, 6, 5, 5, 7, 4, 8, 5, 5, 5, 5, 7, 7]
const key = `daily-puzzles.galaxies.v1.${id}`

/** Convenience: build a snapshot from walls alone (no notes). */
function snap(walls: Iterable<string>, notes?: GalaxySnapshot['notes']): GalaxySnapshot {
  return { walls: new Set(walls), notes: notes ?? emptyGalaxyNotes() }
}

function storage() {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    get length() { return values.size },
    key: (index: number) => [...values.keys()][index] ?? null,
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
    expect(storeGalaxyProgress(board, snap(['5:6', '0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 2)).toBe(true)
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
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 10 }, 0)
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
    expect(storeGalaxyProgress(board, snap(['9:10']), { elapsedMs: 0 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, snap(['5:6']), { elapsedMs: -1 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, snap(['5:6']), { elapsedMs: 0 }, -1)).toBe(false)
    expect(values.has(key)).toBe(false)
    expect(storeGalaxyProgress(board, snap(['5:6']), { elapsedMs: 0 }, 0)).toBe(true)
    expect(storeGalaxyProgress(board, snap(galaxySolutionWalls(board, solution)), { elapsedMs: 0 }, 0)).toBe(true)
    expect(values.has(key)).toBe(false)
  })

  it('reports storage refusal and clears explicitly', () => {
    storage()
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('quota') }, getItem: () => null, removeItem: () => {} })
    expect(storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 0 }, 0)).toBe(false)
    const values = storage()
    values.set(key, '{}')
    clearGalaxyProgress(board)
    expect(values.has(key)).toBe(false)
  })

  it('merges concurrent tab writes without losing elapsed time or hints', () => {
    const values = storage()
    let now = 100
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    expect(storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000 }, 1)).toBe(true)
    now = 200
    // A second tab with an older clock but more hints keeps both maximums.
    values.set(key, JSON.stringify({ ...JSON.parse(values.get(key)!), savedAt: 50 }))
    expect(storeGalaxyProgress(board, snap(['5:6']), { elapsedMs: 700 }, 3)).toBe(true)
    expect(readGalaxyProgress(board)).toMatchObject({ walls: ['5:6'], elapsedMs: 1000, hints: 3 })
  })

  it('keeps newer walls, revision, attempt clock and hints when a stale tab flushes time', () => {
    const values = storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    const newerWalls = new Set([...staleTab.walls, '5:6'])
    storeGalaxyProgress(board, snap(newerWalls), { elapsedMs: 1200, attemptElapsedMs: 500 }, 2)
    const committed = JSON.parse(values.get(key)!)

    expect(storeGalaxyTime(board, staleSnapshot, { elapsedMs: 1800, attemptElapsedMs: 1200 })).toBe(true)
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
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const oldTab = readGalaxyAttempt(board)!
    const oldSnapshot: GalaxySnapshot = { walls: oldTab.walls, notes: oldTab.notes }
    // A reset followed by replaying the same wall is a new attempt, not a clock update.
    const replay = snap(oldTab.walls)
    storeGalaxyProgress(board, replay, { elapsedMs: 1200, attemptElapsedMs: 50 }, 1)
    const committed = JSON.parse(values.get(key)!)

    storeGalaxyTime(board, oldSnapshot, { elapsedMs: 1800, attemptElapsedMs: 1200 })
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1800, attemptElapsedMs: 50 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
    storeGalaxyTime(board, replay, { elapsedMs: 1300, attemptElapsedMs: 150 })
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1800, attemptElapsedMs: 150 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
  })

  it('does not resurrect progress removed by a solve when a stale tab flushes time', () => {
    const values = storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    storeGalaxyProgress(board, snap(galaxySolutionWalls(board, solution)), { elapsedMs: 1400, attemptElapsedMs: 500 }, 1)
    expect(values.has(key)).toBe(false)

    expect(storeGalaxyTime(board, staleSnapshot, { elapsedMs: 1800, attemptElapsedMs: 1200 })).toBe(true)
    expect(values.has(key)).toBe(false)
  })

  it('counts hints without replacing newer walls, revision or attempt clock', () => {
    const values = storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    const newerWalls = new Set([...staleTab.walls, '5:6'])
    storeGalaxyProgress(board, snap(newerWalls), { elapsedMs: 1200, attemptElapsedMs: 500 }, 1)
    const committed = JSON.parse(values.get(key)!)

    expect(storeGalaxyHints(board, staleSnapshot, { elapsedMs: 1800, attemptElapsedMs: 1200 }, 3)).toBe(true)
    expect(readGalaxyProgress(board)).toMatchObject({
      walls: ['0:1', '5:6'], elapsedMs: 1800, attemptElapsedMs: 500, hints: 3,
    })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)

    const currentTab = readGalaxyAttempt(board)!
    const currentSnapshot: GalaxySnapshot = { walls: currentTab.walls, notes: currentTab.notes }
    storeGalaxyHints(board, currentSnapshot, { elapsedMs: 1900, attemptElapsedMs: 600 }, 4)
    expect(readGalaxyProgress(board)).toMatchObject({ elapsedMs: 1900, attemptElapsedMs: 600, hints: 4 })
    expect(JSON.parse(values.get(key)!).revision).toBe(committed.revision)
  })
})

describe('Galaxies working notes persistence', () => {
  it('round-trips cell ownership and edge cross notes with walls', () => {
    storage()
    const notes = {
      cells: new Map([[0, 3], [5, 3], [12, 1]]),
      edges: new Set(['1:2', '3:4']),
    }
    expect(storeGalaxyProgress(board, { walls: new Set(['0:1']), notes }, { elapsedMs: 1000, attemptElapsedMs: 400 }, 2)).toBe(true)
    const progress = readGalaxyProgress(board)
    expect(progress?.walls).toEqual(['0:1'])
    expect(progress?.notes).toEqual({
      cells: [[0, 3], [5, 3], [12, 1]],
      edges: ['1:2', '3:4'],
    })
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.notes.cells.get(0)).toBe(3)
    expect(attempt.notes.cells.get(5)).toBe(3)
    expect(attempt.notes.edges.has('1:2')).toBe(true)
  })

  it('round-trips walls, notes and counters through the full-state backup', () => {
    const values = storage()
    const snapshot = snap(['0:1'], { cells: new Map([[0, 3], [5, 3]]), edges: new Set(['1:2']) })
    expect(storeGalaxyProgress(board, snapshot, { elapsedMs: 1200, attemptElapsedMs: 400 }, 2)).toBe(true)
    const backup = exportBackup()
    values.clear()
    expect(readGalaxyProgress(board)).toBeNull()
    expect(importBackup(backup)).toMatchObject({ restored: 1, persisted: true })
    expect(readGalaxyProgress(board)).toEqual({
      walls: ['0:1'], notes: { cells: [[0, 3], [5, 3]], edges: ['1:2'] },
      elapsedMs: 1200, attemptElapsedMs: 400, hints: 2,
    })
  })

  it('omits the notes field when both collections are empty (wall-only save)', () => {
    const values = storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000 }, 0)
    const raw = JSON.parse(values.get(key)!)
    expect(raw['notes']).toBeUndefined()
    expect(readGalaxyProgress(board)?.notes).toBeUndefined()
  })

  it('reads a legacy wall-only save (no notes field) with empty notes', () => {
    const values = storage()
    // Simulate a pre-notes v1 save: no notes key at all.
    values.set(key, JSON.stringify({
      version: 1,
      revision: 'abc',
      board: JSON.stringify([7, centres]),
      walls: ['0:1', '5:6'],
      elapsedMs: 500,
      hints: 1,
      savedAt: 100,
    }))
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.walls).toEqual(new Set(['0:1', '5:6']))
    expect(attempt.notes.cells.size).toBe(0)
    expect(attempt.notes.edges.size).toBe(0)
    expect(attempt.elapsedMs).toBe(500)
    expect(attempt.hints).toBe(1)
  })

  it('ignores malformed optional notes without losing valid walls', () => {
    const values = storage()
    const base = {
      version: 1,
      revision: 'abc',
      board: JSON.stringify([7, centres]),
      walls: ['0:1'],
      elapsedMs: 500,
      hints: 0,
      savedAt: 100,
    }
    for (const notes of [
      'not an object',
      42,
      null,
      { cells: 'not an array', edges: 'not an array' },
      { cells: [[0, 3], ['bad', 1], [999, 0], [1, 99], [0, 4]], edges: ['1:2', 'bad-edge', '9:10', 42] },
      { cells: [[0]], edges: [] },
      { cells: 'x', edges: ['0:1'] },
    ]) {
      values.set(key, JSON.stringify({ ...base, notes }))
      const attempt = readGalaxyAttempt(board)
      expect(attempt, JSON.stringify(notes)).not.toBeNull()
      expect(attempt!.walls).toEqual(new Set(['0:1']))
    }
    // Valid entries survive alongside malformed ones.
    values.set(key, JSON.stringify({
      ...base,
      notes: { cells: [[0, 3], ['bad', 1], [5, 99], [7, 2]], edges: ['1:2', 'nope', '5:6'] },
    }))
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.notes.cells.get(0)).toBe(3)
    expect(attempt.notes.cells.get(7)).toBe(2)
    expect(attempt.notes.cells.size).toBe(2)
    expect(attempt.notes.edges.has('1:2')).toBe(true)
    expect(attempt.notes.edges.has('5:6')).toBe(true)
    expect(attempt.notes.edges.size).toBe(2)
  })

  it('rejects writes with invalid note entries', () => {
    storage()
    expect(storeGalaxyProgress(board, {
      walls: new Set(['0:1']),
      notes: { cells: new Map([[999, 0]]), edges: new Set() },
    }, { elapsedMs: 0 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, {
      walls: new Set(['0:1']),
      notes: { cells: new Map([[0, 99]]), edges: new Set() },
    }, { elapsedMs: 0 }, 0)).toBe(false)
    expect(storeGalaxyProgress(board, {
      walls: new Set(['0:1']),
      notes: { cells: new Map(), edges: new Set(['9:10']) },
    }, { elapsedMs: 0 }, 0)).toBe(false)
  })

  it('clock flush from a stale tab preserves newer notes as well as walls', () => {
    const values = storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000, attemptElapsedMs: 400 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    // Newer tab commits walls AND notes.
    const newerNotes = { cells: new Map([[0, 3], [5, 3]]), edges: new Set(['1:2']) }
    storeGalaxyProgress(board, { walls: new Set(['0:1', '5:6']), notes: newerNotes }, { elapsedMs: 1200, attemptElapsedMs: 500 }, 2)
    const committed = JSON.parse(values.get(key)!)

    expect(storeGalaxyTime(board, staleSnapshot, { elapsedMs: 1800, attemptElapsedMs: 1200 })).toBe(true)
    const progress = readGalaxyProgress(board)!
    expect(progress.walls).toEqual(['0:1', '5:6'])
    expect(progress.notes).toEqual({ cells: [[0, 3], [5, 3]], edges: ['1:2'] })
    const after = JSON.parse(values.get(key)!)
    expect(after.revision).toBe(committed.revision)
  })

  it('hint flush from a stale tab preserves newer notes', () => {
    storage()
    storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    const newerNotes = { cells: new Map([[2, 1]]), edges: new Set(['3:4']) }
    storeGalaxyProgress(board, { walls: new Set(['0:1', '5:6']), notes: newerNotes }, { elapsedMs: 1200 }, 1)

    expect(storeGalaxyHints(board, staleSnapshot, { elapsedMs: 1800 }, 3)).toBe(true)
    const progress = readGalaxyProgress(board)!
    expect(progress.walls).toEqual(['0:1', '5:6'])
    expect(progress.notes).toEqual({ cells: [[2, 1]], edges: ['3:4'] })
    expect(progress.hints).toBe(3)
  })

  it('solve clears notes along with walls; stale tab cannot resurrect either', () => {
    const values = storage()
    const notes = { cells: new Map([[0, 3]]), edges: new Set(['1:2']) }
    storeGalaxyProgress(board, { walls: new Set(['0:1']), notes }, { elapsedMs: 1000 }, 1)
    const staleTab = readGalaxyAttempt(board)!
    const staleSnapshot: GalaxySnapshot = { walls: staleTab.walls, notes: staleTab.notes }
    storeGalaxyProgress(board, snap(galaxySolutionWalls(board, solution)), { elapsedMs: 1400 }, 1)
    expect(values.has(key)).toBe(false)

    expect(storeGalaxyTime(board, staleSnapshot, { elapsedMs: 1800 })).toBe(true)
    expect(values.has(key)).toBe(false)
  })

  it('solve failure restores the prior full snapshot including notes', () => {
    storage()
    const notes = { cells: new Map([[0, 3]]), edges: new Set(['1:2']) }
    const before: GalaxySnapshot = { walls: new Set(['0:1']), notes }
    storeGalaxyProgress(board, before, { elapsedMs: 1000 }, 1)
    // Simulate solve-failure restore: write the prior snapshot back.
    storeGalaxyProgress(board, before, { elapsedMs: 1400 }, 1)
    const progress = readGalaxyProgress(board)!
    expect(progress.walls).toEqual(['0:1'])
    expect(progress.notes).toEqual({ cells: [[0, 3]], edges: ['1:2'] })
  })

  it('wall wins over a contradictory cross on load (sanitized)', () => {
    const values = storage()
    // A hand-edited or legacy save carries both a wall and a cross on 0:1.
    values.set(key, JSON.stringify({
      version: 1,
      revision: 'abc',
      board: JSON.stringify([7, centres]),
      walls: ['0:1', '5:6'],
      notes: { cells: [[0, 3]], edges: ['0:1', '1:2'] },
      elapsedMs: 500,
      hints: 0,
      savedAt: 100,
    }))
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.walls).toEqual(new Set(['0:1', '5:6']))
    // The cross on 0:1 is dropped; the cross on 1:2 survives.
    expect(attempt.notes.edges.has('0:1')).toBe(false)
    expect(attempt.notes.edges.has('1:2')).toBe(true)
    expect(attempt.notes.cells.get(0)).toBe(3)
  })

  it('wall wins over a contradictory cross on write (normalized)', () => {
    const values = storage()
    storeGalaxyProgress(board, {
      walls: new Set(['0:1']),
      notes: { cells: new Map([[0, 3]]), edges: new Set(['0:1', '1:2']) },
    }, { elapsedMs: 500 }, 0)
    const raw = JSON.parse(values.get(key)!)
    expect(raw.walls).toEqual(['0:1'])
    expect(raw.notes.edges).toEqual(['1:2'])
    expect(raw.notes.cells).toEqual([[0, 3]])
    // Round-trip preserves the sanitized state.
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.notes.edges.has('0:1')).toBe(false)
    expect(attempt.notes.edges.has('1:2')).toBe(true)
  })

  it('old wall-only saves still load intact after sanitization', () => {
    const values = storage()
    values.set(key, JSON.stringify({
      version: 1,
      revision: 'abc',
      board: JSON.stringify([7, centres]),
      walls: ['0:1', '5:6'],
      elapsedMs: 500,
      hints: 1,
      savedAt: 100,
    }))
    const attempt = readGalaxyAttempt(board)!
    expect(attempt.walls).toEqual(new Set(['0:1', '5:6']))
    expect(attempt.notes.cells.size).toBe(0)
    expect(attempt.notes.edges.size).toBe(0)
    expect(attempt.elapsedMs).toBe(500)
    expect(attempt.hints).toBe(1)
  })
})
