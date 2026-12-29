import type { GalaxyBoard } from './galaxies'
import { galaxyEdges, galaxySolutionWalls, checkGalaxies } from './galaxies'
import { deduceGalaxies, type GalaxyStep } from './galaxyLogic'
import {
  enumerateGalaxyDrawProofs,
  type GalaxyDrawProof,
  type GalaxyReason,
} from './galaxyLogicHints'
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
 * engine the live game uses for hints. No prose about specific cells,
 * circles or half-turn partners is hand-written: every claim traces back to
 * a verified proof step.
 *
 * Each exercise accepts every undrawn boundary edge whose public proof uses
 * the taught technique's characteristic rules. When the learner draws one,
 * the explanation and highlights for THAT edge's proof are shown — not a
 * different hardcoded target. Edges that are publicly forced but proved by
 * a different technique are acknowledged as valid with guidance toward the
 * taught technique, never called wrong. Edges with no public proof are
 * rejected as not yet forced.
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

/** One accepted edge with its full proof-derived teaching content. */
export type GalaxyLessonEdge = {
  readonly edge: string
  readonly presentation: GalaxyHintPresentation
  readonly proof: readonly GalaxyReason[]
  readonly rules: ReadonlySet<GalaxyStep['rule']>
  /** The two cells this edge separates. */
  readonly targetCells: readonly number[]
  /** Evidence cells from the proof (excluding the target cells). */
  readonly evidenceCells: readonly number[]
  /** Evidence centres from the proof. */
  readonly evidenceCentres: readonly number[]
  /** Concise explanation derived from the proof summary. */
  readonly explanation: string
  /** Cue derived from the proof's technique-matching premise. */
  readonly cue: string
}

export type GalaxyLesson = {
  readonly id: string
  readonly technique: string
  readonly exerciseNumber: number
  readonly guidance: GalaxyLessonGuidance
  readonly board: GalaxyBoard
  /** Walls pre-drawn when the exercise opens. Each is validated against the trace. */
  readonly initialWalls: readonly string[]
  /** Edges whose proof uses the taught technique — all accepted as correct. */
  readonly techniqueEdges: readonly GalaxyLessonEdge[]
  /** Publicly-forced edges whose proof uses a different technique. */
  readonly otherTechniqueEdges: readonly GalaxyLessonEdge[]
  /** For guided mode: the technique edge to highlight (shortest proof). */
  readonly guidedEdge: GalaxyLessonEdge | null
  readonly title: string
  readonly prompt: string
}

export type GalaxyTechnique = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  /** Rule names that must appear in a proof for it to count as this technique. */
  readonly proofRules: readonly GalaxyStep['rule'][]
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
 * characteristic rules, so the cue points at the technique being taught.
 */
function deriveCue(proof: readonly GalaxyReason[], proofRules: readonly GalaxyStep['rule'][]): string {
  const premises = proof.filter(r => !('a' in r.step))
  if (premises.length === 0) return proof[0]?.text ?? ''
  const techniqueReason = premises.find(r => proofRules.includes(r.step.rule))
  return (techniqueReason ?? premises[0]!).text
}

/** Build the full teaching content for one proven edge. */
function buildEdgeContent(
  board: GalaxyBoard,
  drawProof: GalaxyDrawProof,
  proofRules: readonly GalaxyStep['rule'] [],
): GalaxyLessonEdge {
  // Reconstruct a hint-shaped object for the presentation layer.
  const conclusion = drawProof.proof[drawProof.proof.length - 1]!
  const summary = drawProof.proof.filter(r =>
    conclusion.step.because.includes(r.index) && 'cell' in r.step &&
    (r.step.rule === 'footprint' || r.step.rule === 'mirror' ||
     r.step.rule === 'only' || r.step.rule === 'bridge'))
  const text = [...summary, conclusion].map(r => r.text).join(' ')
  const hint = { kind: 'draw' as const, edge: drawProof.edge, text, proof: drawProof.proof }
  const presentation = presentGalaxyLogicHint(board, hint)
  if (presentation.kind !== 'action') {
    throw new Error(`Expected action presentation for ${drawProof.edge}, got ${presentation.kind}`)
  }
  const targetCells = presentation.targetCells
  const evidenceCells = presentation.cells.filter(c => !targetCells.includes(c))
  return {
    edge: drawProof.edge,
    presentation,
    proof: drawProof.proof,
    rules: drawProof.rules,
    targetCells,
    evidenceCells,
    evidenceCentres: presentation.centres,
    explanation: presentation.summary,
    cue: deriveCue(drawProof.proof, proofRules),
  }
}

/**
 * Certify one exercise against the public-clue engine. Throws at module load
 * if the board is not uniquely solvable, if any initial wall is not a proven
 * boundary in the trace, or if no edge's proof uses the technique's rules.
 */
