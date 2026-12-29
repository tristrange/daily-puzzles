import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  EnclosureGrid,
  createEnclosureGame,
  escapeWitness,
  evaluate,
  isPortalHop,
  toggleWall,
} from './enclosure'
import previews from './enclosurePreviews.json'
import v4Previews from './enclosureV4Previews.json'
import experimentalPreviews from './enclosureExperimentalPreviews.json'
import {
  ENCLOSURE_WALKTHROUGH_CLASSIC,
  ENCLOSURE_WALKTHROUGH_PLANS,
  ENCLOSURE_WALKTHROUGH_STEPS,
  ENCLOSURE_WALKTHROUGH_WEIGHTED,
  enclosureWalkthroughGrid,
  enclosureWalkthroughInitial,
  enclosureWalkthroughRehearsalComplete,
} from './enclosureWalkthrough'

/**
 * Every number the walkthrough quotes is certified here against the same pure
 * rules engine the live game uses: evaluate for reachable/score/escape,
 * escapeWitness for the shown routes, toggleWall for rehearsal moves — plus a
 * brute-force optimum over every wall set within budget. The fixtures must
 * match no published daily or preview board.
 */

const classic = ENCLOSURE_WALKTHROUGH_CLASSIC
const weighted = ENCLOSURE_WALKTHROUGH_WEIGHTED
const steps = ENCLOSURE_WALKTHROUGH_STEPS
const PLANS = ENCLOSURE_WALKTHROUGH_PLANS

/** Every wall subset of `grid` within budget, as sorted arrays. */
function wallSubsets(grid: EnclosureGrid): number[][] {
  const wallable = Array.from({ length: grid.cellCount }, (_, cell) => cell).filter((cell) => grid.wallAllowed(cell))
  const out: number[][] = []
  const choose = (start: number, current: number[]) => {
    out.push([...current])
    if (current.length === grid.wallBudget) return
    for (let i = start; i < wallable.length; i++) {
      current.push(wallable[i]!)
      choose(i + 1, current)
      current.pop()
    }
  }
  choose(0, [])
  return out
}

/** The best enclosed score over every wall set within budget, and its plans. */
function bruteForceOptimum(grid: EnclosureGrid): { best: number; plans: number[][] } {
  let best = -Infinity
  let plans: number[][] = []
  for (const walls of wallSubsets(grid)) {
    const result = evaluate(grid, walls)
    if (result.escaped) continue
    if (result.score > best) { best = result.score; plans = [walls] }
    else if (result.score === best) plans.push(walls)
  }
  return { best, plans }
}

