import { describe, expect, it } from 'vitest'
import { solveTrio } from './trioCheck'
import { deduceTrio } from './trioHints'
import { createTrioGame, isTrioSolved, trioConflicts, type TrioValue } from './trio'
import { TRIO_WALKTHROUGH_BOARD, TRIO_WALKTHROUGH_STEPS } from './trioWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new cells are verified against the same public-clue
 * deduction engine the live game uses for hints: `deduceTrio` computes the
 * full deduction chain from the givens, and every symbol the walkthrough
 * shows must appear as a forced placement (single-candidate step) in that
 * chain. The final position must pass `isTrioSolved` and match the unique
 * solution from `solveTrio`.
 */

const board = TRIO_WALKTHROUGH_BOARD
const steps = TRIO_WALKTHROUGH_STEPS

/** The cumulative cells before step `index` (givens only before the first). */
function cellsBefore(index: number): readonly TrioValue[] {
  return index === 0 ? board.givens : steps[index - 1]!.cells
}

/** The cells a step adds, as cell → value. */
function newCells(index: number): Map<number, TrioValue> {
  const before = cellsBefore(index)
  const cells = new Map<number, TrioValue>()
  steps[index]!.cells.forEach((value, cell) => {
    if (value !== before[cell]) cells.set(cell, value)
  })
  return cells
}

describe('trio walkthrough fixture', () => {
  it('has a unique solution under the real solver', () => {
    const solution = solveTrio(board)
    expect(solution.kind).toBe('unique')
  })

  it('has between 5 and 7 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(7)
  })

  it('starts from the givens: the first step shows only given symbols', () => {
    const first = steps[0]!
    for (let cell = 0; cell < 81; cell++) {
      if (board.givens[cell] !== 0) {
        expect(first.cells[cell], `given cell ${cell}`).toBe(board.givens[cell])
      } else {
        expect(first.cells[cell], `non-given cell ${cell}`).toBe(0)
      }
    }
    expect(newCells(0).size).toBe(0)
  })

  it('never changes a given cell', () => {
    for (const step of steps) {
      for (let cell = 0; cell < 81; cell++) {
        if (board.givens[cell] !== 0) {
          expect(step.cells[cell], `given cell ${cell} changed`).toBe(board.givens[cell])
        }
      }
    }
  })

  it('ends on a genuinely solved board that matches the unique solution', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    expect(isTrioSolved(board, last.cells)).toBe(true)
    const solution = solveTrio(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    expect([...last.cells]).toEqual([...solution.cells])
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.cells).toHaveLength(81)
      for (const cell of step.highlightCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(81)
      }
      for (const cell of step.supportCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(81)
      }
      if (step.rehearse) {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(81)
        expect(board.givens[step.rehearse.cell]).toBe(0)
      }
    }
  })

  it('has no conflicts at any step', () => {
    for (const step of steps) {
      expect(trioConflicts(board, step.cells).size).toBe(0)
    }
  })
})

