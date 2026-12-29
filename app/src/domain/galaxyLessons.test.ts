import { describe, expect, it } from 'vitest'
import { checkGalaxies, galaxyEdges, galaxySolutionWalls } from './galaxies'
import { deduceGalaxies } from './galaxyLogic'
import { enumerateGalaxyDrawProofs } from './galaxyLogicHints'
import {
  GALAXY_LESSONS,
  GALAXY_TECHNIQUES,
  galaxyLessonById,
  galaxyLessonEdgeFor,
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

      it('all initial walls are real edges on the board', () => {
        const edgeIds = new Set(galaxyEdges(lesson.board.size).map(e => e.id))
        for (const wall of lesson.initialWalls) expect(edgeIds.has(wall)).toBe(true)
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

      it('has at least one technique-matching edge', () => {
        expect(lesson.techniqueEdges.length).toBeGreaterThan(0)
      })

      it('every technique edge proof uses the technique characteristic rules', () => {
        const technique = galaxyTechniqueForLesson(lesson)
        for (const edge of lesson.techniqueEdges) {
          const usesTechnique = technique.proofRules.some(rule => edge.rules.has(rule))
          expect(usesTechnique, `edge ${edge.edge} must use one of [${technique.proofRules.join(', ')}]`).toBe(true)
        }
      })

      it('every other-technique edge proof does NOT use the technique rules', () => {
        const technique = galaxyTechniqueForLesson(lesson)
        for (const edge of lesson.otherTechniqueEdges) {
          const usesTechnique = technique.proofRules.some(rule => edge.rules.has(rule))
          expect(usesTechnique, `edge ${edge.edge} should not match technique`).toBe(false)
        }
      })

      it('technique edges and other-technique edges are disjoint', () => {
        const techniqueSet = new Set(lesson.techniqueEdges.map(e => e.edge))
        for (const edge of lesson.otherTechniqueEdges) {
          expect(techniqueSet.has(edge.edge)).toBe(false)
        }
      })

      it('no initial wall appears in technique or other-technique edges', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          expect(lesson.initialWalls).not.toContain(edge.edge)
        }
      })

      it('guided lessons have a guidedEdge from techniqueEdges', () => {
        if (lesson.guidance !== 'guided') {
          expect(lesson.guidedEdge).toBeNull()
          return
        }
        expect(lesson.guidedEdge).not.toBeNull()
        expect(lesson.techniqueEdges).toContain(lesson.guidedEdge)
      })

      it('guidedEdge is the shortest-proof technique edge', () => {
        if (!lesson.guidedEdge) return
        const shortest = lesson.techniqueEdges.reduce((a, b) =>
          a.proof.length <= b.proof.length ? a : b)
        expect(lesson.guidedEdge.edge).toBe(shortest.edge)
      })

      it('every edge has non-empty proof, explanation, and cue', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          expect(edge.proof.length).toBeGreaterThan(0)
          expect(edge.explanation.length).toBeGreaterThan(0)
          expect(edge.cue.length).toBeGreaterThan(0)
        }
      })

      it('every edge targetCells are the endpoints of its edge', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          const [a, b] = edge.edge.split(':').map(Number)
          expect(edge.targetCells).toEqual([a, b])
        }
      })

      it('every edge evidenceCells exclude its target cells', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          for (const cell of edge.evidenceCells) {
            expect(edge.targetCells).not.toContain(cell)
          }
        }
      })

      it('every edge explanation equals its presentation summary', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          expect(edge.explanation).toBe(edge.presentation.summary)
        }
      })

      it('every edge explanation names its target cells by coordinate', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          const [a, b] = edge.edge.split(':').map(Number) as [number, number]
          const size = lesson.board.size
          const coordA = `R${Math.floor(a / size) + 1}C${a % size + 1}`
          const coordB = `R${Math.floor(b / size) + 1}C${b % size + 1}`
          expect(edge.explanation).toContain(coordA)
          expect(edge.explanation).toContain(coordB)
        }
      })

      it('every edge cue is a proof premise text', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          const premiseTexts = edge.proof
            .filter(r => !('a' in r.step))
            .map(r => r.text)
          expect(premiseTexts).toContain(edge.cue)
        }
      })

      it('every edge proof conclusion is a different boundary step', () => {
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          const conclusion = edge.proof[edge.proof.length - 1]!
          expect('a' in conclusion.step).toBe(true)
          if ('a' in conclusion.step) {
            expect(conclusion.step.rule).toBe('different')
          }
        }
      })

      it('every edge proof reason cites real cells and centres', () => {
        const cellCount = lesson.board.size * lesson.board.size
        for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
          for (const reason of edge.proof) {
            for (const cell of reason.cells) {
              expect(cell).toBeGreaterThanOrEqual(0)
              expect(cell).toBeLessThan(cellCount)
            }
            for (const centre of reason.centres) {
              expect(centre).toBeGreaterThanOrEqual(0)
              expect(centre).toBeLessThan(lesson.board.centres.length)
            }
          }
        }
      })

      it('galaxyLessonEdgeFor finds technique and other-technique edges', () => {
        for (const edge of lesson.techniqueEdges) {
          const match = galaxyLessonEdgeFor(lesson, edge.edge)
          expect(match?.kind).toBe('technique')
          expect(match?.edge.edge).toBe(edge.edge)
        }
        for (const edge of lesson.otherTechniqueEdges) {
          const match = galaxyLessonEdgeFor(lesson, edge.edge)
          expect(match?.kind).toBe('other-technique')
          expect(match?.edge.edge).toBe(edge.edge)
        }
        // Unknown edge returns null
        expect(galaxyLessonEdgeFor(lesson, '999:1000')).toBeNull()
      })

      it('enumerated proofs match the lesson edge classification', () => {
        const enumerated = enumerateGalaxyDrawProofs(lesson.board, new Set(lesson.initialWalls))
        const technique = galaxyTechniqueForLesson(lesson)
        const expectedTechnique = enumerated.filter(p =>
          technique.proofRules.some(rule => p.rules.has(rule)))
        const expectedOther = enumerated.filter(p =>
          !technique.proofRules.some(rule => p.rules.has(rule)))
        expect(lesson.techniqueEdges.map(e => e.edge).sort()).toEqual(
          expectedTechnique.map(p => p.edge).sort())
        expect(lesson.otherTechniqueEdges.map(e => e.edge).sort()).toEqual(
          expectedOther.map(p => p.edge).sort())
      })
    })
  }
})

