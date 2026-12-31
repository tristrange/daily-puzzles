import { expect, it, vi } from 'vitest'
import challenges from '../data/trio-challenges.json'
import { createTrioGame, isTrioSolved, parseTrioBoard, TRIO_LINES, type TrioBoard, type TrioValue } from './trio'
import { applyTrioHint, deduceTrio, findTrioHint, trioCellName, type TrioHintStep } from './trioHints'

vi.mock('./trioCheck', () => { throw Error('A hint must not consult Check') })

// Independent local proof checker. Enumerate just the assignments allowed by
// the displayed rule and the preceding *displayed* reasons, never player notes.
const bits = [1, 2, 4]
const tuples = (length: number): number[][] => length === 0 ? [[]]
  : tuples(length - 1).flatMap(prefix => bits.map(bit => [...prefix, bit]))
const quotas = tuples(9).filter(row => bits.every(bit => row.filter(value => value === bit).length === 3))

function verify(board: TrioBoard, cells: readonly TrioValue[], steps: readonly TrioHintStep[]) {
  const masks = cells.map(value => value ? 1 << (value - 1) : 7)
  for (const { cell, before, after, rule, group, reason } of steps) {
    expect(before).toBe(masks[cell])
    expect(group).toContain(cell)
    expect(after).not.toBe(before)
    expect(after & before).toBe(after)
    expect(reason.toLowerCase()).toContain(trioCellName(cell))
    let scope = group, patterns = quotas
    if (rule === 'same' || rule === 'different') {
      expect(board.relations).toContainEqual({ first: group[0], second: group[1], kind: rule })
      patterns = tuples(2).filter(([a, b]) => (a === b) === (rule === 'same'))
    } else if (rule === 'no-three') {
      expect(TRIO_LINES.some(line => line.some((_, i) => group.length === 3 && group.every((c, j) => line[i + j] === c)))).toBe(true)
      patterns = tuples(3).filter(row => new Set(row).size > 1)
    } else if (rule === 'pair-quota') {
      const line = TRIO_LINES.find(l => group.every(c => l.includes(c)))!
      const edge = board.relations.find(e => e.kind === 'same' && e.first === cell && line.includes(e.second))!
      expect(group).toContain(edge.second)
      expect(reason).toContain(`The = pair at ${trioCellName(cell)} and ${trioCellName(edge.second)}`)
      scope = line
      patterns = quotas.filter(row => row[line.indexOf(cell)] === row[line.indexOf(edge.second)])
    } else {
      expect(group).toEqual(TRIO_LINES[rule === 'row-count' ? Math.floor(cell / 9) : 9 + cell % 9])
    }
    const supported = patterns.filter(row => scope.every((c, i) => !group.includes(c) || masks[c]! & row[i]!))
      .reduce((mask, row) => mask | row[scope.indexOf(cell)]!, 0)
    expect(supported).not.toBe(0)
    expect(supported & after).toBe(supported)
    masks[cell] = after
  }
}

it.each(challenges)('replays every explained Hint and Apply on $id from public clues', raw => {
  const board = parseTrioBoard(raw)
  const direct = deduceTrio({ ...board, id: 'trio-preview-1' }, board.givens)!
  expect(direct.candidates.filter(mask => mask & (mask - 1)).length).toBeGreaterThanOrEqual(40)
  let game = createTrioGame(board)
  const pairs = new Set<number>()
  for (let moves = 0; moves < 162 && !isTrioSolved(board, game.cells); moves++) {
    const result = findTrioHint(board, game)
    if (result.kind !== 'hint') throw Error(result.kind)
    const { hint } = result
    verify(board, game.cells, hint.steps)
    const last = hint.steps.at(-1)!
    expect(last.cell).toBe(hint.cell)
    expect(last.after).toBe(hint.candidates)
    if (last.rule === 'pair-quota') pairs.add(last.cell)
    const next = applyTrioHint(board, game, hint)
    expect(next).not.toEqual(game)
    game = next
  }
  expect(pairs.size).toBeGreaterThanOrEqual(4)
  expect(isTrioSolved(board, game.cells)).toBe(true)
  expect(findTrioHint(board, game).kind).toBe('none')
})

it('requires a real = clue and two outside placements or five exclusions, never pencil marks', () => {
  const givens = Array<TrioValue>(81).fill(0)
  givens[3] = 1
  const pair = { first: 0, second: 1, kind: 'same' as const }
  const board = { id: 'trio-challenge-v1-1', givens, relations: [pair] }
  const game = createTrioGame(board)
  expect(findTrioHint(board, { ...game, notes: game.notes.map(() => 6) }).kind).toBe('none')
  givens[6] = 1
  const first = deduceTrio(board, givens)!.steps[0]!
  expect(first).toMatchObject({ cell: 0, after: 6, rule: 'pair-quota', group: [0, 1, 3, 6] })
  expect(first.reason).toContain('making four')
  expect(deduceTrio({ ...board, relations: [{ ...pair, kind: 'different' }] }, givens)!.steps).toHaveLength(0)
  givens.fill(0)
  for (const i of [18, 36, 54]) givens[i] = 2
  for (const i of [27, 45]) givens[i] = 3
  const vertical = { ...board, relations: [{ ...pair, second: 9 }] }
  const forced = deduceTrio(vertical, givens)!.steps.find(step => step.rule === 'pair-quota')
  expect(forced).toMatchObject({ cell: 0, after: 1 })
  expect(forced?.reason).toContain('Column 1 needs three suns')
})

it.each(challenges)('traces a single wrong entry on $id back to the player without Check', raw => {
  const board = parseTrioBoard(raw)
  const game = createTrioGame(board)
  const trace = deduceTrio(board, game.cells)!
  let afterStall = 0
  for (const [cell, given] of board.givens.entries()) {
    if (given) continue
    for (const value of [1, 2, 3] as const) {
      if (trace.candidates[cell] === 1 << (value - 1)) continue
      const cells = game.cells.with(cell, value)
      if (!deduceTrio({ ...board, id: 'trio-preview-1' }, cells)) continue
      const result = findTrioHint(board, { ...game, cells })
      expect(result.kind).toBe('contradiction')
      if (result.kind === 'contradiction') {
        expect(result.evidence.cells).toEqual([cell])
        expect(result.evidence.reason).not.toContain('unique solution')
      }
      afterStall++
    }
  }
  expect(afterStall).toBeGreaterThan(0)
})
