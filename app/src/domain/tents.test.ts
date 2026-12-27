import { describe, expect, it } from 'vitest'
import raw from '../data/tents-previews.json'
import proof from '@shared/docs/measurements/tents-preview.json'
import { createTentsGame, editTent, grassEmptyInLine, hasTentsMatching, isTentsLineRef, isTentsSolved, parseTentsBoard, tentsConflicts, tentsLineCells, tentsLineClue, type TentsBoard, type TentsGame, type TentsLineRef, type TentsMark } from './tents'
import { findTentsHint } from './tentsHints'

it('rejects malformed preview boards and inconsistent totals', () => {
  const board = raw[0]!
  for (const change of [{ size: 9 }, { id: '2026-10-20-tents' }, { trees: [64] }, { trees: [1, 1] },
    { rowClues: [1] }, { colClues: Array(8).fill(0) }, { rowClues: Array(8).fill(true) }]) {
    expect(() => parseTentsBoard({ ...board, ...change })).toThrow()
  }
})

it('validates 10×10 boundaries and completes a 100-cell placement', () => {
  const raw = { id: 'tents-preview-7', size: 10, trees: [99],
    rowClues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1], colClues: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0] }
  const board = parseTentsBoard(raw), game = createTentsGame(board)
  expect(game).toHaveLength(100)
  expect(editTent(board, game, 99, 1)).toBe(game)
  expect(isTentsSolved(board, editTent(board, game, 98, 1))).toBe(true)
  for (const change of [{ size: 12 }, { trees: [100] }, { rowClues: Array(8).fill(0) },
    { colClues: [0, 0, 0, 0, 0, 0, 0, 0, 11, 0] }]) {
    expect(() => parseTentsBoard({ ...raw, ...change })).toThrow()
  }
})

it('preserves trees, ignores no-op edits, and checks complete placements independently', () => {
  const board = parseTentsBoard(raw[0])
  const game = createTentsGame(board)
  expect(editTent(board, game, board.trees[0]!, 1)).toBe(game)
  expect(editTent(board, game, -1, 1)).toBe(game)
  expect(editTent(board, game, 0, 0)).toBe(game)
  const solution: TentsGame = game.map((_, cell) => proof.samples[0]!.solution.includes(cell) ? 1 : 0)
  expect(isTentsSolved(board, solution)).toBe(true)
  expect(isTentsSolved(board, solution.map((v, cell) => cell === proof.samples[0]!.solution[0] ? 0 : v))).toBe(false)
  expect(isTentsSolved(board, solution.map((v, cell) => cell === board.trees[0] ? 1 : v))).toBe(false)
  expect(isTentsSolved(board, [...solution, 0])).toBe(false)
  expect(tentsConflicts(board, editTent(board, editTent(board, game, 0, 1), 1, 1)).has(0)).toBe(true)
})

it('accepts alternative pairings but rejects a local-neighbour-only false solution', () => {
  const ring = { id: 'tents-preview-1', size: 8 as const, trees: [1, 8, 10, 17],
    rowClues: [2, 0, 2, 0, 0, 0, 0, 0], colClues: [2, 0, 2, 0, 0, 0, 0, 0] }
  expect(isTentsSolved(ring, createTentsGame(ring).map((_, cell) => [0, 2, 16, 18].includes(cell) ? 1 : 0))).toBe(true)
  const diagonal = { ...ring, trees: [1, 8], rowClues: [1, 1, 0, 0, 0, 0, 0, 0], colClues: [1, 1, 0, 0, 0, 0, 0, 0] }
  expect(isTentsSolved(diagonal, createTentsGame(diagonal).map((_, cell) => [0, 9].includes(cell) ? 1 : 0))).toBe(false)
  const hall = { ...ring, trees: [1, 26, 35], rowClues: [2, 0, 0, 1, 0, 0, 0, 0], colClues: [1, 0, 1, 1, 0, 0, 0, 0] }
  // The first two tents only share tree 1; the third borders both other trees.
  expect(hasTentsMatching(hall, [0, 2, 27])).toBe(false)
  expect(isTentsSolved(hall, createTentsGame(hall).map((_, cell) => [0, 2, 27].includes(cell) ? 1 : 0))).toBe(false)
})

