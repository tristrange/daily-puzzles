/**
 * Bounded Rule-of-45 deductions derived from visible information only.
 *
 * Prototype for teachable Killer Sudoku hints (innies, outies and cross-cage
 * subtotals), ported from `engine/src/queens_engine/killer_forty_five.py`; the
 * shared `engine/tests/fixtures/killer45-baseline.json` corpus asserts both
 * sides produce the same move at every recorded position. Every move follows
 * from published cage totals, the fact that each row, column and box totals
 * 45, and the digits currently placed on the board. The hidden solution is
 * never consulted and no search selects among moves: enumeration only checks
 * which cage assignments remain consistent with those public facts, so a digit
 * shared by every surviving assignment is forced and a combination no
 * surviving assignment uses is impossible.
 *
 * The scan is deterministic and bounded, mirroring the engine exactly: units
 * are visited rows, then columns, then boxes; a unit with one crossing cage
 * yields single-cage innie/outie moves, a unit with two crossing cages yields
 * combined cross-cage moves, wider units are skipped, and per-cage assignment
 * enumeration is capped — a cage over the cap is skipped rather than guessed
 * about. States whose placed digits contradict the 45 rule yield no move here;
 * naming contradictions belongs to the caller, which checks visible conflicts
 * before asking for deductions.
 *
 * `findKillerSudokuHint` tries this only after every direct placement (cage
 * singles and hidden singles) is exhausted, and before its raw-candidate
 * notes fallback, so direct rules always keep priority. The generator recipe
 * for harder boards that would need these deductions remains inactive in
 * `engine/tools/killer45_benchmark.py` pending review.
 */
import { SUDOKU_BOXES, SUDOKU_COLUMNS, SUDOKU_PEERS, SUDOKU_ROWS, sudokuCellName, sudokuDigits, sudokuSingle, type SudokuGame } from './sudoku'
import type { KillerSudokuBoard } from './killerSudoku'
import type { SudokuHintResult } from './sudokuHints'

const ALL = 511
const UNIT_TOTAL = 45
const ASSIGNMENT_CAP = 20_000
const MAX_CROSSING_CAGES = 2
const UNIT_KINDS = [['row', SUDOKU_ROWS], ['column', SUDOKU_COLUMNS], ['box', SUDOKU_BOXES]] as const

const bitDigit = (bit: number) => 32 - Math.clz32(bit)

export interface KillerFortyFiveMove {
  readonly kind: 'place' | 'restrict'
  readonly unitKind: 'row' | 'column' | 'box'
  readonly unitIndex: number
  readonly side: 'innie' | 'outie'
  /** Crossing cages the subtotal constrains, in cage order. */
  readonly cageIndexes: readonly number[]
  /** Open cells whose combined total is constrained, ascending. */
  readonly targetCells: readonly number[]
  /** Subtotal the 45 rule gives all target cells, placed digits included. */
  readonly combinedTotal: number
  /** Required combined total of the open targetCells. */
  readonly targetTotal: number
  /** Sum of cages entirely inside the unit. */
  readonly insideTotal: number
  /** Sum of cages touching the unit. */
  readonly touchingTotal: number
  readonly cell: number
  /** Candidate mask from cage feasibility alone. */
  readonly before: number
  /** Candidate mask once the 45 subtotal is applied. */
  readonly after: number
  /** Highlighted group: the unit plus the involved cages' cells. */
  readonly support: readonly number[]
}

interface CageAssignments {
  readonly openCells: readonly number[]
  readonly assignments: readonly (readonly number[])[]
}

class AssignmentCapError extends Error {}

/**
 * Assign digits to the cage's open cells using only placed digits and peers,
 * mirroring the feasibility enumeration the app's cage inspection uses.
 * Returns null when the entries are contradictory or the cap is exceeded.
 */
