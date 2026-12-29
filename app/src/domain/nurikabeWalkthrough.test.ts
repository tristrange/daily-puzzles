import { describe, expect, it } from 'vitest'
import { solveNurikabe } from './nurikabeSolve'
import { nextNurikabeDeduction } from './nurikabeHints'
import { createNurikabeGame, editNurikabeCell, isNurikabeSolved, type NurikabeGame, type NurikabeMark } from './nurikabe'
import { NURIKABE_WALKTHROUGH_BOARD, NURIKABE_WALKTHROUGH_STEPS } from './nurikabeWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new marks are verified against the same public-clue
 * deduction engine the live game uses for hints: from the board state reached
 * by the earlier steps, `nextNurikabeDeduction` must be able to prove exactly
 * the marks this step adds — no more, no fewer, and nothing from the solution.
 */

const board = NURIKABE_WALKTHROUGH_BOARD
const steps = NURIKABE_WALKTHROUGH_STEPS
const size = board.size

/** The cumulative marks before step `index` (initial game before the first). */
function marksBefore(index: number): NurikabeGame {
  return index === 0 ? createNurikabeGame(board) : steps[index - 1]!.marks
}

/** The marks a step adds, as cell → value. */
function newMarks(index: number): Map<number, NurikabeMark> {
  const before = marksBefore(index)
  const marks = new Map<number, NurikabeMark>()
  steps[index]!.marks.forEach((value, cell) => {
    if (value !== before[cell]) marks.set(cell, value)
  })
  return marks
}

describe('nurikabe walkthrough fixture', () => {
  it('has a unique solution under the real solver', () => {
    const solution = solveNurikabe(board)
    expect(solution.kind).toBe('unique')
  })

  it('has between 5 and 8 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(8)
  })

  it('starts unplayed: the first step shows only the fixed clue cells as land', () => {
    const first = steps[0]!
    const initial = createNurikabeGame(board)
    expect([...first.marks]).toEqual([...initial])
    expect(newMarks(0).size).toBe(0)
  })

  it('never changes a clue cell', () => {
    for (const step of steps) {
      for (let cell = 0; cell < size * size; cell++) {
        if (board.clues[cell]! > 0) {
          expect(step.marks[cell], `clue cell ${cell}`).toBe(2)
        }
      }
    }
  })

  it('ends on a genuinely solved board that matches the unique solution', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    expect(isNurikabeSolved(board, last.marks)).toBe(true)
    const solution = solveNurikabe(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    expect([...last.marks]).toEqual([...solution.cells])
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
      for (const cell of step.supportCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(size * size)
      }
      if (step.rehearse) {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(size * size)
        expect(board.clues[step.rehearse.cell]).toBe(0)
      }
    }
  })
})

