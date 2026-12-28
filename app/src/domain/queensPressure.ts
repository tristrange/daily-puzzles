import type { GameState } from './game'
import { checkedHint, publicHint } from './checkedHints'
import type { Hint } from './hints'

export function marksHintFor(puzzle: { puzzleType: string, generatorVersion: number }) {
  return puzzle.puzzleType === 'queens' && puzzle.generatorVersion === 4 ? checkedQueensHint : checkedHint
}

/**
 * Solution-free hint selection for the Hint action. Mirrors `marksHintFor` but
 * uses `publicHint` (no solution data) instead of `checkedHint`. The Queens v4
 * pressure rule is preserved — it is a named deduction that uses only public
 * constraints, not the solution.
 */
export function publicMarksHintFor(puzzle: { puzzleType: string, generatorVersion: number }) {
  return puzzle.puzzleType === 'queens' && puzzle.generatorVersion === 4 ? publicQueensHint : publicHint
}

// Only reached after the normal unique-solution and mistake checks and all
// existing rules. These deductions depend on exactly one queen per group.
export function checkedQueensHint(game: GameState): ReturnType<typeof checkedHint> {
  const result = checkedHint(game)
  if (result.kind !== 'none' || game.board.puzzleType !== 'queens') return result
  const hint = pressure(game)
  return hint ? { kind: 'hint', hint } : result
}

/** Solution-free Queens v4 hint: public rules, then the pressure deduction. */
export function publicQueensHint(game: GameState): ReturnType<typeof publicHint> {
  const result = publicHint(game)
  if (result.kind !== 'none' || game.board.puzzleType !== 'queens') return result
  const hint = pressure(game)
  return hint ? { kind: 'hint', hint } : result
}

function pressure({ board, queens, marks }: GameState): Hint | null {
  const n = board.size
  const row = (i: number) => Math.floor(i / n)
  const col = (i: number) => i % n
  const region = (i: number) => board.regionAt(i)
  const clash = (i: number, j: number) => row(i) === row(j) || col(i) === col(j)
    || region(i) === region(j) || (Math.abs(row(i) - row(j)) === 1 && Math.abs(col(i) - col(j)) === 1)
  const placed = [...queens]
  const live = board.regions.map((_, i) => i).filter(i => !marks.has(i) && !placed.some(j => clash(i, j)))
  const name = (i: number) => `R${row(i) + 1}C${col(i) + 1}`
  const families = (['region', 'row', 'column'] as const).map(kind => {
    const index = kind === 'row' ? row : kind === 'column' ? col : region
    return Array.from({ length: n }, (_, k) => ({
      group: [kind, k] as const,
      label: kind === 'region' ? `region at ${name(board.cellsOfRegion(k)[0]!)}` : `${kind} ${k + 1}`,
      cells: live.filter(i => index(i) === k),
    })).filter(g => g.cells.length)
  })
  for (const g of families.flat()) {
    const cell = live.find(i => !g.cells.includes(i) && g.cells.every(j => clash(i, j)))
    if (cell !== undefined) return {
      cell, action: 'x', rule: 'cover', sources: [g.group], homes: [], support: g.cells,
      reason: `Every option in the ${g.label} conflicts with ${name(cell)}. That group needs a queen, so cross out ${name(cell)}.`,
    }
  }
  for (const cell of live) {
    for (const family of families) {
      // Only disjoint groups can be required to hold two different queens.
      const options = family.filter(g => !g.cells.includes(cell))
        .map(g => ({ ...g, left: g.cells.filter(j => !clash(cell, j)) }))
      for (const [index, a] of options.entries()) {
        for (const b of options.slice(index + 1)) {
          if (a.left.some(j => b.left.some(k => !clash(j, k)))) continue
          const left = [...a.left, ...b.left]
          const conflict = [row, col, region].findIndex(key => left.every(i => key(i) === key(left[0]!)))
          const why = ['share a row', 'share a column', 'share a region'][conflict] ?? 'conflict in every pairing'
          return {
            cell, action: 'x', rule: 'pair', sources: [a.group, b.group], homes: [],
            support: left,
            reason: `At ${name(cell)}, a queen leaves the ${a.label} only ${a.left.map(name).join(' or ')} and the ${b.label} only ${b.left.map(name).join(' or ')}. These options ${why}, so both queens cannot fit.`,
          }
        }
      }
    }
  }
  return null
}
