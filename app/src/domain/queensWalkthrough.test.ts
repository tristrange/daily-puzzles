import { describe, expect, it } from 'vitest'
import { solveMarks } from './checkedHints'
import { firstHint } from './hints'
import {
  cellsEliminated,
  createGame,
  isSolved,
  setCell,
  type CellState,
  type GameState,
} from './game'
import {
  QUEENS_WALKTHROUGH_BOARD,
  QUEENS_WALKTHROUGH_STEPS,
} from './queensWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new cells are verified against the same public-clue
 * deduction engine the live game uses for hints: from the board state reached
 * by the earlier steps, `firstHint` must be able to prove each new queen or
 * cross — or, for crosses that follow a queen placement, `cellsEliminated`
 * must cover them (the auto-mark behaviour the live game shows).
 */

const board = QUEENS_WALKTHROUGH_BOARD
const steps = QUEENS_WALKTHROUGH_STEPS
const size = board.size

/** The cumulative cells before step `index` (empty board before the first). */
function cellsBefore(index: number): readonly CellState[] {
  return index === 0 ? Array<CellState>(size * size).fill('empty') : steps[index - 1]!.cells
}

/** The cells a step adds, as cell → value. */
function newCells(index: number): Map<number, CellState> {
  const before = cellsBefore(index)
  const cells = new Map<number, CellState>()
  steps[index]!.cells.forEach((value, cell) => {
    if (value !== before[cell]) cells.set(cell, value)
  })
  return cells
}

/** Build a GameState from a cell-state array. */
function gameFromCells(cells: readonly CellState[]): GameState {
  let game = createGame(board)
  cells.forEach((state, cell) => {
    if (state !== 'empty') game = setCell(game, cell, state)
  })
  return game
}

describe('queens walkthrough fixture', () => {
  it('has a unique queen placement under the real solver', () => {
    const solution = solveMarks(board)
    expect(solution.kind).toBe('unique')
  })

  it('has between 5 and 7 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(7)
  })

  it('starts unplayed: the first step shows an empty board', () => {
    expect(steps[0]!.cells.every((cell) => cell === 'empty')).toBe(true)
    expect(newCells(0).size).toBe(0)
  })

  it('ends on a genuinely solved board that matches the unique placement', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    const game = gameFromCells(last.cells)
    expect(isSolved(game)).toBe(true)
    const solution = solveMarks(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    expect(game.queens).toEqual(solution.cells)
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.cells).toHaveLength(size * size)
      for (const cell of step.highlightCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(size * size)
      }
      if (step.rehearse) {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(size * size)
      }
    }
  })
})

