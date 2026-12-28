/**
 * Tests for the bounded Rule-of-45 prototype (`./killerFortyFiveHints`).
 *
 * The expected moves below were recorded from the independent Python
 * implementation (`engine/src/queens_engine/killer_forty_five.py`) at each
 * board's givens state; the shared `killer45-baseline.json` corpus extends
 * this to every walked position of every archived board. One case (preview 3,
 * box 3) is also verified by hand in the test comment: the box's inside cages
 * total 7 + 3 + 15 = 25, so the 21 cage's three in-box cells total 20 and its
 * one outside cell must be 1.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import previews from '../data/killer-sudoku-previews.json'
import lessons from '../data/killer-forty-five-lessons.json'
import { isKillerSudokuBoard, killerCageFeasibility, parseKillerPreviews, type KillerSudokuBoard } from './killerSudoku'
import { findKillerSudokuHint } from './killerSudokuHints'
import { isSudokuPuzzle, parsePuzzle } from './puzzle'
import { createSudokuGame, SUDOKU_UNITS, sudokuDigits, sudokuSingle } from './sudoku'
import {
  describeFortyFiveMove,
  findFortyFiveHint,
  fortyFiveMoves,
  type KillerFortyFiveMove,
} from './killerFortyFiveHints'

// Guard against the 45-rule path ever reaching for the answer key: any import
// of the solver from this module registry throws. Validation below uses the
// real implementation via importActual.
vi.mock('./killerSudokuHints', async importOriginal => {
  const mod = await importOriginal<typeof import('./killerSudokuHints')>()
  return {
    ...mod,
    solveKillerSudoku: vi.fn(() => {
      throw new Error('solveKillerSudoku must not be called from the 45-rule hint path')
    }),
  }
})

const realSolver = await vi.importActual<typeof import('./killerSudokuHints')>('./killerSudokuHints')
const solveKillerSudoku = realSolver.solveKillerSudoku

const boards: readonly KillerSudokuBoard[] = [
  ...parseKillerPreviews(previews, true),
  ...parseKillerPreviews(lessons, true),
]

/** `[kind, unitKind, unitIndex, side, cages, targetCells, combined, target, inside, touching, cell, before, after]` */
type MoveTuple = readonly [string, string, number, string, readonly number[], readonly number[], number, number, number, number, number, number, number]

const tuple = (move: KillerFortyFiveMove): MoveTuple => [
  move.kind, move.unitKind, move.unitIndex, move.side, move.cageIndexes, move.targetCells,
  move.combinedTotal, move.targetTotal, move.insideTotal, move.touchingTotal,
  move.cell, move.before, move.after,
]

/** Recorded from the Python engine at each board's givens state. */
const EXPECTED: ReadonlyArray<{ count: number; first: MoveTuple | null; firstPlace: MoveTuple | null }> = [
  { count: 30,
    first: ['restrict', 'row', 8, 'innie', [22, 23], [78, 79, 80], 19, 19, 26, 65, 69, 509, 508],
    firstPlace: ['place', 'box', 7, 'innie', [20], [59], 6, 6, 39, 51, 59, 53, 32] },
  { count: 24,
    first: ['place', 'row', 0, 'innie', [1, 3], [5, 8], 15, 15, 30, 51, 5, 363, 32],
    firstPlace: ['place', 'row', 0, 'innie', [1, 3], [5, 8], 15, 15, 30, 51, 5, 363, 32] },
  { count: 30,
    first: ['place', 'box', 2, 'innie', [3], [6, 15, 24], 20, 20, 25, 46, 5, 415, 1],
    firstPlace: ['place', 'box', 2, 'innie', [3], [6, 15, 24], 20, 20, 25, 46, 5, 415, 1] },
  { count: 46,
    first: ['place', 'column', 6, 'innie', [9, 25], [24, 33, 78], 17, 12, 28, 56, 23, 24, 8],
    firstPlace: ['place', 'column', 6, 'innie', [9, 25], [24, 33, 78], 17, 12, 28, 56, 23, 24, 8] },
  { count: 60,
    first: ['restrict', 'column', 0, 'innie', [17], [36, 45], 15, 15, 30, 53, 36, 472, 448],
    firstPlace: ['place', 'column', 0, 'innie', [17], [36, 45], 15, 15, 30, 53, 37, 412, 4] },
  { count: 24,
    first: ['place', 'box', 1, 'innie', [2, 8], [3], 23, 9, 22, 57, 3, 346, 256],
    firstPlace: ['place', 'box', 1, 'innie', [2, 8], [3], 23, 9, 22, 57, 3, 346, 256] },
  { count: 28,
    first: ['restrict', 'row', 8, 'innie', [21], [72, 73], 12, 12, 33, 59, 55, 509, 397],
    firstPlace: ['place', 'box', 0, 'innie', [2], [2, 11], 14, 14, 31, 49, 3, 508, 8] },
]