function enumerateCage(board: KillerSudokuBoard, cageIndex: number, cells: readonly number[]): CageAssignments | null {
  const cage = board.cages[cageIndex]!
  const openCells = cage.cells.filter(cell => !cells[cell]).sort((a, b) => a - b)
  const filled = cage.cells.filter(cell => cells[cell])
  const remaining = cage.sum - filled.reduce((sum, cell) => sum + cells[cell]!, 0)
  let used = 0
  for (const cell of filled) {
    const bit = 1 << (cells[cell]! - 1)
    if ((used & bit) !== 0 || remaining < 0) return null
    used |= bit
  }
  if (openCells.length === 0) return remaining === 0 ? { openCells, assignments: [[]] } : null
  const allowed = openCells.map(cell => {
    let mask = ALL & ~used
    for (const peer of SUDOKU_PEERS[cell]!) {
      const value = cells[peer]!
      if (value) mask &= ~(1 << (value - 1))
    }
    return mask
  })
  if (allowed.some(mask => mask === 0)) return { openCells, assignments: [] }
  // Suffix bounds ignore occupancy, so they over-approximate the reachable
  // sums and pruning on them never discards a real assignment.
  const suffixMin = Array<number>(openCells.length + 1).fill(0)
  const suffixMax = Array<number>(openCells.length + 1).fill(0)
  for (let index = openCells.length - 1; index >= 0; index--) {
    suffixMin[index] = suffixMin[index + 1]! + bitDigit(allowed[index]! & -allowed[index]!)
    suffixMax[index] = suffixMax[index + 1]! + bitDigit(allowed[index]!)
  }
  const assignments: number[][] = []
  const chosen = Array<number>(openCells.length).fill(0)
  const visit = (index: number, total: number, occupied: number): void => {
    if (assignments.length >= ASSIGNMENT_CAP) throw new AssignmentCapError()
    if (total + suffixMin[index]! > remaining || total + suffixMax[index]! < remaining) return
    if (index === openCells.length) {
      if (total === remaining) assignments.push([...chosen])
      return
    }
    let mask = allowed[index]! & ~occupied
    while (mask) {
      const bit = mask & -mask
      mask ^= bit
      const digit = bitDigit(bit)
      if (total + digit > remaining) continue
      chosen[index] = digit
      visit(index + 1, total + digit, occupied | bit)
    }
    chosen[index] = 0
  }
  try {
    visit(0, 0, used)
  } catch (error) {
    if (error instanceof AssignmentCapError) return null
    throw error
  }
  return { openCells, assignments }
}

const targetSum = (assignment: readonly number[], openCells: readonly number[], targets: ReadonlySet<number>) =>
  assignment.reduce((sum, digit, i) => (targets.has(openCells[i]!) ? sum + digit : sum), 0)

const cellMasks = (state: CageAssignments, assignments: readonly (readonly number[])[]): ReadonlyMap<number, number> => {
  const masks = new Map<number, number>(state.openCells.map(cell => [cell, 0]))
  for (const assignment of assignments) {
    assignment.forEach((digit, i) => {
      const cell = state.openCells[i]!
      masks.set(cell, masks.get(cell)! | (1 << (digit - 1)))
    })
  }
  return masks
}

function sideMoves(
  board: KillerSudokuBoard,
  states: ReadonlyMap<number, CageAssignments>,
  crossing: readonly number[],
  unit: readonly number[],
  unitKind: 'row' | 'column' | 'box',
  unitIndex: number,
  side: 'innie' | 'outie',
  insideTotal: number,
  touchingTotal: number,
  cells: readonly number[],
): KillerFortyFiveMove[] {
  const within = new Set(unit)
  const combinedTotal = side === 'innie' ? UNIT_TOTAL - insideTotal : touchingTotal - UNIT_TOTAL
  const targetAll = crossing.flatMap(index =>
    board.cages[index]!.cells.filter(cell => (side === 'innie') === within.has(cell)))
  const placed = targetAll.reduce((sum, cell) => sum + (cells[cell] ?? 0), 0)
  const openTarget = new Set(targetAll.filter(cell => !cells[cell]))
  const required = combinedTotal - placed
  if (openTarget.size === 0 || required < 0) return []

  const surviving = new Map<number, readonly (readonly number[])[]>()
  if (crossing.length === 1) {
    const state = states.get(crossing[0]!)!
    surviving.set(crossing[0]!, state.assignments.filter(
      assignment => targetSum(assignment, state.openCells, openTarget) === required))
  } else {
    const [first, second] = crossing as [number, number]
    const firstState = states.get(first)!, secondState = states.get(second)!
    const firstSums = new Set(firstState.assignments.map(a => targetSum(a, firstState.openCells, openTarget)))
    const secondSums = new Set(secondState.assignments.map(a => targetSum(a, secondState.openCells, openTarget)))
    surviving.set(first, firstState.assignments.filter(
      a => secondSums.has(required - targetSum(a, firstState.openCells, openTarget))))
    surviving.set(second, secondState.assignments.filter(
      a => firstSums.has(required - targetSum(a, secondState.openCells, openTarget))))
  }
  // Placed digits contradicting the 45 rule yield no move; the caller names conflicts.
  if ([...surviving.values()].some(kept => kept.length === 0)) return []
  if (crossing.every(index => surviving.get(index)!.length === states.get(index)!.assignments.length)) return []

  const support = [...new Set([...unit, ...crossing.flatMap(index => board.cages[index]!.cells)])].sort((a, b) => a - b)
  const moves: KillerFortyFiveMove[] = []
  for (const index of crossing) {
    const state = states.get(index)!
    const beforeMasks = cellMasks(state, state.assignments)
    const afterMasks = cellMasks(state, surviving.get(index)!)
    for (const cell of state.openCells) {
      const before = beforeMasks.get(cell)!, after = afterMasks.get(cell)!
      if (after === before) continue
      moves.push({
        kind: sudokuSingle(after) ? 'place' : 'restrict',
        unitKind, unitIndex, side,
        cageIndexes: [...crossing],
        targetCells: [...openTarget].sort((a, b) => a - b),
        combinedTotal, targetTotal: required, insideTotal, touchingTotal,
        cell, before, after, support,
      })
    }
  }
  return moves
}

