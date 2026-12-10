import { editNurikabeCell, isNurikabeSolved, nurikabeNeighbours, type NurikabeBoard, type NurikabeGame } from './nurikabe'
import { solveNurikabe } from './nurikabeSolve'

type Rule = 'completed-island' | 'separate-islands' | 'sea-square' | 'island-expansion' | 'unreachable' | 'sea-connection'
  | 'island-shape-land' | 'island-shape-sea' | 'island-halo'
type Evidence = { source: NurikabeGame; cell: number; reason: string; support: readonly number[] }
export type NurikabeHint = Evidence & (
  | { kind: 'deduction'; value: 1 | 2; rule: Rule }
  | { kind: 'trial'; value: 1 | 2; rule: 'trial' }
  | { kind: 'correction' })
export type NurikabeMistake = { kind: 'mistake'; cell: number; source: NurikabeGame }
export type NurikabeEntryCheck = NurikabeMistake | { kind: 'correct' } | { kind: 'unverified' }
export type NurikabeHintResult = { kind: 'hint'; hint: NurikabeHint } | NurikabeMistake | { kind: 'none' | 'unverified' }
export const nurikabeCellName = (board: NurikabeBoard, cell: number) => `Row ${Math.floor(cell / board.size) + 1}, column ${cell % board.size + 1}`
const verified = new WeakMap<NurikabeBoard, NurikabeGame>()

/**
 * A mutable search budget. `spent` counts every unit of search work — visited
 * nodes, completed shapes and considered candidates (accepted or rejected)
 * alike — and `charge` throws the `exhausted` sentinel the moment `limit` is
 * reached, so a search unwinds promptly instead of grinding through its
 * remaining frontier. Exhaustion always means "unknown", never a contradiction.
 */
export interface NurikabeSearchBudget { limit: number; spent: number }
const exhausted = Symbol('nurikabe search budget exhausted')
function charge(budget: NurikabeSearchBudget): void {
  if (budget.spent >= budget.limit) throw exhausted
  budget.spent++
}

/**
 * Every layout an island can have: all connected `target`-cell sets containing
 * its clue and avoiding the other clues and their neighbours (islands may not
 * touch another number). Memoized per board; `shapes: null` marks an
 * enumeration that exceeded the cap, which disables the shape rules for that
 * board rather than guessing.
 */
const SHAPE_CAP = 20_000
interface IslandShape { mask: bigint; halo: bigint }
interface ClueShapes { clue: number; target: number; shapes: IslandShape[] | null }
const clueShapesCache = new WeakMap<NurikabeBoard, ClueShapes[]>()

function clueShapes(board: NurikabeBoard): ClueShapes[] {
  const cached = clueShapesCache.get(board)
  if (cached) return cached
  const count = board.size ** 2
  const bits = Array.from({ length: count }, (_, i) => 1n << BigInt(i))
  const indexOf = new Map(bits.map((bit, i) => [bit, i]))
  const neighbours = bits.map((_, i) => nurikabeNeighbours(board.size, i).reduce((mask, cell) => mask | bits[cell]!, 0n))
  const boundary = (mask: bigint) => {
    let result = mask, rest = mask
    while (rest) { const bit = rest & -rest; rest ^= bit; result |= neighbours[indexOf.get(bit)!]! }
    return result
  }
  const all = (1n << BigInt(count)) - 1n
  const clues = board.clues.flatMap((value, cell) => value ? [cell] : [])
  const entries = clues.map((clue): ClueShapes => {
    let blocked = 0n
    for (const other of clues) if (other !== clue) blocked |= neighbours[other]! | bits[other]!
    const target = board.clues[clue]!, allowed = all & ~blocked
    const shapes: IslandShape[] = []
    const seen = new Set<bigint>()
    const budget: NurikabeSearchBudget = { limit: SHAPE_CAP, spent: 0 }
    // Every visited node and every candidate edge charges the budget — completed
    // shapes and already-seen or rejected candidates included — so the cap bounds
    // total enumeration work and the sentinel unwinds the recursion the moment
    // it is exceeded.
    const grow = (mask: bigint, frontier: bigint, size: number): void => {
      charge(budget)
      if (seen.has(mask)) return
      seen.add(mask)
      if (size === target) { shapes.push({ mask, halo: boundary(mask) & ~mask }); return }
      let rest = frontier
      while (rest) {
        const bit = rest & -rest; rest ^= bit
        charge(budget)
        const next = mask | bit
        grow(next, boundary(next) & allowed & ~next, size + 1)
      }
    }
    try {
      grow(bits[clue]!, neighbours[clue]! & allowed, 1)
      return { clue, target, shapes }
    } catch (error) {
      if (error !== exhausted) throw error
      return { clue, target, shapes: null }
    }
  })
  clueShapesCache.set(board, entries)
  return entries
}

