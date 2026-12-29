import type { GalaxyBoard } from './galaxies'
import { galaxyEdges, galaxySolutionWalls, checkGalaxies } from './galaxies'
import { deduceGalaxies, type GalaxyStep } from './galaxyLogic'
import { findGalaxyLogicHint, type GalaxyReason } from './galaxyLogicHints'
import {
  presentGalaxyLogicHint,
  galaxyCoordinate,
  type GalaxyHintPresentation,
} from './galaxyHintPresentation'

/**
 * Galaxies Learn curriculum: a small set of named techniques, each with one
 * guided exercise and two independent practice exercises. Every fixture is a
 * dedicated synthetic board — not an archive solution and not a daily puzzle.
 *
 * All teaching content — explanations, cues, evidence highlights, target
 * cells — is derived at module load from the same public-clue deduction
 * engine the live game uses for hints (`findGalaxyLogicHint` and
 * `presentGalaxyLogicHint`). No prose about specific cells, circles or
 * half-turn partners is hand-written: every claim traces back to a verified
 * proof step. If a fixture's target cannot be proven from public clues, or
 * the proof does not use the technique's characteristic rules, module load
 * throws.
 *
 * Each exercise has exactly one target edge — the edge `findGalaxyLogicHint`
 * returns as the best (shortest-proof) forced action at the initial wall
 * state. Practice exercises constrain to this target through the prompt;
 * guided exercises additionally highlight it.
 *
 * Techniques progress from basic deductions to advanced ones:
 *   1. Circle footprint — cells touching a circle belong to it.
 *   2. Half-turn partners — 180° symmetry and off-board exclusions.
 *   3. Forced ownership — only one circle remains for a cell.
 *   4. Blocked partners & connectivity — ruled-out partners and unreachable cells.
 *
 * The engine's `bridge` and `competition` rules are not taught here: they only
 * fire on large boards with proof chains too long for a single lesson.
 */

export type GalaxyLessonGuidance = 'guided' | 'practice'

export type GalaxyLesson = {
  readonly id: string
  readonly technique: string
  readonly exerciseNumber: number
  readonly guidance: GalaxyLessonGuidance
  readonly board: GalaxyBoard
  /** Walls pre-drawn when the exercise opens. Each is validated against the trace. */
  readonly initialWalls: readonly string[]
  /** The single target edge — the engine's best proven action at the initial state. */
  readonly targetEdge: string
  /** The two cells the target edge separates. */
  readonly targetCells: readonly number[]
  /** Evidence cells from the proof (excluding the target cells). */
  readonly evidenceCells: readonly number[]
  /** Evidence centres from the proof. */
  readonly evidenceCentres: readonly number[]
  /** Full presentation derived from the engine's hint. */
  readonly presentation: GalaxyHintPresentation
  /** Raw proof reasons for detailed display. */
  readonly proof: readonly GalaxyReason[]
  /** Concise explanation derived from the proof summary. */
  readonly explanation: string
  /** Cue derived from the proof's premise reasons (not the conclusion). */
  readonly cue: string
  readonly title: string
  readonly prompt: string
}

export type GalaxyTechnique = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  /** Rule names that must appear in every exercise's proof for this technique. */
  readonly proofRules: readonly GalaxyStep['rule'][],
  readonly exercises: readonly GalaxyLesson[]
}

type ExerciseSpec = {
  readonly id: string
  readonly board: GalaxyBoard
  readonly initialWalls: readonly string[]
  readonly title: string
  readonly prompt: string
}

type TechniqueSpec = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  /** At least one of these rules must appear in each exercise's proof. */
  readonly proofRules: readonly GalaxyStep['rule'] []
  readonly exercises: readonly ExerciseSpec[]
}

function edgeName(board: GalaxyBoard, edge: string): string {
  const [a, b] = edge.split(':').map(Number) as [number, number]
  return `${galaxyCoordinate(board.size, a)} and ${galaxyCoordinate(board.size, b)}`
}

/**
 * Derive the cue from the proof's premise reasons — everything except the
 * final boundary conclusion. Prefers reasons that match the technique's
 * characteristic rules, so the cue points at the technique being taught
 * rather than an incidental earlier step. Falls back to the first premise.
 */
function deriveCue(proof: readonly GalaxyReason[], proofRules: readonly GalaxyStep['rule'][]): string {
  const premises = proof.filter(r => !('a' in r.step))
  if (premises.length === 0) return proof[0]?.text ?? ''
  const techniqueReason = premises.find(r => proofRules.includes(r.step.rule))
  return (techniqueReason ?? premises[0]!).text
}

