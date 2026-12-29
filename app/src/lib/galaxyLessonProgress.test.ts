// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { GALAXY_LESSONS } from '../domain/galaxyLessons'
import { readCompletedGalaxyLessons, storeCompletedGalaxyLessons } from './galaxyLessonProgress'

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

  it('storage key uses the daily-puzzles prefix for backup inclusion', () => {
    expect(KEY).toMatch(/^daily-puzzles:/)
  })

  it('does not touch other localStorage keys', () => {
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
    localStorage.setItem('other-key', 'value')
    storeCompletedGalaxyLessons(['galaxies-footprint-guided'])
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
    expect(localStorage.getItem('other-key')).toBe('value')
  })
})