it('explains only sound moves across the verified preview boards', () => {
  for (const [index, entry] of raw.entries()) {
    const board = parseTentsBoard(entry), answer = proof.samples[index]!.solution
    expect(proof.samples[index]!.id).toBe(board.id)
    expect(isTentsSolved(board, createTentsGame(board).map((_, cell) => answer.includes(cell) ? 1 : 0))).toBe(true)
    let game = createTentsGame(board), shown = 0
    while (!isTentsSolved(board, game) && shown < board.size ** 2) {
      const result = findTentsHint(board, game)
      expect(result.kind, `${board.id} contradicted its solution after ${shown} moves`).not.toBe('contradiction')
      if (result.kind !== 'hint') break
      const hint = result.hint
      expect(hint.reason.length).toBeGreaterThan(10)
      expect(hint.value === 1).toBe(answer.includes(hint.cell))
      const next = editTent(board, game, hint.cell, hint.value)
      expect(next).not.toBe(game)
      game = next
      shown++
    }
    expect(isTentsSolved(board, game), board.id).toBe(true)
    expect(findTentsHint(board, game).kind).toBe('none')
  }
})

it('distinguishes a contradiction from a hint stall without guessing', () => {
  const board = parseTentsBoard(raw[0]), game = createTentsGame(board)
  expect(findTentsHint(board, game.map(() => 2)).kind).toBe('contradiction')
  const ambiguous = { ...board, trees: [1, 17], rowClues: [1, 0, 1, 0, 0, 0, 0, 0], colClues: [1, 0, 1, 0, 0, 0, 0, 0] }
  const undecided = createTentsGame(ambiguous).map((_, cell) => [0, 2, 16, 18].includes(cell) ? 0 : 2)
  expect(findTentsHint(ambiguous, undecided).kind).toBe('none')
})

describe('grassEmptyInLine', () => {
  const board = { id: 'tents-preview-1', size: 8 as const, trees: [0, 9],
    rowClues: [1, 1, 0, 0, 0, 0, 0, 0], colClues: [1, 1, 0, 0, 0, 0, 0, 0] }

  it('grasses the unknown non-tree cells of a met line and nothing else', () => {
    const game = editTent(board, createTentsGame(board), 1, 1)
    const next = grassEmptyInLine(board, game, { kind: 'row', index: 0 })
    expect(next).not.toBe(game)
    // The tree at cell 0 keeps its empty mark, the tent at cell 1 is preserved,
    // and every other cell of the row becomes grass.
    expect(next[0]).toBe(0)
    expect(next[1]).toBe(1)
    expect([...next.slice(2, 8)]).toEqual([2, 2, 2, 2, 2, 2])
    // Cells outside the row are untouched.
    expect([...next.slice(8)]).toEqual(createTentsGame(board).slice(8))
  })

  it('preserves grass already placed in the line', () => {
    const game = editTent(board, editTent(board, createTentsGame(board), 1, 1), 5, 2)
    const next = grassEmptyInLine(board, game, { kind: 'row', index: 0 })
    expect(next[5]).toBe(2)
    expect(next[1]).toBe(1)
  })

  it('refuses a line below or over its clue, returning the same array', () => {
    const game = createTentsGame(board)
    expect(grassEmptyInLine(board, game, { kind: 'row', index: 0 })).toBe(game)
    const over = editTent(board, editTent(board, game, 1, 1), 2, 1)
    expect(grassEmptyInLine(board, over, { kind: 'row', index: 0 })).toBe(over)
  })

  it('treats a zero clue with no tents placed as genuinely met', () => {
    const next = grassEmptyInLine(board, createTentsGame(board), { kind: 'row', index: 2 })
    expect([...next.slice(16, 24)]).toEqual([2, 2, 2, 2, 2, 2, 2, 2])
  })

  it('works on columns and returns the same array when nothing is unknown', () => {
    // Column 0 holds the tree at cell 0 and wants one tent; the tent at cell 8
    // meets it, so the rest of the column grasses over.
    const game = editTent(board, createTentsGame(board), 8, 1)
    const next = grassEmptyInLine(board, game, { kind: 'col', index: 0 })
    expect(next[0]).toBe(0)
    expect(next[8]).toBe(1)
    expect([16, 24, 32, 40, 48, 56].every(cell => next[cell] === 2)).toBe(true)
    // Row 1 is fully decided — tree, tent, grass — so there is nothing to write.
    const decided = next.map((mark, cell): TentsMark => (cell >= 8 && cell < 16 ? mark : 0) as TentsMark)
    const full = decided.map((mark, cell): TentsMark => cell > 8 && cell < 16 && mark === 0 ? 2 : mark)
    expect(grassEmptyInLine(board, full, { kind: 'row', index: 1 })).toBe(full)
  })
})

