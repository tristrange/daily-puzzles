/**
 * The public hint API: what a hint looks like and when no move is forced.
 *
 * The exact cells each rule produces are pinned by the shared hint-cases
 * conformance suite; the tests here cover the contract around it.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { firstHint, trialHint } from './hints'
import { parsePuzzle } from './puzzle'
import { marksBoard } from './helpers'
import { solveMarks } from './checkedHints'

const REPO_ROOT = new URL('../../..', import.meta.url).pathname
const CASES_DIR = join(REPO_ROOT, 'conformance', 'hint-cases')
const STAR_SOLUTION_LOCAL = [1, 3, 13, 15, 17, 19, 29, 31, 32, 34, 44, 46, 48, 50, 60, 62]

function puzzle(file: string) {
  return parsePuzzle(JSON.parse(readFileSync(join(CASES_DIR, file), 'utf8')))
}

describe('firstHint', () => {
  it('advises the forced queen on an empty puzzle', () => {
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    expect(firstHint(board)).toMatchObject({ cell: 5, action: 'queen', rule: 'single-region' })
  })

  it('advises a dead cell when a line is claimed', () => {
    const board = marksBoard(puzzle('2026-05-12.puzzle.json'))
    expect(firstHint(board)).toMatchObject({ cell: 4, action: 'x', rule: 'intersection' })
  })

  it('reasons from player marks', () => {
    const board = marksBoard(puzzle('2026-05-17.puzzle.json'))
    const marks = new Set([0, 11, 16, 17, 21, 22])
    expect(firstHint(board, new Set(), marks)).toMatchObject({ cell: 5, action: 'x', rule: 'subset' })
  })

  it('is pure: the same state always gives the same hint', () => {
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    const first = firstHint(board)
    const second = firstHint(board)
    expect(second).toEqual(first)
  })

  it('returns null once the queens alone satisfy every row and region', () => {
    // The solution of 2026-05-11: every rule has already fired once, and with
    // all queens placed nothing more can be deduced.
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    const queens = new Set([3, 5, 12, 19, 21])
    expect(firstHint(board, queens)).toBeNull()
  })

  it('returns null for a star battle board rather than a wrong hint', () => {
    // The ported rules are single-star, so a star battle has no hint at all.
    const board = new Board(
      8,
      Array.from({ length: 64 }, (_, cell) => Math.floor(cell / 8)),
      Array.from({ length: 8 }, () => 2),
      'star-battle',
    )
    expect(firstHint(board)).toBeNull()
  })
})
describe('hints never contradict the solution', () => {
  /**
   * The property behind every rule: a hint must be a true statement about the
   * board. Placing a star in a cell that is not in the solution, or marking a
   * solution cell dead, is how a hint becomes wrong rather than merely unhelpful.
   *
   * Scoped honestly: this walks every prefix of the true solution with no marks.
   * That is the reachable state space a player passes through solving in order,
   * and it is a real invariant — but it does *not* reach every rule. The
   * intersection bug review found on #52 needed marks the player drew from
   * deduction, and no prefix supplies them, which is why that walk passed while
   * the rule was still unsound.
   *
   * That specific state is pinned by `2026-09-26-star.puzzle.json` in the
   * conformance suite, which asserts the app and the engine produce the same move
   * for it. The two together: this says a hint is never *false*, the conformance
   * case says it matches the engine on the states deduction reaches.
   *
   * A state that marks a solution cell dead is deliberately not covered: crosses
   * are untrusted player notes, and the engine has no contradiction check for
   * them, so no such state has to yield a sound hint.
   */
  const STAR_SOLUTION = [1, 3, 13, 15, 17, 19, 29, 31, 32, 34, 44, 46, 48, 50, 60, 62]

  it('holds for every prefix of a star board solution', () => {
    const board = marksBoard(puzzle('2026-09-26-star.puzzle.json'))
    let hints = 0
    for (let placed = 0; placed <= STAR_SOLUTION.length; placed += 1) {
      const hint = firstHint(board, new Set(STAR_SOLUTION.slice(0, placed)), new Set())
      if (hint === null) continue
      hints += 1
      if (hint.action === 'queen') {
        expect(STAR_SOLUTION, `placing ${hint.cell} at ${placed} stars`).toContain(hint.cell)
      } else {
        expect(STAR_SOLUTION, `marking ${hint.cell} dead at ${placed} stars`).not.toContain(
          hint.cell,
        )
      }
    }
    expect(hints).toBeGreaterThan(10)
  })
})

