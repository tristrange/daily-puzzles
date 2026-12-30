import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { EnclosureGrid, createEnclosureGame, enclosureScoreBreakdown, escapeWitness, evaluate, isPortalHop, toggleWall } from './enclosure'
import { checkEnclosureObjective, ENCLOSURE_LESSONS, ENCLOSURE_TECHNIQUES, enclosureCellName, enclosureObjectiveText, enclosureStatusText, enclosureSuggestion, type EnclosureLesson } from './enclosureLessons'

/**
 * Independent exhaustive certification for every Horse Enclosure Learn
 * fixture. The enumerator below is written in this test file (not imported
 * from the domain module) and drives the production evaluator over every
 * legal wall subset, so the declared optima, objective attainability and
 * accepted-solution counts are proved by brute force on these small boards —
 * not by the fixture claims or by any solver shortcut.
 */

function* subsets(cells: readonly number[], budget: number): Generator<number[]> {
  const chosen: number[] = []
  function* rec(start: number): Generator<number[]> {
    yield [...chosen]
    for (let i = start; i < cells.length; i++) {
      if (chosen.length >= budget) break
      chosen.push(cells[i]!)
      yield* rec(i + 1)
      chosen.pop()
    }
  }
  yield* rec(0)
}

function wallableCells(grid: EnclosureGrid): number[] {
  const cells: number[] = []
  for (let cell = 0; cell < grid.cellCount; cell++) if (grid.wallAllowed(cell)) cells.push(cell)
  return cells
}

/** Independent objective predicate, re-derived from the posed goal text. */
function expectedMet(lesson: EnclosureLesson, walls: readonly number[], escaped: boolean, score: number): boolean {
  if (escaped) return false
  const objective = lesson.objective
  if (objective.kind === 'enclose') return true
  if (score < objective.target) return false
  return objective.kind !== 'efficiency' || walls.length <= objective.maxWalls
}

type Enumeration = {
  subsets: number
  optimum: number | null
  optimumTies: number
  attaining: number
  minWallsForTarget: number | null
}

function enumerate(lesson: EnclosureLesson): Enumeration {
  const grid = lesson.grid
  const cells = wallableCells(grid)
  let count = 0, optimum: number | null = null, ties = 0, attaining = 0
  const bestAtWidth = new Map<number, number>()
  for (const walls of subsets(cells, grid.wallBudget)) {
    count++
    const result = evaluate(grid, walls)
    if (result.escaped) continue
    if (optimum === null || result.score > optimum) { optimum = result.score; ties = 1 } else if (result.score === optimum) ties++
    const previous = bestAtWidth.get(walls.length)
    if (previous === undefined || result.score > previous) bestAtWidth.set(walls.length, result.score)
    if (expectedMet(lesson, walls, false, result.score)) attaining++
  }
  let minWallsForTarget: number | null = null
  if (lesson.objective.kind !== 'enclose') {
    for (let width = 0; width <= grid.wallBudget; width++) {
      const best = bestAtWidth.get(width)
      if (best !== undefined && best >= lesson.objective.target) { minWallsForTarget = width; break }
    }
  }
  return { subsets: count, optimum, optimumTies: ties, attaining, minWallsForTarget }
}

/** Exact attaining-solution counts pinned from independent enumeration. */
const PINNED: Record<string, { optimum: number; attaining: number; minWallsForTarget?: number }> = {
  'escape-routes-1': { optimum: 6, attaining: 75 },
  'escape-routes-2': { optimum: 10, attaining: 17, minWallsForTarget: 3 },
  'escape-routes-3': { optimum: 8, attaining: 20, minWallsForTarget: 2 },
  'wall-efficiency-1': { optimum: 6, attaining: 118, minWallsForTarget: 2 },
  'wall-efficiency-2': { optimum: 9, attaining: 14, minWallsForTarget: 3 },
  'wall-efficiency-3': { optimum: 8, attaining: 4, minWallsForTarget: 3 },
  'weighted-tiles-1': { optimum: 7, attaining: 3, minWallsForTarget: 3 },
  'weighted-tiles-2': { optimum: 7, attaining: 4 },
  'weighted-tiles-3': { optimum: 8, attaining: 2, minWallsForTarget: 4 },
  'portals-1': { optimum: 6, attaining: 27 },
  'portals-2': { optimum: 12, attaining: 19, minWallsForTarget: 3 },
  'portals-3': { optimum: 13, attaining: 14, minWallsForTarget: 3 },
}

