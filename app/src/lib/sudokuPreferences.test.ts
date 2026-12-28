import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, importBackup } from './backup'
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

  it('exports and imports through the backup envelope, surviving a reload', () => {
    // Enumerable storage stub: exportBackup walks localStorage by index.
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      get length() { return stored.size },
      key: (index: number) => [...stored.keys()][index] ?? null,
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    })
    storeSudokuPreferences({ version: 1, digitFirst: true })
    stored.set('daily-puzzles.sudoku-preview.v1.sudoku-preview-1', '{"version":1}')
    stored.set('unrelated-key', 'nope')
    const envelope = exportBackup()
    const parsed = JSON.parse(envelope) as { keys: Record<string, string> }
    expect(parsed.keys[SUDOKU_PREFERENCES_KEY]).toBe('{"version":1,"digitFirst":true}')
    expect(parsed.keys['unrelated-key']).toBeUndefined()
    // A fresh device: storage wiped, then the backup imported and the page
    // reloaded — the very next read must see the opted-in mode.
    stored.clear()
    expect(readSudokuPreferences()).toEqual(DEFAULT_SUDOKU_PREFERENCES)
    const result = importBackup(envelope)
    expect(result.persisted).toBe(true)
    expect(readSudokuPreferences()).toEqual({ version: 1, digitFirst: true })
    expect(stored.get('daily-puzzles.sudoku-preview.v1.sudoku-preview-1')).toBe('{"version":1}')
  })
})