/**
 * The layouts of each numbered island that are still possible given the
 * current marks: a layout must avoid confirmed sea, contain the island's
 * current land, and not touch any land outside itself (that would merge two
 * islands). Every valid completion's island is one of these layouts, which is
 * what makes the shape rules below sound.
 */
function feasibleShapes(board: NurikabeBoard, game: NurikabeGame, groups: number[][]): { clue: number; group: number[]; feasible: IslandShape[] }[] {
  const count = board.size ** 2
  const bits = Array.from({ length: count }, (_, i) => 1n << BigInt(i))
  const seaMask = game.reduce((mask, value, cell) => value === 1 ? mask | bits[cell]! : mask, 0n)
  const landMask = game.reduce((mask, value, cell) => value === 2 ? mask | bits[cell]! : mask, 0n)
  return clueShapes(board).map(({ clue, shapes }) => {
    const group = groups.find(cells => cells.includes(clue)) ?? [clue]
    const groupMask = group.reduce((mask, cell) => mask | bits[cell]!, 0n)
    const feasible = shapes === null ? [] : shapes.filter(({ mask, halo }) =>
      (mask & seaMask) === 0n && (groupMask & ~mask) === 0n && (halo & landMask) === 0n)
    return { clue, group, feasible }
  })
}

/** One direct deduction from explicit marks. Blank cells remain undecided. */
export function nextNurikabeDeduction(board: NurikabeBoard, game: NurikabeGame): NurikabeHint | null {
  if (isNurikabeSolved(board, game)) return null
  const adjacent = game.map((_, cell) => nurikabeNeighbours(board.size, cell))
  const groups: number[][] = [], seen = new Set<number>()
  for (let cell = 0; cell < game.length; cell++) if (game[cell] === 2 && !seen.has(cell)) {
    const group = [cell]; seen.add(cell)
    for (const current of group) for (const next of adjacent[current]!) if (game[next] === 2 && !seen.has(next)) {
      seen.add(next); group.push(next)
    }
    groups.push(group)
  }
  const boundary = (group: readonly number[]) => [...new Set(group.flatMap(cell => adjacent[cell]!))].filter(cell => !group.includes(cell))
  const hint = (cell: number, value: 1 | 2, rule: Rule, reason: string, support: readonly number[]): NurikabeHint => ({
    kind: 'deduction', source: game, cell, value, rule, reason,
    support: [...new Set(support)].filter(other => other !== cell).sort((a, b) => a - b),
  })
  const numbered = groups.filter(group => group.some(cell => board.clues[cell]! > 0))
  for (const group of numbered) {
    const clue = group.find(cell => board.clues[cell]! > 0)!
    if (group.length !== board.clues[clue]) continue
    const target = boundary(group).find(cell => game[cell] === 0)
    if (target !== undefined) return hint(target, 1, 'completed-island',
      `The ${board.clues[clue]}-island is complete at ${group.length} cell${group.length === 1 ? '' : 's'}. Its edge neighbours must be sea.`, group)
  }
  for (let cell = 0; cell < game.length; cell++) if (game[cell] === 0) {
    const touching = numbered.filter(group => group.some(other => adjacent[cell]!.includes(other)))
    if (touching.length > 1) return hint(cell, 1, 'separate-islands',
      'Land here would join two numbered islands. Different islands cannot share an edge, so this cell must be sea.', touching.flat())
  }
  for (let row = 0; row < board.size - 1; row++) for (let col = 0; col < board.size - 1; col++) {
    const first = row * board.size + col, square = [first, first + 1, first + board.size, first + board.size + 1]
    const target = square.find(cell => game[cell] === 0)
    if (target !== undefined && square.filter(cell => game[cell] === 1).length === 3) return hint(target, 2, 'sea-square',
      'The other three cells in this 2×2 square are sea. This cell must be land to prevent a solid sea square.', square)
  }
  for (const group of groups) {
    const clue = group.find(cell => board.clues[cell]! > 0)
    if (clue !== undefined && group.length >= board.clues[clue]!) continue
    const edge = boundary(group), exits = edge.filter(cell => game[cell] === 0)
    if (exits.length === 1) return hint(exits[0]!, 2, 'island-expansion', clue === undefined
      ? 'This land must reach a numbered island. It has only one open way out, so that cell must be land.'
      : `The ${board.clues[clue]}-island needs more land and has only one open way to grow. This cell must be land.`, [...group, ...edge.filter(cell => game[cell] === 1)])
  }
  const clues = board.clues.flatMap((value, cell) => value ? [cell] : []), reachable = new Set<number>()
  for (const clue of clues) {
    const blocked = new Set(clues.filter(cell => cell !== clue).flatMap(cell => [cell, ...adjacent[cell]!]))
    const queue = [{ cell: clue, distance: 1 }], visited = new Set([clue])
    for (const { cell, distance } of queue) {
      reachable.add(cell)
      if (distance >= board.clues[clue]!) continue
      for (const next of adjacent[cell]!) if (game[next] !== 1 && !blocked.has(next) && !visited.has(next)) {
        visited.add(next); queue.push({ cell: next, distance: distance + 1 })
      }
    }
  }
  const unreachable = game.findIndex((value, cell) => value === 0 && !reachable.has(cell))
  if (unreachable >= 0) return hint(unreachable, 1, 'unreachable',
    'No numbered island can reach this cell within its required area without crossing sea or touching another number. It must be sea.',
    [...clues, ...game.flatMap((value, cell) => value === 1 ? [cell] : [])])
  const sea = game.flatMap((value, cell) => value === 1 ? [cell] : [])
  if (sea.length > 1) for (let target = 0; target < game.length; target++) if (game[target] === 0) {
    const reached = new Set([sea[0]!]), queue = [sea[0]!]
    for (const cell of queue) for (const next of adjacent[cell]!) if (next !== target && game[next] !== 2 && !reached.has(next)) {
      reached.add(next); queue.push(next)
    }
    const other = sea.find(cell => !reached.has(cell))
    if (other !== undefined) return hint(target, 1, 'sea-connection',
      'The highlighted sea cells must connect. Making this cell land would cut every possible route between them, so it must be sea.',
      [sea[0]!, other, ...game.flatMap((value, cell) => value === 2 ? [cell] : [])])
  }
  // Island-shape rules. Enumerate each numbered island's possible full layouts
  // (feasible expansions) and read off what every layout agrees on: a cell
  // shared by all layouts of one island is forced land; a cell in no layout of
  // any island can never be land; a cell touching every layout of one island
  // would merge two islands if it were land.
  if (clueShapes(board).every(entry => entry.shapes !== null)) {
    const count = board.size ** 2
    const bits = Array.from({ length: count }, (_, i) => 1n << BigInt(i))
    const indexOf = new Map(bits.map((bit, i) => [bit, i]))
    const all = (1n << BigInt(count)) - 1n
    const clues = board.clues.flatMap((value, cell) => value ? [cell] : [])
    const clueMask = clues.reduce((mask, cell) => mask | bits[cell]!, 0n)
    const byClue = feasibleShapes(board, game, groups)
    let possibleLand = 0n
    for (const { clue, group, feasible } of byClue) {
      const groupMask = group.reduce((mask, cell) => mask | bits[cell]!, 0n)
      if (!feasible.length) continue
      let shared = feasible[0]!.mask
      for (const { mask } of feasible) { shared &= mask; possibleLand |= mask }
      let rest = shared & ~groupMask
      while (rest) {
        const bit = rest & -rest; rest ^= bit
        const cell = indexOf.get(bit)!
        if (game[cell] === 0) return hint(cell, 2, 'island-shape-land',
          `Every layout that grows the ${board.clues[clue]}-island to its full size includes this cell, so it must be land.`,
          [clue, ...group])
      }
    }
    let rest = ~possibleLand & all & ~clueMask
    while (rest) {
      const bit = rest & -rest; rest ^= bit
      const cell = indexOf.get(bit)!
      if (game[cell] === 0) return hint(cell, 1, 'island-shape-sea',
        'No numbered island can include this cell in any layout, so it must be sea.', clues)
    }
    for (const { clue, group, feasible } of byClue) {
      if (!feasible.length) continue
      let sharedHalo = feasible[0]!.halo
      for (const { halo } of feasible) sharedHalo &= halo
      let halo = sharedHalo & ~clueMask
      while (halo) {
        const bit = halo & -halo; halo ^= bit
        const cell = indexOf.get(bit)!
        if (game[cell] === 0) return hint(cell, 1, 'island-halo',
          `The ${board.clues[clue]}-island touches this cell in every possible layout. Land here would merge two islands, so it must be sea.`,
          [clue, ...group])
      }
    }
  }
  return null
}

