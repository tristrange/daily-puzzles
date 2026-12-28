import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SUDOKU_PREFERENCES,
  parseSudokuPreferences,
  readSudokuPreferences,
  storeSudokuPreferences,
  SUDOKU_PREFERENCES_KEY,
} from './sudokuPreferences'

let values: Map<string, string>
beforeEach(() => {
  values = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('sudoku preferences', () => {
  it('defaults to cell-first for absent, malformed and future data', () => {
    expect(parseSudokuPreferences(null)).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(parseSudokuPreferences('{')).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(parseSudokuPreferences('{"version":2,"digitFirst":true}')).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(parseSudokuPreferences('{"version":1,"digitFirst":"yes"}')).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(parseSudokuPreferences('{"version":1}')).toEqual(DEFAULT_SUDOKU_PREFERENCES)
  })

  it('parses an explicit opt-in and round trips it', () => {
    const optedIn = parseSudokuPreferences('{"version":1,"digitFirst":true}')
    expect(optedIn).toEqual({ version: 1, digitFirst: true })
    expect(parseSudokuPreferences(JSON.stringify(optedIn))).toEqual(optedIn)
  })

  it('reads the stored choice and writes it under the app key', () => {
    expect(readSudokuPreferences()).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(storeSudokuPreferences({ version: 1, digitFirst: true })).toBe(true)
    expect(values.get(SUDOKU_PREFERENCES_KEY)).toBe('{"version":1,"digitFirst":true}')
    expect(readSudokuPreferences()).toEqual({ version: 1, digitFirst: true })
    expect(storeSudokuPreferences({ version: 1, digitFirst: false })).toBe(true)
    expect(readSudokuPreferences()).toEqual(DEFAULT_SUDOKU_PREFERENCES)
  })

  it('survives blocked storage on both read and write', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw Error('blocked') },
      setItem: () => { throw Error('blocked') },
    })
    expect(readSudokuPreferences()).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    expect(storeSudokuPreferences({ version: 1, digitFirst: true })).toBe(false)
  })

  it('keeps the key inside the backup envelope prefix', () => {
    expect(SUDOKU_PREFERENCES_KEY.startsWith('daily-puzzles')).toBe(true)
  })
})