describe('nurikabe walkthrough deductions are publicly forced', () => {
  it('each step adds exactly the marks the hint engine proves at that point', () => {
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      if (marks.size === 0) continue
      let game: NurikabeGame = [...marksBefore(index)]
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const hint = nextNurikabeDeduction(board, game)
        expect(hint, `step ${steps[index]!.id}: engine stalled with ${marks.size} marks unproven`).not.toBeNull()
        if (!hint || hint.kind !== 'deduction') break
        expect(marks.get(hint.cell), `step ${steps[index]!.id}: engine proved cell ${hint.cell} outside this step`).toBe(hint.value)
        marks.delete(hint.cell)
        game = editNurikabeCell(board, game, hint.cell, hint.value)
      }
      expect(marks.size, `step ${steps[index]!.id}: unproven marks remain`).toBe(0)
      expect([...game]).toEqual([...steps[index]!.marks])
    }
  })

  it('each rehearsal target is forced at its step', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const marks = newMarks(index)
      let game: NurikabeGame = [...marksBefore(index)]
      let found = false
      for (let guard = 0; guard < 100 && !found; guard++) {
        const hint = nextNurikabeDeduction(board, game)
        if (!hint || hint.kind !== 'deduction') break
        if (hint.cell === step.rehearse.cell) {
          expect(hint.value).toBe(step.rehearse.value)
          found = true
          break
        }
        expect(marks.get(hint.cell), `step ${step.id}: engine proved cell ${hint.cell} outside this step before the rehearsal target`).toBe(hint.value)
        marks.delete(hint.cell)
        game = editNurikabeCell(board, game, hint.cell, hint.value)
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
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual(
        [...step.rehearse.hiddenCells].sort((a, b) => a - b),
      )
    }
  })

  it('covers the core rule types across the walkthrough', () => {
    let game = createNurikabeGame(board)
    const rules = new Set<string>()
    for (let guard = 0; guard < 200; guard++) {
      if (isNurikabeSolved(board, game)) break
      const hint = nextNurikabeDeduction(board, game)
      if (!hint || hint.kind !== 'deduction') break
      rules.add(hint.rule)
      game = editNurikabeCell(board, game, hint.cell, hint.value)
    }
    expect(rules.has('completed-island')).toBe(true)
    expect(rules.has('separate-islands')).toBe(true)
    expect(rules.has('island-expansion')).toBe(true)
    expect(rules.has('unreachable')).toBe(true)
    expect(rules.has('sea-square')).toBe(true)
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    let game = createNurikabeGame(board)
    for (let index = 0; index < steps.length; index++) {
      const marks = newMarks(index)
      let guard = 0
      while (marks.size > 0 && guard++ < 100) {
        const hint = nextNurikabeDeduction(board, game)
        if (!hint || hint.kind !== 'deduction') break
        marks.delete(hint.cell)
        game = editNurikabeCell(board, game, hint.cell, hint.value)
      }
      expect([...game]).toEqual([...steps[index]!.marks])
    }
    expect(isNurikabeSolved(board, game)).toBe(true)
    // Sanity: the walkthrough really teaches sea, land and rehearsal taps.
    const all = steps[steps.length - 1]!.marks
    expect(all).toContain(1)
    expect(all).toContain(2)
    expect(steps.filter((s) => s.rehearse).length).toBeGreaterThanOrEqual(1)
  })

  /**
   * The walkthrough's stated evidence (supportCells) must match what the
   * engine actually used. For each walkthrough step, walk the engine chain
   * to the point where that step's marks are proven, collecting every
   * hint's support cells along the way. Every supportCell the walkthrough
   * declares must appear in at least one relevant engine hint's support.
   */
  it('stated support cells match the engine supports at each step boundary', () => {
    // Walk the full engine chain, recording each hint and the game state
    // before it was applied.
    const chain: { cell: number; value: number; support: readonly number[]; gameBefore: NurikabeGame }[] = []
    let walkGame = createNurikabeGame(board)
    for (let guard = 0; guard < 200; guard++) {
      if (isNurikabeSolved(board, walkGame)) break
      const hint = nextNurikabeDeduction(board, walkGame)
      if (!hint || hint.kind !== 'deduction') break
      chain.push({ cell: hint.cell, value: hint.value, support: hint.support, gameBefore: [...walkGame] })
      walkGame = editNurikabeCell(board, walkGame, hint.cell, hint.value)
    }

    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      if (!step.supportCells || step.supportCells.length === 0) continue

      const added = newMarks(wsIndex)
      // Find the chain entries that produced this step's new marks.
      const relevantSupports = new Set<number>()
      for (const entry of chain) {
        if (added.has(entry.cell)) {
          for (const s of entry.support) relevantSupports.add(s)
          relevantSupports.add(entry.cell)
        }
      }
      // Also include clue cells (always visible evidence) and cells marked
      // in earlier walkthrough steps (visible on the board).
      for (let cell = 0; cell < size * size; cell++) {
        if (board.clues[cell]! > 0) relevantSupports.add(cell)
      }
      for (let earlier = 0; earlier < wsIndex; earlier++) {
        for (const cell of newMarks(earlier).keys()) relevantSupports.add(cell)
      }

      for (const supportCell of step.supportCells) {
        expect(
          relevantSupports.has(supportCell),
          `step ${step.id}: supportCell ${supportCell} (r${Math.floor(supportCell / size) + 1}c${(supportCell % size) + 1}) is not in any relevant engine support, clue, or earlier mark`,
        ).toBe(true)
      }
    }
  })

  /**
   * Highlight cells must include every new mark at each step — the cells
   * the deduction acts on.
   */
  it('highlight cells include every new mark at each step', () => {
    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      const added = newMarks(wsIndex)
      if (added.size === 0) continue
      const highlighted = new Set(step.highlightCells ?? [])
      for (const cell of added.keys()) {
        expect(
          highlighted.has(cell),
          `step ${step.id}: new mark at cell ${cell} is not in highlightCells`,
        ).toBe(true)
      }
    }
  })
})
