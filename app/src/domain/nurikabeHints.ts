import { editNurikabeCell, isNurikabeSolved, nurikabeNeighbours, type NurikabeBoard, type NurikabeGame } from './nurikabe'
import { solveNurikabe } from './nurikabeSolve'

type Rule = 'completed-island' | 'separate-islands' | 'sea-square' | 'island-expansion' | 'unreachable' | 'sea-connection'
  | 'island-shape-land' | 'island-shape-sea' | 'island-halo'
  | 'area-land' | 'island-reach-land' | 'island-reach-sea' | 'island-cross-land' | 'island-cross-sea'
  | 'sea-viability'
type Evidence = { source: NurikabeGame; cell: number; reason: string; support: readonly number[] }
export interface NurikabeProofStep { cell: number; value: 1 | 2; rule: string; reason: string }
export type NurikabeHint = Evidence & (
  | { kind: 'deduction'; value: 1 | 2; rule: Rule }
  | { kind: 'trial'; value: 1 | 2; rule: 'trial'; chain: readonly NurikabeProofStep[]; contradiction: string }
  | { kind: 'correction' })
export type NurikabeMistake = { kind: 'mistake'; cell: number; source: NurikabeGame }
export type NurikabeEntryCheck = NurikabeMistake | { kind: 'correct' } | { kind: 'unverified' }
/** A visible contradiction derivable from public clues and explicit marks alone. */
export type NurikabeConflict = { kind: 'conflict'; conflictKind: NurikabeConflictKind; reason: string; support: readonly number[]; source: NurikabeGame }
export type NurikabeHintResult = { kind: 'hint'; hint: NurikabeHint } | NurikabeConflict | { kind: 'none' | 'unverified' }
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

/**
 * Arc consistency across islands. Two island layouts are incompatible when
 * they overlap or share an edge — islands may not touch. A layout of one
 * island that conflicts with every layout of another island cannot appear in
 * any valid completion, so it is eliminated. Iterated to a fixpoint, this
 * tightens each island's domain using only pairwise visible evidence, which
 * keeps every subsequent deduction explainable as a local conflict.
 */
