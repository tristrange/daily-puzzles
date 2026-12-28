import { describe, expect, it } from 'vitest'
import { solveTents } from './tentsCheck'
import { findTentsHint } from './tentsHints'
import { editTent, isTentsSolved, tentsNeighbours, type TentsGame, type TentsMark } from './tents'
import { TENTS_WALKTHROUGH_BOARD, TENTS_WALKTHROUGH_STEPS } from './tentsWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new marks are verified against the same public-clue
 * deduction engine the live game uses for hints: from the board state reached
 * by the earlier steps, `findTentsHint` must be able to prove exactly the
 * marks this step adds — no more, no fewer, and nothing from the solution.
 * Pairing claims are only allowed where the engine proved them, and are
 * re-verified here from the board state.
 */

const board = TENTS_WALKTHROUGH_BOARD
const steps = TENTS_WALKTHROUGH_STEPS
const size = board.size

/** The cumulative marks before step `index` (empty board before the first). */
function marksBefore(index: number): readonly TentsMark[] {
  return index === 0 ? Array<TentsMark>(size * size).fill(0) : steps[index - 1]!.marks
}

/** The marks a step adds, as cell → value. */
function newMarks(index: number): Map<number, TentsMark> {
  const before = marksBefore(index)
  const marks = new Map<number, TentsMark>()
  steps[index]!.marks.forEach((value, cell) => {
    if (value !== before[cell]) marks.set(cell, value)
  })
  return marks
}

/** Open cells where `tree`'s tent could still go at this state (the engine's own candidate rule). */
function treeCandidates(game: TentsGame, tree: number): number[] {
  return tentsNeighbours(board, tree).filter(
    (cell) =>
      game[cell] === 0 &&
      !board.trees.includes(cell) &&
      !tentsNeighbours(board, cell, true).some((other) => game[other] === 1),
  )
}

describe('tents walkthrough fixture', () => {
  it('has a unique tent placement under the real solver', () => {
    const solution = solveTents(board)
    expect(solution.kind).toBe('unique')
  })

  it('has between 4 and 6 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(4)
    expect(steps.length).toBeLessThanOrEqual(6)
  })

  it('starts unplayed: the first step shows only the trees', () => {
    expect(steps[0]!.marks.every((mark) => mark === 0)).toBe(true)
    expect(newMarks(0).size).toBe(0)
  })

  it('never marks a tree cell', () => {
    for (const step of steps) {
      for (const tree of board.trees) expect(step.marks[tree], `tree cell ${tree}`).toBe(0)
    }
  })

  it('ends on a genuinely solved board that matches the unique placement', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    expect(isTentsSolved(board, last.marks)).toBe(true)
    const solution = solveTents(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    const tents = last.marks.flatMap((mark, cell) => (mark === 1 ? [cell] : []))
    expect(new Set(tents)).toEqual(solution.tents)
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.marks).toHaveLength(size * size)
      for (const cell of step.highlightCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(size * size)
      }
      if (step.rehearse) {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(size * size)
        expect(board.trees).not.toContain(step.rehearse.cell)
      }
    }
  })
})

describe('tents walkthrough deductions are publicly forced', () => {
  it('each step adds exactly the marks the hint engine proves at that point', () => {
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      if (marks.size === 0) continue
      let game: TentsGame = [...marksBefore(index)]
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const result = findTentsHint(board, game)
        expect(result.kind, `step ${steps[index]!.id}: engine stalled with ${marks.size} marks unproven`).toBe('hint')
        if (result.kind !== 'hint') break
        const hint = result.hint
        expect(marks.get(hint.cell), `step ${steps[index]!.id}: engine proved cell ${hint.cell} outside this step`).toBe(hint.value)
        marks.delete(hint.cell)
        game = editTent(board, game, hint.cell, hint.value)
      }
      expect(marks.size, `step ${steps[index]!.id}: unproven marks remain`).toBe(0)
      expect(game).toEqual(steps[index]!.marks)
    }
  })

  it('each rehearsal target is forced at its step', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      // Walk the engine from the pre-step state: only this step's own marks
      // may precede the rehearsal target, and the target's value must match.
      // (Consequence marks — the grass ring around a tent — depend on the
      // rehearsal move, so they cannot be applied before it.)
      const marks = newMarks(index)
      let game: TentsGame = [...marksBefore(index)]
      let found = false
      for (let guard = 0; guard < 100 && !found; guard++) {
        const result = findTentsHint(board, game)
        if (result.kind !== 'hint') break
        if (result.hint.cell === step.rehearse.cell) {
          expect(result.hint.value).toBe(step.rehearse.value)
          found = true
          break
        }
        expect(marks.get(result.hint.cell), `step ${step.id}: engine proved cell ${result.hint.cell} outside this step before the rehearsal target`).toBe(result.hint.value)
        marks.delete(result.hint.cell)
        game = editTent(board, game, result.hint.cell, result.hint.value)
      }
      expect(found, `step ${step.id}: rehearsal target never proved`).toBe(true)
    }
  })

  it('hidden cells are exactly the marks the rehearsal reveals', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const changed = newMarks(index)
      for (const cell of step.rehearse.hiddenCells) {
        expect(changed.has(cell), `step ${step.id}: hidden cell ${cell} is not a new mark`).toBe(true)
      }
      // Every new mark at a rehearsal step is hidden until the tap: the
      // learner sees the consequence of their own move, not a pre-filled board.
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual([...step.rehearse.hiddenCells].sort((a, b) => a - b))
    }
  })

  it('claims a tree-tent pairing only where the engine proved it', () => {
    const claimed = steps.filter((s) => s.pairing)
    expect(claimed).toHaveLength(1)
    for (const step of claimed) {
      const { tent, tree } = step.pairing!
      const index = steps.indexOf(step)
      // The tree is orthogonally adjacent to the tent…
      expect(tentsNeighbours(board, tree)).toContain(tent)
      // …and at the state before this step, that cell was the tree's only
      // possible tent cell — the proof the prose relies on.
      const before: TentsGame = [...marksBefore(index)]
      expect(treeCandidates(before, tree)).toEqual([tent])
      // The engine itself names this rule at this state.
      const result = findTentsHint(board, before)
      expect(result.kind).toBe('hint')
      if (result.kind === 'hint') {
        expect(result.hint.cell).toBe(tent)
        expect(result.hint.reason).toContain('only one possible neighbouring tent cell')
      }
    }
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    let game: TentsGame = Array<TentsMark>(size * size).fill(0)
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const result = findTentsHint(board, game)
        if (result.kind !== 'hint') break
        marks.delete(result.hint.cell)
        game = editTent(board, game, result.hint.cell, result.hint.value)
      }
      expect(game).toEqual(steps[index]!.marks)
    }
    expect(isTentsSolved(board, game)).toBe(true)
    // Sanity: the walkthrough really teaches tents, grass and both rehearsal taps.
    const all = steps[steps.length - 1]!.marks
    expect(all).toContain(1)
    expect(all).toContain(2)
    expect(steps.filter((s) => s.rehearse).length).toBeGreaterThanOrEqual(1)
  })
})
