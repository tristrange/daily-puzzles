import { describe, expect, it } from 'vitest'
import { solveTracks } from './tracksCheck'
import { applyRouteStroke, extendRoutePath } from './trackRoute'
import { findTrackHint, applyTrackHint } from './trackHints'
import { CROSS, createTracksGame, isTracksSolved, MAYBE, type TracksGame } from './tracksGame'
import { TRACKS_WALKTHROUGH_GRID, TRACKS_WALKTHROUGH_STEPS } from './tracksWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new marks are verified against the same public-clue
 * deduction engine the live game uses for hints: from the board state reached
 * by the earlier steps, `findTrackHint` must be able to prove exactly the
 * marks this step adds — no more, no fewer, and nothing from the solution.
 */

const grid = TRACKS_WALKTHROUGH_GRID
const steps = TRACKS_WALKTHROUGH_STEPS

/** The cumulative pieces before step `index` (givens before the first step). */
function piecesBefore(index: number): readonly number[] {
  return index === 0 ? grid.givens : steps[index - 1]!.pieces
}

/** The marks a step adds, as cell → value. */
function newMarks(index: number): Map<number, number> {
  const before = piecesBefore(index)
  const marks = new Map<number, number>()
  steps[index]!.pieces.forEach((value, cell) => {
    if (value !== before[cell]) marks.set(cell, value)
  })
  return marks
}

describe('tracks walkthrough fixture', () => {
  it('has a unique solution under the real solver', () => {
    const solution = solveTracks(grid)
    expect(solution.kind).toBe('unique')
  })

  it('has between 4 and 6 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(4)
    expect(steps.length).toBeLessThanOrEqual(6)
  })

  it('starts unplayed: the first step shows only the required givens', () => {
    expect(steps[0]!.pieces).toEqual(grid.givens)
    expect(newMarks(0).size).toBe(0)
  })

  it('ends on a genuinely solved board that matches the unique solution', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    const game: TracksGame = { grid, pieces: last.pieces }
    expect(isTracksSolved(game)).toBe(true)
    const solution = solveTracks(grid)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    // Crosses are working notes; every other cell must equal the solution.
    last.pieces.forEach((value, cell) => {
      if (value === CROSS) return
      expect(value, `cell ${cell}`).toBe(solution.pieces[cell])
    })
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.pieces).toHaveLength(grid.cellCount)
      for (const cell of step.highlightCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(grid.cellCount)
      }
      if (step.rehearse?.kind === 'tap') {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(grid.cellCount)
      }
      if (step.rehearse?.kind === 'drag') {
        for (const cell of step.rehearse.path) {
          expect(cell).toBeGreaterThanOrEqual(0)
          expect(cell).toBeLessThan(grid.cellCount)
        }
      }
    }
  })
})

describe('tracks walkthrough deductions are publicly forced', () => {
  it('each step adds exactly the marks the hint engine proves at that point', () => {
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      if (marks.size === 0) continue
      let game: TracksGame = { grid, pieces: [...piecesBefore(index)] }
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const result = findTrackHint(game)
        expect(result.kind, `step ${steps[index]!.id}: engine stalled with ${marks.size} marks unproven`).toBe('hint')
        if (result.kind !== 'hint') break
        const hint = result.hint
        expect(marks.get(hint.cell), `step ${steps[index]!.id}: engine proved cell ${hint.cell} outside this step`).toBe(hint.brush)
        marks.delete(hint.cell)
        game = applyTrackHint(game, hint)
      }
      expect(marks.size, `step ${steps[index]!.id}: unproven marks remain`).toBe(0)
      // The cumulative state after the step must match the declared pieces.
      expect(game.pieces).toEqual(steps[index]!.pieces)
    }
  })

  it('the tap rehearsal target is forced at its step', () => {
    const index = steps.findIndex((s) => s.rehearse?.kind === 'tap')
    expect(index).toBeGreaterThanOrEqual(0)
    const step = steps[index]!
    if (step.rehearse?.kind !== 'tap') return
    // Walk the engine from the pre-step state: only this step's own marks may
    // precede the rehearsal target, and the target's value must match.
    const marks = newMarks(index)
    let game: TracksGame = { grid, pieces: [...piecesBefore(index)] }
    let found = false
    for (let guard = 0; guard < 100 && !found; guard++) {
      const result = findTrackHint(game)
      if (result.kind !== 'hint') break
      if (result.hint.cell === step.rehearse.cell) {
        expect(result.hint.brush).toBe(step.rehearse.value)
        found = true
        break
      }
      expect(marks.get(result.hint.cell), `step ${step.id}: engine proved cell ${result.hint.cell} outside this step before the rehearsal target`).toBe(result.hint.brush)
      marks.delete(result.hint.cell)
      game = applyTrackHint(game, result.hint)
    }
    expect(found, `step ${step.id}: rehearsal target never proved`).toBe(true)
  })

  it('the drag rehearsal path lays exactly the forced pieces with the real route logic', () => {
    const index = steps.findIndex((s) => s.rehearse?.kind === 'drag')
    expect(index).toBeGreaterThanOrEqual(0)
    const step = steps[index]!
    if (step.rehearse?.kind !== 'drag') return
    const before: TracksGame = { grid, pieces: [...piecesBefore(index)] }

    // The production path extension walks the whole taught path.
    let path: readonly number[] = [step.rehearse.path[0]!]
    for (const cell of step.rehearse.path.slice(1)) path = extendRoutePath(before, path, cell)
    expect(path).toEqual(step.rehearse.path)

    // The production stroke commit yields exactly this step's pieces.
    const stroked = applyRouteStroke(before, step.rehearse.path)
    expect(stroked.pieces).toEqual(step.pieces)
    expect(isTracksSolved(stroked)).toBe(true)

    // Every hidden cell's revealed value is what the drag actually produces.
    for (const cell of step.rehearse.hiddenCells) {
      expect(step.pieces[cell]).toBe(stroked.pieces[cell])
      expect(step.pieces[cell]).not.toBe(piecesBefore(index)[cell])
    }
  })

  it('the drag rehearsal ends on a given, so no provisional endpoint piece is guessed', () => {
    const step = steps.find((s) => s.rehearse?.kind === 'drag')
    if (step?.rehearse?.kind !== 'drag') throw new Error('expected a drag rehearsal')
    const last = step.rehearse.path[step.rehearse.path.length - 1]!
    expect(grid.givens[last]).not.toBe(0)
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    // Walking the engine from the empty board must reproduce every step's
    // cumulative pieces in order — the walkthrough adds nothing the public
    // clues did not already force.
    let game = createTracksGame(grid)
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const result = findTrackHint(game)
        if (result.kind !== 'hint') break
        marks.delete(result.hint.cell)
        game = applyTrackHint(game, result.hint)
      }
      expect(game.pieces).toEqual(steps[index]!.pieces)
    }
    expect(isTracksSolved(game)).toBe(true)
    // Sanity: the walkthrough really uses both note types and real pieces.
    const everyPiece = steps.flatMap((s) => s.pieces)
    expect(everyPiece).toContain(CROSS)
    expect(everyPiece).toContain(MAYBE)
    expect(everyPiece.some((v) => v >= 1 && v <= 6)).toBe(true)
  })
})