function crossFilteredShapes(byClue: { clue: number; group: number[]; feasible: IslandShape[] }[]): { clue: number; group: number[]; feasible: IslandShape[] }[] {
  const result = byClue.map(entry => ({ clue: entry.clue, group: entry.group, feasible: [...entry.feasible] }))
  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < result.length; i++) {
      const a = result[i]!
      if (!a.feasible.length) continue
      for (let j = 0; j < result.length; j++) {
        if (i === j) continue
        const b = result[j]!
        if (!b.feasible.length) continue
        const filtered = a.feasible.filter(shapeA =>
          b.feasible.some(shapeB =>
            (shapeA.mask & shapeB.mask) === 0n && (shapeA.halo & shapeB.mask) === 0n))
        if (filtered.length < a.feasible.length) {
          result[i] = { clue: a.clue, group: a.group, feasible: filtered }
          changed = true
        }
      }
    }
  }
  return result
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
  // Sea component viability. Build the potential-sea graph: confirmed sea
  // plus unmarked cells, with confirmed land as blocked. In the final solution
  // every sea cell must connect to the confirmed sea through sea cells, so an
  // unmarked cell in a component containing no confirmed sea can never be sea
  // — it would be an isolated sea pool. It must be land.
  if (sea.length > 0) {
    const potentialSeen = new Set<number>()
    for (let start = 0; start < game.length; start++) {
      if (game[start] === 2 || potentialSeen.has(start)) continue
      const component = [start]
      potentialSeen.add(start)
      let hasConfirmedSea = game[start] === 1
      for (const current of component) {
        for (const next of adjacent[current]!) {
          if (game[next] === 2 || potentialSeen.has(next)) continue
          potentialSeen.add(next)
          component.push(next)
          if (game[next] === 1) hasConfirmedSea = true
        }
      }
      if (!hasConfirmedSea) {
        const target = component.find(cell => game[cell] === 0)
        if (target !== undefined) return hint(target, 2, 'sea-viability',
          'This cell is cut off from every confirmed sea cell by land. Sea must all connect, so it can never be sea. It must be land.',
          [...component, ...sea])
      }
    }
  }
  // Area exhaustion: every valid completion has exactly sum(clues) land cells.
  // When confirmed land plus unmarked cells equals that total, no unmarked
  // cell can be sea — every one must be land.
  const clueSum = board.clues.reduce((sum, value) => sum + value, 0)
  const landCount = game.filter(value => value === 2).length
  const unmarkedCells = game.flatMap((value, cell) => value === 0 ? [cell] : [])
  if (unmarkedCells.length > 0 && landCount + unmarkedCells.length === clueSum) {
    return hint(unmarkedCells[0]!, 2, 'area-land',
      `The clues sum to ${clueSum} land cells and exactly ${landCount + unmarkedCells.length} cells are not yet sea. Every remaining unmarked cell must be land.`,
      [...clues, ...game.flatMap((value, cell) => value === 2 ? [cell] : [])])
  }
  // Island reachable-area exhaustion. For each growing numbered island,
  // flood-fill the cells it can still absorb (unmarked cells and orphan land,
  // avoiding sea, other clues and their neighbours, and other numbered
  // islands' land and its neighbours) within its remaining size budget. On any
  // non-contradictory position the reachable count is at least the remaining
  // need; when it equals the need, the island's cells in every valid
  // completion are exactly the reachable set, so every reachable unmarked
  // cell is forced land.
  const numberedLand = new Set(numbered.flat())
  for (const group of numbered) {
    const clue = group.find(c => board.clues[c]! > 0)!
    const target = board.clues[clue]!
    const remaining = target - group.length
    if (remaining <= 0) continue
    const blocked = new Set(clues.filter(c => c !== clue).flatMap(c => [c, ...adjacent[c]!]))
    for (const other of numbered) {
      if (other === group) continue
      for (const c of other) {
        blocked.add(c)
        for (const next of adjacent[c]!) blocked.add(next)
      }
    }
    const visited = new Set(group)
    const queue = group.map(c => ({ cell: c, distance: 0 }))
    const reachableUnmarked: number[] = []
    let totalReachable = 0
    for (const { cell: current, distance } of queue) {
      if (distance >= remaining) continue
      for (const next of adjacent[current]!) {
        if (visited.has(next) || game[next] === 1 || blocked.has(next)) continue
        visited.add(next)
        if (game[next] === 0) { reachableUnmarked.push(next); totalReachable++ }
        else if (!numberedLand.has(next)) totalReachable++
        queue.push({ cell: next, distance: distance + 1 })
      }
    }
    if (totalReachable === remaining && reachableUnmarked.length > 0) {
      return hint(reachableUnmarked[0]!, 2, 'island-reach-land',
        `The ${target}-island needs ${remaining} more cell${remaining === 1 ? '' : 's'} and exactly ${totalReachable} cell${totalReachable === 1 ? '' : 's'} remain reachable. Every reachable unmarked cell must be land.`,
        [clue, ...group])
    }
  }
  // Island starvation prevention. For each unmarked cell, tentatively mark it
  // as sea and flood-fill each growing island's reachable cells. The flood
  // fill is an upper bound on what the island can absorb: it counts unmarked
  // cells and orphan land (which might merge with this island), avoids sea,
  // other clues and their neighbours, and other NUMBERED islands' land and its
  // neighbours. If the upper bound drops below the island's remaining need
  // with the cell as sea, the cell cannot be sea — it must be land.
  for (const cell of unmarkedCells) {
    for (const group of numbered) {
      const clue = group.find(c => board.clues[c]! > 0)!
      const target = board.clues[clue]!
      const remaining = target - group.length
      if (remaining <= 0) continue
      const blocked = new Set(clues.filter(c => c !== clue).flatMap(c => [c, ...adjacent[c]!]))
      for (const other of numbered) {
        if (other === group) continue
        for (const c of other) {
          blocked.add(c)
          for (const next of adjacent[c]!) blocked.add(next)
        }
      }
      blocked.add(cell) // the tentatively-sea cell
      const visited = new Set(group)
      const queue = group.map(c => ({ cell: c, distance: 0 }))
      let reachableCount = 0
      for (const { cell: current, distance } of queue) {
        if (distance >= remaining) continue
        for (const next of adjacent[current]!) {
          if (visited.has(next) || game[next] === 1 || blocked.has(next)) continue
          visited.add(next)
          // Count unmarked cells and orphan land (land not in any numbered
          // group) — both can become part of this island.
          if (game[next] === 0 || !numberedLand.has(next)) reachableCount++
          queue.push({ cell: next, distance: distance + 1 })
        }
      }
      if (reachableCount < remaining) {
        return hint(cell, 2, 'island-reach-sea',
          `If this cell were sea, the ${target}-island could reach at most ${reachableCount} of the ${remaining} cells it still needs. It must be land.`,
          [clue, ...group])
      }
    }
  }
  // Island-shape rules. Enumerate each numbered island's possible full layouts
  // (feasible expansions) and read off what every layout agrees on: a cell
  // shared by all layouts of one island is forced land; a cell in no layout of
  // any island can never be land; a cell touching every layout of one island
  // would exceed that island’s size if it were land.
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
          `The ${board.clues[clue]}-island always borders this cell without including it. Adding it would exceed the numbered size, so this cell must be sea.`,
          [clue, ...group])
      }
    }
    // Cross-island arc consistency fallback. When the per-island domains above
    // yield nothing, tighten them pairwise: a layout of one island that
    // conflicts with every layout of another island cannot appear in any valid
    // completion. Reading forced cells off the tightened domains uses only
    // pairwise visible evidence, so the chain stays explainable without
    // whole-board search.
    const crossByClue = crossFilteredShapes(byClue)
    let crossPossibleLand = 0n
    for (const { clue, group, feasible } of crossByClue) {
      const groupMask = group.reduce((mask, cell) => mask | bits[cell]!, 0n)
      if (!feasible.length) continue
      let shared = feasible[0]!.mask
      for (const { mask } of feasible) { shared &= mask; crossPossibleLand |= mask }
      let crossShared = shared & ~groupMask
      while (crossShared) {
        const bit = crossShared & -crossShared; crossShared ^= bit
        const cell = indexOf.get(bit)!
        if (game[cell] === 0) return hint(cell, 2, 'island-cross-land',
          `Every layout of the ${board.clues[clue]}-island that avoids touching the other islands includes this cell, so it must be land.`,
          [clue, ...group])
      }
    }
    let crossRest = ~crossPossibleLand & all & ~clueMask
    while (crossRest) {
      const bit = crossRest & -crossRest; crossRest ^= bit
      const cell = indexOf.get(bit)!
      if (game[cell] === 0) return hint(cell, 1, 'island-cross-sea',
        'Every layout of every numbered island that avoids touching the other islands excludes this cell, so it must be sea.', clues)
    }
  }
  return null
}

