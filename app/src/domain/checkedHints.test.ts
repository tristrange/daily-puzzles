import { expect, it } from 'vitest'
import queen from '@shared/conformance/hint-cases/2026-05-11.puzzle.json'
import star from '@shared/conformance/hint-cases/2026-09-26-star.puzzle.json'
import stalledStar from '../../public/puzzles/2026-11-08-star.json'
import { Board } from './board'
import { conflicts, createGame } from './game'
import { marksBoard } from './helpers'
import { firstHint } from './hints'
import { parsePuzzle } from './puzzle'
import { checkMarksEntries, checkedHint, solveMarks } from './checkedHints'

const queenBoard = marksBoard(parsePuzzle(queen))
const starBoard = marksBoard(parsePuzzle(star))
const starSolution = [1, 3, 13, 15, 17, 19, 29, 31, 32, 34, 44, 46, 48, 50, 60, 62]

it('finds the unique placement for both marks games without using player notes', () => {
  expect(solveMarks(queenBoard)).toEqual({ kind: 'unique', cells: new Set([3, 5, 12, 19, 21]) })
  expect(solveMarks(starBoard)).toEqual({ kind: 'unique', cells: new Set(starSolution) })
})

it('counts only placements containing the fixed cells when asked for a completion of a partial', () => {
  // Cells of the unique solutions: the partial admits a completion…
  expect(solveMarks(queenBoard, 100_000, new Set([3, 5])).kind).toBe('unique')
  expect(solveMarks(starBoard, 100_000, new Set([1, 62])).kind).toBe('unique')
  // …while a locally legal piece outside every solution admits none.
  expect(solveMarks(queenBoard, 100_000, new Set([0])).kind).toBe('none')
  expect(solveMarks(starBoard, 100_000, new Set([0])).kind).toBe('none')
  // A partial that is not locally legal still admits no completion.
  expect(solveMarks(starBoard, 100_000, new Set([1, 3, 0])).kind).toBe('none')
})

it('does not let the memoized search prune prefixes that differ only in placed fixed cells', () => {
  // One region per row: many solutions, and cell 4 (row 0, last column) is in
  // some of them — e.g. [4, 6, 13, 15, 22]. Requiring it must still find them;
  // the dead-state memo key has to include which fixed cells are placed.
  const stripes5 = new Board(5, Array.from({ length: 25 }, (_, i) => Math.floor(i / 5)), Array(5).fill(1), 'queens')
  expect(solveMarks(stripes5).kind).toBe('multiple')
  expect(solveMarks(stripes5, 100_000, new Set([4])).kind).toBe('multiple')
  const withBoth = solveMarks(stripes5, 100_000, new Set([4, 6]))
  expect(withBoth.kind).not.toBe('none')
  if (withBoth.kind === 'unique') {
    expect(withBoth.cells.has(4)).toBe(true)
    expect(withBoth.cells.has(6)).toBe(true)
  }
})

it('corrects a locally legal wrong star before a crossed-out solution cell', () => {
  const game = { ...createGame(starBoard), queens: new Set([0]), marks: new Set([1]) }
  expect(conflicts(game)).toEqual([])
  expect(firstHint(starBoard, game.queens, game.marks)).not.toBeNull()
  expect(checkedHint(game)).toMatchObject({ kind: 'hint', hint: { cell: 0, action: 'clear', rule: 'wrong-piece' } })
  expect(checkedHint({ ...game, queens: new Set() })).toMatchObject({ kind: 'hint', hint: { cell: 1, action: 'clear', rule: 'wrong-cross' } })
  expect(game.queens).toEqual(new Set([0]))
  expect(game.marks).toEqual(new Set([1]))
  const touching = { ...game, queens: new Set([1, 0]) }
  expect(conflicts(touching).length).toBeGreaterThan(0)
  expect(checkedHint(touching)).toMatchObject({ kind: 'hint', hint: { cell: 0, action: 'clear' } })
})

it.each([
  { name: 'Queens', board: queenBoard, pieces: [3, 5], wrongPiece: 0, wrongCross: 12 },
  { name: 'Star Battle', board: starBoard, pieces: [1, 3], wrongPiece: 0, wrongCross: 13 },
])('$name checks placed pieces and crosses without returning a hint', ({ board, pieces, wrongPiece, wrongCross }) => {
  const game = { ...createGame(board), queens: new Set(pieces), marks: new Set([wrongPiece]) }
  expect(checkMarksEntries(game)).toEqual({ kind: 'correct' })
  expect(checkMarksEntries(createGame(board))).toEqual({ kind: 'correct' })
  expect(game.queens).toEqual(new Set(pieces))
  expect(game.marks).toEqual(new Set([wrongPiece]))
  expect(checkMarksEntries({ ...game, queens: new Set([...pieces, wrongPiece]), marks: new Set() }))
    .toEqual({ kind: 'mistake', cell: wrongPiece, rule: 'wrong-piece' })
  expect(checkMarksEntries({ ...game, marks: new Set([wrongPiece, wrongCross]) }))
    .toEqual({ kind: 'mistake', cell: wrongCross, rule: 'wrong-cross' })
})

it('preserves explained deductions once placements and crosses are verified', () => {
  const game = { ...createGame(queenBoard), queens: new Set([3]), marks: new Set([0]) }
  expect(checkedHint(game)).toEqual({ kind: 'hint', hint: firstHint(queenBoard, game.queens, game.marks) })
})

it('explains a trial proof when the pure rules stall on a star board', () => {
  const board = marksBoard(parsePuzzle(stalledStar))
  const solution = solveMarks(board)
  expect(solution.kind).toBe('unique')
  // The position from the 2026-11-08 report: no stars, seven crosses, no rule fires.
  const game = { ...createGame(board), marks: new Set([11, 36, 43, 44, 46, 47, 65]) }
  expect(firstHint(board, game.queens, game.marks)).toBeNull()
  const result = checkedHint(game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  // The arrangement rule joins the trial search's forced moves, so the first
  // refuted assumption is now cell 0 rather than cell 13.
  expect(result.hint).toMatchObject({ cell: 0, action: 'x', rule: 'trial' })
  expect(solution.kind === 'unique' && solution.cells.has(result.hint.cell)).toBe(false)
  expect(result.hint.reason).toContain('the forced moves would run out of room')
  expect(checkedHint(game)).toEqual(result)
})

it('never accuses a cell on ambiguous, impossible or unfinished searches', () => {
  const stripes = (size: number) => new Board(size, Array.from({ length: size * size }, (_, i) => Math.floor(i / size)), Array(size).fill(1), 'queens')
  expect(solveMarks(stripes(4))).toEqual({ kind: 'multiple' })
  expect(solveMarks(stripes(2))).toEqual({ kind: 'none' })
  expect(solveMarks(queenBoard, 0)).toEqual({ kind: 'limit' })
  expect(solveMarks(queenBoard, 8)).toEqual({ kind: 'limit' })
  expect(checkedHint({ ...createGame(stripes(4)), queens: new Set([0]) })).toEqual({ kind: 'unverified' })
  expect(checkedHint(createGame(stripes(2)))).toEqual({ kind: 'unverified' })
  expect(checkMarksEntries({ ...createGame(stripes(4)), queens: new Set([0]) })).toEqual({ kind: 'unverified' })
  expect(checkMarksEntries(createGame(stripes(2)))).toEqual({ kind: 'unverified' })
  expect(() => solveMarks(queenBoard, -1)).toThrow()
})
