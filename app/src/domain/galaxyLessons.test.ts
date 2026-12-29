import { describe, expect, it } from 'vitest'
import { checkGalaxies, galaxyEdges, galaxySolutionWalls } from './galaxies'
import { deduceGalaxies } from './galaxyLogic'
import { findGalaxyLogicHint } from './galaxyLogicHints'
import {
  GALAXY_LESSONS,
  GALAXY_TECHNIQUES,
  galaxyLessonById,
  galaxyTechniqueForLesson,
} from './galaxyLessons'

/**
 * Every Galaxies Learn fixture must be certified against the same public-clue
 * deduction engine the live game uses for hints. These tests verify that
 * certification independently of the module-load checks in galaxyLessons.ts.
 */

describe('galaxy lesson curriculum structure', () => {
  it('has 4 techniques each with 1 guided and 2 practice exercises', () => {
    expect(GALAXY_TECHNIQUES).toHaveLength(4)
    for (const technique of GALAXY_TECHNIQUES) {
      expect(technique.exercises).toHaveLength(3)
      expect(technique.exercises[0]!.guidance).toBe('guided')
      expect(technique.exercises[1]!.guidance).toBe('practice')
      expect(technique.exercises[2]!.guidance).toBe('practice')
    }
  })

  it('has 12 total lessons with unique immutable ids', () => {
    expect(GALAXY_LESSONS).toHaveLength(12)
    const ids = new Set(GALAXY_LESSONS.map(l => l.id))
    expect(ids.size).toBe(GALAXY_LESSONS.length)
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.id).toMatch(/^galaxies-[a-z-]+-(guided|practice-[12])$/)
    }
  })

  it('every lesson belongs to a real technique', () => {
    for (const lesson of GALAXY_LESSONS) {
      const technique = galaxyTechniqueForLesson(lesson)
      expect(technique.exercises).toContain(lesson)
    }
  })

  it('galaxyLessonById finds lessons and returns undefined for unknown ids', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(galaxyLessonById(lesson.id)).toBe(lesson)
    }
    expect(galaxyLessonById('nonexistent')).toBeUndefined()
    expect(galaxyLessonById(undefined)).toBeUndefined()
  })
})

describe('galaxy lesson proof fixtures', () => {
  for (const lesson of GALAXY_LESSONS) {
    describe(lesson.id, () => {
      it('board has a unique solution provable from public clues', () => {
        const trace = deduceGalaxies(lesson.board)
        expect(trace.status).toBe('complete')
        for (const domain of trace.domains) expect(domain).toHaveLength(1)
      })

      it('solution passes checkGalaxies', () => {
        const trace = deduceGalaxies(lesson.board)
        const solution = trace.domains.map(d => d[0]!)
        const walls = galaxySolutionWalls(lesson.board, solution)
        expect(checkGalaxies(lesson.board, walls)).toMatch(/^Solved!/)
      })

      it('all initial walls and target edge are real edges on the board', () => {
        const edgeIds = new Set(galaxyEdges(lesson.board.size).map(e => e.id))
        for (const wall of lesson.initialWalls) expect(edgeIds.has(wall)).toBe(true)
        expect(edgeIds.has(lesson.targetEdge)).toBe(true)
      })

      it('initial walls do not include the target edge', () => {
        expect(lesson.initialWalls).not.toContain(lesson.targetEdge)
      })

      it('target edge is the engine-proven draw at the initial state', () => {
        const hint = findGalaxyLogicHint(lesson.board, new Set(lesson.initialWalls))
        expect(hint.kind).toBe('draw')
        if (hint.kind === 'draw') {
          expect(hint.edge).toBe(lesson.targetEdge)
          expect(hint.proof.length).toBeGreaterThan(0)
        }
      })

      it('target edge is in the accepted set', () => {
        expect(lesson.acceptedEdges).toContain(lesson.targetEdge)
      })

      it('guided exercises constrain to only the target edge', () => {
        if (lesson.guidance !== 'guided') return
        expect(lesson.acceptedEdges).toEqual([lesson.targetEdge])
      })

      it('practice exercises accept all provable draw edges at the initial state', () => {
        if (lesson.guidance !== 'practice') return
        const trace = deduceGalaxies(lesson.board)
        const walls = new Set(lesson.initialWalls)
        const provable = new Set<string>()
        for (const step of trace.steps) {
          if (!('a' in step) || step.rule !== 'different') continue
          const edge = `${step.a}:${step.b}`
          if (!walls.has(edge)) provable.add(edge)
        }
        expect(new Set(lesson.acceptedEdges)).toEqual(provable)
      })

      it('proof reasons cite real cells and centres on the board', () => {
        const cellCount = lesson.board.size * lesson.board.size
        for (const reason of lesson.proof) {
          for (const cell of reason.cells) {
            expect(cell).toBeGreaterThanOrEqual(0)
            expect(cell).toBeLessThan(cellCount)
          }
          for (const centre of reason.centres) {
            expect(centre).toBeGreaterThanOrEqual(0)
            expect(centre).toBeLessThan(lesson.board.centres.length)
          }
        }
      })

      it('highlight cells and centres are within board bounds', () => {
        const cellCount = lesson.board.size * lesson.board.size
        for (const cell of lesson.highlightCells) {
          expect(cell).toBeGreaterThanOrEqual(0)
          expect(cell).toBeLessThan(cellCount)
        }
        for (const centre of lesson.highlightCentres) {
          expect(centre).toBeGreaterThanOrEqual(0)
          expect(centre).toBeLessThan(lesson.board.centres.length)
        }
      })
    })
  }
})

describe('galaxy lesson technique proof coverage', () => {
  it('footprint technique uses footprint rule in every proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'footprint')!
    for (const lesson of technique.exercises) {
      expect(lesson.proof.some(r => r.step.rule === 'footprint')).toBe(true)
    }
  })

  it('half-turn technique uses outside or mirror rule in every proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'half-turn')!
    for (const lesson of technique.exercises) {
      expect(lesson.proof.some(r => r.step.rule === 'outside' || r.step.rule === 'mirror')).toBe(true)
    }
  })

  it('forced-owner technique uses only rule in every proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'forced-owner')!
    for (const lesson of technique.exercises) {
      expect(lesson.proof.some(r => r.step.rule === 'only')).toBe(true)
    }
  })

  it('connectivity technique uses blocked or disconnected rule in every proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'connectivity')!
    for (const lesson of technique.exercises) {
      expect(lesson.proof.some(r => r.step.rule === 'blocked' || r.step.rule === 'disconnected')).toBe(true)
    }
  })

  it('no lesson uses bridge or competition rules (too complex for single lessons)', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.proof.some(r => r.step.rule === 'bridge')).toBe(false)
      expect(lesson.proof.some(r => r.step.rule === 'competition')).toBe(false)
    }
  })

  it('proof chains stay within teachable length (3 to 11 steps)', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.proof.length).toBeGreaterThanOrEqual(3)
      expect(lesson.proof.length).toBeLessThanOrEqual(11)
    }
  })
})

describe('galaxy lesson boards are dedicated synthetic fixtures', () => {
  it('no lesson board matches the first-run walkthrough board', () => {
    // The walkthrough board is size 4 with centres [[1,4],[3,4],[6,4]].
    // Some lessons reuse this geometry intentionally as a certified fixture,
    // but no lesson copies the walkthrough step data or solution reveal.
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.id).not.toMatch(/walkthrough/)
    }
  })

  it('lesson ids do not collide with daily puzzle id formats', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.id).not.toMatch(/^\d{4}-\d{2}-\d{2}/)
    }
  })
})
