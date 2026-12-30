import { SUDOKU_PEERS, SudokuGrid, SudokuGridError, editSudoku, isSudokuSolved, sudokuCellName, sudokuConflicts, sudokuDigit, sudokuDigits, type SudokuBoard, type SudokuGame } from './sudoku'

export interface KillerCage { readonly sum: number; readonly cells: readonly number[] }
export interface KillerSudokuBoard extends SudokuBoard { readonly cages: readonly KillerCage[] }

/** Distinct digit sets, independent of the player's entries and notes. */
export function killerCombinations(cage: KillerCage): number[] {
  return Array.from({ length: 511 }, (_, i) => i + 1).filter(mask => {
    const digits = sudokuDigits(mask)
    return digits.length === cage.cells.length && digits.reduce((sum, digit) => sum + digit, 0) === cage.sum
  }).sort((a, b) => {
    const first = sudokuDigits(a), second = sudokuDigits(b)
    for (let i = 0; i < first.length; i++) if (first[i] !== second[i]) return first[i]! - second[i]!
    return 0
  })
}

export function isKillerSudokuBoard(board: SudokuBoard): board is KillerSudokuBoard {
  return 'cages' in board
}

/** Preview data is checked once, before it is used by the board or saved progress. */
export function parseKillerPreviews(raw: unknown, daily = false): readonly KillerSudokuBoard[] {
  if (!Array.isArray(raw) || raw.length === 0) throw Error('Expected Killer Sudoku previews')
  const ids = new Set<string>()
  return raw.map((item: unknown, index) => {
    if (!item || typeof item !== 'object') throw Error('Invalid Killer Sudoku preview')
    const data = item as Record<string, unknown>
    const id = data['id']
    if (typeof id !== 'string') throw Error('Invalid Killer Sudoku id')
    if (!daily) {
      const validId = id === `killer-preview-${index + 1}` || /^killer-preview-v1-[1-9]\d*$/.test(id)
      if (!validId || ids.has(id) || data['level'] !== 'hard') throw Error('Invalid Killer Sudoku preview')
      ids.add(id)
    }
    if ((data['level'] !== 'easy' && data['level'] !== 'medium' && data['level'] !== 'hard')
      || !Array.isArray(data['givens']) || data['givens'].length !== 81 || !data['givens'].every(sudokuDigit)
      || sudokuConflicts(data['givens']).size || !Array.isArray(data['cages'])) throw Error('Invalid Killer Sudoku board')
    const seen = new Set<number>()
    const cages = data['cages'].map((value: unknown): KillerCage => {
      if (!value || typeof value !== 'object') throw Error('Invalid Killer Sudoku cage')
      const cage = value as Record<string, unknown>, cells = cage['cells'], sum = cage['sum']
      if (!Array.isArray(cells) || !cells.length || cells.length > 9 || !cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < 81)
        || typeof sum !== 'number' || !Number.isInteger(sum) || sum < cells.length * (cells.length + 1) / 2
        || sum > cells.length * (19 - cells.length) / 2) throw Error('Invalid Killer Sudoku cage')
      const reached = new Set<number>([cells[0]])
      let changed = true
      while (changed) {
        changed = false
        for (const cell of cells) if (!reached.has(cell) && [...reached].some(other => Math.abs(cell - other) === 9 || Math.abs(cell - other) === 1 && Math.floor(cell / 9) === Math.floor(other / 9))) { reached.add(cell); changed = true }
      }
      if (reached.size !== cells.length || cells.some(cell => seen.has(cell))) throw Error('Overlapping or disconnected Killer Sudoku cage')
      cells.forEach(cell => seen.add(cell))
      return { sum, cells: [...cells] }
    })
    if (seen.size !== 81) throw Error('Killer Sudoku cages must cover the board')
    const board: KillerSudokuBoard = { id, level: data['level'], givens: [...data['givens']], cages }
    if (killerConflicts(board, board.givens).size) throw Error('Invalid Killer Sudoku givens')
    return board
  })
}

export function killerConflicts(board: KillerSudokuBoard, cells: readonly number[]): ReadonlySet<number> {
  const wrong = new Set(sudokuConflicts(cells))
  for (const cage of board.cages) {
    const filled = cage.cells.filter(cell => cells[cell])
    const values = filled.map(cell => cells[cell]!)
    const total = values.reduce((sum, value) => sum + value, 0)
    if (new Set(values).size !== values.length || total > cage.sum || (filled.length < cage.cells.length && total === cage.sum) || (filled.length === cage.cells.length && total !== cage.sum)) {
      filled.forEach(cell => wrong.add(cell))
    }
  }
  return wrong
}

export function isKillerSolved(board: KillerSudokuBoard, cells: readonly number[]): boolean {
  return isSudokuSolved(board, cells) && killerConflicts(board, cells).size === 0
}

export function editKillerSudoku(board: KillerSudokuBoard, game: SudokuGame, cell: number, value: number, pencil = false): SudokuGame {
  const next = editSudoku(board, game, cell, value, pencil)
  if (next === game || pencil || !value || next.cells[cell] !== value) return next
  const cage = board.cages.find(entry => entry.cells.includes(cell))
  if (!cage) return next
  const notes = [...next.notes]
  for (const peer of cage.cells) if (peer !== cell && !next.cells[peer]) notes[peer]! &= ~(1 << (value - 1))
  return { ...next, notes }
}

/**
 * Feasible digit assignments for a cage's empty cells, derived only from
 * visible information: the cage's published total, the player's placed
 * digits, and the shared row/column/box peer rule. Notes are optional
 * hypotheses and never constrain the result; the hidden solution is never
 * consulted.
 *
 * The enumeration mirrors the math `killerSudokuHints` uses for cage
 * deductions: each empty cell may take any digit not already placed in its
 * row, column or box, digits never repeat within the cage, and the empty
 * cells must total the remaining sum.
 */