describe('tentsConflicts matching components', () => {
  const ring = { id: 'tents-preview-1', size: 8 as const, trees: [1, 8, 10, 17],
    rowClues: [2, 0, 2, 0, 0, 0, 0, 0], colClues: [2, 0, 2, 0, 0, 0, 0, 0] }
  const withTents = (board: TentsBoard, cells: number[]): TentsGame =>
    createTentsGame(board).map((_, cell) => (cells.includes(cell) ? 1 : 0) as TentsMark)

  it('leaves an ambiguous but feasible component unmarked', () => {
    // Tents 0 and 2 share tree 1 but each also touches another tree, so several
    // pairings exist. Ambiguity is not a conflict: no pairing is asserted.
    expect(tentsConflicts(ring, withTents(ring, [0, 2])).size).toBe(0)
  })

  it('marks only the unsaturable component of a Hall-deficient position', () => {
    const hall = { ...ring, trees: [1, 26, 35], rowClues: [2, 0, 0, 1, 0, 0, 0, 0], colClues: [1, 0, 1, 1, 0, 0, 0, 0] }
    // Tents 0 and 2 share only tree 1 — two tents, one tree — while tent 27
    // borders trees 26 and 35 on its own. The global matching fails, but only
    // the first cluster is actually broken.
    expect(hasTentsMatching(hall, [0, 2, 27])).toBe(false)
    expect([...tentsConflicts(hall, withTents(hall, [0, 2, 27]))].sort((a, b) => a - b)).toEqual([0, 2])
  })

  it('marks an isolated tent that no tree can pair with', () => {
    const lone = { id: 'tents-preview-2', size: 8 as const, trees: [0],
      rowClues: [0, 1, 0, 0, 0, 0, 0, 0], colClues: [0, 0, 1, 0, 0, 0, 0, 0] }
    // Cell 10 touches no tree; its row and column counts are both satisfied.
    expect([...tentsConflicts(lone, withTents(lone, [10]))]).toEqual([10])
  })

  it('keeps touching and over-quota marking independent of components', () => {
    const board = { id: 'tents-preview-3', size: 8 as const, trees: [0, 3, 63],
      rowClues: [2, 1, 0, 0, 0, 0, 0, 0], colClues: [0, 1, 1, 1, 0, 0, 0, 0] }
    // Tents 1 and 2 touch, but each has a tree of its own (0 and 3), so only the
    // touching rule can mark them; the same tents apart mark nothing.
    expect([...tentsConflicts(board, withTents(board, [1, 2]))].sort((a, b) => a - b)).toEqual([1, 2])
    expect(tentsConflicts(board, withTents(board, [1, 11])).size).toBe(0)
    // Three tents in a row that wants two are over quota and marked by the line
    // rule whatever the components say.
    expect(tentsConflicts(board, withTents(board, [1, 2, 4])).has(4)).toBe(true)
  })
})

describe('grassEmptyInLine ref guards', () => {
  const board = { id: 'tents-preview-1', size: 8 as const, trees: [0, 9],
    rowClues: [1, 1, 0, 0, 0, 0, 0, 0], colClues: [1, 1, 0, 0, 0, 0, 0, 0] }

  it('refuses negative, out-of-range, fractional and non-finite refs', () => {
    const game = createTentsGame(board)
    const invalid: TentsLineRef[] = [
      { kind: 'row', index: -1 },
      { kind: 'row', index: board.size },
      { kind: 'col', index: -1 },
      { kind: 'col', index: board.size },
      { kind: 'row', index: 1.5 },
      { kind: 'col', index: 0.5 },
      { kind: 'row', index: NaN },
      { kind: 'col', index: Infinity },
      { kind: 'row', index: -Infinity },
    ]
    for (const ref of invalid) {
      expect(isTentsLineRef(board, ref), JSON.stringify(ref)).toBe(false)
      expect(grassEmptyInLine(board, game, ref), JSON.stringify(ref)).toBe(game)
      expect(tentsLineCells(board, ref), JSON.stringify(ref)).toEqual([])
      expect(tentsLineClue(board, ref), JSON.stringify(ref)).toBeNull()
    }
    expect(isTentsLineRef(board, { kind: 'row', index: 0 })).toBe(true)
    expect(isTentsLineRef(board, { kind: 'col', index: board.size - 1 })).toBe(true)
    expect([...game]).toEqual([...createTentsGame(board)])
  })

  it('never wraps a malformed ref into neighbouring rows or columns', () => {
    // A fractional row index lands on real cells of rows 1-2, and a column
    // index equal to the size lands on the next row's first column. Before the
    // guard both read as a zero clue and would have been grassed; now they are
    // refused untouched.
    const game = createTentsGame(board)
    expect(1.5 * board.size).toBe(12)
    expect(grassEmptyInLine(board, game, { kind: 'row', index: 1.5 })).toBe(game)
    expect(grassEmptyInLine(board, game, { kind: 'col', index: board.size })).toBe(game)
    expect([...game]).toEqual([...createTentsGame(board)])
  })
})
