/**
 * Tents rules for daily puzzles and previews. Pairings are existential; only placements must be unique.
 *
 * Published boards are 8×8 (previews) or 10×10 (daily), enforced at parse time by
 * `parseTentsContents` and `TentsGrid`. The `size` type is a plain number so
 * in-memory practice fixtures — the first-run walkthrough's compact teaching
 * board — can be smaller; nothing persisted or fetched ever bypasses the
 * parse-time checks.
 */
export interface TentsBoard {
  readonly id: string; readonly size: number; readonly trees: readonly number[]
  readonly rowClues: readonly number[]; readonly colClues: readonly number[]
}
export type TentsMark = 0 | 1 | 2 // Empty, tent, grass.
export type TentsGame = readonly TentsMark[]
export const TENTS_NAMES = ['Empty', 'Tent', 'Grass'] as const
export const isTentsMark = (value: unknown): value is TentsMark => value === 0 || value === 1 || value === 2

export class TentsGridError extends Error {
  constructor(message: string) { super(message); this.name = 'TentsGridError' }
}

function parseTentsContents(data: Record<string, unknown>): Omit<TentsBoard, 'id'> {
  const size = data['size']
  if (size !== 8 && size !== 10) throw new TentsGridError('Invalid Tents board size')
  const trees = data['trees'], rows = data['rowClues'], cols = data['colClues']
  const clue = (values: unknown): values is number[] => Array.isArray(values) && values.length === size
    && values.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= size)
  if (!Array.isArray(trees) || !trees.length || !trees.every((cell: unknown) => typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < size ** 2)
    || new Set(trees).size !== trees.length || !clue(rows) || !clue(cols)
    || rows.reduce((a, b) => a + b, 0) !== trees.length || cols.reduce((a, b) => a + b, 0) !== trees.length) throw new TentsGridError('Invalid Tents board data')
  return { size, trees: [...trees] as number[], rowClues: [...rows], colClues: [...cols] }
}

export function parseTentsBoard(raw: unknown): TentsBoard {
  if (!raw || typeof raw !== 'object') throw Error('Invalid Tents board')
  const data = raw as Record<string, unknown>
  if (typeof data['id'] !== 'string' || !/^tents-preview-[1-9]\d*$/.test(data['id'])) throw Error('Invalid Tents preview data')
  return { id: data['id'], ...parseTentsContents(data) }
}

/** Daily geometry and publishing constraints; preview boards keep their original format. */
export class TentsGrid implements TentsBoard {
  readonly size = 10
  readonly width = 10
  readonly height = 10
  readonly cellCount = 100
  readonly id: string
  readonly trees: readonly number[]
  readonly rowClues: readonly number[]
  readonly colClues: readonly number[]

  constructor(id: string, size: unknown, trees: unknown, rowClues: unknown, colClues: unknown) {
    const checked = parseTentsContents({ size, trees, rowClues, colClues })
    if (checked.size !== 10 || checked.trees.length !== 18
      || checked.rowClues.includes(0) || checked.colClues.includes(0)) throw new TentsGridError('Daily Tents requires a 10x10 board, 18 trees and nonzero clues')
    this.id = id
    this.trees = checked.trees
    this.rowClues = checked.rowClues
    this.colClues = checked.colClues
  }
}

export function tentsNeighbours(board: TentsBoard, cell: number, diagonal = false): number[] {
  const row = Math.floor(cell / board.size), col = cell % board.size, result: number[] = []
  for (let r = Math.max(0, row - 1); r <= Math.min(board.size - 1, row + 1); r++) {
    for (let c = Math.max(0, col - 1); c <= Math.min(board.size - 1, col + 1); c++) {
      if ((r !== row || c !== col) && (diagonal || Math.abs(r - row) + Math.abs(c - col) === 1)) result.push(r * board.size + c)
    }
  }
  return result
}

/** A row or column of the board, named so a clue can act on its own line. */
export interface TentsLineRef { kind: 'row' | 'col'; index: number }

/**
 * Whether the ref names a real line of the board: a known kind and an integer
 * index within bounds. Anything else — a negative, fractional, non-finite or
 * out-of-range index — would wrap into neighbouring rows or columns once
 * multiplied by the board size, and an out-of-range clue lookup defaults to
 * zero, which would read as "zero clue met". Every transition that acts on a
 * ref checks this first and refuses invalid refs rather than guessing.
 */
export function isTentsLineRef(board: TentsBoard, line: TentsLineRef): boolean {
  return (line.kind === 'row' || line.kind === 'col') && Number.isInteger(line.index) &&
    line.index >= 0 && line.index < board.size
}

/** The cells of one line, in order from the board's edge; empty for an invalid ref. */
export function tentsLineCells(board: TentsBoard, line: TentsLineRef): number[] {
  if (!isTentsLineRef(board, line)) return []
  return line.kind === 'row'
    ? Array.from({ length: board.size }, (_, col) => line.index * board.size + col)
    : Array.from({ length: board.size }, (_, row) => row * board.size + line.index)
}

/** How many tents the line's clue asks for, or null for an invalid ref. */
export function tentsLineClue(board: TentsBoard, line: TentsLineRef): number | null {
  if (!isTentsLineRef(board, line)) return null
  return (line.kind === 'row' ? board.rowClues : board.colClues)[line.index] ?? null
}

export function createTentsGame(board: TentsBoard): TentsGame { return Array<TentsMark>(board.size ** 2).fill(0) }

export function editTent(board: TentsBoard, game: TentsGame, cell: number, value: TentsMark): TentsGame {
  if (!Number.isInteger(cell) || cell < 0 || cell >= game.length || board.trees.includes(cell) || game[cell] === value) return game
  return game.map((mark, i) => i === cell ? value : mark)
}

