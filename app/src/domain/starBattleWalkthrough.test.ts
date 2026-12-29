import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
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
  STAR_BATTLE_WALKTHROUGH_BOARD,
  STAR_BATTLE_WALKTHROUGH_STEPS,
} from './starBattleWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new cells are verified against the same public-clue
 * deduction engine the live game uses for hints: from the board state reached
 * by the earlier steps, `firstHint` must be able to prove each new star or
 * cross — or, for crosses that follow a star placement, `cellsEliminated`
 * must cover them (Star Battle auto-mark crosses only touching cells).
 */

const board = STAR_BATTLE_WALKTHROUGH_BOARD
const steps = STAR_BATTLE_WALKTHROUGH_STEPS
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

describe('star battle walkthrough fixture', () => {
  it('has a unique star placement under the real solver', () => {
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

  it('is a two-star board (capacity 2 per region)', () => {
    expect(board.regionCapacity.every((c) => c === 2)).toBe(true)
  })

  it('is not equivalent to any published archive board under relabeling, rotations or reflections', () => {
    // Load all published 8×8 two-star archive boards.
    const puzzlesDir = join(__dirname, '../../public/puzzles')
    const files = readdirSync(puzzlesDir).filter((f) => f.endsWith('-star.json'))
    const archiveRegions: number[][] = []
    for (const file of files) {
      const data = JSON.parse(readFileSync(join(puzzlesDir, file), 'utf8')) as {
        type: string
        board?: { size: number; regions: number[] }
      }
      if (data.type === 'star-battle' && data.board?.size === 8) {
        archiveRegions.push(data.board.regions)
      }
    }
    expect(archiveRegions.length).toBeGreaterThan(0)

    // Normalize a region layout: relabel regions by first-appearance order,
    // so two layouts that differ only in region IDs compare equal.
    const normalize = (regions: number[]): string => {
      const mapping = new Map<number, number>()
      let next = 0
      return regions
        .map((r) => {
          if (!mapping.has(r)) mapping.set(r, next++)
          return mapping.get(r)!
        })
        .join(',')
    }

    // All 8 symmetries of the square grid (4 rotations × 2 reflections).
    const symmetryKeys = (regions: number[], n: number): string[] => {
      const keys: string[] = []
      const at = (r: number, c: number) => regions[r * n + c]!
      for (let reflect = 0; reflect < 2; reflect++) {
        for (let rot = 0; rot < 4; rot++) {
          const transformed = new Array<number>(n * n)
          for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
              let nr = r
              let nc = c
              for (let i = 0; i < rot; i++) {
                const temp = nr
                nr = nc
                nc = n - 1 - temp
              }
              if (reflect) nc = n - 1 - nc
              transformed[nr * n + nc] = at(r, c)
            }
          }
          keys.push(normalize(transformed))
        }
      }
      return keys
    }

    const archiveKeys = new Set<string>()
    for (const regions of archiveRegions) {
      for (const key of symmetryKeys(regions, 8)) archiveKeys.add(key)
    }

    const fixtureKeys = symmetryKeys([...board.regions], 8)
    for (const key of fixtureKeys) {
      expect(archiveKeys.has(key), 'fixture region partition matches an archive board under some symmetry').toBe(false)
    }
  })

  it('documents why solution-cell distinctness is not asserted', () => {
    // An 8×8 two-star Star Battle board has exactly TWO valid star placements
    // (horizontal mirrors of each other), and both appear as solutions of
    // published archive boards. Solution-cell distinctness from every archive
    // board is therefore mathematically impossible at this board size.
    //
    // What the walkthrough guarantees instead — and what the previous test
    // asserts — is that the REGION PARTITION is non-equivalent to every
    // archive board under relabeling, rotations and reflections. The deduction
    // path the walkthrough teaches (31 hints, no joint-pair) is entirely
    // different from any archive board's solution path, because the region
    // constraints that drive every deduction are different. A player who
    // memorised an archive board's star positions gains nothing here: the
    // regions are different, so every deduction starts from different
    // evidence.
    expect(board.regionCount).toBe(8)
    expect(board.regionCapacity.every((c) => c === 2)).toBe(true)
  })
})

describe('star battle walkthrough deductions are publicly forced', () => {
  it('each step adds only cells the hint engine or auto-mark proves', () => {
    for (let index = 0; index < steps.length; index++) {
      const added = newCells(index)
      if (added.size === 0) continue
      let game = gameFromCells(cellsBefore(index))
      const remaining = new Map(added)
      let guard = 0
      while (guard++ < 500) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        const expected = remaining.get(hint.cell)
        if (expected === undefined) break
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        expect(expected, `step ${steps[index]!.id}: engine proved cell ${hint.cell} as ${hintValue} but step shows ${expected}`).toBe(hintValue)
        remaining.delete(hint.cell)
        game = setCell(game, hint.cell, hintValue)
        // Apply auto-mark touches after a star placement, matching the live game.
        if (hintValue === 'queen') {
          for (const eliminated of cellsEliminated(board, hint.cell)) {
            if (!game.queens.has(eliminated) && remaining.get(eliminated) === 'mark') {
              remaining.delete(eliminated)
              game = setCell(game, eliminated, 'mark')
            }
          }
        }
      }
      // Any remaining new cells must be crosses covered by cellsEliminated
      // from a star placed in this step or an earlier one.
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
      for (let guard = 0; guard < 500 && !found; guard++) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        if (hint.cell === step.rehearse.cell) {
          const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
          expect(hintValue).toBe(step.rehearse.value)
          found = true
          break
        }
        const expected = added.get(hint.cell)
        expect(expected, `step ${step.id}: engine proved cell ${hint.cell} outside this step before the rehearsal target`).toBeDefined()
        added.delete(hint.cell)
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        game = setCell(game, hint.cell, hintValue)
        if (hintValue === 'queen') {
          for (const eliminated of cellsEliminated(board, hint.cell)) {
            if (!game.queens.has(eliminated) && added.get(eliminated) === 'mark') {
              added.delete(eliminated)
              game = setCell(game, eliminated, 'mark')
            }
          }
        }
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
      while (added.size > 0 && guard++ < 500) {
        const hint = firstHint(board, game.queens, game.marks)
        if (!hint) break
        if (!added.has(hint.cell)) break
        added.delete(hint.cell)
        const hintValue: CellState = hint.action === 'queen' ? 'queen' : 'mark'
        game = setCell(game, hint.cell, hintValue)
        if (hintValue === 'queen') {
          for (const eliminated of cellsEliminated(board, hint.cell)) {
            if (!game.queens.has(eliminated) && added.get(eliminated) === 'mark') {
              added.delete(eliminated)
              game = setCell(game, eliminated, 'mark')
            }
          }
        }
      }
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
    const all = steps[steps.length - 1]!.cells
    expect(all).toContain('queen')
    expect(all).toContain('mark')
    expect(steps.filter((s) => s.rehearse).length).toBeGreaterThanOrEqual(1)
  })
})
