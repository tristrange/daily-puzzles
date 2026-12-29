import positions from '../data/sudoku-beginner-lessons.json'
import { SUDOKU_UNITS, sudokuDigits, sudokuSingle } from './sudoku'
import { nextSudokuStep, type SudokuStep } from './sudokuHints'
import type { SudokuLesson } from './sudokuLessons'

const label = (cell: number) => `R${Math.floor(cell / 9) + 1}C${cell % 9 + 1}`
const candidates = (mask: number) => sudokuDigits(mask).join(', ')

function unitName(unit: readonly number[]): string {
  const index = SUDOKU_UNITS.findIndex(other => other.length === unit.length && other.every((cell, i) => unit[i] === cell))
  return index < 9 ? `Row ${index + 1}` : index < 18 ? `Column ${index - 8}` : `Box ${index - 17}`
}

const definitions = {
  'naked-singles': {
    id: 'naked-singles', title: 'Naked singles', level: 'easy', rule: 'naked-single', kind: 'placement',
    introduction: 'When every digit but one already appears in a cell\'s row, column or box, that cell can only hold the remaining digit. This is a naked single: the cell itself shows exactly one candidate.',
    cue: 'Look at the outlined cell. Which digits already appear in its row, column and box?',
  },
  'hidden-singles': {
    id: 'hidden-singles', title: 'Hidden singles', level: 'easy', rule: 'hidden-single', kind: 'placement',
    introduction: 'When a digit can fit in only one cell of a row, column or box, that cell must hold the digit — even when the cell shows other candidates too. This is a hidden single: the digit is hidden among the cell\'s notes.',
    cue: 'Scan the outlined cell\'s row, column and box. Which digit has only one possible position?',
  },
} as const

/**
 * Prepare a placement lesson: the learner places a digit rather than toggling
 * candidates. The step must reduce the target cell to exactly one digit.
 * Naked-single boards show givens only — the learner scans peers for placed
 * digits. Hidden-single boards show prepared candidate notes so the learner
 * can scan a unit for a digit's unique position.
 */
function prepare(
  definition: typeof definitions[keyof typeof definitions],
  exercise: { id: string; seed: number; givens: number[]; cue: string },
  index: number,
): SudokuLesson {
  const masks = exercise.givens.map(value => value ? 1 << (value - 1) : 511)
  let step: SudokuStep | null
  while ((step = nextSudokuStep(masks, definition.level)) !== null) {
    if (step.rule === definition.rule) {
      const found = step
      if (!sudokuSingle(found.after)) {
        throw Error(`Placement step must resolve to one digit: ${exercise.id}`)
      }
      const digit = Math.log2(found.after) + 1
      if (definition.rule === 'hidden-single') {
        // A hidden single must really have other candidates in the target cell,
        // yet the digit occurs in no other cell of its unit.
        if (sudokuDigits(found.before).length < 2) {
          throw Error(`Hidden single target needs 2+ candidates: ${exercise.id}`)
        }
        const places = found.group.filter(cell => (masks[cell]! & found.after) !== 0)
        if (places.length !== 1 || places[0] !== found.cell) {
          throw Error(`Hidden single digit must be unique in its unit: ${exercise.id}`)
        }
      }
      const cells = masks.map(mask => sudokuSingle(mask) ? Math.log2(mask) + 1 : 0)
      const board = { id: `sudoku-lesson-${exercise.id}`, level: definition.level, givens: cells }
      // Naked-single boards hide notes: the learner derives candidates from
      // placed peers. Hidden-single boards show the prepared candidate masks.
      const notes = definition.rule === 'naked-single'
        ? masks.map(() => 0)
        : masks.map((mask, cell) => cells[cell] ? 0 : mask)
      const game = { cells, notes }
      const support = [...found.group]
      const reason = definition.rule === 'naked-single'
        ? `${label(found.cell)} sees placed digits ${candidates(found.before & ~found.after)} in its row, column and box. Only ${digit} remains, so ${label(found.cell)} must be ${digit}.`
        : `${unitName(found.group)} can place ${digit} only at ${label(found.cell)}. No other cell in the unit can hold ${digit}, so ${label(found.cell)} must be ${digit} even though its notes show ${candidates(found.before)}.`
      const placedStep: SudokuStep = { ...found, reason }
      return { ...definition, ...exercise, techniqueId: definition.id, exerciseNumber: index + 1,
        guidance: index === 0 ? 'guided' : 'practice', board, game, step: placedStep, support,
        kind: 'placement' }
    }
    masks[step.cell] = step.after
  }
  throw Error(`Missing teaching deduction: ${exercise.id}`)
}

export const SUDOKU_BEGINNER_TECHNIQUES = [
  { ...definitions['naked-singles'], exercises: positions['naked-singles'].map((exercise, index) => prepare(definitions['naked-singles'], exercise, index)) },
  { ...definitions['hidden-singles'], exercises: positions['hidden-singles'].map((exercise, index) => prepare(definitions['hidden-singles'], exercise, index)) },
] as const
