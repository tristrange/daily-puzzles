import { solveMarks } from './checkedHints'
import { puzzleTypeOf } from './dates'
import { createGame, isSolved, placeQueenAutoMark, toggleMark } from './game'
import { HINT_RULES } from './hints'
import { isMarksPuzzle, type Puzzle } from './puzzle'
import { publicMarksHintFor } from './queensPressure'

/** Publication audit only. An explicit public stall is the sole retryable outcome. */
export function verifyStarPublicProof(puzzle: Puzzle) {
  if (!isMarksPuzzle(puzzle) || puzzle.puzzleType !== 'star-battle' ||
      puzzleTypeOf(puzzle.id) !== 'star-battle' || puzzle.board.puzzleType !== 'star-battle') {
    throw new Error('Expected a canonical Star Battle puzzle')
  }
  const { board } = puzzle
  const hintFor = publicMarksHintFor(puzzle)
  let game = createGame(board)
  let directCount = 0
  let refutationCount = 0
  let slowestHintMs = 0
  const start = performance.now()
  while (!isSolved(game)) {
    // Every move consumes a previously empty cell, including the last star.
    if (directCount + refutationCount >= board.cellCount) throw new Error('Move limit reached')
    const before = performance.now()
    const result = hintFor(game)
    slowestHintMs = Math.max(slowestHintMs, performance.now() - before)
    if (result.kind === 'none') {
      return { solved: false, directCount, refutationCount, slowestHintMs, walkMs: performance.now() - start }
    }
    if (result.kind !== 'hint') throw new Error(`Unexpected public hint result: ${result.kind}`)
    const { action, cell, rule, reason } = result.hint
    if (!(HINT_RULES as readonly string[]).includes(rule) || !reason.trim() ||
        (action !== 'queen' && action !== 'x') || !Number.isInteger(cell) ||
        cell < 0 || cell >= board.cellCount || game.queens.has(cell) || game.marks.has(cell)) {
      throw new Error('Invalid public deduction')
    }
    if (rule === 'trial') refutationCount++
    else directCount++
    game = action === 'queen' ? placeQueenAutoMark(game, cell) : toggleMark(game, cell)
  }

  // Solve the original board independently, with no deductions as givens.
  const finished = performance.now()
  const exact = solveMarks(board)
  if (exact.kind !== 'unique') throw new Error(`Uncertified exact solution: ${exact.kind}`)
  if (game.queens.size !== exact.cells.size ||
      [...exact.cells].some(cell => !game.queens.has(cell) || game.marks.has(cell))) {
    throw new Error('Walk disagrees with the exact solution')
  }
  return { solved: true, directCount, refutationCount, slowestHintMs,
    walkMs: finished - start, verifyMs: performance.now() - finished }
}
