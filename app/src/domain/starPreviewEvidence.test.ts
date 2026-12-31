import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import previews from '../data/star-battle-challenge-v1.json'
import { Board } from './board'
import { publicHint, solveMarks } from './checkedHints'
import { createGame, isSolved, placeQueenAutoMark, toggleMark, toggleQueen } from './game'
import { marksBoard } from './helpers'
import { HINT_RULES } from './hints'
import { parsePuzzle } from './puzzle'
import { explainStarPlacement } from './starPreviewEvidence'

function walk(board: Board, autoMark: boolean, preview: boolean) {
  let game = createGame(board)
  let steps = 0, pairs = 0, triples = 0, trials = 0, opening = 0
  const groups = new Set<string>()
  const place = autoMark ? placeQueenAutoMark : toggleQueen
  while (!isSolved(game)) {
    const result = publicHint(game)
    if (result.kind !== 'hint' || result.hint.action === 'clear') throw Error('Missing public move')
    const hint = result.hint
    const { action, cell, rule } = hint
    if (steps >= board.cellCount || !Number.isInteger(cell) || cell < 0 || cell >= board.cellCount ||
        !(HINT_RULES as readonly string[]).includes(rule) || game.marks.has(cell) ||
        game.queens.has(cell) || !hint.reason.trim()) throw Error('Invalid deduction')
    steps++
    if (game.queens.size === 0 && action === 'x') opening++
    if (rule === 'trial') trials++
    if (rule === 'joint-pair') pairs++
    if (rule === 'triple-joint') triples++
    const joint = rule === 'joint-pair' || rule === 'triple-joint'
    if (joint) groups.add(hint.sources.map(group => group.join(':')).sort().join(','))
    if (preview && (joint || rule === 'arrangement')) {
      const proof = explainStarPlacement(game, hint)
      expect(proof?.at(-1)).toBe(`So ${action === 'x' ? 'cross out' : 'place a star at'} R${board.coords(cell).row + 1}C${board.coords(cell).col + 1}.`)
      expect(proof?.join(' ')).toMatch(/too many stars|no cells remain|only R\d+C\d+ remains|every pair touches/)
    }
    game = action === 'queen' ? place(game, cell) : toggleMark(game, cell)
  }
  expect(solveMarks(board)).toEqual({ kind: 'unique', cells: game.queens })
  return { steps, pairs, triples, joint: pairs + triples, share: 100 * (pairs + triples) / steps,
    groups: groups.size, opening, trials }
}

it.each(previews)('$id completes with all local explanations and no trial under either auto-mark setting', entry => {
  const board = new Board(entry.size, entry.regions, entry.regionCapacity, 'star-battle')
  const result = walk(board, false, true)
  expect(walk(board, true, true)).toEqual(result)
  expect(result.trials).toBe(0)
  expect(result.joint).toBeGreaterThanOrEqual(30)
  expect(result.groups).toBeGreaterThanOrEqual(20)
  expect(result.share).toBeGreaterThan(40)
})

it('does not present a partial explanation when a local alternative fits', () => {
  const { size, regions, regionCapacity } = previews[0]!
  const board = new Board(size, regions, regionCapacity, 'star-battle')
  let game = createGame(board)
  for (let i = 0; i < 8; i++) {
    const result = publicHint(game)
    if (result.kind !== 'hint' || result.hint.action !== 'x') throw Error('Expected opening cross')
    game = toggleMark(game, result.hint.cell)
  }
  const result = publicHint(game)
  if (result.kind !== 'hint' || result.hint.action !== 'x') throw Error('Expected joint cross')
  expect(explainStarPlacement(game, result.hint)?.join(' ')).toContain('R6C7, R6C8 are all that remain')
  expect(explainStarPlacement(game, { ...result.hint, action: 'queen' })).toBeUndefined()
})

// Reproduce the frozen comparison on demand, without replaying the archive in routine CI.
if (process.env['STAR_PREVIEW_STUDY']) {
  it('reports the original 9×9 comparison and challenge walks', () => {
    const directory = new URL('../../public/puzzles/', import.meta.url)
    const daily = readdirSync(directory).filter(name => name.endsWith('-star.json') && name <= '2027-01-03-star.json')
      .map(name => marksBoard(parsePuzzle(JSON.parse(readFileSync(new URL(name, directory), 'utf8')))))
      .filter(board => board.size === 9).map(board => walk(board, false, false))
    expect(daily).toHaveLength(89)
    const direct = daily.filter(row => row.trials === 0)
    const stats = (rows: typeof daily) => {
      const summary = (key: keyof typeof daily[number]) => {
        const sorted = rows.map(row => row[key]).sort((a, b) => a - b)
        return [(sorted[Math.floor((rows.length - 1) / 2)]! + sorted[Math.floor(rows.length / 2)]!) / 2, sorted.at(-1)]
      }
      return { boards: rows.length, steps: summary('steps'), joint: summary('joint'), triples: summary('triples'),
        groups: summary('groups'), share: summary('share'), opening: summary('opening') }
    }
    console.log('Daily [median, max]', stats(daily), 'Direct [median, max]', stats(direct))
    for (const { id, size, regions, regionCapacity } of previews) {
      console.log(id, walk(new Board(size, regions, regionCapacity, 'star-battle'), false, true))
    }
  }, 60_000)
}
