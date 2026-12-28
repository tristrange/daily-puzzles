import { describe, expect, it } from 'vitest'
import queen from '@shared/conformance/hint-cases/2026-05-11.puzzle.json'
import star from '@shared/conformance/hint-cases/2026-09-26-star.puzzle.json'
import stalledStar from '../../public/puzzles/2026-10-30-star.json'
import { Board } from './board'
import { conflicts, createGame } from './game'
import { marksBoard } from './helpers'
import { firstHint } from './hints'
import { parsePuzzle } from './puzzle'
import { checkMarksEntries, checkedHint, publicHint, solveMarks } from './checkedHints'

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
  // A position where even the triple-joint rule stalls: one star, nine crosses.
  // The direct rules (including joint-pair and triple-joint) find nothing, so
  // the trial refutation fallback produces the hint.
  const game = { ...createGame(board), queens: new Set([6]), marks: new Set([4, 5, 13, 14, 15, 16, 64, 69, 78]) }
  expect(firstHint(board, game.queens, game.marks)).toBeNull()
  const result = checkedHint(game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('trial')
  expect(solution.kind === 'unique' && solution.cells.has(result.hint.cell)).toBe(
    result.hint.action === 'queen',
  )
  expect(checkedHint(game)).toEqual(result)
}, 15_000)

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