describe('enclosure walkthrough fixtures', () => {
  it('are compact synthetic boards with declared optima', () => {
    expect(classic.size).toBe(4)
    expect(classic.wallBudget).toBe(6)
    expect(classic.optimalScore).toBe(4)
    expect(classic.mechanics).toBeNull()
    expect(weighted.size).toBe(5)
    expect(weighted.wallBudget).toBe(3)
    expect(weighted.optimalScore).toBe(9)
    expect(weighted.mechanics?.tiles).toEqual([[7, 5], [11, -3]])
    expect(weighted.mechanics?.portal).toEqual([6, 18])
  })

  it('match no published daily or preview board', () => {
    const signature = (size: number, water: readonly number[], horse: number, wallBudget: number) =>
      `${size}:${[...water].join(',')}:${horse}:${wallBudget}`
    const published = new Set<string>()
    const puzzlesDir = join(__dirname, '../../public/puzzles')
    for (const file of readdirSync(puzzlesDir).filter((f) => f.endsWith('-enclosure.json'))) {
      const data = JSON.parse(readFileSync(join(puzzlesDir, file), 'utf8')) as {
        type: string
        board?: { size: number; water: number[]; horse: number; wallBudget: number }
      }
      if (data.type === 'enclosure' && data.board) {
        published.add(signature(data.board.size, data.board.water, data.board.horse, data.board.wallBudget))
      }
    }
    for (const list of [previews, v4Previews, experimentalPreviews] as readonly { size: number; water: number[]; horse: number; wallBudget: number }[][]) {
      for (const board of list) published.add(signature(board.size, board.water, board.horse, board.wallBudget))
    }
    expect(published.size).toBeGreaterThan(0)
    expect(published.has(signature(classic.size, classic.water, classic.horse, classic.wallBudget))).toBe(false)
    expect(published.has(signature(weighted.size, weighted.water, weighted.horse, weighted.wallBudget))).toBe(false)
  })

  it('certify the classic board claims with the real engine', () => {
    // No walls: the horse escapes in one step up to the top edge.
    const empty = evaluate(classic, [])
    expect(empty.escaped).toBe(true)
    expect(empty.score).toBe(0)
    expect(empty.reachable).toHaveLength(14)
    expect(escapeWitness(classic, [])).toEqual(PLANS.classicEscape)

    // First walls: the meadow shrinks but the horse still escapes.
    const first = evaluate(classic, PLANS.classicFirstWalls)
    expect(first.escaped).toBe(true)
    expect(first.reachable).toHaveLength(9)

    // The taught plan encloses the four interior cells for the optimal 4.
    const plan = evaluate(classic, PLANS.classicPlan)
    expect(plan.escaped).toBe(false)
    expect(plan.reachable).toEqual([5, 6, 9, 10])
    expect(plan.score).toBe(4)
    expect(plan.score).toBe(classic.optimalScore)

    // The alternative seals the horse in alone: valid, score 1.
    const alternative = evaluate(classic, PLANS.classicAlternative)
    expect(alternative.escaped).toBe(false)
    expect(alternative.reachable).toEqual([5])
    expect(alternative.score).toBe(1)

    // Brute force confirms 4 is the optimum over every wall set in budget.
    const { best } = bruteForceOptimum(classic)
    expect(best).toBe(4)
    expect(best).toBe(classic.optimalScore)
  })

  it('certify the weighted board claims with the real engine', () => {
    // No walls: the horse exits through the portal to edge cell 19.
    const empty = evaluate(weighted, [])
    expect(empty.escaped).toBe(true)
    expect(empty.score).toBe(0)
    const witness = escapeWitness(weighted, [])
    expect(witness).toEqual(PLANS.weightedEscape)
    expect(isPortalHop(weighted, 6, 18)).toBe(true)

    // Walling the exit encloses for 7 = 5 area + 5 cherry − 3 bee.
    const exit = evaluate(weighted, PLANS.weightedExitWall)
    expect(exit.escaped).toBe(false)
    expect(exit.reachable).toEqual([6, 7, 11, 12, 18])
    expect(exit.score).toBe(7)

    // Covering the bee cancels its penalty: 9 = 4 area + 5 cherry, the optimum.
    const plan = evaluate(weighted, PLANS.weightedPlan)
    expect(plan.escaped).toBe(false)
    expect(plan.reachable).toEqual([6, 7, 12, 18])
    expect(plan.score).toBe(9)
    expect(plan.score).toBe(weighted.optimalScore)

    const { best } = bruteForceOptimum(weighted)
    expect(best).toBe(9)
    expect(best).toBe(weighted.optimalScore)
  })

  it('enforce the portal and budget rules the copy teaches', () => {
    // Portal endpoints can never be walled.
    expect(weighted.wallAllowed(6)).toBe(false)
    expect(weighted.wallAllowed(18)).toBe(false)
    let game = createEnclosureGame(weighted)
    expect(toggleWall(game, 6)).toBe(game)
    expect(toggleWall(game, 18)).toBe(game)
    // Water and the horse cannot be walled either.
    expect(toggleWall(game, 0)).toBe(game)
    expect(toggleWall(game, 12)).toBe(game)
    // The budget binds: three walls placed, a fourth is refused.
    game = toggleWall(game, 7)
    game = toggleWall(game, 11)
    game = toggleWall(game, 19)
    expect(game.walls).toEqual([7, 11, 19])
    expect(toggleWall(game, 6)).toBe(game)
    // Toggling a placed wall removes it (the real tap cycle).
    expect(toggleWall(game, 19).walls).toEqual([7, 11])
  })
})