/**
 * Grass over every still-unknown non-tree cell of a line whose tent count is
 * exactly met.
 *
 * Once a line holds precisely its clue of tents, no further cell of that line
 * can hold a tent, so the remaining unknowns are certain non-tents and grassing
 * them saves the player the clicks. Below or over the clue the action is
 * refused: an under-full line still needs its unknowns, and an over-full line
 * is already wrong, so grassing more of it would hide the mistake rather than
 * fix it. A zero clue with no tents placed is genuinely met. Placed tents,
 * existing grass, trees and every cell outside the line are left exactly as
 * they were — the action never erases a mark and never asserts a pairing.
 *
 * Returns the same array when nothing changes, so the view records no history
 * entry and writes no progress for a no-op.
 */
export function grassEmptyInLine(board: TentsBoard, game: TentsGame, line: TentsLineRef): TentsGame {
  // A malformed ref must never wrap into neighbouring lines or read as a zero
  // clue: refuse it and leave the game untouched.
  const clue = tentsLineClue(board, line)
  if (clue === null) return game
  const cells = tentsLineCells(board, line)
  if (cells.filter(cell => game[cell] === 1).length !== clue) return game
  const unknown = cells.filter(cell => game[cell] === 0 && !board.trees.includes(cell))
  if (unknown.length === 0) return game
  const next = [...game] as TentsMark[]
  for (const cell of unknown) next[cell] = 2
  return next
}

export function hasTentsMatching(board: TentsBoard, tents: readonly number[]): boolean {
  const owner = new Map<number, number>()
  const assign = (tent: number, seen: Set<number>): boolean => {
    for (const tree of tentsNeighbours(board, tent)) {
      if (!board.trees.includes(tree) || seen.has(tree)) continue
      seen.add(tree)
      const previous = owner.get(tree)
      if (previous === undefined || assign(previous, seen)) { owner.set(tree, tent); return true }
    }
    return false
  }
  return tents.every(tent => assign(tent, new Set()))
}

export function tentsLines(board: TentsBoard): { cells: number[]; count: number; name: string }[] {
  return [
    ...board.rowClues.map((count, row) => ({ cells: tentsLineCells(board, { kind: 'row', index: row }), count, name: `Row ${row + 1}` })),
    ...board.colClues.map((count, col) => ({ cells: tentsLineCells(board, { kind: 'col', index: col }), count, name: `Column ${col + 1}` })),
  ]
}

/**
 * The connected components of the bipartite graph between the placed tents and
 * the fixed trees orthogonally adjacent to them, as lists of tent cells.
 *
 * Two tents belong to the same component when they share a tree, directly or
 * through a chain of shared trees. The traversal upholds the invariant in both
 * directions: when a tent is visited, every tree touching it is discovered into
 * its component, and when a tree is discovered, every placed tent touching it
 * joins that component too — so no edge leaves a component. That is what lets
 * the conflict marker reuse the ordinary global matcher per cluster: every
 * tree a component's tents can reach belongs to that component, so
 * `hasTentsMatching(board, component)` judges the cluster in isolation.
 */
export function tentTreeComponents(board: TentsBoard, tents: readonly number[]): number[][] {
  const treeSet = new Set(board.trees), tentSet = new Set(tents)
  const seenTents = new Set<number>(), seenTrees = new Set<number>()
  const components: number[][] = []
  for (const start of tents) {
    if (seenTents.has(start)) continue
    const component: number[] = []
    const queue = [start]
    seenTents.add(start)
    while (queue.length > 0) {
      const tent = queue.pop()!
      component.push(tent)
      for (const tree of tentsNeighbours(board, tent)) {
        if (!treeSet.has(tree) || seenTrees.has(tree)) continue
        // A tree is discovered once, by the first component that reaches it, and
        // every tent touching it joins that same component — so a tent adjacent
        // to an already-seen tree is always already seen itself.
        seenTrees.add(tree)
        for (const other of tentsNeighbours(board, tree)) {
          if (tentSet.has(other) && !seenTents.has(other)) { seenTents.add(other); queue.push(other) }
        }
      }
    }
    components.push(component)
  }
  return components
}

export function tentsConflicts(board: TentsBoard, game: TentsGame): ReadonlySet<number> {
  const wrong = new Set<number>(), tents = game.flatMap((mark, cell) => mark === 1 ? [cell] : [])
  for (const cell of tents) {
    const touching = tentsNeighbours(board, cell, true).filter(other => game[other] === 1)
    if (touching.length) { wrong.add(cell); touching.forEach(other => wrong.add(other)) }
    if (board.trees.includes(cell)) wrong.add(cell)
  }
  // Matching is judged per connected component, not globally: only a cluster
  // whose own tents cannot each take a distinct tree is marked, and disconnected
  // clusters that can be paired — however ambiguous their pairing — are left
  // alone. No specific pairing is asserted, and unplaced tents are never marked.
  // The component invariant above means the global matcher sees exactly the
  // component's own trees, so it judges the cluster in isolation; an isolated
  // tent (no adjacent tree) fails it, which is correct.
  for (const component of tentTreeComponents(board, tents)) {
    if (!hasTentsMatching(board, component)) component.forEach(cell => wrong.add(cell))
  }
  for (const line of tentsLines(board)) {
    const occupied = line.cells.filter(cell => game[cell] === 1)
    if (occupied.length > line.count) occupied.forEach(cell => wrong.add(cell))
  }
  return wrong
}

export function isTentsSolved(board: TentsBoard, game: TentsGame): boolean {
  return game.length === board.size ** 2 && game.every(isTentsMark)
    && board.trees.every(cell => game[cell] === 0)
    && tentsLines(board).every(line => line.cells.filter(cell => game[cell] === 1).length === line.count)
    && tentsConflicts(board, game).size === 0
}
