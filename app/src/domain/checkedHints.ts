import type { Board } from './board'
import { conflicts, starsPerRow, type Conflict, type GameState } from './game'
import { PUZZLE_PIECE } from './games'
import { firstHint, hintCellName, trialHint, type Hint } from './hints'

type Solution = { kind: 'unique'; cells: ReadonlySet<number> } | { kind: 'none' | 'multiple' | 'limit' }
export type CheckedHint = Hint | {
  cell: number
  action: 'clear'
  rule: 'wrong-piece' | 'wrong-cross' | 'conflict'
  reason: string
  support: readonly number[]
}
export type MarksEntryCheck =
  | { kind: 'correct' }
  | { kind: 'unverified' }
  | { kind: 'mistake'; cell: number; rule: 'wrong-piece' | 'wrong-cross' }
type Result = { kind: 'hint'; hint: CheckedHint } | { kind: 'none' } | { kind: 'unverified' }
const solutions = new WeakMap<Board, Solution>()

/**
 * Count up to two complete placements, independently of all player entries.
 * Pass `fixed` to count only placements containing every given cell — the
 * check that a shown partial position still admits a full completion.
 */
export function solveMarks(board: Board, maxStates = 100_000, fixed?: ReadonlySet<number>): Solution {
  if (!Number.isSafeInteger(maxStates) || maxStates < 0) throw new Error('Invalid search budget')
  const size = board.size
  const perLine = starsPerRow(board)
  const columns = Array<number>(size).fill(0)
  const regions = Array<number>(board.regionCount).fill(0)
  const placed = new Set<number>()
  const dead = new Set<string>()
  let count = 0
  let answer: ReadonlySet<number> = new Set()
  let states = 0
  const limit = Symbol('search limit')
  const step = () => { if (++states > maxStates) throw limit }

  const visit = (row: number, previous: number): void => {
    step()
    if (row === size) {
      if (fixed !== undefined && ![...fixed].every((cell) => placed.has(cell))) return
      count += 1
      answer = new Set(placed)
      return
    }
    if (columns.some((used) => used + size - row < perLine)) return
    // The memo key must also say which fixed cells are already placed: two
    // prefixes with identical counts can differ in whether they still need a
    // required cell, and one being dead must not prune the other.
    const fixedKey = fixed === undefined ? ''
      : `:${[...fixed].filter((cell) => placed.has(cell)).sort((a, b) => a - b).join(',')}`
    const key = `${row}:${previous}${fixedKey}:${columns.join(',')}:${regions.join(',')}`
    if (dead.has(key)) return
    const before = count
    const blocked = previous | (previous << 1) | (previous >> 1)
    const choose = (start: number, remaining: number, mask: number): void => {
      step()
      if (remaining === 0) { visit(row + 1, mask); return }
      for (let col = start; col < size && count < 2; col += 1) {
        step()
        if (size - col < remaining * 2 - 1) break
        const cell = board.index(row, col)
        const region = board.regionAt(cell)
        if ((blocked & (1 << col)) || columns[col]! >= perLine || regions[region]! >= board.regionCapacity[region]!) continue
        columns[col]! += 1
        regions[region]! += 1
        placed.add(cell)
        choose(col + 2, remaining - 1, mask | (1 << col))
        placed.delete(cell)
        regions[region]! -= 1
        columns[col]! -= 1
      }
    }
    choose(0, perLine, 0)
    if (count === before) dead.add(key)
  }
  try { visit(0, 0) } catch (error) {
    if (error !== limit) throw error
    return { kind: 'limit' }
  }
  return count === 1 ? { kind: 'unique', cells: answer } : { kind: count === 0 ? 'none' : 'multiple' }
}

function solutionFor(board: Board): Solution {
  let solution = solutions.get(board)
  if (!solution) {
    // shortcut: bounded synchronous search on first check or Hint; use a worker if larger boards make this slow.
    solution = solveMarks(board)
    solutions.set(board, solution)
  }
  return solution
}