/**
 * Whether any valid completion of `game` exists, proven by a bounded search
 * over the islands' feasible layouts. Draws from the shared `budget` — every
 * visited node and every considered candidate (accepted or rejected) charges
 * it — and returns `null` when the budget runs out: that is "unknown", never
 * "no completion".
 */
function completionExists(board: NurikabeBoard, game: NurikabeGame, budget: NurikabeSearchBudget): boolean | null {
  const count = board.size ** 2
  const bits = Array.from({ length: count }, (_, i) => 1n << BigInt(i))
  const seaMask = game.reduce((mask, value, cell) => value === 1 ? mask | bits[cell]! : mask, 0n)
  const landMask = game.reduce((mask, value, cell) => value === 2 ? mask | bits[cell]! : mask, 0n)
  const groups: number[][] = [], seen = new Set<number>()
  for (let cell = 0; cell < count; cell++) if (game[cell] === 2 && !seen.has(cell)) {
    const group = [cell]; seen.add(cell)
    for (const current of group) for (const next of nurikabeNeighbours(board.size, current)) if (game[next] === 2 && !seen.has(next)) {
      seen.add(next); group.push(next)
    }
    groups.push(group)
  }
  const byClue = feasibleShapes(board, game, groups)
  if (clueShapes(board).some(entry => entry.shapes === null)) return null
  if (byClue.some(({ feasible }) => !feasible.length)) return false
  const ordered = [...byClue].sort((a, b) => a.feasible.length - b.feasible.length)
  const visit = (index: number, occupied: bigint, blocked: bigint): boolean => {
    charge(budget)
    if (index === ordered.length) {
      if ((landMask & ~occupied) !== 0n || (seaMask & occupied) !== 0n) return false
      const cells = bits.map(bit => occupied & bit ? 2 : 1) satisfies NurikabeGame
      return isNurikabeSolved(board, cells)
    }
    for (const { mask, halo } of ordered[index]!.feasible) {
      charge(budget)
      if (mask & blocked) continue
      if (visit(index + 1, occupied | mask, blocked | halo)) return true
    }
    return false
  }
  try {
    return visit(0, 0n, 0n)
  } catch (error) {
    if (error !== exhausted) throw error
    return null
  }
}

