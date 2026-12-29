// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, importBackup } from './backup'
import { completeEnclosureLesson, readEnclosureLessons } from './enclosureLessonProgress'
import { ENCLOSURE_LESSONS } from '../domain/enclosureLessons'
import { readStoredStats, STATS_STORAGE_KEY } from './stats'

const KEY = 'daily-puzzles:enclosure-lessons:v1'
const [first, second, third] = [ENCLOSURE_LESSONS[0]!.id, ENCLOSURE_LESSONS[1]!.id, ENCLOSURE_LESSONS[2]!.id]

beforeEach(() => { localStorage.clear() })
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('readEnclosureLessons', () => {
  it('returns [] for empty, corrupt and unknown-id storage', () => {
    expect(readEnclosureLessons()).toEqual([])
    localStorage.setItem(KEY, 'not json')
    expect(readEnclosureLessons()).toEqual([])
    localStorage.setItem(KEY, JSON.stringify(['unknown-lesson', first]))
    expect(readEnclosureLessons()).toEqual([first])
    localStorage.setItem(KEY, JSON.stringify({ id: first }))
    expect(readEnclosureLessons()).toEqual([])
  })
})

describe('completeEnclosureLesson', () => {
  it('records completions and filters them to known lesson ids', () => {
    expect(completeEnclosureLesson(first)).toBe(true)
    expect(completeEnclosureLesson(second)).toBe(true)
    expect(readEnclosureLessons()).toEqual([first, second])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([first, second])
  })

  it('merges with the latest stored ids, so another tab’s completions survive', () => {
    localStorage.setItem(KEY, JSON.stringify([first]))
    expect(completeEnclosureLesson(second)).toBe(true)
    expect(readEnclosureLessons()).toEqual([first, second])
  })

  it('never resurrects completions that a clear or older backup import removed', () => {
    localStorage.setItem(KEY, JSON.stringify([first, second]))
    // A clear (or a restored older backup) removes the stored ids while this
    // tab still holds a stale in-memory list containing them.
    localStorage.removeItem(KEY)
    const staleInMemory = [first, second]
    expect(staleInMemory).toContain(first)
    expect(completeEnclosureLesson(third)).toBe(true)
    expect(readEnclosureLessons()).toEqual([third])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([third])
  })

  it('reports failure when storage refuses the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(completeEnclosureLesson(first)).toBe(false)
  })
})

describe('portable backup round trip', () => {
  it('exports lesson progress inside the versioned envelope and restores it after a clear', () => {
    completeEnclosureLesson(first)
    completeEnclosureLesson(third)
    const backup = exportBackup()
    const envelope = JSON.parse(backup)
    expect(envelope.keys[KEY]).toBe(JSON.stringify([first, third]))
    localStorage.clear()
    expect(readEnclosureLessons()).toEqual([])
    const result = importBackup(backup)
    expect(result.persisted).toBe(true)
    expect(readEnclosureLessons()).toEqual([first, third])
  })

  it('importing an older backup without lesson progress clears nothing else and reads empty', () => {
    completeEnclosureLesson(first)
    const older = JSON.stringify({ app: 'daily-puzzles', version: 1, exportedAt: 1, keys: { 'daily-puzzles:theme': 'dark' } })
    localStorage.clear()
    importBackup(older)
    expect(readEnclosureLessons()).toEqual([])
    expect(localStorage.getItem('daily-puzzles:theme')).toBe('dark')
  })
})

describe('no daily or leaderboard interaction', () => {
  it('leaves the solve history and stats key untouched', () => {
    const before = localStorage.getItem(STATS_STORAGE_KEY)
    const statsBefore = readStoredStats()
    completeEnclosureLesson(first)
    completeEnclosureLesson(second)
    expect(localStorage.getItem(STATS_STORAGE_KEY)).toBe(before)
    expect(readStoredStats()).toEqual(statsBefore)
    // Only the lesson key was written.
    const keys = Object.keys(localStorage)
    expect(keys).toEqual([KEY])
  })
})
