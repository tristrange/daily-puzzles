import { expect, it } from 'vitest'
import daily from '../../public/puzzles/2026-10-21-tents.json'
import strandedDaily from '../../public/puzzles/2026-09-27-tents.json'
import bugDaily from '../../public/puzzles/2026-09-26-tents.json'
import { parsePuzzle, isTentsPuzzle } from './puzzle'
import { createTentsGame, editTent, isTentsSolved, type TentsBoard, type TentsGame, type TentsMark } from './tents'
import { findTentsHint, tentsConflictEvidence } from './tentsHints'
import { tentsHintLesson } from './hintLessons'

const lineBoard: TentsBoard = { id: 'tents-preview-1', size: 8, trees: [8, 9, 10],
  rowClues: [2, 0, 1, 0, 0, 0, 0, 0], colClues: [1, 1, 1, 0, 0, 0, 0, 0] }
const undecided = [0, 1, 2, 16, 17, 18]
const prepared = (board: TentsBoard, open: number[]): TentsGame =>
  createTentsGame(board).map((_, cell) => board.trees.includes(cell) || open.includes(cell) ? 0 : 2)

it.each([['row', false], ['column', true]] as const)('compares all non-touching arrangements in a %s', (_, transpose) => {
  const flip = (cell: number) => (cell % 8) * 8 + Math.floor(cell / 8)
  const board = transpose ? { ...lineBoard, trees: lineBoard.trees.map(flip), rowClues: lineBoard.colClues, colClues: lineBoard.rowClues } : lineBoard
  const game = prepared(board, transpose ? undecided.map(flip) : undecided)
  const before = [...game]
  const result = findTentsHint(board, game)
  expect(result).toMatchObject({ kind: 'hint', hint: { cell: 0, value: 1 } })
  if (result.kind !== 'hint') throw Error('Expected an explained line deduction')
  expect(result.hint.reason).toContain(transpose ? 'Column 1' : 'Row 1')
  expect(result.hint.reason).toContain('arrangement')
  expect(tentsHintLesson(result.hint)?.path).toBe('/learn/tents/tents-line-arrangements-1')
  expect(result.hint.support).toContain(transpose ? 16 : 2)
  expect(game).toEqual(before)
})

