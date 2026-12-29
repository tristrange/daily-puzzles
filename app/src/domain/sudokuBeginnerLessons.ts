import positions from '../data/sudoku-beginner-lessons.json'
import { SUDOKU_PEERS, SUDOKU_UNITS, sudokuDigits, sudokuSingle } from './sudoku'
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
      const cells = masks.map(mask => sudokuSingle(mask) ? Math.log2(mask) + 1 : 0)

      if (definition.rule === 'naked-single') {
        // Verify the public-state proof: placed peers exclude exactly 8
        // distinct digits, leaving only the answer. The same digit may be
        // excluded by multiple peers (e.g. one in the row, one in the column).
        const placedPeers = SUDOKU_PEERS[found.cell]!.filter(peer => cells[peer] !== 0)
        const excludedDigits = new Set(placedPeers.map(peer => cells[peer]!))
        if (excludedDigits.size !== 8) {
          throw Error(`Naked single needs exactly 8 distinct excluding digits, got ${excludedDigits.size}: ${exercise.id}`)
        }
        const expectedExcluded = sudokuDigits(found.before & ~found.after)
        if (expectedExcluded.length !== 8 || expectedExcluded.some(d => !excludedDigits.has(d))) {
          throw Error(`Naked single excluded digits must match placed peers: ${exercise.id}`)
        }
        if (excludedDigits.has(digit)) {
          throw Error(`Naked single answer digit is excluded by a peer: ${exercise.id}`)
        }
      }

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
        // Verify visible evidence: every other unit cell either has a placed
        // digit or its visible notes exclude the answer digit.
        for (const other of found.group) {
          if (other === found.cell) continue
          if (cells[other] === digit) {
            throw Error(`Hidden single digit already placed in unit: ${exercise.id}`)
          }
          if (cells[other] === 0 && (masks[other]! & found.after) !== 0) {
            throw Error(`Hidden single digit visible in another unit cell: ${exercise.id}`)
          }
        }
      }

      const board = { id: `sudoku-lesson-${exercise.id}`, level: definition.level, givens: cells }
      // Naked-single boards hide notes: the learner derives candidates from
      // placed peers. Hidden-single boards show the prepared candidate masks.
      const notes = definition.rule === 'naked-single'
        ? masks.map(() => 0)
        : masks.map((mask, cell) => cells[cell] ? 0 : mask)
      const game = { cells, notes }
      const support = [...found.group]

      let reason: string
      if (definition.rule === 'naked-single') {
        // Name each excluded digit and a placed peer that excludes it, grounded
        // in the actual public board state — not just the mask delta. When the
        // same digit appears in multiple peers (row and column), name the first.
        const placedPeers = SUDOKU_PEERS[found.cell]!.filter(peer => cells[peer] !== 0)
        const digitToPeer = new Map<number, number>()
        for (const peer of placedPeers) {
          const d = cells[peer]!
          if (!digitToPeer.has(d)) digitToPeer.set(d, peer)
        }
        const exclusions = [...digitToPeer.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([d, peer]) => `${d} at ${label(peer)}`)
        reason = `${label(found.cell)} sees placed digits ${exclusions.join(', ')} in its row, column and box. Those eight digits are excluded; only ${digit} remains, so ${label(found.cell)} must be ${digit}.`
      } else {
        const unit = unitName(found.group)
        const otherCandidates = candidates(found.before & ~found.after)
        reason = `${unit} can place ${digit} only at ${label(found.cell)}. Every other cell in the unit either has a placed digit or shows notes without ${digit}. ${label(found.cell)} must be ${digit} even though its notes also show ${otherCandidates}.`
      }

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