/**
 * Certify one exercise against the public-clue engine. Throws at module load
 * if the board is not uniquely solvable, if any initial wall is not a proven
 * boundary in the trace, if the target is not the engine's best proven action,
 * or if the proof does not use the technique's characteristic rules.
 */
function prepareExercise(
  spec: ExerciseSpec,
  technique: TechniqueSpec,
  index: number,
): GalaxyLesson {
  const { board, initialWalls } = spec
  const guidance: GalaxyLessonGuidance = index === 0 ? 'guided' : 'practice'

  // All initial walls must be real edges on this board.
  const edgeIds = new Set(galaxyEdges(board.size).map(e => e.id))
  for (const wall of initialWalls) {
    if (!edgeIds.has(wall)) {
      throw new Error(`Galaxy lesson ${spec.id}: unknown initial wall ${wall}`)
    }
  }

  // The board must have a unique solution provable from public clues alone.
  const trace = deduceGalaxies(board)
  if (trace.status !== 'complete') {
    throw new Error(`Galaxy lesson ${spec.id}: board is ${trace.status}, expected complete`)
  }

  // Every initial wall must be a proven 'different' boundary in the trace —
  // meaning the public clues prove that wall must exist in the solution.
  const provenBoundaries = new Set<string>()
  for (const step of trace.steps) {
    if ('a' in step && step.rule === 'different') {
      provenBoundaries.add(`${step.a}:${step.b}`)
    }
  }
  for (const wall of initialWalls) {
    if (!provenBoundaries.has(wall)) {
      throw new Error(
        `Galaxy lesson ${spec.id}: initial wall ${wall} is not a proven boundary in the public trace`,
      )
    }
  }

  // The target must be the engine's best proven action at the initial state.
  const walls = new Set(initialWalls)
  const hint = findGalaxyLogicHint(board, walls)
  if (hint.kind !== 'draw') {
    throw new Error(`Galaxy lesson ${spec.id}: expected a draw hint, got ${hint.kind}`)
  }
  const targetEdge = hint.edge
  if (walls.has(targetEdge)) {
    throw new Error(`Galaxy lesson ${spec.id}: target ${targetEdge} is already an initial wall`)
  }

  // The proof must use the technique's characteristic rules.
  const proofRuleSet = new Set(hint.proof.map(r => r.step.rule))
  const usesTechnique = technique.proofRules.some(rule => proofRuleSet.has(rule))
  if (!usesTechnique) {
    throw new Error(
      `Galaxy lesson ${spec.id}: proof rules [${[...proofRuleSet].join(', ')}] ` +
      `do not include any of the technique's rules [${technique.proofRules.join(', ')}]`,
    )
  }

  // Derive all display data from the engine's presentation.
  const presentation = presentGalaxyLogicHint(board, hint)
  if (presentation.kind !== 'action') {
    throw new Error(`Galaxy lesson ${spec.id}: expected action presentation, got ${presentation.kind}`)
  }

  const targetCells = presentation.targetCells
  const evidenceCells = presentation.cells.filter(c => !targetCells.includes(c))
  const evidenceCentres = presentation.centres
  const explanation = presentation.summary
  const cue = deriveCue(hint.proof, technique.proofRules)

  // The solution walls must pass the game's own solver check.
  const solution = trace.domains.map(d => d[0]!)
  const solutionWalls = galaxySolutionWalls(board, solution)
  if (!checkGalaxies(board, solutionWalls).startsWith('Solved!')) {
    throw new Error(`Galaxy lesson ${spec.id}: solution fails checkGalaxies`)
  }

  return {
    id: spec.id,
    technique: technique.id,
    exerciseNumber: index + 1,
    guidance,
    board,
    initialWalls,
    targetEdge,
    targetCells,
    evidenceCells,
    evidenceCentres,
    presentation,
    proof: hint.proof,
    explanation,
    cue,
    title: spec.title,
    prompt: spec.prompt,
  }
}