describe('queens walkthrough deductions are publicly forced', () => {
  it('each step adds only cells the hint engine or auto-mark proves', () => {
    for (let index = 0; index < steps.length; index++) {
      const added = newCells(index)
      if (added.size === 0) continue
      let game = gameFromCells(cellsBefore(index))
      const remaining = new Map(added)
      let guard = 0
      // Apply hint-engine proofs until they stall, then check any leftover
      // crosses are auto-mark eliminations from placed queens.
      while (guard++ < 200) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        const expected = remaining.get(hint.cell)
        if (expected === undefined) break
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        expect(expected, `step ${steps[index]!.id}: engine proved cell ${hint.cell} as ${hintValue} but step shows ${expected}`).toBe(hintValue)
        remaining.delete(hint.cell)
        game = setCell(game, hint.cell, hintValue)
      }
      // Any remaining new cells must be crosses covered by cellsEliminated
      // from a queen placed in this step or an earlier one.
      for (const [cell, value] of remaining) {
        expect(value, `step ${steps[index]!.id}: unproven non-cross at cell ${cell}`).toBe('mark')
        const covered = [...game.queens].some((queen) =>
          cellsEliminated(board, queen).includes(cell),
        )
        expect(covered, `step ${steps[index]!.id}: cross at cell ${cell} is neither engine-proven nor auto-mark-covered`).toBe(true)
      }
    }
  })

  it('each rehearsal target is forced at its step', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const added = newCells(index)
      let game = gameFromCells(cellsBefore(index))
      let found = false
      for (let guard = 0; guard < 200 && !found; guard++) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        if (hint.cell === step.rehearse.cell) {
          const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
          expect(hintValue).toBe(step.rehearse.value)
          found = true
          break
        }
        // Only this step's own cells may precede the rehearsal target.
        const expected = added.get(hint.cell)
        expect(expected, `step ${step.id}: engine proved cell ${hint.cell} outside this step before the rehearsal target`).toBeDefined()
        added.delete(hint.cell)
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        game = setCell(game, hint.cell, hintValue)
      }
      expect(found, `step ${step.id}: rehearsal target never proved`).toBe(true)
    }
  })

  it('hidden cells are exactly the cells the rehearsal reveals', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const changed = newCells(index)
      for (const cell of step.rehearse.hiddenCells) {
        expect(changed.has(cell), `step ${step.id}: hidden cell ${cell} is not a new cell`).toBe(true)
      }
      // Every new cell at a rehearsal step is hidden until the tap: the
      // learner sees the consequence of their own move, not a pre-filled board.
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual(
        [...step.rehearse.hiddenCells].sort((a, b) => a - b),
      )
    }
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    let game = createGame(board)
    for (let index = 0; index < steps.length; index++) {
      const added = newCells(index)
      let guard = 0
      while (added.size > 0 && guard++ < 200) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        if (!added.has(hint.cell)) break
        added.delete(hint.cell)
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        game = setCell(game, hint.cell, hintValue)
      }
      // Apply any remaining auto-mark crosses from placed queens.
      for (const [cell, value] of added) {
        if (value !== 'mark') continue
        const covered = [...game.queens].some((queen) =>
          cellsEliminated(board, queen).includes(cell),
        )
        if (covered) {
          game = setCell(game, cell, 'mark')
          added.delete(cell)
        }
      }
      expect(added.size, `step ${steps[index]!.id}: unproven cells remain`).toBe(0)
    }
    expect(isSolved(game)).toBe(true)
    // Sanity: the walkthrough really teaches crosses, queens and both rehearsal taps.
    const all = steps[steps.length - 1]!.cells
    expect(all).toContain('queen')
    expect(all).toContain('mark')
    expect(steps.filter((s) => s.rehearse).length).toBeGreaterThanOrEqual(1)
  })
})