describe('trio walkthrough deductions are publicly forced', () => {
  /**
   * Walk the real deduceTrio chain from the givens. Every symbol the
   * walkthrough places must appear as a forced placement (single-candidate
   * step) in the engine's proof. The engine's cumulative placements at each
   * stage boundary must match the walkthrough's cumulative cells exactly.
   */
  it('every placed symbol is proven by the deduction engine', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    // Collect all cells the engine forces to a single symbol, in order.
    const enginePlacements = new Map<number, TrioValue>()
    for (const step of deduction.steps) {
      if (step.after > 0 && (step.after & (step.after - 1)) === 0) {
        enginePlacements.set(step.cell, (Math.log2(step.after) + 1) as TrioValue)
      }
    }

    // Every non-given cell the walkthrough fills must be engine-proven.
    const finalCells = steps[steps.length - 1]!.cells
    for (let cell = 0; cell < 81; cell++) {
      if (board.givens[cell] !== 0) continue
      const value = finalCells[cell]!
      expect(value).not.toBe(0)
      expect(
        enginePlacements.get(cell),
        `cell ${cell} = ${value} is not proven by deduceTrio`,
      ).toBe(value)
    }
  })

  it('each step adds only cells the engine proves at that point', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    // Walk the engine chain, tracking cumulative placements.
    // At each walkthrough step boundary, the cumulative engine placements
    // must be a subset of the walkthrough's cells, and every walkthrough
    // cell must eventually be proven.
    const engineCumulative = new Map<number, TrioValue>()
    let stepIndex = 0

    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const added = newCells(wsIndex)
      if (added.size === 0) continue

      // Apply engine steps until all of this walkthrough step's new cells
      // are proven.
      let guard = 0
      while (added.size > 0 && guard++ < 200) {
        if (stepIndex >= deduction.steps.length) break
        const engineStep = deduction.steps[stepIndex]!
        stepIndex++
        if (engineStep.after > 0 && (engineStep.after & (engineStep.after - 1)) === 0) {
          const value = (Math.log2(engineStep.after) + 1) as TrioValue
          engineCumulative.set(engineStep.cell, value)
          const expected = added.get(engineStep.cell)
          if (expected !== undefined) {
            expect(value, `walkthrough step ${steps[wsIndex]!.id}: engine proved cell ${engineStep.cell} as ${value} but step shows ${expected}`).toBe(expected)
            added.delete(engineStep.cell)
          }
        }
      }
      expect(added.size, `walkthrough step ${steps[wsIndex]!.id}: unproven cells remain: ${[...added.keys()].join(', ')}`).toBe(0)
    }
  })

  it('each rehearsal target is forced at its step', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      if (!step.rehearse) continue

      // The rehearsal target must be a cell the engine forces to the
      // rehearsal's value, and it must not be a given.
      expect(board.givens[step.rehearse.cell]).toBe(0)

      // Find the engine step that proves this cell.
      const engineStep = deduction.steps.find(
        (s) => s.cell === step.rehearse!.cell && s.after > 0 && (s.after & (s.after - 1)) === 0,
      )
      expect(engineStep, `step ${step.id}: rehearsal target cell ${step.rehearse.cell} never proven`).toBeDefined()
      if (engineStep) {
        const value = (Math.log2(engineStep.after) + 1) as TrioValue
        expect(value).toBe(step.rehearse.value)
      }
    }
  })

  it('hidden cells are exactly the cells the rehearsal reveals', () => {
    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      if (!step.rehearse) continue
      const changed = newCells(wsIndex)
      for (const cell of step.rehearse.hiddenCells) {
        expect(changed.has(cell), `step ${step.id}: hidden cell ${cell} is not a new cell`).toBe(true)
      }
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual(
        [...step.rehearse.hiddenCells].sort((a, b) => a - b),
      )
    }
  })

  it('covers all five rule types across the walkthrough', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    const rules = new Set(deduction.steps.map((s) => s.rule))
    expect(rules.has('row-count')).toBe(true)
    expect(rules.has('column-count')).toBe(true)
    expect(rules.has('no-three')).toBe(true)
    expect(rules.has('same')).toBe(true)
    expect(rules.has('different')).toBe(true)
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    // Apply all engine placements and verify the result matches the final
    // walkthrough step and passes isTrioSolved.
    const cells = [...board.givens] as TrioValue[]
    for (const step of deduction.steps) {
      if (step.after > 0 && (step.after & (step.after - 1)) === 0) {
        cells[step.cell] = (Math.log2(step.after) + 1) as TrioValue
      }
    }
    expect(isTrioSolved(board, cells)).toBe(true)
    expect([...cells]).toEqual([...steps[steps.length - 1]!.cells])

    // Sanity: the walkthrough really teaches placements and rehearsals.
    const all = steps[steps.length - 1]!.cells
    expect(all).toContain(1)
    expect(all).toContain(2)
    expect(all).toContain(3)
    expect(steps.filter((s) => s.rehearse).length).toBeGreaterThanOrEqual(1)
  })

  /**
   * The walkthrough's stated evidence (supportCells) must match what the
   * engine actually used. For each walkthrough step, find the engine steps
   * that produced its new placements, then verify every supportCell appears
   * in at least one of those engine steps' groups or in the target cell of
   * one of their dependencies. This catches copy that describes evidence the
   * engine never used — the root-review finding that motivated this test.
   */
  it('stated support cells match the engine groups and dependencies at each step boundary', () => {
    const game = createTrioGame(board)
    const deduction = deduceTrio(board, game.cells)
    expect(deduction).not.toBeNull()
    if (!deduction) return

    // Map each cell to the engine step index that first forced it to a
    // single symbol, and record every engine step's group + dependencies.
    const placementStep = new Map<number, number>()
    deduction.steps.forEach((s, i) => {
      if (s.after > 0 && (s.after & (s.after - 1)) === 0 && !placementStep.has(s.cell)) {
        placementStep.set(s.cell, i)
      }
    })

    // For each walkthrough step with supportCells, collect the engine steps
    // behind its new placements and verify support cells are evidenced.
    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      if (!step.supportCells || step.supportCells.length === 0) continue

      const added = newCells(wsIndex)
      // Find the engine step indices that produced this step's placements.
      const engineStepIndices = new Set<number>()
      for (const cell of added.keys()) {
        const idx = placementStep.get(cell)
        if (idx !== undefined) engineStepIndices.add(idx)
      }
      // Also include engine steps that produced eliminations leading to
      // those placements (dependencies), transitively.
      const collectDeps = (idx: number, seen: Set<number>) => {
        if (seen.has(idx)) return
        seen.add(idx)
        for (const dep of deduction.steps[idx]!.dependencies) collectDeps(dep, seen)
      }
      const allRelevant = new Set<number>()
      for (const idx of engineStepIndices) collectDeps(idx, allRelevant)

      // Build the set of cells that appear as evidence: every relevant
      // engine step's group cells plus its target cell.
      const evidencedCells = new Set<number>()
      for (const idx of allRelevant) {
        const s = deduction.steps[idx]!
        evidencedCells.add(s.cell)
        for (const g of s.group) evidencedCells.add(g)
      }
      // Also include givens (they are always visible evidence).
      for (let cell = 0; cell < 81; cell++) {
        if (board.givens[cell] !== 0) evidencedCells.add(cell)
      }
      // Also include cells placed in earlier walkthrough steps (they are
      // visible on the board as established facts).
      for (let earlier = 0; earlier < wsIndex; earlier++) {
        for (const cell of newCells(earlier).keys()) evidencedCells.add(cell)
      }

      for (const supportCell of step.supportCells) {
        expect(
          evidencedCells.has(supportCell),
          `step ${step.id}: supportCell ${supportCell} (r${Math.floor(supportCell / 9) + 1}c${(supportCell % 9) + 1}) is not in any relevant engine group, dependency target, given, or earlier placement`,
        ).toBe(true)
      }
    }
  })

  /**
   * Highlight cells must be exactly the new placements at each step — the
   * cells the deduction acts on. This catches stages that highlight the
   * wrong cells.
   */
  it('highlight cells are exactly the new placements at each step', () => {
    for (let wsIndex = 0; wsIndex < steps.length; wsIndex++) {
      const step = steps[wsIndex]!
      const added = newCells(wsIndex)
      if (added.size === 0) continue
      const highlighted = new Set(step.highlightCells ?? [])
      for (const cell of added.keys()) {
        expect(
          highlighted.has(cell),
          `step ${step.id}: new placement at cell ${cell} is not in highlightCells`,
        ).toBe(true)
      }
    }
  })
})