/** All bounded 45-rule moves available from the visible state, in scan order. */
export function fortyFiveMoves(board: KillerSudokuBoard, cells: readonly number[]): KillerFortyFiveMove[] {
  if (cells.length !== 81 || cells.some(value => !Number.isInteger(value) || value < 0 || value > 9)) {
    throw new Error('cells must contain 81 integers from 0 to 9')
  }
  const moves: KillerFortyFiveMove[] = []
  for (const [unitKind, units] of UNIT_KINDS) {
    units.forEach((unit, unitIndex) => {
      const within = new Set(unit)
      const inside: number[] = [], crossing: number[] = []
      board.cages.forEach((cage, index) => {
        const any = cage.cells.some(cell => within.has(cell))
        const all = cage.cells.every(cell => within.has(cell))
        if (all) inside.push(index)
        else if (any) crossing.push(index)
      })
      if (crossing.length === 0 || crossing.length > MAX_CROSSING_CAGES) return
      const insideTotal = inside.reduce((sum, index) => sum + board.cages[index]!.sum, 0)
      const touchingTotal = insideTotal + crossing.reduce((sum, index) => sum + board.cages[index]!.sum, 0)
      const states = new Map<number, CageAssignments>()
      for (const index of crossing) {
        const state = enumerateCage(board, index, cells)
        if (state === null || state.assignments.length === 0) return
        states.set(index, state)
      }
      for (const side of ['innie', 'outie'] as const) {
        moves.push(...sideMoves(board, states, crossing, unit, unitKind, unitIndex, side, insideTotal, touchingTotal, cells))
      }
    })
  }
  return moves
}

/** The first move in scan order; direct rules are meant to be tried first. */
export function firstFortyFiveMove(board: KillerSudokuBoard, cells: readonly number[]): KillerFortyFiveMove | null {
  return fortyFiveMoves(board, cells)[0] ?? null
}

const unitName = (move: KillerFortyFiveMove) =>
  move.unitKind === 'row' ? `Row ${move.unitIndex + 1}` : move.unitKind === 'column' ? `Column ${move.unitIndex + 1}` : `Box ${move.unitIndex + 1}`

const cageLabel = (board: KillerSudokuBoard, index: number) => `the ${board.cages[index]!.sum} cage`

/**
 * Human-readable evidence for one move: the unit's 45, the cage arithmetic,
 * and the concluded digit or candidate reduction. Derived only from the move's
 * recorded public facts.
 */
export function describeFortyFiveMove(board: KillerSudokuBoard, move: KillerFortyFiveMove): readonly string[] {
  const unit = unitName(move)
  const cages = move.cageIndexes.map(index => cageLabel(board, index))
  const cageText = cages.length === 1 ? cages[0]! : `${cages.slice(0, -1).join(', ')} and ${cages[cages.length - 1]}`
  const arithmetic = move.side === 'innie'
    ? `${unit} totals 45. The cages entirely inside it total ${move.insideTotal}, so the cells of ${cageText} inside ${unit.toLowerCase()} must total 45 − ${move.insideTotal} = ${move.combinedTotal}.`
    : `The cages touching ${unit.toLowerCase()} total ${move.touchingTotal}, so their cells outside ${unit.toLowerCase()} must total ${move.touchingTotal} − 45 = ${move.combinedTotal}.`
  const open = move.targetTotal === move.combinedTotal ? '' : ` With the digits already placed there, the empty cells must total ${move.targetTotal}.`
  const cell = sudokuCellName(move.cell)
  if (move.kind === 'place') {
    const digit = sudokuDigits(move.after)[0]!
    return [arithmetic + open, `Every remaining arrangement of ${cageText} consistent with that subtotal puts ${digit} at ${cell.toLowerCase()}, so ${cell.toLowerCase()} must be ${digit}.`]
  }
  const removed = sudokuDigits(move.before & ~move.after)
  const kept = sudokuDigits(move.after)
  return [arithmetic + open, `With that subtotal, ${cell.toLowerCase()} can only be ${kept.join(', ')} — cross out ${removed.join(', ')}.`]
}

/**
 * The teaching hint: one justified move with its highlighted group. Place
 * moves are preferred; a restrict move is offered as a notes reduction. Pure
 * function of the board and committed cells — no solution lookup, no solver.
 * Wired into `findKillerSudokuHint` after the direct placement rules.
 */
export function findFortyFiveHint(board: KillerSudokuBoard, game: SudokuGame): SudokuHintResult {
  const moves = fortyFiveMoves(board, game.cells)
  const move = moves.find(candidate => candidate.kind === 'place') ?? moves[0]
  if (!move) return { kind: 'none' }
  return {
    kind: 'hint',
    hint: {
      cell: move.cell,
      candidates: move.after,
      source: game,
      support: move.support,
      reasons: describeFortyFiveMove(board, move),
      rule: move.kind === 'place' ? 'rule-of-45' : 'rule-of-45-notes',
    },
  }
}