describe('enclosure walkthrough steps', () => {
  it('has between 6 and 10 steps, starting empty and ending enclosed', () => {
    expect(steps.length).toBeGreaterThanOrEqual(6)
    expect(steps.length).toBeLessThanOrEqual(10)
    expect(steps[0]!.walls).toHaveLength(0)
    const last = steps[steps.length - 1]!
    expect(last.showEnclosed).toBe(true)
    const finalResult = evaluate(enclosureWalkthroughGrid(last), last.walls)
    expect(finalResult.escaped).toBe(false)
    for (const step of steps.slice(0, -1)) expect(step.showEnclosed).toBeUndefined()
  })

  it('use only legal, in-budget, sorted walls and real cell indices', () => {
    for (const step of steps) {
      const grid = enclosureWalkthroughGrid(step)
      const walls = [...step.walls]
      expect(walls).toEqual([...walls].sort((a, b) => a - b))
      expect(walls.length).toBeLessThanOrEqual(grid.wallBudget)
      for (const cell of walls) expect(grid.wallAllowed(cell)).toBe(true)
      for (const cell of [...(step.highlightCells ?? []), ...(step.supportCells ?? []), ...(step.escapePath ?? [])]) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(grid.cellCount)
      }
      if (step.rehearse) {
        for (const cell of step.rehearse.cells) expect(grid.wallAllowed(cell)).toBe(true)
        // The opening state plus the rehearsal cells stays within budget.
        const initial = enclosureWalkthroughInitial(step)
        expect(initial.length + step.rehearse.cells.length).toBeLessThanOrEqual(grid.wallBudget)
      }
    }
  })

  it('show only escape routes the real witness engine produces', () => {
    for (const step of steps) {
      if (!step.escapePath) continue
      const grid = enclosureWalkthroughGrid(step)
      expect(escapeWitness(grid, step.walls)).toEqual(step.escapePath)
      // The shown route actually escapes from the snapshot walls.
      expect(evaluate(grid, step.walls).escaped).toBe(true)
    }
  })

  it('open each rehearsal without its cells and complete onto the snapshot', () => {
    for (const step of steps) {
      const grid = enclosureWalkthroughGrid(step)
      const initial = enclosureWalkthroughInitial(step)
      if (!step.rehearse) {
        expect(initial).toEqual(step.walls)
        continue
      }
      expect(enclosureWalkthroughRehearsalComplete(step, initial)).toBe(false)
      for (const cell of step.rehearse.cells) expect(initial).not.toContain(cell)
      // Placing the taught walls through the real toggleWall reaches the snapshot.
      let game = { grid, walls: initial }
      for (const cell of step.rehearse.cells) game = toggleWall(game, cell)
      expect(enclosureWalkthroughRehearsalComplete(step, game.walls)).toBe(true)
      expect(game.walls).toEqual(step.walls)
    }
  })

  it('quote only scores the real engine produces for the snapshot walls', () => {
    const byId = new Map(steps.map((step) => [step.id, step]))
    const classicPlan = evaluate(classic, byId.get('enclosed')!.walls)
    expect(classicPlan.escaped).toBe(false)
    expect(classicPlan.score).toBe(4)
    const objective = evaluate(classic, byId.get('score-objective')!.walls)
    expect(objective.score).toBe(4)
    // The alternative plan the objective step quotes scores 1 and validates.
    const alternative = evaluate(classic, PLANS.classicAlternative)
    expect(alternative.escaped).toBe(false)
    expect(alternative.score).toBe(1)
    const exit = evaluate(weighted, byId.get('wall-the-exit')!.walls)
    expect(exit.escaped).toBe(false)
    expect(exit.score).toBe(7)
    const bee = evaluate(weighted, byId.get('cover-the-bee')!.walls)
    expect(bee.escaped).toBe(false)
    expect(bee.score).toBe(9)
    // The score breakdown arithmetic the copy quotes.
    const reachable = new Set(bee.reachable)
    const area = bee.reachable.length
    const bonus = (weighted.mechanics?.tiles ?? []).filter(([cell, delta]) => delta > 0 && reachable.has(cell)).reduce((sum, [, delta]) => sum + delta, 0)
    const penalty = (weighted.mechanics?.tiles ?? []).filter(([cell, delta]) => delta < 0 && reachable.has(cell)).reduce((sum, [, delta]) => sum + delta, 0)
    expect(area).toBe(4)
    expect(bonus).toBe(5)
    expect(penalty).toBe(0)
    expect(area + bonus + penalty).toBe(9)
  })

  it('stage weighted mechanics only on weighted-board steps', () => {
    for (const step of steps) {
      const grid = enclosureWalkthroughGrid(step)
      if (step.board === 'classic') expect(grid.mechanics).toBeNull()
      else expect(grid.mechanics).not.toBeNull()
    }
    // No weighted mechanic appears before the weighted stage begins.
    const firstWeighted = steps.findIndex((step) => step.board === 'weighted')
    expect(firstWeighted).toBeGreaterThan(0)
    for (const step of steps.slice(0, firstWeighted)) {
      expect(step.highlightCells ?? []).not.toContain(7)
    }
  })
})