describe('publicHint: solution-free with public conflict detection', () => {
  it('detects directly visible touching stars as uncharged evidence-only conflict', () => {
    // Two adjacent stars on a Star Battle board — a publicly visible conflict.
    const game = { ...createGame(starBoard), queens: new Set([0, 1]) }
    const result = publicHint(game)
    // Conflict is an uncharged, evidence-only result — not a hint with an
    // arbitrary clear action.
    expect(result.kind).toBe('conflict')
    if (result.kind !== 'conflict') return
    expect(result.conflicts.length).toBeGreaterThan(0)
    expect(result.message).toContain('adjacent')
    expect(result.message).toContain('touch')
    expect(result.message).toContain('No hint was charged')
    // The message must NOT reference the solution.
    expect(result.message).not.toContain('solution')
    expect(result.message).not.toContain('unique')
    // The highlight carries both conflicting cells as evidence.
    expect(result.highlight).toContain(0)
    expect(result.highlight).toContain(1)
  })

  it('detects overfilled rows as uncharged evidence-only conflict', () => {
    // Three stars in one row on a Queens board (capacity 1) — publicly visible.
    const game = { ...createGame(queenBoard), queens: new Set([0, 1, 2]) }
    const result = publicHint(game)
    expect(result.kind).toBe('conflict')
    if (result.kind !== 'conflict') return
    expect(result.message).toContain('row')
    expect(result.message).toContain('No hint was charged')
    expect(result.message).not.toContain('solution')
    // The highlight carries the group cells and all placed stars — the whole
    // set is the evidence, no single cell is blamed.
    expect(result.highlight.length).toBeGreaterThanOrEqual(3)
    expect(result.highlight).toContain(0)
    expect(result.highlight).toContain(1)
    expect(result.highlight).toContain(2)
  })

  it('does not consult the solution for conflict detection', () => {
    // A board with multiple solutions (stripes) still detects public conflicts.
    const stripes = new Board(4, Array.from({ length: 16 }, (_, i) => Math.floor(i / 4)), Array(4).fill(1), 'queens')
    const game = { ...createGame(stripes), queens: new Set([0, 1]) }
    const result = publicHint(game)
    expect(result.kind).toBe('conflict')
    // No 'unverified' — conflict detection is solution-free.
    expect(result.kind).not.toBe('unverified')
  })

  it('detects contradictory marks (group owes more stars than cells left)', () => {
    // Mark every cell in row 0 as dead on a Queens board — row 0 still needs
    // 1 star but has 0 candidates left. This is a public-rules contradiction.
    const allRow0 = new Set(Array.from({ length: queenBoard.size }, (_, c) => c))
    const game = { ...createGame(queenBoard), marks: allRow0 }
    const result = publicHint(game)
    expect(result.kind).toBe('conflict')
    if (result.kind !== 'conflict') return
    expect(result.message).toContain('crosses have ruled out too many cells')
    expect(result.message).toContain('No hint was charged')
  })

  it('capacity violation names the overfull group, quota, and ALL star cells — not just the first pair', () => {
    // Star Battle board (k=2): place 3 stars in the same region. Two stars
    // are ALLOWED in a 2-star region — the violation is the third. The
    // message must name the region, its quota of 2, and all 3 cells, not
    // imply the first two are mutually incompatible.
    // Find a region and pick 3 non-adjacent cells within it.
    const regionId = 0
    const regionCells = starBoard.cellsOfRegion(regionId)
    // Pick the first 3 cells that are pairwise non-adjacent.
    const picked: number[] = []
    for (const cell of regionCells) {
      if (picked.every((other) => {
        const a = starBoard.coords(cell)
        const b = starBoard.coords(other)
        return Math.abs(a.row - b.row) > 1 || Math.abs(a.col - b.col) > 1
      })) {
        picked.push(cell)
        if (picked.length === 3) break
      }
    }
    // If we can't find 3 non-adjacent cells in region 0, skip (board-dependent).
    if (picked.length < 3) return
    const game = { ...createGame(starBoard), queens: new Set(picked) }
    const result = publicHint(game)
    expect(result.kind).toBe('conflict')
    if (result.kind !== 'conflict') return
    // The message must name the quota (2) and list all 3 cells.
    expect(result.message).toContain('quota is 2')
    expect(result.message).toContain('3 stars')
    // Must NOT say two specific cells are "incompatible" — two are allowed.
    expect(result.message).not.toContain('cannot both hold')
  })

  it('detects star-induced contradiction with zero marks (adjacency eliminates all candidates)', () => {
    // 3x3 Queens board, one region per row. Place a star at the center
    // (cell 4). It is non-touching (only star) and non-overcapacity
    // (region 1 has capacity 1, one star). But its adjacency eliminates
    // ALL cells of row 0 (cells 0,1,2) and row 2 (cells 6,7,8) — both
    // regions still need 1 star but have 0 candidates. This is a
    // star-induced contradiction with ZERO marks.
    const board = new Board(3, [0, 0, 0, 1, 1, 1, 2, 2, 2], [1, 1, 1], 'queens')
    const game = { ...createGame(board), queens: new Set([4]), marks: new Set<number>() }
    const result = publicHint(game)
    expect(result.kind).toBe('conflict')
    if (result.kind !== 'conflict') return
    // The cause must be star-induced, not cross-induced.
    expect(result.message).toContain('Placed queens have eliminated too many candidates')
    expect(result.message).not.toContain('crosses have ruled out')
    expect(result.message).toContain('No hint was charged')
    // The highlight carries the contradicting group's cells and the placed
    // star — the evidence set, not an arbitrary single cell.
    expect(result.highlight.length).toBeGreaterThan(1)
    expect(result.highlight).toContain(4)
  })

  it('distinguishes star-induced from cross-induced contradictions', () => {
    // Same 3x3 board. First verify star-induced (queen at center, no marks).
    const board = new Board(3, [0, 0, 0, 1, 1, 1, 2, 2, 2], [1, 1, 1], 'queens')
    const starOnly = { ...createGame(board), queens: new Set([4]), marks: new Set<number>() }
    const starResult = publicHint(starOnly)
    expect(starResult.kind).toBe('conflict')
    if (starResult.kind === 'conflict') {
      expect(starResult.message).toContain('Placed queens')
    }
    // Now add a cross that also contributes — the message should still
    // identify stars as the primary cause since the queens-only state
    // already contradicts.
    const withMark = { ...createGame(board), queens: new Set([4]), marks: new Set([0]) }
    const markResult = publicHint(withMark)
    expect(markResult.kind).toBe('conflict')
    if (markResult.kind === 'conflict') {
      // Queens-only state already contradicts, so stars are the cause.
      expect(markResult.message).toContain('Placed queens')
    }
  })
})
