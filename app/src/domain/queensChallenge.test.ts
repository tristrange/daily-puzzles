import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import samples from '../data/queens-challenge-v1.json'
import { Board } from './board'
import { checkMarksEntries, solveMarks } from './checkedHints'
import { createGame, isSolved, placeQueenAutoMark, toggleMark, toggleQueen } from './game'
import { challengeHint, explainTriple } from './queensChallenge'
import { publicMarksHintFor } from './queensPressure'

const traces = JSON.parse(readFileSync(new URL('../../../engine/tests/fixtures/queens-challenges.json', import.meta.url), 'utf8')) as Record<string, unknown[]>
const daily = publicMarksHintFor({ puzzleType: 'queens', generatorVersion: 4 })

it('keeps challenges versioned and separate from the numbered development boards', () => {
  expect(samples.map(s => s.id)).toEqual(['queens-challenge-v1-1', 'queens-challenge-v1-2', 'queens-challenge-v1-3'])
  expect(samples.map(s => s.size)).toContain(10)
  expect(samples.map(s => s.size)).toContain(11)
})

for (const { id, size, regions } of samples) {
  const board = new Board(size, regions, Array<number>(size).fill(1), 'queens')

  it(`${id} meets the frozen bar by public moves, with either auto-mark preference`, () => {
    for (const place of [toggleQueen, placeQueenAutoMark]) {
      let game = createGame(board)
      const path = []
      const depths = new Set<number>()
      const exclusions = new Set<string>()
      let subsets = 0, triples = 0
      while (!isSolved(game) && path.length < board.cellCount) {
        const result = challengeHint(game)
        if (result.kind !== 'hint' || result.hint.action === 'clear') throw Error(`Stalled after ${path.length}`)
        const { rule, cell, sources, support, reason, action } = result.hint
        expect(rule).not.toBe('trial')
        expect(reason.trim()).not.toBe('')
        if (rule === 'subset') subsets++
        if (rule === 'pair' || rule === 'triple') exclusions.add(JSON.stringify(sources))
        if (['cover', 'pair', 'triple'].includes(rule)) depths.add(game.queens.size)
        if (rule === 'triple') {
          triples++
          expect(action).toBe('x')
          expect(daily(game)).toEqual({ kind: 'none' })
          const steps = explainTriple(game, result.hint)!
          expect(steps.length).toBeGreaterThan(3)
          expect(steps.length).toBeLessThanOrEqual(19)
          expect(steps.at(-1)).toContain('conflicts with')
          path.push([rule, cell, sources, support])
        } else {
          path.push([rule, cell])
        }
        game = action === 'queen' ? place(game, cell) : toggleMark(game, cell)
      }
      expect(isSolved(game)).toBe(true)
      expect(path).toEqual(traces[id])
      expect(triples).toBeGreaterThan(0)
      expect(subsets).toBeGreaterThan(0)
      expect(exclusions.size).toBeGreaterThanOrEqual(2)
      expect(depths.size).toBeGreaterThanOrEqual(2)
      expect(checkMarksEntries(game)).toEqual({ kind: 'correct' })
    }
  })

  it(`${id} has a unique answer within the default Check budget`, () => {
    const answer = solveMarks(board)
    if (answer.kind !== 'unique') throw Error(answer.kind)
    const cell = [...answer.cells][0]!
    expect(checkMarksEntries(toggleMark(createGame(board), cell))).toEqual({ kind: 'mistake', rule: 'wrong-cross', cell })
  })
}

it('leaves conflicts and genuine stalls uncharged, with no arbitrary action', () => {
  const board = new Board(10, Array.from({ length: 100 }, (_, i) => Math.floor(i / 10)), Array<number>(10).fill(1), 'queens')
  const empty = createGame(board)
  expect(challengeHint(empty)).toEqual({ kind: 'none' })
  const conflict = toggleQueen(toggleQueen(empty, 0), 11)
  expect(challengeHint(conflict)).toMatchObject({ kind: 'conflict' })
})