describe('hint explanations', () => {
  it('identifies the only available cell and highlights the region that requires it', () => {
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    const hint = firstHint(board)!
    expect(hint.reason).toContain('1 queen')
    expect(hint.reason).toContain('only available cell')
    expect(hint.support).toEqual([]) // The region consists of the target cell alone.
    const afterPlacement = firstHint(board, new Set([5]))!
    expect(afterPlacement.cell).toBe(21)
    // The queen at 5 rules out cell 20 through its column, leaving 21 forced.
    expect(afterPlacement.support).toEqual([20, 5])
  })

  it('explains why a region claims a column without placing a piece', () => {
    const board = marksBoard(puzzle('2026-05-12.puzzle.json'))
    const hint = firstHint(board)!
    expect(hint.action).toBe('x')
    expect(hint.reason).toContain('column 5')
    expect(hint.reason).toContain('room for exactly 1 more queen')
    expect(hint.support).toEqual([19, 24, 9, 14])
  })

  it('reports the remaining star count before consuming a fill candidate', () => {
    const board = marksBoard(puzzle('2026-10-08-star.puzzle.json'))
    const queens = new Set([6, 8, 10, 12, 23, 26, 28, 30, 41])
    const hint = firstHint(board, queens)!
    expect(hint).toMatchObject({ cell: 76, action: 'queen', rule: 'fill' })
    expect(hint.reason).toContain('2 stars')
    expect(hint.reason).toContain('2 available cells')
    expect(hint.support).toContain(75)
    expect(hint.support).not.toContain(76)
    expect([...queens]).toEqual([6, 8, 10, 12, 23, 26, 28, 30, 41])
  })

  it('explains a subset using the combined demand and highlights its source groups', () => {
    const board = marksBoard(puzzle('2026-05-17.puzzle.json'))
    const hint = firstHint(board, new Set(), new Set([0, 11, 16, 17, 21, 22]))!
    expect(hint.rule).toBe('subset')
    expect(hint.reason).toContain('3 queens')
    expect(hint.reason).toContain('room for exactly 3 more queens')
    expect(hint.support).toContain(1)
    expect(hint.support).toContain(2)
    expect(hint.support).not.toContain(hint.cell)
  })
})

describe('arrangement rule', () => {
  const archive = (file: string) =>
    parsePuzzle(JSON.parse(readFileSync(join(REPO_ROOT, 'app', 'public', 'puzzles', file), 'utf8')))

  it('places a star shared by every arrangement of a group', () => {
    const board = marksBoard(puzzle('2026-09-26-star.puzzle.json'))
    const hint = firstHint(board, new Set(), new Set([51, 27, 28]))!
    expect(hint).toMatchObject({ cell: 31, action: 'queen', rule: 'arrangement' })
    expect(STAR_SOLUTION_LOCAL).toContain(31)
    expect(hint.reason).toContain('2 stars')
    expect(hint.reason).toContain('Every way to place them')
    expect(hint.support).not.toContain(31)
  })

  it('marks a candidate that appears in no arrangement of a group', () => {
    const board = marksBoard(archive('2026-09-27-star.json'))
    const hint = firstHint(board, new Set(), new Set([48, 49, 50, 51, 17, 18]))!
    expect(hint).toMatchObject({ cell: 25, action: 'x', rule: 'arrangement' })
    expect(hint.reason).toContain('no way to place')
    expect(hint.support).not.toContain(25)
  })

  it('does not claim a cell that only some arrangements use', () => {
    // With just two crosses the region's arrangements still disagree about the
    // remaining cells, so the arrangement rule must stay silent.
    const board = marksBoard(puzzle('2026-09-26-star.puzzle.json'))
    const hint = firstHint(board, new Set(), new Set([27, 28]))
    if (hint && hint.rule === 'arrangement') {
      expect(STAR_SOLUTION_LOCAL).toContain(hint.cell)
    }
    expect(hint?.rule === 'arrangement' ? hint.cell : null).not.toBe(31)
  })
})

