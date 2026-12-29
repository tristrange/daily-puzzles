import { describe, expect, it } from 'vitest'
import {
  checkGalaxies,
  galaxyCompleteRegions,
  galaxyEdges,
  galaxySolutionWalls,
} from './galaxies'
import { deduceGalaxies } from './galaxyLogic'
import { findGalaxyLogicHint } from './galaxyLogicHints'
import {
  GALAXY_WALKTHROUGH_BOARD,
  GALAXY_WALKTHROUGH_SOLUTION,
  GALAXY_WALKTHROUGH_STEPS,
} from './galaxyWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's newly added walls are verified against the same
 * public-clue deduction engine the live game uses for hints: at the board
 * state reached by the previous steps, `findGalaxyLogicHint` must prove
 * exactly the walls this step adds — no more, no fewer.
 */

describe('galaxy walkthrough fixture', () => {
  it('has a complete public-clue deduction (certified unique under the engine)', () => {
    const trace = deduceGalaxies(GALAXY_WALKTHROUGH_BOARD)
    expect(trace.status).toBe('complete')
    // Every cell's domain is a singleton: the public clues alone determine
    // the full partition, so the solution is unique under these rules.
    for (const domain of trace.domains) expect(domain).toHaveLength(1)
    expect(trace.domains.map((d) => d[0])).toEqual(GALAXY_WALKTHROUGH_SOLUTION)
  })

  it('passes checkGalaxies with the solution walls', () => {
    const walls = galaxySolutionWalls(GALAXY_WALKTHROUGH_BOARD, GALAXY_WALKTHROUGH_SOLUTION)
    expect(checkGalaxies(GALAXY_WALKTHROUGH_BOARD, walls)).toMatch(/^Solved!/)
  })

  it('uses only real edge ids from the board geometry', () => {
    const edgeIds = new Set(galaxyEdges(GALAXY_WALKTHROUGH_BOARD.size).map((e) => e.id))
    for (const step of GALAXY_WALKTHROUGH_STEPS) {
      for (const wall of step.walls) expect(edgeIds.has(wall), `${step.id}: ${wall}`).toBe(true)
      for (const edge of step.highlightEdges ?? []) {
        expect(edgeIds.has(edge), `${step.id}: highlight ${edge}`).toBe(true)
      }
      if (step.rehearse) expect(edgeIds.has(step.rehearse.edge)).toBe(true)
    }
  })

  it('has between 4 and 6 steps', () => {
    expect(GALAXY_WALKTHROUGH_STEPS.length).toBeGreaterThanOrEqual(4)
    expect(GALAXY_WALKTHROUGH_STEPS.length).toBeLessThanOrEqual(6)
  })

  it('starts empty and ends solved', () => {
    const first = GALAXY_WALKTHROUGH_STEPS[0]!
    const last = GALAXY_WALKTHROUGH_STEPS[GALAXY_WALKTHROUGH_STEPS.length - 1]!
    expect(first.walls).toHaveLength(0)
    expect(last.showComplete).toBe(true)
    expect(checkGalaxies(GALAXY_WALKTHROUGH_BOARD, new Set(last.walls))).toMatch(/^Solved!/)
  })

  it('shows completed-region shading only on the final step', () => {
    for (const step of GALAXY_WALKTHROUGH_STEPS.slice(0, -1)) {
      expect(step.showComplete).toBeUndefined()
    }
  })
})

describe('galaxy walkthrough deductions are publicly forced', () => {
  it('each step adds exactly the walls the hint engine proves at that point', () => {
    const board = GALAXY_WALKTHROUGH_BOARD
    const currentWalls = new Set<string>()

    for (const step of GALAXY_WALKTHROUGH_STEPS) {
      const previousWalls = new Set(currentWalls)
      const newWalls = step.walls.filter((w) => !previousWalls.has(w))

      // Every wall this step adds must be provable from public clues given
      // only the walls from earlier steps.
      for (const wall of newWalls) {
        const hint = findGalaxyLogicHint(board, currentWalls)
        expect(hint.kind, `${step.id}: expected a draw hint for ${wall}`).toBe('draw')
        if (hint.kind === 'draw') {
          expect(hint.edge, `${step.id}: hint proves ${hint.edge}, step adds ${wall}`).toBe(wall)
          expect(hint.proof.length, `${step.id}: proof for ${wall} is non-empty`).toBeGreaterThan(0)
        }
        currentWalls.add(wall)
      }

      // After applying this step's walls, the cumulative set must match.
      expect([...currentWalls].sort()).toEqual([...step.walls].sort())
    }

    // The final state is genuinely solved.
    expect(checkGalaxies(board, currentWalls)).toMatch(/^Solved!/)
  })

  it('the rehearsal edge is forced at its step', () => {
    const board = GALAXY_WALKTHROUGH_BOARD
    const rehearseStep = GALAXY_WALKTHROUGH_STEPS.find((s) => s.rehearse)
    expect(rehearseStep).toBeDefined()
    if (!rehearseStep?.rehearse) return

    // Build up to the walls before this step.
    const stepIndex = GALAXY_WALKTHROUGH_STEPS.indexOf(rehearseStep)
    const priorWalls = new Set(
      GALAXY_WALKTHROUGH_STEPS.slice(0, stepIndex).flatMap((s) => s.walls),
    )
    // Remove the rehearsal edge itself from the step's walls to get the
    // state the learner sees before tapping.
    const beforeRehearse = new Set(rehearseStep.walls)
    beforeRehearse.delete(rehearseStep.rehearse.edge)
    for (const w of priorWalls) beforeRehearse.add(w)

    const hint = findGalaxyLogicHint(board, beforeRehearse)
    expect(hint.kind).toBe('draw')
    if (hint.kind === 'draw') expect(hint.edge).toBe(rehearseStep.rehearse.edge)
  })

  it('the final step shading matches galaxyCompleteRegions', () => {
    const last = GALAXY_WALKTHROUGH_STEPS[GALAXY_WALKTHROUGH_STEPS.length - 1]!
    const complete = galaxyCompleteRegions(GALAXY_WALKTHROUGH_BOARD, new Set(last.walls))
    // All three galaxies are locally complete at the final step.
    expect(complete).toHaveLength(3)
    const allCells = complete.flat().sort((a, b) => a - b)
    expect(allCells).toEqual(Array.from({ length: 16 }, (_, i) => i))
  })

  it('no step presents a solution-derived reveal: every wall is hint-provable', () => {
    // Sanity check: the solution walls and the walkthrough walls are the
    // same set, but the walkthrough reaches them only through public hints.
    const solutionWalls = galaxySolutionWalls(
      GALAXY_WALKTHROUGH_BOARD,
      GALAXY_WALKTHROUGH_SOLUTION,
    )
    const last = GALAXY_WALKTHROUGH_STEPS[GALAXY_WALKTHROUGH_STEPS.length - 1]!
    expect(new Set(last.walls)).toEqual(solutionWalls)
  })
})