/**
 * Cumulative search budget for the trial fallback of one hint request. Every
 * trial assumption draws from the same budget, so a request whose early
 * assumptions are expensive cannot spend without bound across all cells.
 * Measured on the committed archive (78 boards, 2026-12): the most expensive
 * single request spent 24,548, so 240,000 keeps ~10x headroom while capping
 * the worst case far below the old per-cell 60,000 x ~40 cells.
 */
const TRIAL_BUDGET = 240_000

/**
 * Trial-and-contradiction fallback for positions the direct rules cannot
 * crack. Each undecided cell is tried with the value the verified solution
 * does NOT have (the solution only orders the attempts); when a bounded search
 * proves that assuming that value leaves no valid completion, the opposite
 * value is forced. All assumptions share one cumulative `budget`; an exhausted
 * budget only ever yields "unknown" (`null`), which is skipped — never read as
 * a contradiction. Classified `trial`, never `deduction`.
 */
function trialNurikabeHint(board: NurikabeBoard, game: NurikabeGame, budget: NurikabeSearchBudget = { limit: TRIAL_BUDGET, spent: 0 }): NurikabeHint | null {
  const answer = verified.get(board)
  if (!answer) return null
  const undecided = game.flatMap((value, cell) => value === 0 ? [cell] : [])
  // Cells the solution marks sea come first: assuming them land consumes
  // island room, which tends to refute sooner.
  const ordered = [...undecided].sort((a, b) => Number(answer[a] === 2) - Number(answer[b] === 2) || a - b)
  for (const cell of ordered) {
    if (budget.spent >= budget.limit) break
    const assumed: 1 | 2 = answer[cell] === 2 ? 1 : 2
    const forced: 1 | 2 = answer[cell] === 2 ? 2 : 1
    const trial = editNurikabeCell(board, game, cell, assumed)
    const possible = completionExists(board, trial, budget)
    if (possible !== false) continue
    const clues = board.clues.flatMap((value, c) => value ? [c] : [])
    return {
      kind: 'trial', source: game, cell, value: forced, rule: 'trial',
      reason: `Trying this cell as ${assumed === 1 ? 'sea' : 'land'} leads to a dead end: no arrangement of the remaining islands satisfies every rule. So it must be ${forced === 1 ? 'sea' : 'land'}.`,
      support: clues,
    }
  }
  return null
}