describe('joint-pair rule', () => {
  const archive = (file: string) =>
    parsePuzzle(JSON.parse(readFileSync(join(REPO_ROOT, 'app', 'public', 'puzzles', file), 'utf8')))

  it('marks a cell dead that no joint placement of two groups uses', () => {
    // With seven crosses, twelve placements use three distinct stars
    // and ten use four. A shared star satisfies both quotas.
    const board = marksBoard(archive('2026-11-08-star.json'))
    const hint = firstHint(board, new Set(), new Set([11, 36, 43, 44, 46, 47, 65]))
    expect(hint).not.toBeNull()
    expect(hint!.rule).toBe('joint-pair')
    expect(hint!.action).toBe('x')
    expect(hint!.cell).toBe(14)
    expect(hint!.reason).toContain('22 valid ways to place their stars')
    expect(hint!.reason).toContain('shared cells count for both')
    expect(hint!.support.length).toBeGreaterThan(0)
    expect(hint!.support).not.toContain(hint!.cell)
  })

  it('never fires on a Queens board (k = 1)', () => {
    // Queens behavior is preserved: joint-pair is a many-star technique.
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    const hint = firstHint(board)
    expect(hint?.rule).not.toBe('joint-pair')
  })

  it('is pure: the same state always gives the same hint', () => {
    const board = marksBoard(archive('2026-11-08-star.json'))
    const marks = new Set([11, 36, 43, 44, 46, 47, 65])
    const first = firstHint(board, new Set(), marks)
    const second = firstHint(board, new Set(), marks)
    expect(second).toEqual(first)
  })

  it('produces hints consistent with the unique solution oracle', () => {
    // Walk a star board applying only joint-pair hints; every hint must agree
    // with the verified unique solution.
    const board = marksBoard(archive('2026-11-08-star.json'))
    const solution = solveMarks(board)
    expect(solution.kind).toBe('unique')
    if (solution.kind !== 'unique') return

    let queens = new Set<number>()
    let marks = new Set<number>()
    for (let step = 0; step < 50; step += 1) {
      const hint = firstHint(board, queens, marks)
      if (hint === null) break
      if (hint.rule !== 'joint-pair') {
        // Apply non-joint-pair hints too, to reach states where joint-pair fires.
        if (hint.action === 'queen') queens = new Set([...queens, hint.cell])
        else marks = new Set([...marks, hint.cell])
        continue
      }
      if (hint.action === 'queen') {
        expect(solution.cells.has(hint.cell)).toBe(true)
        queens = new Set([...queens, hint.cell])
      } else {
        expect(solution.cells.has(hint.cell)).toBe(false)
        marks = new Set([...marks, hint.cell])
      }
    }
  })
})

describe('triple-joint rule', () => {
  const archive = (file: string) =>
    parsePuzzle(JSON.parse(readFileSync(join(REPO_ROOT, 'app', 'public', 'puzzles', file), 'utf8')))

  it('marks a cell dead that no triple placement of region+row+column uses', () => {
    // The local placements use 3, 4, 5 or 6 distinct stars (6, 64, 50
    // and 39 ways respectively). Cell 42 appears in none of them.
    const board = marksBoard(archive('2026-10-26-star.json'))
    const marks = new Set([5, 23, 48, 49, 60, 66, 67, 70, 77])
    const hint = firstHint(board, new Set(), marks)
    expect(hint).not.toBeNull()
    expect(hint!.rule).toBe('triple-joint')
    expect(hint!.action).toBe('x')
    expect(hint!.cell).toBe(42)
    expect(hint!.reason).toContain('159 valid ways to place')
    expect(hint!.sources).toHaveLength(3)
    expect(hint!.support.length).toBeGreaterThan(0)
    expect(hint!.support).not.toContain(hint!.cell)
  })

  it('never fires on a Queens board (k = 1)', () => {
    const board = marksBoard(puzzle('2026-05-11.puzzle.json'))
    const hint = firstHint(board)
    expect(hint?.rule).not.toBe('triple-joint')
  })

  it('is pure: the same state always gives the same hint', () => {
    const board = marksBoard(archive('2026-10-26-star.json'))
    const marks = new Set([5, 23, 48, 49, 60, 66, 67, 70, 77])
    const first = firstHint(board, new Set(), marks)
    const second = firstHint(board, new Set(), marks)
    expect(second).toEqual(first)
  })

  it('produces hints consistent with the unique solution oracle', () => {
    const board = marksBoard(archive('2026-10-26-star.json'))
    const solution = solveMarks(board)
    expect(solution.kind).toBe('unique')
    if (solution.kind !== 'unique') return

    let queens = new Set<number>()
    let marks = new Set<number>()
    for (let step = 0; step < 50; step += 1) {
      const hint = firstHint(board, queens, marks)
      if (hint === null) break
      if (hint.rule !== 'triple-joint') {
        if (hint.action === 'queen') queens = new Set([...queens, hint.cell])
        else marks = new Set([...marks, hint.cell])
        continue
      }
      if (hint.action === 'queen') {
        expect(solution.cells.has(hint.cell)).toBe(true)
        queens = new Set([...queens, hint.cell])
      } else {
        expect(solution.cells.has(hint.cell)).toBe(false)
        marks = new Set([...marks, hint.cell])
      }
    }
  })
})