export interface KillerCageFeasibility {
  readonly open: readonly number[]
  readonly filled: readonly number[]
  readonly remaining: number
  /** Distinct digit-set masks that can fill the open cells, sorted ascending. */
  readonly combinations: readonly number[]
  /** Per-open-cell possible digit masks. */
  readonly cellMasks: ReadonlyMap<number, number>
}

export function killerCageFeasibility(cage: KillerCage, cells: readonly number[]): KillerCageFeasibility {
  const open = cage.cells.filter(cell => !cells[cell])
  const filled = cage.cells.filter(cell => cells[cell])
  const remaining = cage.sum - filled.reduce((sum, cell) => sum + cells[cell]!, 0)
  const used = filled.reduce((mask, cell) => mask | (1 << (cells[cell]! - 1)), 0)
  const allowed = open.map(cell => {
    let mask = 511
    for (const peer of SUDOKU_PEERS[cell]!) {
      const value = cells[peer]!
      if (value) mask &= ~(1 << (value - 1))
    }
    return mask
  })
  const possible = Array<number>(open.length).fill(0), chosen = Array<number>(open.length).fill(0)
  const combos = new Set<number>()
  const visit = (index: number, sum: number, occupied: number, comboMask: number) => {
    if (index === open.length) {
      if (sum === remaining) {
        combos.add(comboMask)
        chosen.forEach((bit, i) => { possible[i]! |= bit })
      }
      return
    }
    let mask = allowed[index]! & ~occupied
    while (mask) {
      const bit = mask & -mask; mask ^= bit
      const digit = Math.log2(bit) + 1
      if (sum + digit > remaining) continue
      chosen[index] = bit
      visit(index + 1, sum + digit, occupied | bit, comboMask | bit)
    }
  }
  if (open.length > 0) visit(0, 0, used, 0)
  const combinations = [...combos].sort((a, b) => {
    const first = sudokuDigits(a), second = sudokuDigits(b)
    for (let i = 0; i < first.length; i++) if (first[i] !== second[i]) return first[i]! - second[i]!
    return 0
  })
  return { open, filled, remaining, combinations, cellMasks: new Map(open.map((cell, i) => [cell, possible[i]!])) }
}

/**
 * Read-only inspection of one cage against the player's visible entries.
 * Reports the remaining sum, empty-cell count, actually feasible digit
 * combinations and per-cell candidates. Contradictory entries are named
 * honestly; possibilities are never hidden because of the stored solution.
 * Pure function of the board and committed cells — no history, score or
 * hint counter is touched.
 */
export interface KillerCageInspection {
  readonly cage: KillerCage
  readonly filledSum: number
  readonly remainingSum: number
  readonly emptyCells: readonly number[]
  readonly filledCells: readonly number[]
  readonly combinations: readonly number[]
  readonly cellMasks: ReadonlyMap<number, number>
  readonly contradiction: string | null
}

export function inspectKillerCage(cage: KillerCage, cells: readonly number[]): KillerCageInspection {
  const filled = cage.cells.filter(cell => cells[cell])
  const open = cage.cells.filter(cell => !cells[cell])
  const filledSum = filled.reduce((sum, cell) => sum + cells[cell]!, 0)
  const remainingSum = cage.sum - filledSum
  const values = filled.map(cell => cells[cell]!)
  const base = { cage, filledSum, remainingSum, emptyCells: open, filledCells: filled }
  if (new Set(values).size !== values.length) {
    return { ...base, combinations: [], cellMasks: new Map(),
      contradiction: `The ${cage.sum} cage repeats a digit. Digits cannot repeat in a cage.` }
  }
  if (filledSum > cage.sum) {
    return { ...base, combinations: [], cellMasks: new Map(),
      contradiction: `The ${cage.sum} cage already totals ${filledSum}, exceeding its sum of ${cage.sum}.` }
  }
  if (open.length === 0) {
    return filledSum === cage.sum
      ? { ...base, combinations: [], cellMasks: new Map(), contradiction: null }
      : { ...base, combinations: [], cellMasks: new Map(),
        contradiction: `The ${cage.sum} cage is full but totals ${filledSum} instead of ${cage.sum}.` }
  }
  if (remainingSum === 0) {
    return { ...base, combinations: [], cellMasks: new Map(),
      contradiction: `The ${cage.sum} cage already totals ${cage.sum}, but ${open.length} ${open.length === 1 ? 'cell is' : 'cells are'} still empty. Every cage cell must hold a digit.` }
  }
  const feasibility = killerCageFeasibility(cage, cells)
  if (feasibility.combinations.length === 0) {
    return { ...base, combinations: [], cellMasks: feasibility.cellMasks,
      contradiction: `No valid digit combination remains for the ${cage.sum} cage with the current entries${filled.length ? ` (${filled.map(cell => `${sudokuCellName(cell).toLowerCase()}=${cells[cell]}`).join(', ')})` : ''}. Try Undo to revisit the last placement.` }
  }
  return { ...base, combinations: feasibility.combinations, cellMasks: feasibility.cellMasks, contradiction: null }
}

/** Validated daily cage board with the shared Sudoku dimensions. */
export class KillerSudokuGrid extends SudokuGrid implements KillerSudokuBoard {
  readonly cages: readonly KillerCage[]
  constructor(id: string, level: unknown, givens: unknown, cages: unknown) {
    super(id, level, givens)
    try { this.cages = parseKillerPreviews([{ id, level, givens, cages }], true)[0]!.cages }
    catch { throw new SudokuGridError('Invalid Killer Sudoku cages') }
  }
}