/** Check explicit sea and land marks only against a verified unique solution. */
export function checkNurikabeEntries(board: NurikabeBoard, game: NurikabeGame): NurikabeEntryCheck {
  let answer = verified.get(board)
  if (!answer) {
    const result = solveNurikabe(board)
    if (result.kind !== 'unique') return { kind: 'unverified' }
    answer = result.cells; verified.set(board, answer)
  }
  const wrong = game.findIndex((value, cell) => value !== 0 && value !== answer[cell])
  if (wrong >= 0) return { kind: 'mistake', cell: wrong, source: game }
  return { kind: 'correct' }
}

/**
 * Verify uniqueness, check explicit mistakes, then direct rules, then bounded
 * trial reasoning. `trialBudget` overrides the cumulative trial search budget
 * of this one request; tests use it to exercise budget exhaustion.
 */
export function findNurikabeHint(board: NurikabeBoard, game: NurikabeGame, trialBudget: NurikabeSearchBudget = { limit: TRIAL_BUDGET, spent: 0 }): NurikabeHintResult {
  const check = checkNurikabeEntries(board, game)
  if (check.kind !== 'correct') return check
  const hint = nextNurikabeDeduction(board, game)
  if (hint) return { kind: 'hint', hint }
  const trial = trialNurikabeHint(board, game, trialBudget)
  return trial ? { kind: 'hint', hint: trial } : { kind: 'none' }
}

export function revealNurikabeMistake(board: NurikabeBoard, game: NurikabeGame, mistake: NurikabeMistake): NurikabeHint | null {
  if (game !== mistake.source || board.clues[mistake.cell] !== 0 || game[mistake.cell] === 0) return null
  return { kind: 'correction', source: game, cell: mistake.cell, support: [],
    reason: `The mark at ${nurikabeCellName(board, mistake.cell).toLowerCase()} disagrees with the verified unique solution. Clear it before continuing.` }
}

export function applyNurikabeHint(board: NurikabeBoard, game: NurikabeGame, hint: NurikabeHint): NurikabeGame {
  if (game !== hint.source || board.clues[hint.cell] !== 0 || (hint.kind !== 'correction' && game[hint.cell] !== 0)) return game
  return editNurikabeCell(board, game, hint.cell, hint.kind === 'correction' ? 0 : hint.value)
}