describe('enclosure learn course structure', () => {
  it('has four techniques of one guided plus two practice exercises with unique ids', () => {
    expect(ENCLOSURE_TECHNIQUES).toHaveLength(4)
    const ids = new Set<string>()
    for (const technique of ENCLOSURE_TECHNIQUES) {
      expect(technique.exercises).toHaveLength(3)
      technique.exercises.forEach((exercise, index) => {
        expect(exercise.guidance).toBe(index === 0 ? 'guided' : 'practice')
        expect(exercise.exerciseNumber).toBe(index + 1)
        expect(exercise.technique).toBe(technique.id)
        expect(ids.has(exercise.id)).toBe(false)
        ids.add(exercise.id)
      })
    }
    expect(ENCLOSURE_LESSONS).toHaveLength(12)
    expect(Object.keys(PINNED).sort()).toEqual(ENCLOSURE_LESSONS.map(lesson => lesson.id).sort())
  })
})

describe('exhaustive fixture certification', () => {
  it.each(ENCLOSURE_LESSONS.map(lesson => [lesson.id, lesson] as const))('%s: declared optimum, attainability and accepted counts match brute force', (_id, lesson) => {
    const stats = enumerate(lesson)
    const pinned = PINNED[lesson.id]!
    expect(stats.optimum).toBe(pinned.optimum)
    expect(lesson.optimalScore).toBe(pinned.optimum)
    expect(stats.attaining).toBe(pinned.attaining)
    expect(stats.attaining).toBeGreaterThanOrEqual(1)
    if (pinned.minWallsForTarget !== undefined) expect(stats.minWallsForTarget).toBe(pinned.minWallsForTarget)
    else if (lesson.objective.kind !== 'enclose') expect(stats.minWallsForTarget).not.toBeNull()
    // Every board starts with the horse escaping, so the goal always requires play.
    expect(evaluate(lesson.grid, []).escaped).toBe(true)
  })

  it('certifies the efficiency objective is exactly tight: target unreachable with fewer walls than allowed', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'wall-efficiency-3')!
    expect(lesson.objective).toEqual({ kind: 'efficiency', target: 5, maxWalls: 3 })
    const stats = enumerate(lesson)
    expect(stats.minWallsForTarget).toBe(3)
    // No subset of at most 2 walls reaches the target while enclosed.
    for (const walls of subsets(wallableCells(lesson.grid), 2)) {
      const result = evaluate(lesson.grid, walls)
      expect(result.escaped || result.score < 5).toBe(true)
    }
  })

  it.each(ENCLOSURE_LESSONS.map(lesson => [lesson.id, lesson] as const))('%s: checkEnclosureObjective accepts every attaining layout and rejects the rest with the right reason', (_id, lesson) => {
    const grid = lesson.grid
    const cells = wallableCells(grid)
    let visited = 0
    // Native strict assertions avoid thousands of Vitest matcher allocations
    // in the exhaustive loop. Preserve the full result and reason checks
    // for every legal subset, including a non-null escape witness.
    for (const walls of subsets(cells, grid.wallBudget)) {
      visited++
      const result = evaluate(grid, walls)
      const check = checkEnclosureObjective(lesson, walls)
      const context = `${lesson.id}: walls [${walls.join(', ')}]`
      assert.deepStrictEqual(check.result, result, context)
      const met = expectedMet(lesson, walls, result.escaped, result.score)
      assert.strictEqual(check.met, met, context)
      if (met) assert.strictEqual(check.reason, 'met', context)
      else if (result.escaped) {
        assert.strictEqual(check.reason, 'escaped', context)
        assert.ok(check.witness != null, context)
      } else if (lesson.objective.kind !== 'enclose' && result.score < lesson.objective.target) {
        assert.strictEqual(check.reason, 'below-target', context)
      } else {
        assert.strictEqual(lesson.objective.kind, 'efficiency', context)
        assert.strictEqual(check.reason, 'over-wall-limit', context)
      }
    }
    // Independently count the legal subsets using the binomial recurrence.
    let combinations = 1
    let expectedCount = 1
    for (let width = 1; width <= Math.min(grid.wallBudget, cells.length); width++) {
      combinations = combinations * (cells.length - width + 1) / width
      expectedCount += combinations
    }
    expect(visited).toBe(expectedCount)
  })

  it.each(ENCLOSURE_LESSONS.filter(lesson => lesson.exampleWalls).map(lesson => [lesson.id, lesson] as const))('%s: the guided example meets the objective and is one of many accepted layouts', (_id, lesson) => {
    const check = checkEnclosureObjective(lesson, lesson.exampleWalls!)
    expect(check.met).toBe(true)
    // The example is not the only accepted layout unless enumeration says so.
    const stats = enumerate(lesson)
    expect(stats.attaining).toBeGreaterThanOrEqual(1)
  })
})