describe('killer 45-rule prototype', () => {
  it('reproduces the Python engine moves at every board givens state', () => {
    expect(boards).toHaveLength(EXPECTED.length)
    boards.forEach((board, index) => {
      const moves = fortyFiveMoves(board, board.givens)
      const expected = EXPECTED[index]!
      expect(moves.length, `board ${index + 1} move count`).toBe(expected.count)
      expect(moves[0] ? tuple(moves[0]) : null, `board ${index + 1} first move`).toEqual(expected.first)
      const firstPlace = moves.find(move => move.kind === 'place')
      expect(firstPlace ? tuple(firstPlace) : null, `board ${index + 1} first place`).toEqual(expected.firstPlace)
    })
  })

  it('derives the hand-verified box subtotal on preview 3', () => {
    // Box 3 (index 2) holds cells 6-8, 15-17, 24-26. Its inside cages total
    // 7 + 3 + 15 = 25, so the 21 cage's in-box cells (6, 15, 24) total
    // 45 - 25 = 20, leaving 21 - 20 = 1 for its only outside cell (cell 5).
    const board = boards[2]!
    const move = fortyFiveMoves(board, board.givens)[0]!
    expect(move.kind).toBe('place')
    expect(move.cell).toBe(5)
    expect(sudokuDigits(move.after)).toEqual([1])
    expect(move.insideTotal).toBe(25)
    expect(move.combinedTotal).toBe(20)
    const reasons = describeFortyFiveMove(board, move)
    expect(reasons[0]).toContain('Box 3 totals 45')
    expect(reasons[0]).toContain('45 − 25 = 20')
    expect(reasons[1]).toContain('must be 1')
  })

  it('never contradicts the certified solution on the preview boards', () => {
    for (const board of boards.slice(0, 3)) {
      const solved = solveKillerSudoku(board)
      if (solved.kind !== 'unique') throw new Error('Expected a unique preview solution')
      for (const move of fortyFiveMoves(board, board.givens)) {
        const digit = solved.cells[move.cell]!
        if (move.kind === 'place') expect(sudokuDigits(move.after)).toEqual([digit])
        else expect(move.after & (1 << (digit - 1))).toBeTruthy()
      }
    }
  })

  it('offers one justified move with its highlighted group', () => {
    const board = boards[2]!
    const game = createSudokuGame(board)
    const result = findFortyFiveHint(board, game)
    expect(result.kind).toBe('hint')
    if (result.kind !== 'hint') return
    expect(result.hint.rule).toBe('rule-of-45')
    expect(result.hint.cell).toBe(5)
    expect(result.hint.candidates).toBe(1)
    // The highlighted group is the unit plus the involved cage's cells.
    expect(result.hint.support).toContain(6)
    expect(result.hint.support).toContain(5)
    expect(result.hint.reasons.join(' ')).toContain('45 − 25 = 20')
  })

  it('returns none when no 45-rule move exists', () => {
    const board = boards[0]!
    const solved = solveKillerSudoku(board)
    if (solved.kind !== 'unique') throw new Error('Expected a unique preview solution')
    // A fully solved board has no open cells, so no deduction remains.
    expect(fortyFiveMoves(board, solved.cells)).toEqual([])
    expect(findFortyFiveHint(board, { ...createSudokuGame(board), cells: solved.cells })).toEqual({ kind: 'none' })
  })

  it('rejects malformed cell state', () => {
    const board = boards[0]!
    expect(() => fortyFiveMoves(board, board.givens.slice(1))).toThrow()
    expect(() => fortyFiveMoves(board, board.givens.map(value => value + 10))).toThrow()
  })

  it('keeps direct rules before the 45-rule on every walked state', () => {
    // Reimplements the production direct scan (a cage-feasibility single or a
    // hidden single, notes empty). Whenever a direct placement exists the
    // production hint must not be a 45-rule hint. On the published boards'
    // solution prefixes direct placements never exhaust (the benchmark in
    // engine/tools/killer45_benchmark.py quantifies where they do: less-given
    // boards), so the firing case is pinned separately below.
    let directStates = 0
    for (const board of boards) {
      const solved = solveKillerSudoku(board)
      if (solved.kind !== 'unique') throw new Error('Expected a unique solution')
      const openCells = board.givens.map((value, cell) => (value === 0 ? cell : -1)).filter(cell => cell >= 0)
      for (let k = 0; k <= openCells.length; k++) {
        const cells = [...board.givens]
        for (const cell of openCells.slice(0, k)) cells[cell] = solved.cells[cell]!
        const possible = Array<number>(81).fill(0)
        let directSingle = false
        for (const cage of board.cages) {
          for (const [cell, mask] of killerCageFeasibility(cage, cells).cellMasks) {
            possible[cell] = mask
            if (sudokuSingle(mask)) directSingle = true
          }
        }
        let hiddenSingle = false
        for (const unit of SUDOKU_UNITS) for (let digit = 1; digit <= 9 && !hiddenSingle; digit++) {
          if (unit.some(cell => cells[cell] === digit)) continue
          const places = unit.filter(cell => !cells[cell] && (possible[cell]! & (1 << (digit - 1))))
          if (places.length === 1) hiddenSingle = true
        }
        const result = findKillerSudokuHint(board, { ...createSudokuGame(board), cells })
        const isFortyFive = result.kind === 'hint'
          && (result.hint.rule === 'rule-of-45' || result.hint.rule === 'rule-of-45-notes')
        if (directSingle || hiddenSingle) {
          directStates++
          expect(isFortyFive, `direct rule must win at k=${k} on ${board.id}`).toBe(false)
        }
      }
    }
    expect(directStates).toBeGreaterThan(0)
  })

  it('fires the 45-rule hint when direct placements are exhausted', () => {
    // Constructed states with the givens stripped, representing the less-given
    // boards the inactive generator recipe would produce (recorded from the
    // Python engine): direct cage-and-singles logic has nothing left, and the
    // 45-rule scan must supply the hint instead of the raw-candidate fallback.
    const empty = Array<number>(81).fill(0)
    const preview3 = boards[2]!
    const placed = findKillerSudokuHint(preview3, { ...createSudokuGame(preview3), cells: empty })
    expect(placed.kind).toBe('hint')
    if (placed.kind !== 'hint') return
    expect(placed.hint.rule).toBe('rule-of-45')
    expect(placed.hint.cell).toBe(5)
    expect(placed.hint.candidates).toBe(1)
    expect(placed.hint.reasons.join(' ')).toContain('45 − 25 = 20')

    // Preview 2 has only restrict moves at this state: a notes-level hint.
    const preview2 = boards[1]!
    const restricted = findKillerSudokuHint(preview2, { ...createSudokuGame(preview2), cells: empty })
    expect(restricted.kind).toBe('hint')
    if (restricted.kind !== 'hint') return
    expect(restricted.hint.rule).toBe('rule-of-45-notes')
    expect(restricted.hint.cell).toBe(5)
    expect(restricted.hint.candidates).toBe(480)
  })

  it('certifies the e2e sample through the usual puzzle validation', () => {
    // The product E2E (e2e/killer45-hint.spec.ts) serves this fixture through
    // a route interception; this test guards it in the fast suite too. Seed
    // 236 of the benchmark recipe: unique solution (bounded exhaustive
    // search), direct placements exhausted at the initial state, and the real
    // hint path answering with the Rule-of-45 deduction.
    const raw = JSON.parse(
      readFileSync(new URL('../../e2e/fixtures/killer45-hard-sample.json', import.meta.url), 'utf8'),
    ) as unknown
    const puzzle = parsePuzzle(raw)
    if (!isSudokuPuzzle(puzzle) || !isKillerSudokuBoard(puzzle.board)) throw new Error('Expected a Killer Sudoku')
    const board = puzzle.board
    const solved = solveKillerSudoku(board)
    expect(solved.kind).toBe('unique')
    if (solved.kind !== 'unique') return
    expect(solved.cells[18]).toBe(2)
    const result = findKillerSudokuHint(board, createSudokuGame(board))
    expect(result.kind).toBe('hint')
    if (result.kind !== 'hint') return
    expect(result.hint.rule).toBe('rule-of-45')
    expect(result.hint.cell).toBe(18)
    expect(result.hint.candidates).toBe(2)
    expect(result.hint.reasons[0]).toContain('45 − 43 = 2')
  })
})