describe('queens walkthrough support/highlight cells match engine metadata', () => {
  /**
   * Walk the real firstHint chain from empty. At each stage boundary,
   * verify that the stage's supportCells equal the union of the source
   * groups' cells (minus targets) and highlightCells equal the target
   * cells plus auto-mark eliminations — all derived from actual hint
   * metadata, not hand-coded.
   */
  it('derives support and highlight from actual firstHint sources and targets', () => {
    // Walk the full chain, recording each hint and its auto-marks.
    const chain: { hint: ReturnType<typeof firstHint>; autoMarks: number[] }[] = []
    let walkGame = createGame(board)
    for (let guard = 0; guard < 500; guard++) {
      if (isSolved(walkGame)) break
      const hint = firstHint(board, walkGame.queens, walkGame.marks)
      if (!hint) break
      const autoMarks: number[] = []
      if (hint.action === 'queen') {
        walkGame = setCell(walkGame, hint.cell, 'queen')
        for (const c of cellsEliminated(board, hint.cell)) {
          if (!walkGame.queens.has(c) && !walkGame.marks.has(c)) {
            walkGame = setCell(walkGame, c, 'mark')
            autoMarks.push(c)
          }
        }
      } else {
        walkGame = setCell(walkGame, hint.cell, 'mark')
      }
      chain.push({ hint, autoMarks })
    }

    // Group chain hints by which stage's new cells contain their targets.
    // A hint belongs to the earliest stage whose new cells include its target.
    const stageHints: { hint: ReturnType<typeof firstHint>; autoMarks: number[] }[][] = steps.map(() => [])
    for (const entry of chain) {
      for (let i = 0; i < steps.length; i++) {
        const added = newCells(i)
        if (added.has(entry.hint!.cell)) {
          stageHints[i]!.push(entry)
          break
        }
      }
    }

    // Verify each stage's support and highlight against the engine metadata.
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!
      const hints = stageHints[i]!
      if (hints.length === 0) continue

      const targets = new Set(hints.map((h) => h.hint!.cell))
      const autoMarks = new Set(hints.flatMap((h) => h.autoMarks))

      // Group hints by (rule, sources, homes) signature — hints sharing a
      // signature are instances of the same deduction.
      const signatures = new Map<string, { hint: ReturnType<typeof firstHint>; autoMarks: number[] }[]>()
      for (const entry of hints) {
        const h = entry.hint!
        const key = `${h.rule}|${h.sources.map((g) => `${g[0]}${g[1]}`).sort().join('+')}|${h.homes.map((g) => `${g[0]}${g[1]}`).sort().join('+')}`
        const group = signatures.get(key) ?? []
        group.push(entry)
        signatures.set(key, group)
      }

      // Expected highlight: all targets + auto-marks (always exact).
      const expectedHighlight = new Set([...targets, ...autoMarks])
      const actualHighlight = new Set(step.highlightCells ?? [])
      expect(
        [...actualHighlight].sort((a, b) => a - b),
        `step ${step.id}: highlightCells should be [${[...expectedHighlight].sort((a, b) => a - b).join(', ')}] (targets + auto-marks), got [${[...actualHighlight].sort((a, b) => a - b).join(', ')}]`,
      ).toEqual([...expectedHighlight].sort((a, b) => a - b))

      if (signatures.size === 1) {
        // Single deduction: supportCells must exactly equal the union of
        // source cells minus targets.
        const expectedSupport = new Set<number>()
        for (const { hint } of hints) {
          for (const [kind, index] of hint!.sources) {
            let cells: number[]
            if (kind === 'region') cells = board.cellsOfRegion(index)
            else if (kind === 'row') cells = Array.from({ length: size }, (_, c) => board.index(index, c))
            else cells = Array.from({ length: size }, (_, r) => board.index(r, index))
            for (const c of cells) expectedSupport.add(c)
          }
        }
        for (const t of targets) expectedSupport.delete(t)

        const actualSupport = new Set(step.supportCells ?? [])
        expect(
          [...actualSupport].sort((a, b) => a - b),
          `step ${step.id}: supportCells should be [${[...expectedSupport].sort((a, b) => a - b).join(', ')}] (union of source cells minus targets), got [${[...actualSupport].sort((a, b) => a - b).join(', ')}]`,
        ).toEqual([...expectedSupport].sort((a, b) => a - b))
      } else if (step.supportCells !== undefined) {
        // Multiple distinct deductions with declared support: supportCells
        // must cover every source cell (minus targets) and exclude targets.
        const allSourceCells = new Set<number>()
        for (const { hint } of hints) {
          for (const [kind, index] of hint!.sources) {
            let cells: number[]
            if (kind === 'region') cells = board.cellsOfRegion(index)
            else if (kind === 'row') cells = Array.from({ length: size }, (_, c) => board.index(index, c))
            else cells = Array.from({ length: size }, (_, r) => board.index(r, index))
            for (const c of cells) allSourceCells.add(c)
          }
        }
        for (const t of targets) allSourceCells.delete(t)

        const actualSupport = new Set(step.supportCells ?? [])
        for (const c of allSourceCells) {
          expect(
            actualSupport.has(c),
            `step ${step.id}: source cell ${c} from engine metadata is missing from supportCells`,
          ).toBe(true)
        }
        for (const t of targets) {
          expect(
            actualSupport.has(t),
            `step ${step.id}: target cell ${t} must not appear in supportCells`,
          ).toBe(false)
        }
      }
      // Stages with multiple signatures and no supportCells are condensed
      // cascade summaries — explicitly allowed by the teaching design.
    }
  })
})
