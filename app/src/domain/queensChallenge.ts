import type { Board } from './board'
import type { CheckedHint } from './checkedHints'
import type { GameState } from './game'
import { hintGroupCandidates } from './hints'
import { publicQueensHint } from './queensPressure'

function conflict(board: Board, a: number, b: number) {
  const x = board.coords(a), y = board.coords(b)
  if (x.row === y.row) return 'same row'
  if (x.col === y.col) return 'same column'
  if (board.regionAt(a) === board.regionAt(b)) return 'same region'
  if (Math.abs(x.row - y.row) === 1 && Math.abs(x.col - y.col) === 1) return 'touching diagonally'
  return null
}

function coordinate(board: Board, i: number) {
  const { row, col } = board.coords(i)
  return `R${row + 1}C${col + 1}`
}

// Challenge only. V4 has already found no single or pair exclusion, so
// every pair below fits. Any completion using the target must also contain
// three mutually compatible queens, one from each disjoint group.
export function challengeHint(game: GameState): ReturnType<typeof publicQueensHint> {
  const result = publicQueensHint(game)
  const { board } = game
  if (result.kind !== 'none' || board.puzzleType !== 'queens' || board.size > 11) return result

  const families = (['row', 'column', 'region'] as const).map(kind => {
    const groups = Array.from({ length: board.size }, (_, i) => [kind, i] as const)
    return hintGroupCandidates(game, groups).map((group, i) => ({ ...group, source: groups[i]! }))
  })
  const fits = (a: number, b: number) => !conflict(board, a, b)
  for (const cell of families[0]!.flatMap(row => row.cells)) {
    for (const family of families) {
      const options = family.filter(group => group.need === 1 && !group.cells.includes(cell))
        .map(group => ({ ...group, left: group.cells.filter(i => fits(cell, i)) }))
        .filter(group => group.left.length > 0 && group.left.length <= 4)
      for (const [i, a] of options.entries()) {
        for (let j = i + 1; j < options.length; j++) {
          const b = options[j]!
          for (let k = j + 1; k < options.length; k++) {
            const c = options[k]!
            if (a.left.some(x => b.left.some(y => fits(x, y) && c.left.some(z => fits(x, z) && fits(y, z))))) continue
            const groups = [a, b, c]
            const name = coordinate(board, cell)
            const labels = groups.map(g => g.name)
            const list = `${labels[0]}, ${labels[1]} and ${labels[2]}`
            return { kind: 'hint', hint: {
              rule: 'triple', action: 'x', cell, sources: groups.map(g => g.source), homes: [],
              support: groups.flatMap(g => g.left),
              reason: `A queen at ${name} leaves only the dashed options for ${list}. Any two groups can fit their queens, but no choice fits all three. Cross out ${name}.`,
            } }
          }
        }
      }
    }
  }
  return result
}

export function explainTriple(game: GameState, hint: CheckedHint): string[] | undefined {
  if (hint.rule !== 'triple') return
  const { board } = game
  const label = (i: number) => coordinate(board, i)
  const groups = hintGroupCandidates(game, hint.sources)
    .map(g => ({ ...g, left: g.cells.filter(i => hint.support.includes(i)) }))
    .sort((a, b) => a.left.length - b.left.length)
  const [a, b, c] = groups
  if (!a || !b || !c) return
  const steps = groups.map(g => `With ${label(hint.cell)}, ${g.name} needs a queen at ${g.left.map(label).join(' or ')}.`)
  for (const x of a.left) {
    for (const y of b.left) {
      if (conflict(board, x, y)) continue
      const blocked = c.left.map(z => {
        const blocker = conflict(board, x, z) ? x : y
        return `${label(z)} conflicts with ${label(blocker)} (${conflict(board, blocker, z)})`
      })
      steps.push(`With ${label(x)} and ${label(y)}, ${blocked.join(' and ')}.`)
    }
  }
  return steps
}
