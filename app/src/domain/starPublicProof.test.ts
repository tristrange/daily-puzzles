import { afterEach, expect, it, vi } from 'vitest'
import archive from '../../public/puzzles/2026-10-30-star.json'
import small from '../../public/puzzles/2026-09-26-star.json'
import * as checks from './checkedHints'
import { createGame, isSolved, placeQueenAutoMark, toggleMark } from './game'
import { marksBoard } from './helpers'
import { parsePuzzle } from './puzzle'
import { verifyStarPublicProof } from './starPublicProof'

afterEach(() => vi.restoreAllMocks())

it('walks actual Hint moves from empty and only then certifies the original board', () => {
  const puzzle = parsePuzzle(archive)
  const board = marksBoard(puzzle)
  const exact = checks.solveMarks
  const verify = vi.spyOn(checks, 'solveMarks')
  const checked = vi.spyOn(checks, 'checkedHint')
  const hint = vi.spyOn(checks, 'publicHint')
  verify.mockImplementationOnce(original => {
    const [game] = hint.mock.lastCall!
    const last = hint.mock.results.at(-1)!.value
    expect(last.kind).toBe('hint')
    const done = last.hint.action === 'queen'
      ? placeQueenAutoMark(game, last.hint.cell) : toggleMark(game, last.hint.cell)
    expect(isSolved(done)).toBe(true)
    return exact(original)
  })
  const result = verifyStarPublicProof(puzzle)
  expect(result.solved).toBe(true)
  expect(result.refutationCount).toBe(8)
  expect(hint.mock.calls[0]).toEqual([createGame(board)])
  expect(hint).toHaveBeenCalledTimes(result.directCount + result.refutationCount)
  expect(checked).not.toHaveBeenCalled()
  expect(verify).toHaveBeenCalledExactlyOnceWith(board)
})

it('stalls on a board with alternative placements without invoking certification', () => {
  const stripes = Array.from({ length: 64 }, (_, i) => Math.floor(i / 8))
  const puzzle = parsePuzzle({ ...small, board: { ...small.board, regions: stripes } })
  const verify = vi.spyOn(checks, 'solveMarks')
  expect(verifyStarPublicProof(puzzle)).toMatchObject({ solved: false, directCount: 0, refutationCount: 0 })
  expect(verify).not.toHaveBeenCalled()
})

it.each(['multiple', 'limit', 'none'] as const)('fails closed on exact result %s', kind => {
  vi.spyOn(checks, 'solveMarks').mockReturnValueOnce({ kind })
  expect(() => verifyStarPublicProof(parsePuzzle(small))).toThrow('Uncertified exact solution')
})

it('treats a disagreement as a broken proof', () => {
  vi.spyOn(checks, 'solveMarks').mockReturnValueOnce({ kind: 'unique', cells: new Set() })
  expect(() => verifyStarPublicProof(parsePuzzle(small))).toThrow('disagrees')
})

it.each(['pair', 'cover', 'wrong-cross'] as const)('rejects unsupported rule %s', rule => {
  const base = { cell: 0, reason: 'Unsupported', support: [] }
  const hint = rule === 'wrong-cross'
    ? { ...base, rule, action: 'clear' as const }
    : { ...base, rule, action: 'x' as const, sources: [], homes: [] }
  vi.spyOn(checks, 'publicHint').mockReturnValueOnce({ kind: 'hint', hint })
  expect(() => verifyStarPublicProof(parsePuzzle(small))).toThrow('Invalid public deduction')
})

it('rejects a deduction that undoes a previous cross', () => {
  const hint = { rule: 'subset', action: 'x', cell: 0, reason: 'Repeated', support: [], sources: [], homes: [] } as const
  vi.spyOn(checks, 'publicHint').mockReturnValue({ kind: 'hint', hint })
  expect(() => verifyStarPublicProof(parsePuzzle(small))).toThrow('Invalid public deduction')
})