/** Compare placed pieces and crosses with the verified solution, without revealing a cell. */
export function checkMarksEntries(game: GameState): MarksEntryCheck {
  const solution = solutionFor(game.board)
  if (solution.kind !== 'unique') return { kind: 'unverified' }
  for (const cell of game.queens) {
    if (!solution.cells.has(cell)) return { kind: 'mistake', cell, rule: 'wrong-piece' }
  }
  for (const cell of game.marks) {
    if (solution.cells.has(cell)) return { kind: 'mistake', cell, rule: 'wrong-cross' }
  }
  return { kind: 'correct' }
}

/**
 * Build a hint from a publicly-visible rule conflict. Unlike 'wrong-piece' and
 * 'wrong-cross' (which consult the verified solution), a 'conflict' hint uses
 * only the public rules: two stars touching, a row over capacity, etc. The
 * evidence is the conflicting cells themselves — no oracle is consulted.
 */
function conflictHint(board: Board, conflict: Conflict): CheckedHint {
  const piece = PUZZLE_PIECE[board.puzzleType]
  const [a, b] = conflict.cells
  const nameA = hintCellName(board, a)
  const nameB = hintCellName(board, b)
  const reasons: Record<Conflict['rule'], string> = {
    row: `Two ${piece.plural} share a row that is already at capacity. ${nameA} and ${nameB} cannot both hold a ${piece.noun}.`,
    column: `Two ${piece.plural} share a column that is already at capacity. ${nameA} and ${nameB} cannot both hold a ${piece.noun}.`,
    region: `Two ${piece.plural} share a region that is already at capacity. ${nameA} and ${nameB} cannot both hold a ${piece.noun}.`,
    touch: `Two ${piece.plural} are adjacent (including diagonally). ${nameA} and ${nameB} cannot both hold a ${piece.noun} — stars may not touch.`,
  }
  return {
    cell: a,
    action: 'clear',
    rule: 'conflict',
    reason: reasons[conflict.rule],
    support: [b],
  }
}

/**
 * Solution-free hint: direct named rules, then answer-independent proof by
 * contradiction. No solution data is consulted at any point — the trial proof
 * tries both assumptions per cell in deterministic public-constraint order and
 * derives contradictions using only the named deduction rules.
 *
 * Directly visible rule conflicts (touching stars, overfilled groups) are
 * detected first using only public constraints and reported with concrete cell
 * evidence — no oracle.
 *
 * Returns `{ kind: 'none' }` when no rule fires and no proof completes — an
 * honest, uncharged stall. Solution-based mistake detection ('wrong-piece',
 * 'wrong-cross') is the Check action's job (`checkMarksEntries`).
 */
export function publicHint(game: GameState): Result {
  const { board, queens, marks } = game

  // Publicly-visible rule conflicts first: these poison the candidate state,
  // so no deduction from them would be trustworthy. The evidence is the
  // conflicting cells themselves — no solution data is consulted.
  const conflictList = conflicts(game)
  if (conflictList.length > 0) {
    return { kind: 'hint', hint: conflictHint(board, conflictList[0]!) }
  }

  const hint = firstHint(board, queens, marks)
  if (hint) return { kind: 'hint', hint }
  if (board.puzzleType !== 'star-battle') return { kind: 'none' }
  const trial = trialHint(board, queens, marks)
  return trial ? { kind: 'hint', hint: trial } : { kind: 'none' }
}

/**
 * Check action: compares player entries against the verified unique solution
 * and returns a correction ('clear') when a mistake is found. This is the only
 * hint-path function that consults the solution, and it is explicitly separate
 * from the Hint action (`publicHint`). Only called by the Check flow.
 *
 * After correction (or when entries are correct), delegates to `publicHint`
 * for the next deduction — so even the Check flow's hint is solution-free.
 */
export function checkedHint(game: GameState): Result {
  const { board, queens, marks } = game
  const solution = solutionFor(board)
  if (solution.kind !== 'unique') return { kind: 'unverified' }
  const check = checkMarksEntries(game)
  if (check.kind === 'mistake') {
    const piece = PUZZLE_PIECE[board.puzzleType].noun
    return { kind: 'hint', hint: {
      cell: check.cell, action: 'clear', rule: check.rule, support: [],
      reason: check.rule === 'wrong-piece'
        ? `This ${piece} cannot be part of the puzzle’s unique solution. Try removing it.`
        : `The unique solution needs a ${piece} in this cell, so this cross rules out a required ${piece}.`,
    } }
  }
  return publicHint(game)
}