/**
 * Cumulative search budget for the what-if fallback of one hint request.
 * Every assumption draws from the same budget, so a request whose early
 * assumptions are expensive cannot spend without bound across all cells.
 */
const TRIAL_BUDGET = 240_000

/**
 * The exact named type of a visible contradiction, used for precise
 * player-facing evidence and board highlighting.
 */
export type NurikabeConflictKind = 'sea-pool' | 'merged-clues' | 'island-too-large' | 'land-area-exceeded' | 'sea-area-exceeded' | 'island-sealed' | 'sea-disconnected' | 'clueless-land-sealed' | 'clueless-land-unreachable'

/**
 * Detect a contradiction in the current marks, returning a human-readable
 * explanation, the exact named kind, and the supporting cells. Returns null
 * when no contradiction is visible from the marks alone. This is
 * intentionally conservative: it only reports contradictions that are
 * provable from explicit marks and public clues, never guesses about
 * unmarked cells.
 */
function nurikabeContradiction(board: NurikabeBoard, game: NurikabeGame): { kind: NurikabeConflictKind; reason: string; support: number[] } | null {
  const adjacent = game.map((_, cell) => nurikabeNeighbours(board.size, cell))
  // Distinguish explicit rule violations by exact type so the player sees
  // precisely which rule is broken and which cells are involved.
  // 2×2 sea pools.
  for (let row = 0; row < board.size - 1; row++) for (let col = 0; col < board.size - 1; col++) {
    const first = row * board.size + col
    const square = [first, first + 1, first + board.size, first + board.size + 1]
    if (square.every(cell => game[cell] === 1)) {
      return { kind: 'sea-pool', reason: `these four cells form a solid 2×2 sea pool, which Nurikabe forbids`, support: square }
    }
  }
  // Merged clues or over-size islands.
  const landSeen = new Set<number>()
  let sealedCluelessLand: { kind: NurikabeConflictKind; reason: string; support: number[] } | null = null
  for (let cell = 0; cell < game.length; cell++) {
    if (game[cell] !== 2 || landSeen.has(cell)) continue
    const group = [cell]; landSeen.add(cell)
    for (const current of group) for (const next of adjacent[current]!) {
      if (game[next] === 2 && !landSeen.has(next)) { landSeen.add(next); group.push(next) }
    }
    const clues = group.filter(c => (board.clues[c] ?? 0) > 0)
    if (clues.length > 1) {
      return { kind: 'merged-clues', reason: `this land connects ${clues.length} numbered clues (${clues.map(c => board.clues[c]).join(' and ')}), but each island may contain only one number`, support: group }
    }
    if (clues.length === 1 && group.length > board.clues[clues[0]!]!) {
      return { kind: 'island-too-large', reason: `this island has ${group.length} land cells but its clue is ${board.clues[clues[0]!]!}`, support: group }
    }
    // A land component can be temporarily unnumbered, but if the entire
    // external boundary is confirmed sea there is no way to join a clue.
    if (clues.length === 0) {
      const members = new Set(group)
      const boundary = [...new Set(group.flatMap(c => adjacent[c]!.filter(next => !members.has(next))))]
      if (sealedCluelessLand === null && boundary.every(c => game[c] === 1)) {
        sealedCluelessLand = {
          kind: 'clueless-land-sealed',
          reason: 'this land has no numbered clue and is completely sealed by sea or the board edge — every island must contain exactly one clue',
          support: [...group, ...boundary],
        }
      }
    }
  }
  // Disconnected sea: confirmed sea cells must all be connectable through
  // blank cells (confirmed land blocks). If confirmed sea cells already sit
  // in separate potential-sea components, no completion can connect them —
  // the position is contradictory. This check must run before any deduction
  // (notably sea-connection) so a false bridge is never recommended.
  const confirmedSea = game.flatMap((v, c) => v === 1 ? [c] : [])
  if (confirmedSea.length > 1) {
    // Build potential-sea components: confirmed sea + blanks, land blocks.
    const compSeen = new Set<number>()
    const components: number[][] = []
    for (let start = 0; start < game.length; start++) {
      if (game[start] === 2 || compSeen.has(start)) continue
      const comp = [start]; compSeen.add(start)
      for (const current of comp) for (const next of adjacent[current]!) {
        if (game[next] === 2 || compSeen.has(next)) continue
        compSeen.add(next); comp.push(next)
      }
      components.push(comp)
    }
    // Find components containing confirmed sea cells.
    const seaComponents = components.filter(comp => comp.some(c => game[c] === 1))
    if (seaComponents.length > 1) {
      // Exhibit sea cells outside the largest component and their complete
      // land boundaries. A sea witness in the largest component proves the
      // separation even when the land barrier is more than one cell thick.
      const main = seaComponents.reduce((a, b) => a.length >= b.length ? a : b)
      const isolated = seaComponents.filter(comp => comp !== main).flat()
      const isolatedSet = new Set(isolated)
      const isolatedSea = isolated.filter(c => game[c] === 1)
      const otherSea = confirmedSea.find(c => !isolatedSet.has(c))!
      const blockingLand = isolated.flatMap(c => adjacent[c]!.filter(next => game[next] === 2))
      return {
        kind: 'sea-disconnected',
        reason: `confirmed sea cells are cut off from each other by land — no arrangement of the remaining blank cells can connect them`,
        support: [...new Set([...isolatedSea, otherSea, ...blockingLand])],
      }
    }
  }
  if (sealedCluelessLand !== null) return sealedCluelessLand
  // Area bounds: confirmed land cannot exceed the clue sum, confirmed sea
  // cannot exceed the complement.
  const clueSum = board.clues.reduce((sum, value) => sum + value, 0)
  const landCount = game.filter(value => value === 2).length
  const seaCount = game.filter(value => value === 1).length
  if (landCount > clueSum) {
    return { kind: 'land-area-exceeded', reason: `there are ${landCount} land cells but the clues only sum to ${clueSum}`, support: game.flatMap((v, c) => v === 2 ? [c] : []) }
  }
  if (seaCount > board.size ** 2 - clueSum) {
    return { kind: 'sea-area-exceeded', reason: `there are ${seaCount} sea cells but only ${board.size ** 2 - clueSum} can be sea`, support: game.flatMap((v, c) => v === 1 ? [c] : []) }
  }
  // Island sealed below target: flood-fill each numbered island's reachable
  // cells (unmarked + orphan land, avoiding sea, other clues and their
  // neighbours, and other numbered islands' land). If the upper bound is below
  // the remaining need, the island can never reach its clue.
  const groups: number[][] = [], seen = new Set<number>()
  for (let cell = 0; cell < game.length; cell++) if (game[cell] === 2 && !seen.has(cell)) {
    const group = [cell]; seen.add(cell)
    for (const current of group) for (const next of adjacent[current]!) if (game[next] === 2 && !seen.has(next)) {
      seen.add(next); group.push(next)
    }
    groups.push(group)
  }
  const numbered = groups.filter(group => group.some(cell => board.clues[cell]! > 0))
  const numberedLand = new Set(numbered.flat())
  const clues = board.clues.flatMap((value, cell) => value ? [cell] : [])
  // The whole unnumbered component must fit into a single numbered island.
  // Shortest possible connecting path + both complete components is a
  // conservative lower bound. A path that fits is not proof of feasibility.
  for (const orphan of groups.filter(group => !group.some(c => board.clues[c]! > 0))) {
    const orphanSet = new Set(orphan)
    const failures: string[] = []
    const evidence = new Set(orphan)
    let possible = false
    for (const group of numbered) {
      const clue = group.find(c => board.clues[c]! > 0)!
      const target = board.clues[clue]!
      const limit = target - group.length - orphan.length
      evidence.add(clue)
      if (limit < 0) {
        failures.push(`the ${target}-clue at ${nurikabeCellName(board, clue).toLowerCase()} has too little space`)
        continue
      }
      const blocked = new Set<number>()
      for (const other of numbered) {
        if (other === group) continue
        for (const c of other) for (const next of [c, ...adjacent[c]!]) blocked.add(next)
      }
      const visited = new Set(group)
      const queue = group.map(cell => ({ cell, distance: 0 }))
      let connection: number | undefined
      for (const { cell, distance } of queue) {
        if (orphanSet.has(cell)) { connection = distance; break }
        if (distance > limit) continue
        for (const next of adjacent[cell]!) {
          if (visited.has(next)) continue
          if (game[next] === 1 || blocked.has(next)) { evidence.add(next); continue }
          visited.add(next)
          queue.push({ cell: next, distance: distance + 1 })
        }
      }
      if (connection !== undefined && connection - 1 <= limit) { possible = true; break }
      failures.push(`the ${target}-clue at ${nurikabeCellName(board, clue).toLowerCase()} cannot reach this land within its remaining area`)
    }
    if (!possible) return {
      kind: 'clueless-land-unreachable',
      reason: `this land has no numbered clue and no island can reach it without exceeding its clue or crossing sea or another island: ${failures.join('; ')}`,
      support: [...evidence],
    }
  }
  for (const group of numbered) {
    const clue = group.find(c => board.clues[c]! > 0)!
    const target = board.clues[clue]!
    const remaining = target - group.length
    if (remaining <= 0) continue
    const blocked = new Set(clues.filter(c => c !== clue).flatMap(c => [c, ...adjacent[c]!]))
    for (const other of numbered) {
      if (other === group) continue
      for (const c of other) {
        blocked.add(c)
        for (const next of adjacent[c]!) blocked.add(next)
      }
    }
    const visited = new Set(group)
    const queue = group.map(c => ({ cell: c, distance: 0 }))
    let reachableCount = 0
    for (const { cell: current, distance } of queue) {
      if (distance >= remaining) continue
      for (const next of adjacent[current]!) {
        if (visited.has(next) || game[next] === 1 || blocked.has(next)) continue
        visited.add(next)
        if (game[next] === 0 || !numberedLand.has(next)) reachableCount++
        queue.push({ cell: next, distance: distance + 1 })
      }
    }
    if (reachableCount < remaining) {
      return {
        kind: 'island-sealed',
        reason: `the ${target}-island at ${nurikabeCellName(board, clue).toLowerCase()} can reach at most ${reachableCount} of the ${remaining} cells it still needs`,
        support: [clue, ...group],
      }
    }
  }
  return null
}

