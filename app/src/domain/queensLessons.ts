import catalog from '../data/queens-lessons.json'
import { Board } from './board'
import type { GameState } from './game'

export const QUEENS_TECHNIQUES = [
  { id: 'queen-rules-out', title: 'Cross out cells a queen rules out', intro: 'A placed queen rules out its row, column, region and every touching cell. Cross out the cells it forbids.', stage: 'Beginner' },
  { id: 'last-cell', title: 'Last cell in a group forces a queen', intro: 'Every row, column and region needs exactly one queen. When only one cell remains available in a group, that cell must hold its queen.', stage: 'Beginner' },
  { id: 'pair', title: 'Reserve lines with two regions', intro: 'Two regions may need their queens in the same two rows or columns. Those lines are then reserved for the two regions.', stage: 'Combine deductions' },
  { id: 'chain', title: 'Turn a reservation into a queen', intro: 'Use a two-region reservation to eliminate spaces, then check whether a row has only one possible queen left.', stage: 'Combine deductions' },
  { id: 'squeeze', title: 'Combine reservations with no-touch', intro: 'Compare the possible queen pairs in two reserved regions. A cell touched by a queen in every pair cannot hold another queen.', stage: 'Combine deductions' },
] as const

/** Beginner technique: a placed queen directly forbids a cell via one public rule. */
type ForbidEntry = {
  technique: 'queen-rules-out'
  ruleType: 'row' | 'column' | 'region' | 'touch'
  sourceQueen: number
}

/** Beginner technique: the last available cell in a row, column or region forces a queen. */
type LastCellEntry = {
  technique: 'last-cell'
  unitType: 'row' | 'column' | 'region'
  unitIndex: number
}

/** Advanced technique: two-region reservation, optionally chained or combined with no-touch. */
type AdvancedEntry = {
  technique: 'pair' | 'chain' | 'squeeze'
  axis: 'row' | 'column'
  homes: number[]
  regions: number[]
  options: number[][]
  row: number
  pairs: number[][]
}

type CatalogEntry = {
  id: string
  source: string
  board: { size: number; regions: number[] }
  queens: number[]
  marks: number[]
  answers: number[]
  action: 'x' | 'queen'
  removed: number[]
  support: number[]
  prompt: string
  reasons: string[]
} & (ForbidEntry | LastCellEntry | AdvancedEntry)

const entries = catalog as CatalogEntry[]

export const QUEENS_LESSONS = entries.map((item, index) => {
  const board = new Board(item.board.size, item.board.regions, Array<number>(item.board.size).fill(1), 'queens')
  const game: GameState = { board, queens: new Set(item.queens), marks: new Set(item.marks) }
  return { ...item, board, game, exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})

/** Public rule names by which a Queens piece forbids another cell. */
export type QueenRuleName = 'row' | 'column' | 'region' | 'touch'

/** Human-readable label for a rule, used in learner-facing feedback. */
export const QUEEN_RULE_LABELS: Record<QueenRuleName, string> = {
  row: 'its row',
  column: 'its column',
  region: 'its region',
  touch: 'the no-touch rule',
}

/**
 * Every public rule by which a queen at `queen` forbids `cell`.
 * Shared by the lesson validator and the exercise UI so feedback and
 * tests always agree on what the public rules prove.
 */
export function queenForbiddenReasons(board: Board, queen: number, cell: number): QueenRuleName[] {
  if (queen === cell) return []
  const n = board.size
  const reasons: QueenRuleName[] = []
  const qRow = Math.floor(queen / n), qCol = queen % n
  const cRow = Math.floor(cell / n), cCol = cell % n
  if (cRow === qRow) reasons.push('row')
  if (cCol === qCol) reasons.push('column')
  if (board.regionAt(cell) === board.regionAt(queen)) reasons.push('region')
  const dr = Math.abs(cRow - qRow), dc = Math.abs(cCol - qCol)
  if (Math.max(dr, dc) <= 1 && (dr > 0 || dc > 0)) reasons.push('touch')
  return reasons
}

/** Cells a Queens piece at `cell` rules out: row, column, region and the eight surrounding cells. */
export function queenEliminatedCells(board: Board, cell: number): Set<number> {
  const n = board.size
  const row = Math.floor(cell / n), col = cell % n
  const eliminated = new Set<number>()
  for (let step = 0; step < n; step += 1) {
    eliminated.add(row * n + step)
    eliminated.add(step * n + col)
  }
  for (const sibling of board.cellsOfRegion(board.regionAt(cell))) eliminated.add(sibling)
  for (let dRow = -1; dRow <= 1; dRow += 1) {
    for (let dCol = -1; dCol <= 1; dCol += 1) {
      if (dRow === 0 && dCol === 0) continue
      const nextRow = row + dRow, nextCol = col + dCol
      if (nextRow >= 0 && nextRow < n && nextCol >= 0 && nextCol < n) eliminated.add(nextRow * n + nextCol)
    }
  }
  eliminated.delete(cell)
  return eliminated
}
