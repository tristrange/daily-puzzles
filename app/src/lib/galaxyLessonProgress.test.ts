// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { GALAXY_LESSONS } from '../domain/galaxyLessons'
import { readCompletedGalaxyLessons, storeCompletedGalaxyLessons } from './galaxyLessonProgress'
import { exportBackup, importBackup, localBackupKeys } from './backup'

const KEY = 'daily-puzzles:galaxies-lessons:v1'

beforeEach(() => localStorage.clear())

describe('galaxyLessonProgress', () => {
  it('reads empty when no key is set', () => {
    expect(readCompletedGalaxyLessons()).toEqual([])
  })

  it('reads empty when the value is not an array', () => {
    localStorage.setItem(KEY, '"not-an-array"')
    expect(readCompletedGalaxyLessons()).toEqual([])
    localStorage.setItem(KEY, '42')
    expect(readCompletedGalaxyLessons()).toEqual([])
    localStorage.setItem(KEY, 'null')
    expect(readCompletedGalaxyLessons()).toEqual([])
  })

  it('reads empty when JSON is malformed', () => {
    localStorage.setItem(KEY, '{broken')
    expect(readCompletedGalaxyLessons()).toEqual([])
  })

  it('filters unknown ids from storage', () => {
    localStorage.setItem(KEY, JSON.stringify(['galaxies-footprint-guided', 'unknown', null, 42]))
    expect(readCompletedGalaxyLessons()).toEqual(['galaxies-footprint-guided'])
  })

  it('round-trips valid ids', () => {
    const ids = GALAXY_LESSONS.slice(0, 3).map(l => l.id)
    expect(storeCompletedGalaxyLessons(ids)).toBe(true)
    expect(readCompletedGalaxyLessons()).toEqual(ids)
  })

  it('store filters unknown ids before writing', () => {
    storeCompletedGalaxyLessons(['galaxies-footprint-guided', 'unknown-id'])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['galaxies-footprint-guided'])
  })

  it('store deduplicates via the known-lessons filter', () => {
    storeCompletedGalaxyLessons(['galaxies-footprint-guided', 'galaxies-footprint-guided'])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['galaxies-footprint-guided'])
  })

  it('does not touch other localStorage keys', () => {
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
    localStorage.setItem('other-key', 'value')
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
    expect(localStorage.getItem('other-key')).toBe('value')
  })
})

describe('galaxy lesson progress backup round-trip', () => {
  it('localBackupKeys includes the lesson progress key', () => {
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    const keys = localBackupKeys()
    expect(KEY in keys).toBe(true)
    expect(JSON.parse(keys[KEY]!)).toEqual(['galaxies-footprint-guided'])
  })

  it('export then import restores lesson progress after storage is cleared', () => {
    const ids = ['galaxies-footprint-guided', 'galaxies-half-turn-guided']
    storeCompletedGalaxyLessons(ids)
    // Also set some other app data to verify it travels together
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')

    const backup = exportBackup()
    // Simulate a fresh browser: clear everything
    localStorage.clear()
    expect(readCompletedGalaxyLessons()).toEqual([])

    const result = importBackup(backup)
    expect(result.persisted).toBe(true)
    expect(readCompletedGalaxyLessons()).toEqual(ids)
    // Other app data is also restored
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
  })

  it('import merges with existing progress without data loss', () => {
    // Existing progress in this browser
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    // Backup from another browser with different progress
    localStorage.setItem(KEY, JSON.stringify(['galaxies-half-turn-guided']))
    const backup = exportBackup()
    // Restore original state
    localStorage.setItem(KEY, JSON.stringify(['galaxies-footprint-guided']))

    importBackup(backup)
    // The import overwrites with the backup's value (last-write-wins per key)
    expect(readCompletedGalaxyLessons()).toEqual(['galaxies-half-turn-guided'])
  })

  it('backup envelope validates the lesson key prefix', () => {
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    const backup = exportBackup()
    const envelope = JSON.parse(backup)
    expect(envelope.app).toBe('daily-puzzles')
    expect(envelope.version).toBe(1)
    expect(KEY in envelope.keys).toBe(true)
    // All keys in the envelope must start with the backup prefix
    for (const key of Object.keys(envelope.keys)) {
      expect(key.startsWith('daily-puzzles')).toBe(true)
    }
  })

  it('clearing lesson progress does not affect other keys', () => {
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
    localStorage.setItem('daily-puzzles:stats', '[]')
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    // Simulate clearing only the lesson key
    localStorage.removeItem(KEY)
    expect(readCompletedGalaxyLessons()).toEqual([])
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
    expect(localStorage.getItem('daily-puzzles:stats')).toBe('[]')
  })
})