describe('wall legality, budget and protected cells', () => {
  it.each(ENCLOSURE_LESSONS.map(lesson => [lesson.id, lesson] as const))('%s: evaluate rejects over-budget and illegal walls; toggleWall respects the budget', (_id, lesson) => {
    const grid = lesson.grid
    const cells = wallableCells(grid)
    const overBudget = cells.slice(0, grid.wallBudget + 1)
    expect(() => evaluate(grid, overBudget)).toThrow()
    expect(() => evaluate(grid, [grid.horse])).toThrow()
    for (const water of grid.water) expect(() => evaluate(grid, [water])).toThrow()
    for (const endpoint of grid.mechanics?.portal ?? []) expect(() => evaluate(grid, [endpoint])).toThrow()
    // toggleWall no-ops on protected cells and beyond the budget.
    let game = createEnclosureGame(grid)
    expect(toggleWall(game, grid.horse)).toBe(game)
    for (const water of grid.water) expect(toggleWall(game, water)).toBe(game)
    for (const endpoint of grid.mechanics?.portal ?? []) expect(toggleWall(game, endpoint)).toBe(game)
    for (const cell of cells.slice(0, grid.wallBudget)) game = toggleWall(game, cell)
    expect(game.walls).toHaveLength(grid.wallBudget)
    const extra = cells[grid.wallBudget]!
    expect(toggleWall(game, extra)).toBe(game)
    // Removing a wall frees budget again.
    const removed = toggleWall(game, game.walls[0]!)
    expect(removed.walls).toHaveLength(grid.wallBudget - 1)
    expect(toggleWall(removed, extra).walls).toContain(extra)
  })
})

describe('weighted tiles behave per the real rules', () => {
  it('score equals area plus reachable bonuses minus reachable penalties on every fixture', () => {
    for (const lesson of ENCLOSURE_LESSONS) {
      if (!lesson.grid.mechanics || lesson.grid.mechanics.tiles.length === 0) continue
      for (const walls of subsets(wallableCells(lesson.grid), lesson.grid.wallBudget)) {
        const result = evaluate(lesson.grid, walls)
        if (result.escaped) { expect(result.score).toBe(0); continue }
        const breakdown = enclosureScoreBreakdown(lesson.grid, result.reachable)
        expect(result.score).toBe(breakdown.area + breakdown.bonus + breakdown.penalty)
      }
    }
  })

  it('weighted-tiles-1 shows the bee tradeoff with real evaluated scores', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'weighted-tiles-1')!
    const grid = lesson.grid
    // Keep the bee reachable: area 5 + cherry 3 - bee 3 = 5.
    const keepBee = evaluate(grid, [2, 14, 22])
    expect(keepBee.escaped).toBe(false)
    expect(keepBee.score).toBe(5)
    expect(enclosureScoreBreakdown(grid, keepBee.reachable)).toEqual({ area: 5, bonus: 3, penalty: -3 })
    // Wall the bee off: area 4 + cherry 3 = 7, the certified optimum.
    const wallBee = evaluate(grid, [2, 13, 22])
    expect(wallBee.escaped).toBe(false)
    expect(wallBee.score).toBe(7)
    expect(enclosureScoreBreakdown(grid, wallBee.reachable)).toEqual({ area: 4, bonus: 3, penalty: 0 })
    // Wall the cherry and keep the bee: a valid zero score.
    const wallCherry = evaluate(grid, [12, 14, 22])
    expect(wallCherry.escaped).toBe(false)
    expect(wallCherry.score).toBe(0)
    // All three sample plans are declared alternatives and evaluate legally.
    expect(lesson.alternatives.map(alternative => alternative.walls)).toEqual([[2, 14, 22], [2, 13, 22], [12, 14, 22]])
  })
})