describe('galaxy lesson technique proof coverage', () => {
  it('footprint technique uses footprint rule in every technique edge proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'footprint')!
    for (const lesson of technique.exercises) {
      for (const edge of lesson.techniqueEdges) {
        expect(edge.rules.has('footprint')).toBe(true)
      }
    }
  })

  it('half-turn technique uses outside or mirror rule in every technique edge proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'half-turn')!
    for (const lesson of technique.exercises) {
      for (const edge of lesson.techniqueEdges) {
        expect(edge.rules.has('outside') || edge.rules.has('mirror')).toBe(true)
      }
    }
  })

  it('forced-owner technique uses only rule in every technique edge proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'forced-owner')!
    for (const lesson of technique.exercises) {
      for (const edge of lesson.techniqueEdges) {
        expect(edge.rules.has('only')).toBe(true)
      }
    }
  })

  it('connectivity technique uses blocked or disconnected rule in every technique edge proof', () => {
    const technique = GALAXY_TECHNIQUES.find(t => t.id === 'connectivity')!
    for (const lesson of technique.exercises) {
      for (const edge of lesson.techniqueEdges) {
        expect(edge.rules.has('blocked') || edge.rules.has('disconnected')).toBe(true)
      }
    }
  })

  it('no lesson uses bridge or competition rules (too complex for single lessons)', () => {
    for (const lesson of GALAXY_LESSONS) {
      for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
        expect(edge.rules.has('bridge')).toBe(false)
        expect(edge.rules.has('competition')).toBe(false)
      }
    }
  })

  it('proof chains stay within teachable length (3 to 11 steps)', () => {
    for (const lesson of GALAXY_LESSONS) {
      for (const edge of [...lesson.techniqueEdges, ...lesson.otherTechniqueEdges]) {
        expect(edge.proof.length).toBeGreaterThanOrEqual(3)
        expect(edge.proof.length).toBeLessThanOrEqual(11)
      }
    }
  })
})

describe('galaxy lesson boards are dedicated synthetic fixtures', () => {
  it('lesson ids do not collide with daily puzzle id formats', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.id).not.toMatch(/^\d{4}-\d{2}-\d{2}/)
    }
  })

  it('no lesson board matches an active daily puzzle size', () => {
    for (const lesson of GALAXY_LESSONS) {
      expect(lesson.board.size).toBeLessThanOrEqual(6)
    }
  })
})

describe('enumerateGalaxyDrawProofs helper', () => {
  it('returns empty for unknown walls', () => {
    const lesson = GALAXY_LESSONS[0]!
    expect(enumerateGalaxyDrawProofs(lesson.board, new Set(['999:1000']))).toEqual([])
  })

  it('returns candidates sorted by proof length (shortest first)', () => {
    const lesson = GALAXY_LESSONS[0]!
    const proofs = enumerateGalaxyDrawProofs(lesson.board, new Set(lesson.initialWalls))
    for (let i = 1; i < proofs.length; i++) {
      expect(proofs[i]!.proof.length).toBeGreaterThanOrEqual(proofs[i - 1]!.proof.length)
    }
  })

  it('excludes already-drawn walls from candidates', () => {
    const lesson = GALAXY_LESSONS[0]!
    const allProofs = enumerateGalaxyDrawProofs(lesson.board, new Set())
    const firstEdge = allProofs[0]!.edge
    const withWall = enumerateGalaxyDrawProofs(lesson.board, new Set([firstEdge]))
    expect(withWall.map(p => p.edge)).not.toContain(firstEdge)
    expect(withWall.length).toBe(allProofs.length - 1)
  })
})