describe('trial hint: answer-independent proof by contradiction', () => {
  const archive = (file: string) =>
    parsePuzzle(JSON.parse(readFileSync(join(REPO_ROOT, 'app', 'public', 'puzzles', file), 'utf8')))

  it('presents an explicit replayable chain of named deductions, not a pseudo-proof', () => {
    const board = marksBoard(archive('2026-10-30-star.json'))
    const queens = new Set([6])
    const marks = new Set([4, 5, 13, 14, 15, 16, 64, 69, 78])
    const hint = trialHint(board, queens, marks)
    expect(hint).not.toBeNull()
    expect(hint!.rule).toBe('trial')
    expect(hint!.reason).toContain('the named rules force a contradiction')
    expect(hint!.reason).toContain('The forced moves are:')
    expect(hint!.reason).not.toContain('For example')
    expect(hint!.reason).not.toContain('every continuation')
    // Each step presents a human-readable reason, not a raw rule ID.
    expect(hint!.reason).toMatch(/\d+\. The /)
    expect(hint!.reason).not.toMatch(/\d+\. (single-region|single-row|single-column|fill|intersection|subset|arrangement|joint-pair|triple-joint):/)
  })

  it('distinguishes no legal arrangement from no cells left in a trial', () => {
    const board = marksBoard(archive('2026-12-08-star.json'))
    const marks = new Set([
      36, 37, 38, 39, 40, 19, 20, 21, 23, 28, 30, 49, 55, 73, 32, 50, 33, 51, 34, 52,
      35, 16, 53, 56, 57, 54, 70, 68, 74, 69, 0, 1, 2, 9, 11, 18, 17, 4, 66, 79,
    ])
    const hint = trialHint(board, new Set([29, 10, 27]), marks)
    expect(hint).toMatchObject({ rule: 'trial', action: 'queen', cell: 3 })
    expect(hint!.reason).toContain('No non-touching placement')
    expect(hint!.reason).toContain('region containing row 8, column 4')
    expect(hint!.reason).not.toContain('no cells are left')
  })

  it('is deterministic: same state always gives the same proof', () => {
    const board = marksBoard(archive('2026-10-30-star.json'))
    const queens = new Set([6])
    const marks = new Set([4, 5, 13, 14, 15, 16, 64, 69, 78])
    const first = trialHint(board, queens, marks)
    const second = trialHint(board, queens, marks)
    expect(second).toEqual(first)
  })

  it('proof chain steps are recorded in support evidence', () => {
    const board = marksBoard(archive('2026-10-30-star.json'))
    const queens = new Set([6])
    const marks = new Set([4, 5, 13, 14, 15, 16, 64, 69, 78])
    const hint = trialHint(board, queens, marks)
    expect(hint).not.toBeNull()
    expect(hint!.support.length).toBeGreaterThan(0)
    expect(hint!.support).not.toContain(hint!.cell)
  })
})

