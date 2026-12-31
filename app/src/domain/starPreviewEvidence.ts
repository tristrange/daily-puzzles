import type { CheckedHint } from './checkedHints'
import type { GameState } from './game'
import { hintGroupCandidates } from './hints'

/**
 * Explain an already chosen local placement rule. Account for shared stars once
 * in each quota and show why the opposite leaves too little room. Only the
 * hint's one to three groups participate. This never selects a move.
 */
export function explainStarPlacement(game: GameState, hint: CheckedHint): string[] | undefined {
  if (hint.action === 'clear' || !['arrangement', 'joint-pair', 'triple-joint'].includes(hint.rule)) return
  const groups = hintGroupCandidates(game, hint.sources)
  if (groups.some(group => group.need < 1 || group.need > 2)) return
  const { board } = game
  const label = (cell: number) => {
    const { row, col } = board.coords(cell)
    return `R${row + 1}C${col + 1}`
  }
  const touches = (a: number, b: number) => {
    const u = board.coords(a), v = board.coords(b)
    return Math.abs(u.row - v.row) <= 1 && Math.abs(u.col - v.col) <= 1
  }
  const target = label(hint.cell)
  const steps = [hint.action === 'x'
    ? `A star at ${target} would use a space in each group it belongs to and block all neighbouring cells.`
    : `Without ${target}, the highlighted groups must fit their stars in the other available cells.`]

  function explain(chosen: number[], prefix: string): boolean {
    const remaining = groups.map(({ name, cells, need }) => ({
      name: name.startsWith('region') ? `the ${name}` : name,
      cells,
      need: need - chosen.filter(c => cells.includes(c)).length,
    }))
    if (steps.length >= 12) return false
    const over = remaining.find(group => group.need < 0)
    if (over) {
      steps.push(`${prefix}${over.name} would have too many stars.`)
      return true
    }
    const options = remaining.filter(group => group.need > 0).map(({ name, need, cells }) => {
      const free = cells.filter(c => c !== hint.cell && !chosen.some(s => touches(c, s))
        && !remaining.some(group => group.need === 0 && group.cells.includes(c)))
      const ways = need === 1 ? free.map(c => [c])
        : free.flatMap(a => free.filter(b => b > a && !touches(a, b)).map(b => [a, b]))
      return { name, need, free, ways }
    })
    const next = options.sort((a, b) => a.ways.length - b.ways.length)[0]
    if (!next) return false
    const { name, need, free, ways } = next
    const demand = `${prefix}${name} needs ${need} more ${need === 1 ? 'star' : 'stars'}`
    if (!ways.length) {
      const left = !free.length ? 'no cells remain' : free.length === 1
        ? `only ${label(free[0]!)} remains`
        : `${free.map(label).join(', ')} are all that remain and every pair touches`
      steps.push(`${demand}, but ${left}.`)
      return true
    }
    const names = ways.map(way => way.map(label).join(' and '))
    const choices = need === 1 ? 'available cells' : 'non-touching pairs'
    steps.push(ways.length === 1
      ? `${demand}. Only ${names[0]} can fit.`
      : `${demand}. The only ${choices} are ${names.join(' or ')}.`)
    return ways.every((way, i) => explain([...chosen, ...way], `With ${names[i]}, `))
  }
  // Withhold the entire supplement if even one case is missing or too long.
  if (!explain(hint.action === 'x' ? [hint.cell] : [], 'Then ')) return
  steps.push(hint.action === 'x' ? `So cross out ${target}.` : `So place a star at ${target}.`)
  return steps
}
