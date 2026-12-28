import { hasTentsMatching, isTentsSolved, tentTreeComponents, tentsLines, tentsNeighbours, type TentsBoard, type TentsGame } from './tents'

export interface TentsHint { readonly cell: number; readonly value: 1 | 2; readonly reason: string; readonly support: readonly number[]; readonly rule?: 'line-arrangements' }

/** A visible rule violation with the cells that evidence it, named for the player. */
export interface TentsConflictEvidence {
  rule: 'touching' | 'tree-cell' | 'line-count' | 'tree-unmatched' | 'line-shortfall' | 'tree-no-cell' | 'no-arrangement'
  cells: readonly number[]
  reason: string
}
export type TentsHintResult = { kind: 'hint'; hint: TentsHint } | { kind: 'contradiction'; evidence: TentsConflictEvidence } | { kind: 'none' }
export const tentsCellName = (board: TentsBoard, cell: number) => `Row ${Math.floor(cell / board.size) + 1}, column ${cell % board.size + 1}`

/**
 * Names the visible rule violation behind a contradiction, with the cells that
 * evidence it. Checks the same rules as tentsConflicts but reports the specific
 * violation — touching tents, a tent on a tree, a line over its count, or a
 * tent group that cannot each pair with a distinct tree. No solution lookup.
 */
export function tentsConflictEvidence(board: TentsBoard, game: TentsGame): TentsConflictEvidence | null {
  const tents = game.flatMap((mark, cell) => mark === 1 ? [cell] : [])
  for (const cell of tents) {
    if (board.trees.includes(cell)) return {
      rule: 'tree-cell', cells: [cell],
      reason: `There is a tent on the tree at ${tentsCellName(board, cell)}. Trees cannot hold tents.`,
    }
    const touching = tentsNeighbours(board, cell, true).filter(other => game[other] === 1)
    if (touching.length) return {
      rule: 'touching', cells: [cell, ...touching],
      reason: `The tent at ${tentsCellName(board, cell)} touches the tent at ${tentsCellName(board, touching[0]!)}. Tents cannot touch, even diagonally.`,
    }
  }
  for (const line of tentsLines(board)) {
    const occupied = line.cells.filter(cell => game[cell] === 1)
    if (occupied.length > line.count) return {
      rule: 'line-count', cells: occupied,
      reason: `${line.name} holds ${occupied.length} tents but its clue is ${line.count}. Too many tents in this line.`,
    }
  }
  for (const component of tentTreeComponents(board, tents)) {
    if (hasTentsMatching(board, component)) continue
    const trees = new Set(component.flatMap(cell => tentsNeighbours(board, cell).filter(other => board.trees.includes(other))))
    return {
      rule: 'tree-unmatched', cells: [...component, ...trees].sort((a, b) => a - b),
      reason: `These ${component.length} tent${component.length === 1 ? '' : 's'} can reach only ${trees.size} tree${trees.size === 1 ? '' : 's'}. Each tent needs its own tree.`,
    }
  }
  return null
}