describe('portals behave per the real rules', () => {
  it('portals-1 escape witness crosses the portal and endpoints are protected', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'portals-1')!
    const grid = lesson.grid
    expect(grid.mechanics?.portal).toEqual([6, 17])
    const witness = escapeWitness(grid, [])
    expect(witness).not.toBeNull()
    const hops = witness!.slice(1).map((cell, index) => isPortalHop(grid, witness![index]!, cell))
    expect(hops).toContain(true)
    // Both endpoints appear on the route and neither can be walled.
    expect(witness).toContain(6)
    expect(witness).toContain(17)
    const game = createEnclosureGame(grid)
    expect(toggleWall(game, 6)).toBe(game)
    expect(toggleWall(game, 17)).toBe(game)
  })

  it('portals-2 optimum reaches the sealed pocket only through the portal', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'portals-2')!
    const grid = lesson.grid
    const [a, b] = grid.mechanics!.portal
    // The certified optimum keeps both endpoints and the cherry reachable.
    const best = enumerate(lesson)
    expect(best.optimum).toBe(12)
    let foundOptimal = false
    for (const walls of subsets(wallableCells(grid), grid.wallBudget)) {
      const result = evaluate(grid, walls)
      if (result.escaped || result.score !== 12) continue
      foundOptimal = true
      expect(result.reachable).toContain(a)
      expect(result.reachable).toContain(b)
      expect(result.reachable).toContain(8)
    }
    expect(foundOptimal).toBe(true)
    // Without the portal edge the same terrain scores strictly lower.
    const board = lesson.grid
    const noPortal = new EnclosureGrid(board.size, board.water, board.horse, board.wallBudget, null,
      { version: 2, tiles: board.mechanics!.tiles, portal: [] })
    let noPortalBest = -Infinity
    for (const walls of subsets(wallableCells(noPortal), noPortal.wallBudget)) {
      const result = evaluate(noPortal, walls)
      if (!result.escaped && result.score > noPortalBest) noPortalBest = result.score
    }
    expect(noPortalBest).toBeLessThan(12)
  })
})

describe('guided suggestion and status evidence', () => {
  it('suggests a legal wall cell on the current escape route, and none when enclosed', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'escape-routes-1')!
    const grid = lesson.grid
    const witness = escapeWitness(grid, [])
    expect(witness).toEqual([7, 6, 1])
    const suggestion = enclosureSuggestion(grid, [])
    expect(suggestion).not.toBeNull()
    expect(witness).toContain(suggestion!)
    expect(grid.wallAllowed(suggestion!)).toBe(true)
    // Walling the suggestion blocks that route; the horse may still escape elsewhere.
    expect(evaluate(grid, [suggestion!]).escaped).toBe(true)
    // Once enclosed (the guided example), there is nothing to suggest.
    expect(evaluate(grid, lesson.exampleWalls!).escaped).toBe(false)
    expect(enclosureSuggestion(grid, lesson.exampleWalls!)).toBeNull()
  })

  it('portals-1 suggestion never picks a protected portal endpoint', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'portals-1')!
    const suggestion = enclosureSuggestion(lesson.grid, [])
    expect(suggestion).not.toBeNull()
    expect(lesson.grid.mechanics!.portal).not.toContain(suggestion!)
    expect(suggestion).not.toBe(lesson.grid.horse)
  })

  it('status text names the actual exit cell and score breakdown', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'escape-routes-1')!
    const escaping = checkEnclosureObjective(lesson, [])
    expect(escaping.reason).toBe('escaped')
    const text = enclosureStatusText(lesson, escaping, [])
    expect(text).toContain('row 1, column 2')
    expect(text).toContain('3 cells')
    const enclosed = checkEnclosureObjective(lesson, lesson.exampleWalls!)
    expect(enclosed.met).toBe(true)
    expect(enclosureStatusText(lesson, enclosed, lesson.exampleWalls!)).toContain('score 6')
    expect(enclosureCellName(lesson.grid, 1)).toBe('row 1, column 2')
    expect(enclosureObjectiveText(lesson.objective)).toContain('enclose')
  })

  it('efficiency status text reports the wall limit when the score is met but walls exceed it', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'wall-efficiency-3')!
    // A 4-wall layout scoring 7 meets the target but exceeds the 3-wall limit.
    const walls = [2, 10, 17, 27]
    const result = evaluate(lesson.grid, walls)
    expect(result.escaped).toBe(false)
    expect(result.score).toBeGreaterThanOrEqual(5)
    const check = checkEnclosureObjective(lesson, walls)
    expect(check.met).toBe(false)
    expect(check.reason).toBe('over-wall-limit')
    expect(enclosureStatusText(lesson, check, walls)).toContain('at most 3')
  })
})

