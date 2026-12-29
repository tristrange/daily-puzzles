import type { Board } from './board'
import { conflicts, starsPerRow, type Conflict, type GameState } from './game'
import { PUZZLE_PIECE } from './games'
import { detectContradiction, firstHint, hintCellName, trialHint, type ContradictionNotice, type Hint } from './hints'

type Solution = { kind: 'unique'; cells: ReadonlySet<number> } | { kind: 'none' | 'multiple' | 'limit' }
export type CheckedHint = Hint | {
  cell: number
  action: 'clear'
  rule: 'wrong-piece' | 'wrong-cross'
  reason: string
  support: readonly number[]
}
export type MarksEntryCheck =
  | { kind: 'correct' }
  | { kind: 'unverified' }
  | { kind: 'mistake'; cell: number; rule: 'wrong-piece' | 'wrong-cross' }

/**
 * The result of a hint request. `conflict` is an uncharged, evidence-only
 * result: a publicly-visible rule violation was detected, but the rules cannot
 * say WHICH entry is wrong — only that at least one is. No cell is singled out
 * for clearing, no hint is charged, and no Apply action is offered.
 *
 * `highlight` carries the cells that form the visible evidence — the
 * conflicting pair(s), or the contradicting group together with the placed
 * stars and crossed cells inside it. The UI highlights the whole set; no
 * arbitrary single cell is blamed.
 */
export type Result =
  | { kind: 'hint'; hint: CheckedHint }
  | { kind: 'none' }
  | { kind: 'unverified' }
  | { kind: 'conflict'; conflicts: readonly Conflict[]; message: string; highlight: readonly number[] }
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
 * Build an evidence-only message for publicly-visible rule conflicts. Unlike
 * 'wrong-piece' and 'wrong-cross' (which consult the verified solution and
 * identify a specific wrong cell), a conflict message uses only the public
 * rules and establishes only that AT LEAST ONE entry is wrong — not which.
 * No cell is singled out, no hint is charged, no Apply action is offered.
 *
 * For capacity violations (row/column/region over quota), the message names
 * the overfull GROUP, its quota, and ALL cells holding a star in it — not
 * just the first pair. Naming only two cells as "incompatible" would be false
 * for a 2-star group, where two stars are explicitly allowed; the violation
 * is the group exceeding its quota, and every star in that group is evidence.
 *
 * For touch violations, the two adjacent cells are the complete evidence.
 *
 * Returns the message plus the highlight cells: for touch, the conflicting
 * pairs; for capacity, the overfull group's cells together with every placed
 * star — the whole set is the evidence, no single cell is blamed.
 */
function conflictMessage(game: GameState, conflictList: readonly Conflict[]): ContradictionNotice {
  const { board, queens } = game
  const piece = PUZZLE_PIECE[board.puzzleType]
  const first = conflictList[0]!

  if (first.rule === 'touch') {
    const [a, b] = first.cells
    const nameA = hintCellName(board, a)
    const nameB = hintCellName(board, b)
    const count = conflictList.length === 1 ? '' : ` (and ${conflictList.length - 1} more)`
    const highlight = new Set<number>()
    for (const conflict of conflictList) {
      highlight.add(conflict.cells[0])
      highlight.add(conflict.cells[1])
    }
    return {
      message: `${nameA} and ${nameB} are adjacent (including diagonally) — ${piece.plural} may not touch${count}. At least one entry is wrong, but the rules cannot say which — review the highlighted cells. No hint was charged.`,
      highlight: [...highlight],
    }
  }

  // Capacity violation: name the overfull group, its quota, and ALL star cells.
  const kind = first.rule // 'row' | 'column' | 'region'
  const [a] = first.cells
  const coords = board.coords(a)
  const groupIndex = kind === 'row' ? coords.row : kind === 'column' ? coords.col : board.regionAt(a)
  const groupCells = kind === 'region'
    ? board.cellsOfRegion(groupIndex)
    : Array.from({ length: board.size }, (_, i) =>
        kind === 'row' ? board.index(groupIndex, i) : board.index(i, groupIndex))
  const starCells = groupCells.filter((cell) => queens.has(cell)).sort((x, y) => x - y)
  const quota = kind === 'region'
    ? board.regionCapacity[groupIndex]!
    : starsPerRow(board)
  const groupName = kind === 'region'
    ? `the region containing ${hintCellName(board, groupCells[0]!)}`
    : `${kind} ${groupIndex + 1}`
  const cellNames = starCells.map((cell) => hintCellName(board, cell)).join(', ')
  const count = conflictList.length === 1 ? '' : ` (and ${conflictList.length - 1} more)`
  // Highlight the whole group plus every placed star — the set is the evidence.
  const highlight = new Set<number>([...groupCells, ...starCells])
  return {
    message: `${groupName} holds ${starCells.length} ${piece.plural} (${cellNames}) but its quota is ${quota}${count}. The group is over capacity — at least one entry is wrong, but the rules cannot say which. Review all ${starCells.length} highlighted cells. No hint was charged.`,
    highlight: [...highlight],
  }
}

/**
 * Solution-free hint: direct named rules, then answer-independent proof by
 * contradiction. No solution data is consulted at any point — the trial proof
 * tries both assumptions per cell in deterministic public-constraint order and
 * derives contradictions using only the named deduction rules.
 *
 * Directly visible rule conflicts (touching stars, overfilled groups) are
 * detected first using only public constraints and returned as an uncharged,
 * evidence-only `conflict` result — no arbitrary cell is singled out for
 * clearing, no hint is charged, no Apply action is offered.
 *
 * Contradictory marks (a group owing more stars than it has candidate cells
 * left) are also detected before any deduction — the candidate state would be
 * poisoned, so no hint from it would be trustworthy.
 *
 * Returns `{ kind: 'none' }` when no rule fires and no proof completes — an
 * honest, uncharged stall. Solution-based mistake detection ('wrong-piece',
 * 'wrong-cross') is the Check action's job (`checkMarksEntries`).
 */
export function publicHint(game: GameState): Result {
  const { board, queens, marks } = game

  // Publicly-visible rule conflicts first: these poison the candidate state,
  // so no deduction from them would be trustworthy. Returned as an uncharged,
  // evidence-only result — the rules establish that at least one entry is
  // wrong, not which one.
  const conflictList = conflicts(game)
  if (conflictList.length > 0) {
    const notice = conflictMessage(game, conflictList)
    return { kind: 'conflict', conflicts: conflictList, message: notice.message, highlight: notice.highlight }
  }

  // Guard against contradictory candidate states: if a group owes more stars
  // than it has candidate cells left, the state is contradictory and any
  // deduction from it would be false. This runs regardless of marks — placed
  // stars can eliminate every candidate of another group through adjacency
  // even with zero crosses. The cause (star-induced vs cross-induced) is
  // distinguished in the message.
  const contradiction = detectContradiction(board, queens, marks)
  if (contradiction) {
    return { kind: 'conflict', conflicts: [], message: contradiction.message, highlight: contradiction.highlight }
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
  const { board } = game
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
  // Delegate to publicHint. A conflict result (publicly-visible rule
  // violation) is passed through unchanged — it is uncharged and evidence-only
  // regardless of which action triggered it.
  return publicHint(game)
}
