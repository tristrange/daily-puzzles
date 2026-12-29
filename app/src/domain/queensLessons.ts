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