/** Explained deductions only. Player tents and grass are starting assumptions. */
export function findTentsHint(board: TentsBoard, game: TentsGame): TentsHintResult {
  const direct = tentsConflictEvidence(board, game)
  if (direct) return { kind: 'contradiction', evidence: direct }
  if (isTentsSolved(board, game)) return { kind: 'none' }
  const open = game.flatMap((mark, cell) => mark === 0 && !board.trees.includes(cell) ? [cell] : [])
  const candidates = open.filter(cell => tentsNeighbours(board, cell).some(other => board.trees.includes(other))
    && !tentsNeighbours(board, cell, true).some(other => game[other] === 1))
  const lines = tentsLines(board)
  for (const line of lines) {
    const placed = line.cells.filter(cell => game[cell] === 1).length
    const possible = line.cells.filter(cell => candidates.includes(cell))
    if (placed + possible.length < line.count) {
      // Categorize why each non-candidate cell in the line is blocked, so the
      // reason names the real cause and the evidence includes blockers outside
      // the line (a touching tent in a neighbouring column or row).
      const grassCells: number[] = [], tentBlockedCells: number[] = [], staticCells: number[] = []
      const blockingTents = new Set<number>()
      for (const cell of line.cells) {
        if (board.trees.includes(cell) || game[cell] === 1 || candidates.includes(cell)) continue
        if (game[cell] === 2) { grassCells.push(cell); continue }
        // Open cell that is not a candidate: either no adjacent tree (static)
        // or touching a placed tent.
        if (!tentsNeighbours(board, cell).some(other => board.trees.includes(other))) { staticCells.push(cell); continue }
        tentBlockedCells.push(cell)
        for (const t of tentsNeighbours(board, cell, true)) if (game[t] === 1) blockingTents.add(t)
      }
      const causes: string[] = []
      if (grassCells.length) causes.push(`${grassCells.length} grass-marked cell${grassCells.length === 1 ? '' : 's'}`)
      if (tentBlockedCells.length) causes.push(`${tentBlockedCells.length} cell${tentBlockedCells.length === 1 ? '' : 's'} blocked by ${blockingTents.size === 1 ? 'the highlighted touching tent' : 'highlighted touching tents'}`)
      if (staticCells.length) causes.push(`${staticCells.length} cell${staticCells.length === 1 ? '' : 's'} with no adjacent tree`)
      const evidenceCells = [...new Set([...grassCells, ...tentBlockedCells, ...blockingTents])].sort((a, b) => a - b)
      return { kind: 'contradiction', evidence: {
        rule: 'line-shortfall', cells: evidenceCells,
        reason: `${line.name} needs ${line.count} tent${line.count === 1 ? '' : 's'} but only ${placed + possible.length} cell${placed + possible.length === 1 ? '' : 's'} can still hold ${placed + possible.length === 1 ? 'one' : 'them'} (${placed} placed, ${possible.length} open). ${causes.join('; ')}.`,
      } }
    }
  }
  const options = board.trees.map(tree => ({ tree, cells: tentsNeighbours(board, tree).filter(cell => game[cell] === 1 || candidates.includes(cell)) }))
  for (const option of options) {
    if (option.cells.length) continue
    const neighbours = tentsNeighbours(board, option.tree)
    const blockingTents = neighbours.filter(cell => game[cell] === 0 && !board.trees.includes(cell))
      .flatMap(cell => tentsNeighbours(board, cell, true).filter(other => game[other] === 1))
    return { kind: 'contradiction', evidence: {
      rule: 'tree-no-cell', cells: [...new Set([option.tree, ...neighbours, ...blockingTents])],
      reason: `The tree at ${tentsCellName(board, option.tree)} has no cell where its tent can go. Every neighbouring cell is grass, occupied, or blocked by a touching tent.`,
    } }
  }
  const arrangements = lineArrangementHint(board, game, candidates)
  if (arrangements.kind === 'contradiction') return arrangements
  for (const cell of open) {
    const neighbours = tentsNeighbours(board, cell)
    if (!neighbours.some(other => board.trees.includes(other))) return { kind: 'hint', hint: {
      cell, value: 2, reason: 'A tent must be directly above, below, left or right of a tree. This cell has no adjacent tree, so mark grass.', support: neighbours,
    } }
    const touching = tentsNeighbours(board, cell, true).filter(other => game[other] === 1)
    if (touching.length) return { kind: 'hint', hint: {
      cell, value: 2, reason: 'Tents cannot touch, even diagonally. The highlighted tent rules out this cell.', support: touching,
    } }
  }
  for (const line of lines) {
    const placed = line.cells.filter(cell => game[cell] === 1).length
    const empty = line.cells.filter(cell => candidates.includes(cell))
    if (empty.length && placed === line.count) return { kind: 'hint', hint: {
      cell: empty[0]!, value: 2, reason: `${line.name} already has its ${line.count} tent${line.count === 1 ? '' : 's'}. Every remaining cell in this line must be grass.`, support: line.cells,
    } }
    if (empty.length && placed + empty.length === line.count) return { kind: 'hint', hint: {
      cell: empty[0]!, value: 1, reason: `${line.name} needs ${line.count - placed} more tent${line.count - placed === 1 ? '' : 's'}, and has exactly that many possible cells left. Each must hold a tent.`, support: line.cells,
    } }
  }
  for (const option of options) {
    if (option.cells.length === 1 && game[option.cells[0]!] === 0) return { kind: 'hint', hint: {
      cell: option.cells[0]!, value: 1, reason: `The tree at ${tentsCellName(board, option.tree).toLowerCase()} has only one possible neighbouring tent cell. Place its tent here.`, support: [option.tree, ...tentsNeighbours(board, option.tree)],
    } }
  }
  return arrangements
}

