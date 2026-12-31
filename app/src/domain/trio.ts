/** Fixed-size Trio rules, shared by daily puzzles and the preview. */
export type TrioValue = 0 | 1 | 2 | 3
export type TrioSymbol = Exclude<TrioValue, 0>
export interface TrioRelation { readonly first: number; readonly second: number; readonly kind: 'same' | 'different' }
export interface TrioBoard { readonly id: string; readonly givens: readonly TrioValue[]; readonly relations: readonly TrioRelation[] }
export interface TrioGame { readonly cells: readonly TrioValue[]; readonly notes: readonly number[] }
export type TrioAction = { value: TrioValue } | { note: TrioSymbol; enabled: boolean }
export const TRIO_NAMES = ['Empty', 'Sun', 'Moon', 'Star'] as const
export const TRIO_LINES = [
  ...Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => r * 9 + c)),
  ...Array.from({ length: 9 }, (_, c) => Array.from({ length: 9 }, (_, r) => r * 9 + c)),
]
export const isTrioValue = (value: unknown): value is TrioValue => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3

export class TrioGridError extends Error {
  constructor(message: string) { super(message); this.name = 'TrioGridError' }
}

function parseTrioContents(givens: unknown, rawRelations: unknown): Pick<TrioBoard, 'givens' | 'relations'> {
  if (!Array.isArray(givens) || givens.length !== 81 || !givens.every(isTrioValue)
    || !Array.isArray(rawRelations)) throw new TrioGridError('Invalid Trio board data')
  const seen = new Set<string>()
  const relations: TrioRelation[] = rawRelations.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new TrioGridError('Invalid Trio relation')
    const edge = item as Record<string, unknown>
    const a = edge['first'], b = edge['second'], kind = edge['kind']
    if (typeof a !== 'number' || !Number.isInteger(a) || typeof b !== 'number' || !Number.isInteger(b)
      || a < 0 || a >= b || b >= 81 || (kind !== 'same' && kind !== 'different')
      || Math.abs(Math.floor(a / 9) - Math.floor(b / 9)) + Math.abs(a % 9 - b % 9) !== 1
      || seen.has(`${a}:${b}`)) throw new TrioGridError('Invalid Trio relation')
    seen.add(`${a}:${b}`)
    return { first: a, second: b, kind }
  })
  return { givens: [...givens], relations }
}

export const isTrioChallenge = (board: Pick<TrioBoard, 'id'>) => /^trio-challenge-v1-[1-3]$/.test(board.id)

export function parseTrioBoard(raw: unknown): TrioBoard {
  if (!raw || typeof raw !== 'object') throw Error('Invalid Trio board')
  const data = raw as Record<string, unknown>
  if (typeof data['id'] !== 'string' || (!/^trio-preview-[1-9]\d*$/.test(data['id']) && !isTrioChallenge({ id: data['id'] }))) throw Error('Invalid Trio preview data')
  return { id: data['id'], ...parseTrioContents(data['givens'], data['relations']) }
}

/** Daily envelope geometry; preview identities remain confined to parseTrioBoard. */
export class TrioGrid implements TrioBoard {
  readonly size = 9
  readonly width = 9
  readonly height = 9
  readonly cellCount = 81
  readonly id: string
  readonly givens: readonly TrioValue[]
  readonly relations: readonly TrioRelation[]

  constructor(id: string, givens: unknown, relations: unknown) {
    const checked = parseTrioContents(givens, relations)
    this.id = id
    this.givens = checked.givens
    this.relations = checked.relations
  }

  index(row: number, col: number): number { return row * 9 + col }
  coords(cell: number): { row: number; col: number } { return { row: Math.floor(cell / 9), col: cell % 9 } }
}

export function createTrioGame(board: TrioBoard): TrioGame {
  return { cells: [...board.givens], notes: Array<number>(81).fill(0) }
}