describe('sample plan labels and outcomes match the fixtures', () => {
  it('every sample plan label names the actual wall cells it lists', () => {
    for (const lesson of ENCLOSURE_LESSONS) {
      for (const alternative of lesson.alternatives) {
        for (const cell of alternative.walls) {
          expect(alternative.label, `${lesson.id}: ${alternative.label}`).toContain(enclosureCellName(lesson.grid, cell))
        }
      }
    }
  })

  it('evaluates every sample plan to its pinned real outcome', () => {
    const pinned: Record<string, { walls: number[]; escaped: boolean; score: number; area?: number; bonus?: number; penalty?: number }[]> = {
      'escape-routes-1': [
        { walls: [1], escaped: true, score: 0 },
        { walls: [6], escaped: true, score: 0 },
        { walls: [1, 14], escaped: false, score: 6, area: 6 },
      ],
      'wall-efficiency-1': [
        { walls: [11, 17], escaped: false, score: 1, area: 1 },
        { walls: [8, 11], escaped: false, score: 4, area: 4 },
        { walls: [1, 5, 8, 10], escaped: false, score: 6, area: 6 },
      ],
      'weighted-tiles-1': [
        { walls: [2, 14, 22], escaped: false, score: 5, area: 5, bonus: 3, penalty: -3 },
        { walls: [2, 13, 22], escaped: false, score: 7, area: 4, bonus: 3, penalty: 0 },
        { walls: [12, 14, 22], escaped: false, score: 0, area: 3, bonus: 0, penalty: -3 },
      ],
      'portals-1': [
        { walls: [18], escaped: true, score: 0 },
        { walls: [7, 18], escaped: false, score: 3, area: 3 },
        { walls: [3, 14, 18], escaped: false, score: 6, area: 6 },
      ],
    }
    for (const lesson of ENCLOSURE_LESSONS) {
      const expected = pinned[lesson.id]
      if (!expected) { expect(lesson.alternatives).toEqual([]); continue }
      expect(lesson.alternatives.map(alternative => alternative.walls)).toEqual(expected.map(entry => entry.walls))
      lesson.alternatives.forEach((alternative, index) => {
        const entry = expected[index]!
        const result = evaluate(lesson.grid, alternative.walls)
        expect(result.escaped, `${lesson.id} plan ${index}`).toBe(entry.escaped)
        expect(result.score, `${lesson.id} plan ${index}`).toBe(entry.score)
        if (!entry.escaped) {
          const breakdown = enclosureScoreBreakdown(lesson.grid, result.reachable)
          expect(breakdown.area).toBe(entry.area)
          if (entry.bonus !== undefined) expect(breakdown.bonus).toBe(entry.bonus)
          if (entry.penalty !== undefined) expect(breakdown.penalty).toBe(entry.penalty)
        }
      })
    }
  })
})

describe('prompt prose matches derived fixture facts', () => {
  it('escape-routes-1 counts moves, not cells, against the real witness', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'escape-routes-1')!
    const witness = escapeWitness(lesson.grid, [])!
    // [7, 6, 1] is three cells but two moves; the prompt says two moves.
    expect(witness).toEqual([7, 6, 1])
    expect(witness.length - 1).toBe(2)
    expect(lesson.prompt).toContain('two moves')
    expect(lesson.prompt).not.toContain('three')
  })

  it('portals-1 describes the real portal-hop direction from A to B', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'portals-1')!
    const grid = lesson.grid
    const a = grid.mechanics!.portal[0]!
    const b = grid.mechanics!.portal[1]!
    const witness = escapeWitness(grid, [])!
    expect(lesson.prompt).toContain('from endpoint A to endpoint B')
    // Endpoint A (first portal cell) is reached before B, and the hop between them is the portal.
    expect(witness.indexOf(a)).toBeGreaterThanOrEqual(0)
    expect(witness.indexOf(a)).toBeLessThan(witness.indexOf(b))
    expect(isPortalHop(grid, a, b)).toBe(true)
  })

  it('portals-3 "one step from the left edge" matches the two-cell witness exiting at column 0', () => {
    const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === 'portals-3')!
    const witness = escapeWitness(lesson.grid, [])!
    expect(lesson.prompt).toContain('one step from the left edge')
    expect(witness.length).toBe(2)
    const exit = witness[witness.length - 1]!
    expect(exit % lesson.grid.size).toBe(0)
  })

  it('weighted prompts name the real tile cells and values', () => {
    for (const id of ['weighted-tiles-1', 'weighted-tiles-2', 'weighted-tiles-3']) {
      const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === id)!
      for (const [cell, delta] of lesson.grid.mechanics!.tiles) {
        expect(lesson.prompt, `${id} tile ${cell}`).toContain(enclosureCellName(lesson.grid, cell))
        expect(lesson.prompt, `${id} tile ${cell} value`).toContain(delta > 0 ? `adds ${delta}` : `subtracts ${-delta}`)
      }
    }
    for (const id of ['portals-2', 'portals-3']) {
      const lesson = ENCLOSURE_LESSONS.find(candidate => candidate.id === id)!
      const cherry = lesson.grid.mechanics!.tiles.find(([, delta]) => delta > 0)!
      expect(lesson.prompt).toContain(`worth ${cherry[1]}`)
    }
  })
})
