import daily from '@shared/conformance/schema-cases/queens-v4.accept.json'
import { parsePuzzle } from './puzzle'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import samples from '../data/queens-playtest.json'
import { Board } from './board'
import { checkedQueensHint, marksHintFor, publicQueensHint } from './queensPressure'
import { checkedHint, solveMarks } from './checkedHints'
import { createGame, isSolved, toggleMark, toggleQueen } from './game'

const traces = JSON.parse(readFileSync(new URL('../../../engine/tests/fixtures/queens-playtest.json', import.meta.url), 'utf8')) as string[][]

it('finishes every preview with verified, explained moves matching Python', () => {
  expect(traces).toHaveLength(samples.length)
  const cold: number[] = [], warm: number[] = []
  for (const [index, { size, regions }] of samples.entries()) {
    const board = new Board(size, regions, Array<number>(size).fill(1), 'queens')
    const answer = solveMarks(board)
    if (answer.kind !== 'unique') throw Error(`Board ${index + 1}: ${answer.kind}`)
    let game = createGame(board)
    const subsets = new Set<string>()
    let widest = 0
    for (const [step, expected] of traces[index]!.entries()) {
      const start = performance.now()
      const result = checkedQueensHint(game)
      const timings = step === 0 ? cold : warm
      timings.push(performance.now() - start)
      if (result.kind !== 'hint') throw Error(`Board ${index + 1}: ${result.kind}`)
      const { cell, action, rule, reason } = result.hint
      if (result.hint.rule === 'subset') {
        const { sources, homes } = result.hint
        subsets.add(JSON.stringify([sources, homes]))
        widest = Math.max(widest, sources.length)
        expect(sources.length).toBeGreaterThan(1)
        expect(homes.length).toBe(sources.length)
      }
      if (result.hint.rule === 'cover' || result.hint.rule === 'pair') {
        expect(checkedHint(game).kind).toBe('none')
        expect(result.hint.support.length).toBeGreaterThan(0)
        expect(result.hint.sources).toHaveLength(rule === 'pair' ? 2 : 1)
        const wrong = checkedQueensHint(toggleQueen(game, cell))
        expect(wrong).toMatchObject({ kind: 'hint', hint: { action: 'clear', cell } })
      }
      expect(`${rule}:${cell}`).toBe(expected)
      expect(reason.trim()).not.toBe('')
      expect(action).toBe(answer.cells.has(cell) ? 'queen' : 'x')
      game = action === 'queen' ? toggleQueen(game, cell) : toggleMark(game, cell)
    }
    console.info('Board, distinct subset explanations, widest group', index + 1, subsets.size, widest)
    expect(isSolved(game)).toBe(true)
  }
  for (const times of [cold, warm]) {
    times.sort((a, b) => a - b)
    console.info('Checked hints (count, median, p95, max ms)', times.length,
      times[Math.floor(times.length / 2)], times[Math.floor(times.length * .95)], times.at(-1))
  }
})

it('routes v4 daily Queens through the extra rules while preserving legacy and Star Battle hints', () => {
  const puzzle = parsePuzzle(daily)
  expect(marksHintFor({ puzzleType: 'queens', generatorVersion: 3 })).toBe(checkedHint)
  expect(marksHintFor({ puzzleType: 'star-battle', generatorVersion: 2 })).toBe(checkedHint)
  if (!(puzzle.board instanceof Board)) throw Error('Expected a marks board')
  let game = createGame(puzzle.board)
  let exclusions = 0
  for (let i = 0; i < puzzle.board.cellCount && !isSolved(game); i++) {
    const result = marksHintFor(puzzle)(game)
    if (result.kind !== 'hint' || result.hint.action === 'clear') throw Error('Daily walk failed')
    const { rule, cell, action } = result.hint
    if (rule === 'cover' || rule === 'pair') exclusions++
    game = action === 'queen' ? toggleQueen(game, cell) : toggleMark(game, cell)
  }
  expect(isSolved(game)).toBe(true)
  expect(exclusions).toBeGreaterThanOrEqual(4)
})

it('solves preview board 15 with public deductions including the pressure rule', () => {
  const { size, regions } = samples[14]!
  const board = new Board(size, regions, Array<number>(size).fill(1), 'queens')
  let game = createGame(board)
  let pressure = false
  for (let step = 0; step < board.cellCount && !isSolved(game); step++) {
    const result = publicQueensHint(game)
    if (result.kind !== 'hint' || result.hint.action === 'clear') throw Error('Public preview walk stalled at step ' + step)
    const { rule, cell, action } = result.hint
    if (rule === 'cover' || rule === 'pair') pressure = true
    game = action === 'queen' ? toggleQueen(game, cell) : toggleMark(game, cell)
  }
  expect(pressure).toBe(true)
  expect(isSolved(game)).toBe(true)
})