export function editTrio(board: TrioBoard, game: TrioGame, cell: number, action: TrioAction): TrioGame {
  if (!Number.isInteger(cell) || cell < 0 || cell >= 81 || board.givens[cell] !== 0) return game
  const cells = [...game.cells], notes = [...game.notes]
  if ('value' in action) {
    cells[cell] = action.value
    notes[cell] = 0
    if (action.value !== 0 && action.value !== game.cells[cell]) {
      const bit = 1 << (action.value - 1)
      const restrict = (target: number, allowed: number) => { if (cells[target] === 0) notes[target]! &= allowed }
      const row = TRIO_LINES[Math.floor(cell / 9)]!, column = TRIO_LINES[9 + cell % 9]!
      for (const line of [row, column]) {
        if (line.filter(target => cells[target] === action.value).length >= 3) {
          for (const target of line) restrict(target, 7 ^ bit)
        }
        for (let start = 0; start < 7; start++) {
          const group = line.slice(start, start + 3)
          if (group.includes(cell) && group.filter(target => cells[target] === action.value).length === 2) {
            for (const target of group) restrict(target, 7 ^ bit)
          }
        }
      }
      for (const relation of board.relations) {
        const other = relation.first === cell ? relation.second : relation.second === cell ? relation.first : -1
        if (other >= 0) restrict(other, relation.kind === 'same' ? bit : 7 ^ bit)
      }
    }
  } else {
    if (cells[cell] !== 0) return game
    const bit = 1 << (action.note - 1)
    notes[cell] = action.enabled ? notes[cell]! | bit : notes[cell]! & ~bit
  }
  return cells[cell] === game.cells[cell] && notes.every((value, index) => value === game.notes[index]) ? game : { cells, notes }
}

export function trioAction(game: TrioGame, cell: number, value: TrioValue, pencil: boolean): TrioAction {
  return pencil && value !== 0
    ? { note: value, enabled: (game.notes[cell]! & (1 << (value - 1))) === 0 }
    : { value: game.cells[cell] === value ? 0 : value }
}

export function relationBroken(cells: readonly number[], edge: TrioRelation): boolean {
  return cells[edge.first] !== 0 && cells[edge.second] !== 0
    && ((cells[edge.first] === cells[edge.second]) !== (edge.kind === 'same'))
}

export function trioConflicts(board: TrioBoard, cells: readonly number[]): ReadonlySet<number> {
  const wrong = new Set<number>()
  for (const line of TRIO_LINES) {
    for (const symbol of [1, 2, 3]) {
      const occupied = line.filter((cell) => cells[cell] === symbol)
      if (occupied.length > 3) occupied.forEach((cell) => wrong.add(cell))
    }
    for (let i = 0; i < 7; i++) {
      const group = line.slice(i, i + 3)
      if (cells[group[0]!] !== 0 && group.every((cell) => cells[cell] === cells[group[0]!])) group.forEach((cell) => wrong.add(cell))
    }
  }
  for (const edge of board.relations) if (relationBroken(cells, edge)) { wrong.add(edge.first); wrong.add(edge.second) }
  return wrong
}

export function isTrioSolved(board: TrioBoard, cells: readonly number[]): boolean {
  return cells.length === 81 && cells.every((v, i) => isTrioValue(v) && v !== 0 && (!board.givens[i] || board.givens[i] === v))
    && trioConflicts(board, cells).size === 0
}

/** A row or column of the Trio board, named so a line can be inspected on its own. */
export interface TrioLineRef { kind: 'row' | 'col'; index: number }

/**
 * Whether the ref names a real line of the board: a known kind and an integer
 * index within bounds. Anything else — a negative, fractional, non-finite or
 * out-of-range index — would wrap into neighbouring lines once multiplied by
 * the board size. Every read that acts on a ref checks this first and refuses
 * invalid refs rather than guessing.
 */
export function isTrioLineRef(line: TrioLineRef): boolean {
  return (line.kind === 'row' || line.kind === 'col') && Number.isInteger(line.index) &&
    line.index >= 0 && line.index < 9
}

/** The cells of one line, in order from the board's edge; empty for an invalid ref. */
export function trioLineCells(line: TrioLineRef): number[] {
  if (!isTrioLineRef(line)) return []
  return line.kind === 'row'
    ? Array.from({ length: 9 }, (_, col) => line.index * 9 + col)
    : Array.from({ length: 9 }, (_, row) => row * 9 + line.index)
}

/** How many of each symbol a Trio line must hold: three of sun, moon and star. */
export const TRIO_LINE_QUOTA = 3

/**
 * Live counts of each placed symbol in one line, against the quota of three.
 *
 * Counts derive from the player's entered symbols and the fixed givens only —
 * notes are candidates, not commitments, so they never count. The answer is
 * never consulted: "met" means exactly three of a symbol are placed, "over"
 * means more than three, and both are simply what the public rule states.
 */
export interface TrioLineCounts {
  readonly sun: number
  readonly moon: number
  readonly star: number
}

export function trioLineSymbolCounts(cells: readonly TrioValue[], line: TrioLineRef): TrioLineCounts | null {
  const lineCells = trioLineCells(line)
  if (lineCells.length === 0) return null
  let sun = 0, moon = 0, star = 0
  for (const cell of lineCells) {
    const value = cells[cell]
    if (value === 1) sun += 1
    else if (value === 2) moon += 1
    else if (value === 3) star += 1
  }
  return { sun, moon, star }
}
