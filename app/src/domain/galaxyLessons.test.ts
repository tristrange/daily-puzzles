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
 * certification independently of the module-load checks in galaxyLessons.ts,
 * and critically verify that all displayed prose (explanation, cue) is
 * derived from the actual proof — not hand-written claims that could drift
 * from the engine's geometry.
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

      it('every initial wall is a proven different boundary in the public trace', () => {
        const trace = deduceGalaxies(lesson.board)
        const provenBoundaries = new Set<string>()
        for (const step of trace.steps) {
          if ('a' in step && step.rule === 'different') {
            provenBoundaries.add(`${step.a}:${step.b}`)
          }
        }
        for (const wall of lesson.initialWalls) {
          expect(provenBoundaries.has(wall), `initial wall ${wall} must be proven`).toBe(true)
        }
      })

      it('target edge is not among the initial walls', () => {
        expect(lesson.initialWalls).not.toContain(lesson.targetEdge)
      })

      it('target edge is the engine-proven best draw at the initial state', () => {
        const hint = findGalaxyLogicHint(lesson.board, new Set(lesson.initialWalls))
        expect(hint.kind).toBe('draw')
        if (hint.kind === 'draw') {
          expect(hint.edge).toBe(lesson.targetEdge)
          expect(hint.proof.length).toBeGreaterThan(0)
        }
      })

      it('proof uses the technique characteristic rules', () => {
        const technique = galaxyTechniqueForLesson(lesson)
        const proofRules = new Set(lesson.proof.map(r => r.step.rule))
        const usesTechnique = technique.proofRules.some(rule => proofRules.has(rule))
        expect(usesTechnique, `proof must use one of [${technique.proofRules.join(', ')}]`).toBe(true)
      })

      it('targetCells are the two endpoints of the target edge', () => {
        const [a, b] = lesson.targetEdge.split(':').map(Number)
        expect(lesson.targetCells).toEqual([a, b])
      })

      it('presentation targetCells match lesson targetCells', () => {
        expect(lesson.presentation.targetCells).toEqual(lesson.targetCells)
      })

      it('presentation kind is action', () => {
        expect(lesson.presentation.kind).toBe('action')
      })

      it('presentation action is add (draw)', () => {
        expect(lesson.presentation.action).toBe('add')
      })

      it('evidenceCells exclude the target cells', () => {
        for (const cell of lesson.evidenceCells) {
          expect(lesson.targetCells).not.toContain(cell)
        }
      })

      it('presentation.cells equals targetCells plus evidenceCells', () => {
        const expected = [...new Set([...lesson.targetCells, ...lesson.evidenceCells])].sort((a, b) => a - b)
        const actual = [...lesson.presentation.cells].sort((a, b) => a - b)
        expect(actual).toEqual(expected)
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

      it('evidence cells and centres are within board bounds', () => {
        const cellCount = lesson.board.size * lesson.board.size
        for (const cell of lesson.evidenceCells) {
          expect(cell).toBeGreaterThanOrEqual(0)
          expect(cell).toBeLessThan(cellCount)
        }
        for (const centre of lesson.evidenceCentres) {
          expect(centre).toBeGreaterThanOrEqual(0)
          expect(centre).toBeLessThan(lesson.board.centres.length)
        }
      })
    })
  }
})

describe('galaxy lesson prose is derived from proof', () => {
  for (const lesson of GALAXY_LESSONS) {
    describe(lesson.id, () => {
      it('explanation equals the presentation summary', () => {
        expect(lesson.explanation).toBe(lesson.presentation.summary)
      })

      it('explanation is non-empty', () => {
        expect(lesson.explanation.length).toBeGreaterThan(0)
      })

      it('explanation mentions the target edge cells by coordinate', () => {
        // The explanation must reference the actual cells involved.
        // The presentation summary always includes the boundary conclusion
        // which names both target cells.
        const [a, b] = lesson.targetEdge.split(':').map(Number) as [number, number]
        const coordA = `R${Math.floor(a / lesson.board.size) + 1}C${a % lesson.board.size + 1}`
        const coordB = `R${Math.floor(b / lesson.board.size) + 1}C${b % lesson.board.size + 1}`
        expect(lesson.explanation).toContain(coordA)
        expect(lesson.explanation).toContain(coordB)
      })

      it('cue is derived from a proof premise (not the boundary conclusion)', () => {
        const premiseTexts = lesson.proof
          .filter(r => !('a' in r.step))
          .map(r => r.text)
        expect(premiseTexts).toContain(lesson.cue)
      })

      it('cue prefers the technique characteristic rule when present', () => {
        const technique = galaxyTechniqueForLesson(lesson)
        const techniquePremises = lesson.proof.filter(
          r => !('a' in r.step) && technique.proofRules.includes(r.step.rule),
        )
        if (techniquePremises.length > 0) {
          expect(techniquePremises.map(r => r.text)).toContain(lesson.cue)
        }
      })

      it('every proof reason text is non-empty', () => {
        for (const reason of lesson.proof) {
          expect(reason.text.length).toBeGreaterThan(0)
        }
      })

      it('proof conclusion is a different boundary step', () => {
        const conclusion = lesson.proof[lesson.proof.length - 1]!
        expect('a' in conclusion.step).toBe(true)
        if ('a' in conclusion.step) {
          expect(conclusion.step.rule).toBe('different')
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
  it('lesson ids do not collide with daily puzzle id formats', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.id).not.toMatch(/^\d{4}-\d{2}-\d{2}/)
    }
  })

  it('no lesson board matches an active daily puzzle', () => {
    // Lesson boards use small sizes (3x3 to 6x6) with specific centre
    // configurations. Daily puzzles are 7x7 or 9x9.
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.board.size).toBeLessThanOrEqual(6)
    }
  })
})