/**
 * Bounded what-if proof. For one undecided cell and one assumed value, apply
 * the direct deduction rules iteratively to the hypothetical board. If a
 * contradiction becomes visible, return the chain of named deductions that
 * led to it. If the direct rules stall without contradiction or the step cap
 * is reached, return null — unknown, never a guessed contradiction.
 *
 * This is deliberately not solution-directed: both values are tried for every
 * cell in board order, and the proof uses only the same direct rules available
 * to the player, so every step in the chain is a named, explainable deduction.
 */
interface WhatIfResult { contradiction: { reason: string; support: number[] }; chain: NurikabeProofStep[] }
function whatIfProof(board: NurikabeBoard, game: NurikabeGame, cell: number, assumed: 1 | 2, budget: NurikabeSearchBudget, maxSteps = 40): WhatIfResult | null {
  let current = editNurikabeCell(board, game, cell, assumed)
  const chain: NurikabeProofStep[] = []
  for (let step = 0; step < maxSteps; step++) {
    charge(budget)
    const contradiction = nurikabeContradiction(board, current)
    if (contradiction) return { contradiction, chain }
    if (isNurikabeSolved(board, current)) return null
    const hint = nextNurikabeDeduction(board, current)
    if (!hint || hint.kind !== 'deduction') return null
    chain.push({ cell: hint.cell, value: hint.value, rule: hint.rule, reason: hint.reason })
    current = editNurikabeCell(board, current, hint.cell, hint.value)
  }
  return null
}

