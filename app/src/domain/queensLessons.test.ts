import { expect, it } from 'vitest'
import type { Board } from './board'
import { isSolved } from './game'
import { QUEENS_LESSONS, queenEliminatedCells, queenForbiddenReasons } from './queensLessons'
import solutions from './queensLessonSolutions.json'

/** Cells still available given placed queens and marks (public rules only). */
function availableCells(board: Board, queens: ReadonlySet<number>, marks: ReadonlySet<number>): number[] {
  const n = board.size
  const eliminated = new Set<number>(marks)
  for (const queen of queens) {
    for (const cell of queenEliminatedCells(board, queen)) eliminated.add(cell)
    eliminated.add(queen)
  }
  const result: number[] = []
  for (let cell = 0; cell < n * n; cell += 1) if (!eliminated.has(cell)) result.push(cell)
  return result
}

it('checks the reservations and every accepted deduction', () => {
  expect(QUEENS_LESSONS).toHaveLength(15)
  for (const lesson of QUEENS_LESSONS) {
    const { board, game } = lesson, n = board.size
    const solution = Object.entries(solutions).find(([id]) => id === lesson.source)?.[1]
    if (!solution) throw Error('Missing verified solution')
    expect(isSolved({ board, queens: new Set(solution), marks: new Set() })).toBe(true)
    expect([...game.queens].every(cell => solution.includes(cell))).toBe(true)
    expect([...game.marks].every(cell => !solution.includes(cell))).toBe(true)
    const touch = (a: number, b: number) => Math.max(Math.abs(Math.floor(a / n) - Math.floor(b / n)), Math.abs(a % n - b % n)) <= 1
    const candidates = Array.from({ length: n * n }, (_, cell) => cell).filter(cell => !game.marks.has(cell) && !game.queens.has(cell)
      && ![...game.queens].some(queen => Math.floor(queen / n) === Math.floor(cell / n) || queen % n === cell % n || board.regionAt(queen) === board.regionAt(cell) || touch(queen, cell)))

    if (lesson.technique === 'queen-rules-out') {
      // Beginner: a placed queen directly forbids cells by row, column, region or touch.
      // Every cell satisfying the named rule is accepted — not just cells isolated to that
      // single rule. A cell forbidden by the named rule among other rules still practices
      // the named rule. Cells satisfying only a different rule are not accepted here, but
      // remain valid deductions under that other rule (the prose says so, not "wrong").
      const { ruleType, sourceQueen } = lesson
      expect(game.queens.has(sourceQueen)).toBe(true)
      expect(lesson.support).toEqual([sourceQueen])
      expect(lesson.action).toBe('x')
      expect(lesson.answers.length).toBeGreaterThan(0)
      // Compute every cell forbidden by the source queen via the named rule (among possibly
      // several rules). This is the complete set of correct public-rule targets.
      const expected: number[] = []
      for (let cell = 0; cell < n * n; cell += 1) {
        if (cell === sourceQueen || game.queens.has(cell) || game.marks.has(cell)) continue
        const reasons = queenForbiddenReasons(board, sourceQueen, cell)
        if (reasons.includes(ruleType)) expected.push(cell)
      }
      expect(lesson.answers).toEqual(expected)
      // Every answer is truly eliminated by the source queen under public rules, and the
      // named rule is among the reasons (possibly alongside others).
      const eliminated = queenEliminatedCells(board, sourceQueen)
      for (const cell of lesson.answers) {
        expect(eliminated.has(cell)).toBe(true)
        expect(solution.includes(cell)).toBe(false)
        expect(queenForbiddenReasons(board, sourceQueen, cell)).toContain(ruleType)
      }
      // Cells satisfying only a different rule are not accepted for this exercise.
      for (let cell = 0; cell < n * n; cell += 1) {
        if (cell === sourceQueen || game.queens.has(cell) || game.marks.has(cell)) continue
        const reasons = queenForbiddenReasons(board, sourceQueen, cell)
        if (!reasons.includes(ruleType)) expect(lesson.answers).not.toContain(cell)
      }
    } else if (lesson.technique === 'last-cell') {
      // Beginner: a row, column or region with exactly one available cell forces a queen there.
      const { unitType, unitIndex } = lesson
      expect(lesson.action).toBe('queen')
      expect(lesson.answers).toHaveLength(1)
      const target = lesson.answers[0]!
      // Compute the unit's cells.
      let unitCells: number[]
      if (unitType === 'row') unitCells = Array.from({ length: n }, (_, col) => unitIndex * n + col)
      else if (unitType === 'column') unitCells = Array.from({ length: n }, (_, row) => row * n + unitIndex)
      else unitCells = board.cellsOfRegion(unitIndex)
      // Exactly one cell in the unit is available under public rules; it must be the answer.
      const available = availableCells(board, game.queens, game.marks)
      const unitAvailable = unitCells.filter(cell => available.includes(cell))
      expect(unitAvailable).toEqual([target])
      // The target is in the verified solution and not already occupied.
      expect(solution.includes(target)).toBe(true)
      expect(game.queens.has(target)).toBe(false)
      expect(game.marks.has(target)).toBe(false)
      // Every other unit cell is eliminated by a pre-placed queen or mark (public rules).
      const removed = unitCells.filter(cell => cell !== target)
      expect(lesson.removed).toEqual(removed)
      for (const cell of removed) {
        const eliminatedByQueen = [...game.queens].some(queen => queenEliminatedCells(board, queen).has(cell))
        expect(eliminatedByQueen || game.marks.has(cell)).toBe(true)
      }
      // Support cells are the pre-placed queens providing the evidence.
      expect(lesson.support).toEqual([...game.queens])
    } else {
      // Advanced combined-deduction techniques: pair, chain, squeeze.
      const regions = lesson.regions
      expect(regions).toHaveLength(2)
      const options = regions.map(region => candidates.filter(cell => board.regionAt(cell) === region))
      expect(options).toEqual(lesson.options)
      for (const group of options) {
        expect(group.length).toBeGreaterThan(1)
        const homes = [...new Set(group.map(cell => lesson.axis === 'row' ? Math.floor(cell / n) : cell % n))].sort((a, b) => a - b)
        expect(homes).toEqual(lesson.homes)
      }
      const victims = candidates.filter(cell => !regions.includes(board.regionAt(cell))
        && lesson.homes.includes(lesson.axis === 'row' ? Math.floor(cell / n) : cell % n))
      if (lesson.technique === 'pair') {
        expect(lesson.answers).toEqual(victims.filter(cell => Math.floor(cell / n) === lesson.row))
      } else if (lesson.technique === 'chain') {
        const row = candidates.filter(cell => Math.floor(cell / n) === lesson.row)
        expect(row.length).toBeGreaterThan(1)
        expect(lesson.removed).toEqual(row.filter(cell => victims.includes(cell)))
        expect(lesson.answers).toEqual(row.filter(cell => !victims.includes(cell)))
        expect(lesson.answers).toHaveLength(1)
      } else {
        const pairs = options[0]!.flatMap(a => options[1]!.filter(b => Math.floor(a / n) !== Math.floor(b / n) && a % n !== b % n && !touch(a, b)).map(b => [a, b]))
        const normalize = (values: number[][]) => values.map(value => value.join(',')).sort()
        expect(normalize(pairs)).toEqual(normalize(lesson.pairs))
        expect(pairs.length).toBeGreaterThan(1)
        const valid = candidates.filter(cell => Math.floor(cell / n) === lesson.row && !victims.includes(cell) && !regions.includes(board.regionAt(cell))
          && !options.some(group => group.every(other => touch(cell, other))) && pairs.every(([a, b]) => touch(cell, a!) || touch(cell, b!)))
        expect(lesson.answers).toEqual(valid)
      }
    }
    for (const cell of lesson.answers) expect(solution.includes(cell)).toBe(lesson.action === 'queen')
  }
})