/** Compare one line's possibilities, never branch through complete board solutions. */
function lineArrangementHint(board: TentsBoard, game: TentsGame, candidates: readonly number[]): TentsHintResult {
  const trees = new Set(board.trees), tents = game.flatMap((value, cell) => value === 1 ? [cell] : [])
  const adjacent = game.map((_, cell) => tentsNeighbours(board, cell))
  const touching = game.map((_, cell) => tentsNeighbours(board, cell, true))
  const blocked = new Set([...board.trees, ...game.flatMap((value, cell) => value === 2 ? [cell] : []),
    ...tents.flatMap(cell => touching[cell]!)])
  let hint: TentsHint | null = null
  for (const line of tentsLines(board)) {
    const fixed = line.cells.filter(cell => game[cell] === 1)
    const possible = line.cells.filter(cell => candidates.includes(cell))
    const needed = line.count - fixed.length, patterns: number[][] = [], support = new Set(line.cells)
    // Candidate filtering happens before enumeration. Keep its actual blockers
    // in the proof even if they are outside the line being examined.
    for (const cell of line.cells) {
      if (game[cell] !== 0 || trees.has(cell) || !adjacent[cell]!.some(other => trees.has(other))) continue
      for (const blocker of touching[cell]!) if (game[blocker] === 1) support.add(blocker)
    }
    // Parsed boards have at most ten cells per line: at most 2^10 subsets, with no recursive board search.
    const choose = (start: number, extra: number[]): void => {
      if (extra.length !== needed) {
        for (let i = start; i <= possible.length - (needed - extra.length); i++) choose(i + 1, [...extra, possible[i]!])
        return
      }
      const together = [...tents, ...extra], occupied = new Set(together)
      for (const cell of extra) {
        const neighbour = touching[cell]!.find(other => occupied.has(other))
        if (neighbour !== undefined) { support.add(neighbour); return }
      }
      if (!hasTentsMatching(board, together)) {
        for (const cell of together) {
          support.add(cell)
          adjacent[cell]!.filter(other => trees.has(other)).forEach(other => support.add(other))
        }
        return
      }
      const unavailable = new Set([...blocked, ...line.cells.filter(cell => !occupied.has(cell)),
        ...extra.flatMap(cell => touching[cell]!)])
      const stranded = board.trees.find(tree => adjacent[tree]!.every(cell => unavailable.has(cell)))
      if (stranded !== undefined) {
        support.add(stranded)
        for (const cell of adjacent[stranded]!) {
          support.add(cell)
          if (game[cell] !== 0 || trees.has(cell)) continue
          for (const blocker of touching[cell]!) if (occupied.has(blocker)) support.add(blocker)
        }
        return
      }
      patterns.push(line.cells.filter(cell => occupied.has(cell)))
    }
    choose(0, [])
    if (!patterns.length) return { kind: 'contradiction', evidence: {
      rule: 'no-arrangement', cells: [...support].sort((a, b) => a - b),
      reason: `${line.name} needs ${line.count} tent${line.count === 1 ? '' : 's'}, but no arrangement of its open cells keeps tents apart, pairs each tent with its own tree, and leaves every tree a possible tent. The highlighted cells show what blocks every arrangement.`,
    } }
    if (hint) continue
    const target = possible.find(cell => patterns.every(pattern => pattern.includes(cell)) || patterns.every(pattern => !pattern.includes(cell)))
    if (target === undefined) continue
    const value = patterns[0]!.includes(target) ? 1 : 2
    const axis = line.name.startsWith('Row') ? 'column' : 'row'
    const positions = patterns.length <= 4
      ? `Possible tent ${axis}s: ${patterns.map(pattern => pattern.map(cell => line.cells.indexOf(cell) + 1).join(', ')).join('; ')}.`
      : ''
    hint = { cell: target, value, rule: 'line-arrangements', support: [...support].sort((a, b) => a - b),
      reason: `${line.name} needs ${line.count} tent${line.count === 1 ? '' : 's'}. Keep tents apart, allow each placed tent its own tree and leave every tree a possible tent.\n${patterns.length} possible arrangement${patterns.length === 1 ? ' remains' : 's remain'}.${positions ? ` ${positions}` : ''}\n${axis === 'column' ? 'Column' : 'Row'} ${line.cells.indexOf(target) + 1} is used in ${value === 1 ? 'every' : 'no'} arrangement, so ${value === 1 ? 'place a tent' : 'mark grass'}.`,
    }
  }
  return hint ? { kind: 'hint', hint } : { kind: 'none' }
}