/**
 * What-if fallback for positions the direct rules cannot crack. Each
 * undecided cell is tried with both values — never ordered by the verified
 * solution. The direct deduction rules run on the hypothetical board; when a
 * visible contradiction emerges through named deductions, the opposite value
 * is forced and the reason names the contradiction and the chain of named
 * deductions that led to it.
 *
 * When no cell yields a named contradiction chain, this returns null and the
 * caller reports an honest stall. Depth-first or exact-completion search is
 * deliberately not used as a hint source: it cannot be presented as an
 * explained deduction.
 *
 * Classified `trial`, never `deduction`.
 */
function trialNurikabeHint(board: NurikabeBoard, game: NurikabeGame, budget: NurikabeSearchBudget = { limit: TRIAL_BUDGET, spent: 0 }): NurikabeHint | null {
  const adjacent = game.map((_, cell) => nurikabeNeighbours(board.size, cell))
  const undecided = game.flatMap((value, cell) => value === 0 ? [cell] : [])
  // Order cells by constraint level: cells with more determined neighbours
  // are more tightly constrained and tend to refute faster. This uses only
  // visible marks, never the verified solution.
  const constraintScore = (cell: number) => adjacent[cell]!.filter(n => game[n] !== 0).length
  const ordered = [...undecided].sort((a, b) => constraintScore(b) - constraintScore(a) || a - b)
  // Land is tried first: across the archive roughly two thirds of undecided
  // cells are sea in the solution, so assuming land refutes sooner on
  // average. Both values are still tried for every cell.
  for (const cell of ordered) {
    for (const assumed of [2, 1] as const) {
      if (budget.spent >= budget.limit) return null
      let proof: WhatIfResult | null = null
      try {
        proof = whatIfProof(board, game, cell, assumed, budget)
      } catch (error) {
        if (error !== exhausted) throw error
        return null // budget exhausted: unknown, never a contradiction
      }
      if (!proof) continue
      const forced: 1 | 2 = assumed === 1 ? 2 : 1
      return {
        kind: 'trial', source: game, cell, value: forced, rule: 'trial',
        reason: `Assume this cell is ${assumed === 1 ? 'sea' : 'land'}; the forced moves lead to a contradiction, so it must be ${forced === 1 ? 'sea' : 'land'}.`,
        chain: proof.chain,
        contradiction: proof.contradiction.reason,
        support: [...new Set([cell, ...proof.contradiction.support, ...proof.chain.flatMap(s => [s.cell])])].filter(c => c !== cell).sort((a, b) => a - b),
      }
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
 * Runtime Hint entry point — public-only, never consults the exact solver.
 *
 * Order of checks:
 * 1. Visible contradictions from explicit marks and public clues alone
 *    (2×2 sea pools, merged/over-size islands, area bounds, sealed islands).
 *    Returns a `conflict` with specific visible evidence — not an
 *    answer-directed mistake.
 * 2. Direct deduction rules over the player's marks.
 * 3. Bounded what-if proofs through named direct deductions.
 * 4. Honest `none` stall when none of the above yields a proven move.
 *
 * The exact solver (`solveNurikabe`) is only reachable through
 * `checkNurikabeEntries`, which backs the separate Check button.
 * `trialBudget` overrides the cumulative what-if budget of this one request.
 */
export function findNurikabeHint(board: NurikabeBoard, game: NurikabeGame, trialBudget: NurikabeSearchBudget = { limit: TRIAL_BUDGET, spent: 0 }): NurikabeHintResult {
  // Public contradiction checks — no exact solver, no stored solution.
  const contradiction = nurikabeContradiction(board, game)
  if (contradiction) {
    return { kind: 'conflict', conflictKind: contradiction.kind, reason: contradiction.reason, support: contradiction.support, source: game }
  }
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