const TECHNIQUE_SPECS: readonly TechniqueSpec[] = [
  {
    id: 'footprint',
    title: 'Circle footprint',
    stage: 'First deductions',
    introduction:
      'Every cell touching a circle belongs to that circle’s galaxy — no wall can separate them. ' +
      'When two adjacent cells each touch a different circle, a wall must divide them.',
    proofRules: ['footprint'],
    exercises: [
      {
        id: 'galaxies-footprint-guided',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: [],
        title: 'Walls between footprints',
        prompt: 'Draw the wall the engine proves first on this board.',
      },
      {
        id: 'galaxies-footprint-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: [],
        title: 'Find the footprint wall',
        prompt: 'Draw the wall forced by the circle footprints on this board.',
      },
      {
        id: 'galaxies-footprint-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: [],
        title: 'Footprints on a small board',
        prompt: 'Draw the wall forced by the circle footprints on this board.',
      },
    ],
  },
  {
    id: 'half-turn',
    title: 'Half-turn partners',
    stage: 'Symmetry deductions',
    introduction:
      'A galaxy matches itself after a 180° turn around its circle. If a cell belongs to a circle, ' +
      'its half-turn partner does too. When the partner lands off the board, that circle cannot take the cell.',
    proofRules: ['outside', 'mirror'],
    exercises: [
      {
        id: 'galaxies-half-turn-guided',
        board: { size: 4, centres: [[2, 4], [6, 4]] },
        initialWalls: ['5:6', '9:10'],
        title: 'Off-board partners rule a circle out',
        prompt: 'Draw the wall forced by half-turn symmetry on this board.',
      },
      {
        id: 'galaxies-half-turn-practice-1',
        board: { size: 4, centres: [[2, 4], [6, 4]] },
        initialWalls: ['5:6', '9:10', '1:2'],
        title: 'The mirror image wall',
        prompt: 'Draw the wall forced by half-turn symmetry on this board.',
      },
      {
        id: 'galaxies-half-turn-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10'],
        title: 'Half-turns with three circles',
        prompt: 'Draw the wall forced by half-turn symmetry on this board.',
      },
    ],
  },
  {
    id: 'forced-owner',
    title: 'Forced ownership',
    stage: 'Combining deductions',
    introduction:
      'When every circle but one is ruled out for a cell, that circle must take it. ' +
      'Forced ownership settles walls between different galaxies.',
    proofRules: ['only'],
    exercises: [
      {
        id: 'galaxies-forced-owner-guided',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: ['3:6', '4:5', '4:7'],
        title: 'Only one circle remains',
        prompt: 'Draw the wall forced when only one circle can take a cell.',
      },
      {
        id: 'galaxies-forced-owner-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: ['1:2', '5:6', '5:9', '6:10'],
        title: 'Forced ownership on a larger board',
        prompt: 'Draw the wall forced by elimination on this board.',
      },
      {
        id: 'galaxies-forced-owner-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: ['3:6', '4:5', '4:7', '1:2'],
        title: 'The last forced wall',
        prompt: 'Draw the wall forced by elimination on this board.',
      },
    ],
  },
  {
    id: 'connectivity',
    title: 'Blocked partners & connectivity',
    stage: 'Advanced deductions',
    introduction:
      'A circle cannot take a cell when the cell’s half-turn partner is already ruled out, ' +
      'or when walls block every path from the cell back to its circle. ' +
      'These exclusions cascade into forced walls.',
    proofRules: ['blocked', 'disconnected'],
    exercises: [
      {
        id: 'galaxies-connectivity-guided',
        board: { size: 6, centres: [[1, 5], [1, 7], [6, 6], [11, 6]] },
        initialWalls: ['12:18', '12:13', '16:17', '18:19', '22:23'],
        title: 'When the path is blocked',
        prompt: 'Draw the wall forced by blocked routes and ruled-out partners.',
      },
      {
        id: 'galaxies-connectivity-practice-1',
        board: { size: 6, centres: [[1, 5], [1, 7], [6, 6], [11, 6]] },
        initialWalls: ['12:18', '12:13', '16:17', '18:19', '22:23', '6:12'],
        title: 'Connectivity on the lower half',
        prompt: 'Draw the wall forced by blocked routes on this board.',
      },
      {
        id: 'galaxies-connectivity-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14'],
        title: 'Blocked partners on a small board',
        prompt: 'Draw the wall forced by blocked half-turn partners.',
      },
    ],
  },
]

export const GALAXY_TECHNIQUES: readonly GalaxyTechnique[] = TECHNIQUE_SPECS.map(spec => ({
  id: spec.id,
  title: spec.title,
  stage: spec.stage,
  introduction: spec.introduction,
  proofRules: spec.proofRules,
  exercises: spec.exercises.map((exercise, index) => prepareExercise(exercise, spec, index)),
}))

export const GALAXY_LESSONS: readonly GalaxyLesson[] = GALAXY_TECHNIQUES.flatMap(t => t.exercises)

export function galaxyLessonById(id: string | undefined): GalaxyLesson | undefined {
  return GALAXY_LESSONS.find(lesson => lesson.id === id)
}

export function galaxyTechniqueForLesson(lesson: GalaxyLesson): GalaxyTechnique {
  const technique = GALAXY_TECHNIQUES.find(t => t.id === lesson.technique)
  if (!technique) throw new Error(`Unknown technique ${lesson.technique}`)
  return technique
}

/** Human-readable edge name using row/column coordinates, never raw indices. */
export function galaxyEdgeName(board: GalaxyBoard, edge: string): string {
  return edgeName(board, edge)
}