it('warns about an impossible line before suggesting an otherwise basic move', () => {
  // Crossing out column 3 leaves two adjacent cells for the row's two tents.
  const game = prepared(lineBoard, [0, 1, 16, 17, 18])
  const result = findTentsHint(lineBoard, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('no-arrangement')
  expect(result.evidence.reason).toContain('Row 1')
  expect(result.evidence.cells.length).toBeGreaterThan(0)
})

it('finishes a published 10×10 board through explained moves without a solution lookup', () => {
  const puzzle = parsePuzzle(daily)
  if (!isTentsPuzzle(puzzle)) throw Error('Expected a Tents fixture')
  const board = puzzle.board
  let game = createTentsGame(board), arrangements = 0
  for (let step = 0; step < 100 && !isTentsSolved(board, game); step++) {
    const result = findTentsHint(board, game)
    expect(result.kind).toBe('hint')
    if (result.kind !== 'hint') break
    if (result.hint.reason.includes('arrangement')) arrangements++
    game = editTent(board, game, result.hint.cell, result.hint.value)
  }
  expect(arrangements).toBeGreaterThan(0)
  expect(isTentsSolved(board, game)).toBe(true)
})

it('names both tents when two tents touch', () => {
  const board: TentsBoard = { id: 'tents-preview-2', size: 8, trees: [0, 63], rowClues: [1, 0, 0, 0, 0, 0, 0, 1], colClues: [1, 0, 0, 0, 0, 0, 0, 1] }
  const game = createTentsGame(board).map((_, cell): TentsMark => cell === 1 || cell === 9 ? 1 : 0)
  const evidence = tentsConflictEvidence(board, game)
  expect(evidence).not.toBeNull()
  expect(evidence!.rule).toBe('touching')
  expect(evidence!.cells).toContain(1)
  expect(evidence!.cells).toContain(9)
  expect(evidence!.reason).toContain('touch')
  expect(evidence!.reason).toContain('diagonally')
})

it('names the cell when a tent is placed on a tree', () => {
  const board: TentsBoard = { id: 'tents-preview-3', size: 8, trees: [0], rowClues: [1, 0, 0, 0, 0, 0, 0, 0], colClues: [1, 0, 0, 0, 0, 0, 0, 0] }
  const game = createTentsGame(board).map((_, cell): TentsMark => cell === 0 ? 1 : 0)
  const evidence = tentsConflictEvidence(board, game)
  expect(evidence).not.toBeNull()
  expect(evidence!.rule).toBe('tree-cell')
  expect(evidence!.cells).toEqual([0])
  expect(evidence!.reason).toContain('tree')
})

it('names the line and cells when a line exceeds its tent count', () => {
  // Three tents in column 1 (rows 0, 2, 4 — spaced apart, not touching).
  // Each tent is adjacent to a tree in column 0. Column 1 clue is 1.
  const board: TentsBoard = { id: 'tents-preview-4', size: 8, trees: [0, 16, 32],
    rowClues: [1, 0, 1, 0, 1, 0, 0, 0], colClues: [0, 1, 0, 0, 0, 0, 0, 2] }
  const game = createTentsGame(board).map((_, cell): TentsMark => cell === 1 || cell === 17 || cell === 33 ? 1 : 0)
  const evidence = tentsConflictEvidence(board, game)
  expect(evidence).not.toBeNull()
  expect(evidence!.rule).toBe('line-count')
  expect(evidence!.reason).toContain('Column 2')
  expect(evidence!.reason).toContain('clue is 1')
})

it('names the tents and trees when a group cannot each pair with a tree', () => {
  // Two non-touching tents (cells 1 and 17) both adjacent only to tree 9.
  const board: TentsBoard = { id: 'tents-preview-5', size: 8, trees: [9], rowClues: [1, 0, 1, 0, 0, 0, 0, 0], colClues: [0, 2, 0, 0, 0, 0, 0, 0] }
  const game = createTentsGame(board).map((_, cell): TentsMark => cell === 1 || cell === 17 ? 1 : 0)
  const evidence = tentsConflictEvidence(board, game)
  expect(evidence).not.toBeNull()
  expect(evidence!.rule).toBe('tree-unmatched')
  expect(evidence!.reason).toContain('own tree')
})

it('names the line when grass marks leave too few cells for the clue', () => {
  // One tree at cell 0. Row 0 needs 2 tents but only cell 1 can hold one.
  // All other cells are grass. Column clues are met by the same cells.
  const board: TentsBoard = { id: 'tents-preview-7', size: 8, trees: [0],
    rowClues: [2, 0, 0, 0, 0, 0, 0, 0], colClues: [1, 1, 0, 0, 0, 0, 0, 0] }
  const game = createTentsGame(board).map((_, cell): TentsMark =>
    cell === 0 || cell === 1 || cell === 8 ? 0 : 2)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('line-shortfall')
  expect(result.evidence.reason).toContain('Row 1')
  expect(result.evidence.reason).toContain('grass')
})

it('names the tree when every neighbouring cell is blocked', () => {
  // Tree at cell 9 (row 1, col 1); all four orthogonal neighbours are grass.
  // Tree at cell 27 has open neighbours. Lines containing tree 9's neighbours
  // have clue 0, so no line shortfall triggers before the tree check.
  const board: TentsBoard = { id: 'tents-preview-6', size: 8, trees: [9, 27],
    rowClues: [0, 0, 0, 1, 0, 0, 0, 0], colClues: [0, 0, 0, 1, 0, 0, 0, 0] }
  const game = createTentsGame(board).map((_, cell): TentsMark =>
    cell === 1 || cell === 8 || cell === 10 || cell === 17 ? 2 : 0)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('tree-no-cell')
  expect(result.evidence.reason).toContain('tree')
  expect(result.evidence.cells).toContain(9)
})

it('returns null evidence for a consistent board', () => {
  const game = prepared(lineBoard, undecided)
  expect(tentsConflictEvidence(lineBoard, game)).toBeNull()
})

it('contradiction evidence does not depend on the solution', () => {
  const game = prepared(lineBoard, [0, 1, 16, 17, 18])
  const first = findTentsHint(lineBoard, game)
  const second = findTentsHint(lineBoard, game)
  expect(first).toEqual(second)
  expect(first.kind).toBe('contradiction')
})

it('attributes a column shortfall to the touching tent, not to absent grass (2026-09-26 regression)', () => {
  // Published board 2026-09-26-tents: placing only a tent at R3C6 (cell 25)
  // leaves column 7 (col index 6) short. No grass is marked; the blockers are
  // the touching tent at cell 25 (outside the column) and static cells with no
  // adjacent tree. The evidence must include cell 25 and must not blame grass.
  const puzzle = parsePuzzle(bugDaily)
  if (!isTentsPuzzle(puzzle)) throw Error('Expected a Tents fixture')
  const board = puzzle.board
  const game = editTent(board, createTentsGame(board), 25, 1)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('line-shortfall')
  expect(result.evidence.reason).toContain('Column 7')
  expect(result.evidence.reason).not.toContain('grass')
  expect(result.evidence.reason).toContain('touching tent')
  // The blocking tent at cell 25 is outside column 7 but must be highlighted.
  expect(result.evidence.cells).toContain(25)
  // The tent-blocked cells in column 7 are also highlighted.
  expect(result.evidence.cells).toContain(16)
  expect(result.evidence.cells).toContain(26)
  expect(result.evidence.cells).toContain(36)
})

it('distinguishes tent-only shortfall from grass-only', () => {
  // Trees at 9 (row 1, col 1) and 18 (row 2, col 2). Row 1 (cells 8-15) needs
  // 2 tents; its only tree-adjacent open cells are 8 and 10. A tent at cell 17
  // (row 2, col 1, adjacent to both trees) touches both 8 and 10 diagonally,
  // leaving row 1 with zero candidates. Row 2 and column 1 clues accommodate
  // the placed tent so no line-count conflict masks the shortfall.
  const board: TentsBoard = { id: 'tents-preview-10', size: 8, trees: [9, 18],
    rowClues: [0, 2, 1, 0, 0, 0, 0, 0], colClues: [0, 1, 1, 0, 0, 0, 0, 0] }
  const game = editTent(board, createTentsGame(board), 17, 1)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('line-shortfall')
  expect(result.evidence.reason).toContain('Row 2')
  expect(result.evidence.reason).not.toContain('grass')
  expect(result.evidence.reason).toContain('touching tent')
  expect(result.evidence.cells).toContain(17)
})

it('highlights a placed tent that strands a tree outside its direct neighbours', () => {
  const puzzle = parsePuzzle(strandedDaily)
  if (!isTentsPuzzle(puzzle)) throw Error('Expected a Tents fixture')
  const board = puzzle.board
  const game = editTent(board, createTentsGame(board), 88, 1)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('tree-no-cell')
  expect(result.evidence.cells).toEqual(expect.arrayContaining([88, 89, 98, 99]))
})

it('includes the outside tent excluding candidates from a no-arrangement line', () => {
  const puzzle = parsePuzzle(bugDaily)
  if (!isTentsPuzzle(puzzle)) throw Error('Expected a Tents fixture')
  const board = puzzle.board
  const game = editTent(board, createTentsGame(board), 14, 1)
  const result = findTentsHint(board, game)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected a contradiction')
  expect(result.evidence.rule).toBe('no-arrangement')
  expect(result.evidence.reason).toContain('Row 1')
  expect(result.evidence.cells).toContain(14)
})
