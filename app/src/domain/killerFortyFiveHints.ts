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
 * about. An impossible subtotal in a fully enumerated unit stops the scan.
 * The caller checks visible conflicts and direct placements first.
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
  /** Unit and crossing cages, before separating the target from support. */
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
): KillerFortyFiveMove[] | null {
  const within = new Set(unit)
  const combinedTotal = side === 'innie' ? UNIT_TOTAL - insideTotal : touchingTotal - UNIT_TOTAL
  const targetAll = crossing.flatMap(index =>
    board.cages[index]!.cells.filter(cell => (side === 'innie') === within.has(cell)))
  const placed = targetAll.reduce((sum, cell) => sum + (cells[cell] ?? 0), 0)
  const openTarget = new Set(targetAll.filter(cell => !cells[cell]))
  const required = combinedTotal - placed
  if (openTarget.size === 0) return required === 0 ? [] : null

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
  if ([...surviving.values()].some(kept => kept.length === 0)) return null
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

type Conflict = Extract<SudokuHintResult, { kind: 'contradiction' }>

function scan(board: KillerSudokuBoard, cells: readonly number[]): KillerFortyFiveMove[] | Conflict {
  if (cells.length !== 81 || cells.some(value => !Number.isInteger(value) || value < 0 || value > 9)) {
    throw new Error('cells must contain 81 integers from 0 to 9')
  }
  const moves: KillerFortyFiveMove[] = []
  for (const [unitKind, units] of UNIT_KINDS) {
    for (const [unitIndex, unit] of units.entries()) {
      const within = new Set(unit)
      const inside: number[] = [], crossing: number[] = []
      board.cages.forEach((cage, index) => {
        const any = cage.cells.some(cell => within.has(cell))
        const all = cage.cells.every(cell => within.has(cell))
        if (all) inside.push(index)
        else if (any) crossing.push(index)
      })
      if (crossing.length === 0 || crossing.length > MAX_CROSSING_CAGES) continue
      const insideTotal = inside.reduce((sum, index) => sum + board.cages[index]!.sum, 0)
      const touchingTotal = insideTotal + crossing.reduce((sum, index) => sum + board.cages[index]!.sum, 0)
      const states = new Map<number, CageAssignments>()
      for (const index of crossing) {
        const state = enumerateCage(board, index, cells)
        if (state === null || state.assignments.length === 0) break
        states.set(index, state)
      }
      if (states.size !== crossing.length) continue // A capped scan proves nothing.
      for (const side of ['innie', 'outie'] as const) {
        const found = sideMoves(board, states, crossing, unit, unitKind, unitIndex, side, insideTotal, touchingTotal, cells)
        if (!found) {
          const group = [...unit, ...crossing.flatMap(i => board.cages[i]!.cells)]
          const name = unitName({ unitKind, unitIndex })
          return {
            kind: 'contradiction',
            reason: `${name} totals 45. Its crossing cells must add to 45 − ${insideTotal} = ${45 - insideTotal}, but no arrangement of the crossing cages fits that sum with the current entries. Review the highlighted cells.`,
            support: withPeers(board, cells, crossing, group),
          }
        }
        moves.push(...found)
      }
    }
  }
  return moves
}

/** All bounded 45-rule moves available from the visible state, in scan order. */
export function fortyFiveMoves(board: KillerSudokuBoard, cells: readonly number[]): KillerFortyFiveMove[] {
  const result = scan(board, cells)
  return Array.isArray(result) ? result : []
}

const unitName = ({ unitKind, unitIndex }: Pick<KillerFortyFiveMove, 'unitKind' | 'unitIndex'>) =>
  `${unitKind[0]!.toUpperCase()}${unitKind.slice(1)} ${unitIndex + 1}`

const label = (cell: number) => `R${Math.floor(cell / 9) + 1}C${cell % 9 + 1}`

function withPeers(board: KillerSudokuBoard, cells: readonly number[], crossing: readonly number[], group: readonly number[]) {
  const support = new Set(group)
  for (const index of crossing) for (const cell of board.cages[index]!.cells) {
    if (!cells[cell]) for (const peer of SUDOKU_PEERS[cell]!) if (cells[peer]) support.add(peer)
  }
  return [...support].sort((a, b) => a - b)
}

const cageName = (board: KillerSudokuBoard, i: number) => {
  const cage = board.cages[i]!
  return `the ${cage.sum} cage at ${label(Math.min(...cage.cells))}`
}

/** Group the surviving arrangements by subtotal instead of listing permutations. */
function splitEvidence(board: KillerSudokuBoard, cells: readonly number[], move: KillerFortyFiveMove) {
  const targets = new Set(move.targetCells)
  const own = move.cageIndexes.find(i => board.cages[i]!.cells.includes(move.cell))!
  const other = move.cageIndexes.find(i => i !== own)
  const reasons: string[] = []
  const otherSums = new Set<number>()
  if (other !== undefined) {
    const state = enumerateCage(board, other, cells)!
    for (const assignment of state.assignments) otherSums.add(targetSum(assignment, state.openCells, targets))
    const part = state.openCells.filter(cell => targets.has(cell)).map(label)
    if (part.length) {
      const placed = board.cages[other]!.cells.filter(c => cells[c]).map(c => cells[c])
      const sums = [...otherSums].sort((a, b) => a - b).join(' or ')
      const arithmetic = placed.length && part.length === state.openCells.length
        ? `${board.cages[other]!.sum} − ${placed.join(' − ')} = ${sums}` : sums
      reasons.push(`With the placed digits, ${part.join(', ')} in ${cageName(board, other)} can contribute ${arithmetic}.`)
    }
  } else otherSums.add(0)
  const state = enumerateCage(board, own, cells)!
  const index = state.openCells.indexOf(move.cell)
  const bySum = new Map<number, number>()
  for (const assignment of state.assignments) {
    const sum = targetSum(assignment, state.openCells, targets)
    if (otherSums.has(move.targetTotal - sum)) bySum.set(sum, (bySum.get(sum) ?? 0) | (1 << (assignment[index]! - 1)))
  }
  const part = state.openCells.filter(c => targets.has(c)).map(label).join(', ')
  for (const [sum, mask] of bySum) {
    const contribution = sum === move.targetTotal ? String(sum) : `${move.targetTotal} − ${move.targetTotal - sum} = ${sum}`
    reasons.push(`For ${part} in ${cageName(board, own)} to contribute ${contribution}, ${label(move.cell)} can only be ${sudokuDigits(mask).join(' or ')}.`)
  }
  return reasons
}

function explain(board: KillerSudokuBoard, cells: readonly number[], move: KillerFortyFiveMove) {
  const unit = unitName(move)
  const innie = move.side === 'innie'
  const group = UNIT_KINDS.find(([kind]) => kind === move.unitKind)![1][move.unitIndex]!
  const sums = board.cages.filter(cage => innie
    ? cage.cells.every(cell => group.includes(cell))
    : cage.cells.some(cell => group.includes(cell))).map(cage => cage.sum)
  const total = innie ? move.insideTotal : move.touchingTotal
  const addition = sums.length > 1 ? `${sums.join(' + ')} = ${total}` : String(total)
  const subtraction = innie ? `45 − ${total}` : `${total} − 45`
  const reasons = [`${unit} totals 45. The cages ${innie ? 'entirely inside' : 'touching'} it total ${addition}.`]
  const placed = move.cageIndexes.flatMap(i => board.cages[i]!.cells)
    .filter(cell => group.includes(cell) === innie && cells[cell])
  const side = innie ? 'inside' : 'outside'
  const targets = move.targetCells.map(label).join(', ')
  const cages = move.cageIndexes.map(i => cageName(board, i)).join(' and ')
  reasons.push(`The cells of ${cages} ${side} ${unit.toLowerCase()} total ${subtraction} = ${move.combinedTotal}.`)
  if (placed.length) {
    reasons.push(`The group already has ${placed.map(c => `${label(c)} = ${cells[c]}`).join(', ')}. That leaves ${move.combinedTotal} − ${placed.map(c => cells[c]).join(' − ')} = ${move.targetTotal} for ${targets}.`)
  }
  const simple = move.targetCells.length === 1
  if (simple) {
    reasons.push(`${sudokuCellName(move.cell)} is the only empty cell in that group, so it must be ${move.targetTotal}.`)
  } else {
    reasons.push(`${targets} must total ${move.targetTotal}. Only arrangements of the crossing cages that meet this sum and avoid repeated digits can work.`)
    const conclusion = move.kind === 'place'
      ? `must be ${sudokuDigits(move.after)[0]}`
      : `can only be ${sudokuDigits(move.after).join(', ')}. Cross out ${sudokuDigits(move.before & ~move.after).join(', ')}`
    reasons.push(`${sudokuCellName(move.cell)} ${conclusion}.`)
  }
  const support = simple ? move.support : withPeers(board, cells, move.cageIndexes, move.support)
  return {
    reasons,
    support: support.filter(cell => cell !== move.cell),
    ...(!simple && { supportingReasons: splitEvidence(board, cells, move) }),
  }
}

export function findFortyFiveHint(board: KillerSudokuBoard, game: SudokuGame): SudokuHintResult {
  const moves = scan(board, game.cells)
  if (!Array.isArray(moves)) return moves
  // Notes only suppress redundant advice. Keep one stable proof per cell so
  // different units cannot keep replacing one another's notes on repeat.
  const seen = new Set<number>()
  const first = moves.find(m => m.kind === 'place') ?? moves.find(m => {
    if (seen.has(m.cell)) return false
    seen.add(m.cell)
    const notes = game.notes[m.cell]!
    return !notes || (notes & ~m.after) !== 0
  })
  if (!first) return { kind: 'none' }
  // Both sides enforce the same split. Show the side containing the target.
  const move = moves.find(m => m.unitKind === first.unitKind && m.unitIndex === first.unitIndex
    && m.cell === first.cell && m.targetCells.includes(m.cell))!
  return {
    kind: 'hint',
    hint: {
      cell: move.cell,
      candidates: move.after,
      source: game,
      ...explain(board, game.cells, move),
      rule: move.kind === 'place' ? 'rule-of-45' : 'rule-of-45-notes',
    },
  }
}