function prepareExercise(
  spec: ExerciseSpec,
  technique: TechniqueSpec,
  allTechniques: readonly TechniqueSpec[],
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

  // Every initial wall must be a proven 'different' boundary in the trace.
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

  // The solution walls must pass the game's own solver check.
  const solution = trace.domains.map(d => d[0]!)
  const solutionWalls = galaxySolutionWalls(board, solution)
  if (!checkGalaxies(board, solutionWalls).startsWith('Solved!')) {
    throw new Error(`Galaxy lesson ${spec.id}: solution fails checkGalaxies`)
  }

  // Enumerate all publicly-proven draw edges at the initial state.
  const walls = new Set(initialWalls)
  const allProofs = enumerateGalaxyDrawProofs(board, walls)
  if (allProofs.length === 0) {
    throw new Error(`Galaxy lesson ${spec.id}: no publicly-proven draw edges at initial state`)
  }

  // Classify each edge by which technique its proof matches.
  const matchesTechnique = (rules: ReadonlySet<GalaxyStep['rule']>, t: TechniqueSpec) =>
    t.proofRules.some(rule => rules.has(rule))

  const techniqueProofs = allProofs.filter(p => matchesTechnique(p.rules, technique))
  const otherProofs = allProofs.filter(p => !matchesTechnique(p.rules, technique))

  if (techniqueProofs.length === 0) {
    throw new Error(
      `Galaxy lesson ${spec.id}: no edge proof uses technique rules [${technique.proofRules.join(', ')}]. ` +
      `Available: ${allProofs.map(p => `${p.edge}[${[...p.rules].join(',')}]`).join(' ')}`,
    )
  }

  // Build full teaching content for each edge.
  const techniqueEdges = techniqueProofs.map(p => buildEdgeContent(board, p, technique.proofRules))
  const otherTechniqueEdges = otherProofs.map(p => {
    // Find which other technique this edge's proof matches, for its cue.
    const matched = allTechniques.find(t => t.id !== technique.id && matchesTechnique(p.rules, t))
    return buildEdgeContent(board, p, matched?.proofRules ?? technique.proofRules)
  })

  // Guided mode highlights the shortest-proof technique edge.
  const guidedEdge = guidance === 'guided' ? techniqueEdges[0]! : null

  return {
    id: spec.id,
    technique: technique.id,
    exerciseNumber: index + 1,
    guidance,
    board,
    initialWalls,
    techniqueEdges,
    otherTechniqueEdges,
    guidedEdge,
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
        prompt: 'Draw a wall between cells that touch different circles.',
      },
      {
        id: 'galaxies-footprint-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: [],
        title: 'Find the footprint wall',
        prompt: 'Draw a wall between cells that touch different circles.',
      },
      {
        id: 'galaxies-footprint-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: [],
        title: 'Footprints on a small board',
        prompt: 'Draw a wall between cells that touch different circles.',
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
        prompt: 'Draw a wall forced by half-turn symmetry.',
      },
      {
        id: 'galaxies-half-turn-practice-1',
        board: { size: 4, centres: [[2, 4], [6, 4]] },
        initialWalls: ['5:6', '9:10', '1:2'],
        title: 'The mirror image wall',
        prompt: 'Draw a wall forced by half-turn symmetry.',
      },
      {
        id: 'galaxies-half-turn-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10'],
        title: 'Half-turns with three circles',
        prompt: 'Draw a wall forced by half-turn symmetry.',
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
        prompt: 'Draw a wall where elimination leaves only one circle for a cell.',
      },
      {
        id: 'galaxies-forced-owner-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: ['1:2', '5:6', '5:9', '6:10'],
        title: 'Forced ownership on a larger board',
        prompt: 'Draw a wall where elimination leaves only one circle for a cell.',
      },
      {
        id: 'galaxies-forced-owner-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: ['3:6', '4:5', '4:7', '1:2'],
        title: 'The last forced wall',
        prompt: 'Draw a wall where elimination leaves only one circle for a cell.',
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
        prompt: 'Draw a wall forced by blocked routes or ruled-out partners.',
      },
      {
        id: 'galaxies-connectivity-practice-1',
        board: { size: 6, centres: [[1, 5], [1, 7], [6, 6], [11, 6]] },
        initialWalls: ['12:18', '12:13', '16:17', '18:19', '22:23', '6:12'],
        title: 'Connectivity on the lower half',
        prompt: 'Draw a wall forced by blocked routes or ruled-out partners.',
      },
      {
        id: 'galaxies-connectivity-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14'],
        title: 'Blocked partners on a small board',
        prompt: 'Draw a wall forced by blocked routes or ruled-out partners.',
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
  exercises: spec.exercises.map((exercise, index) =>
    prepareExercise(exercise, spec, TECHNIQUE_SPECS, index)),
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

/** Look up the teaching content for a specific edge on a lesson. */
export function galaxyLessonEdgeFor(
  lesson: GalaxyLesson,
  edge: string,
): { edge: GalaxyLessonEdge; kind: 'technique' | 'other-technique' } | null {
  const technique = lesson.techniqueEdges.find(e => e.edge === edge)
  if (technique) return { edge: technique, kind: 'technique' }
  const other = lesson.otherTechniqueEdges.find(e => e.edge === edge)
  if (other) return { edge: other, kind: 'other-technique' }
  return null
}

/** Human-readable edge name using row/column coordinates, never raw indices. */
export function galaxyEdgeName(board: GalaxyBoard, edge: string): string {
  return edgeName(board, edge)
}
