/**
 * Sudoku-family playing preferences, kept apart from per-board progress so a
 * saved attempt always loads against the player's current choices.
 *
 * The digit-first entry mode is an explicit opt-in: the stored record is the
 * choice, and anything unrecognised — absent, hand-edited, left over from a
 * future version — parses to the cell-first default, which is what the stage
 * already did. Storage can throw on access in private browsing, so reads are
 * defensive and writes fail soft: a choice that lasts until reload is better
 * than a page that breaks.
 */

export const SUDOKU_PREFERENCES_KEY = 'daily-puzzles:sudoku-preferences'

export interface SudokuPreferences {
  readonly version: 1
  readonly digitFirst: boolean
}

export const DEFAULT_SUDOKU_PREFERENCES: SudokuPreferences = { version: 1, digitFirst: false }

export function parseSudokuPreferences(raw: string | null): SudokuPreferences {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1) return { ...DEFAULT_SUDOKU_PREFERENCES }
    return { version: 1, digitFirst: 'digitFirst' in value && value.digitFirst === true }
  } catch {
    return { ...DEFAULT_SUDOKU_PREFERENCES }
  }
}

export function readSudokuPreferences(): SudokuPreferences {
  try {
    return parseSudokuPreferences(localStorage.getItem(SUDOKU_PREFERENCES_KEY))
  } catch {
    return { ...DEFAULT_SUDOKU_PREFERENCES }
  }
}

export function storeSudokuPreferences(value: SudokuPreferences): boolean {
  try {
    localStorage.setItem(SUDOKU_PREFERENCES_KEY, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
