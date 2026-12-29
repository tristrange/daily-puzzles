import type { GalaxyBoard } from './galaxies'
import { galaxyEdges, galaxySolutionWalls, checkGalaxies } from './galaxies'
import { deduceGalaxies } from './galaxyLogic'
import { findGalaxyLogicHint, type GalaxyReason } from './galaxyLogicHints'
import { galaxyCoordinate } from './galaxyHintPresentation'

/**
 * Galaxies Learn curriculum: a small set of named techniques, each with one
 * guided exercise and two independent practice exercises. Every fixture is a
 * dedicated synthetic board — not an archive solution and not a daily puzzle.
 *
 * Every target action is certified at module load against the same public-clue
 * deduction engine the live game uses for hints (`findGalaxyLogicHint`). No
 * hidden solution oracle is consulted: the engine derives everything from the
 * visible circles and the walls already on the board. If a fixture's target
 * cannot be proven from public clues, module load throws.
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
  /** Walls pre-drawn when the exercise opens. */
  readonly initialWalls: readonly string[]
  /** The specific edge the guided exercise highlights. */
  readonly targetEdge: string
  /** All edges accepted as correct at the initial state (proof-backed). */
  readonly acceptedEdges: readonly string[]
  readonly title: string
  readonly prompt: string
  readonly cue: string
  readonly explanation: string
  /** Cells to highlight in guided mode (teaching the why). */
  readonly highlightCells: readonly number[]
  /** Centres to highlight in guided mode. */
  readonly highlightCentres: readonly number[]
  /** Proof reasons from the engine, for the guided explanation panel. */
  readonly proof: readonly GalaxyReason[]
}

export type GalaxyTechnique = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  readonly exercises: readonly GalaxyLesson[]
}

type ExerciseSpec = {
  readonly id: string
  readonly board: GalaxyBoard
  readonly initialWalls: readonly string[]
  readonly targetEdge: string
  readonly title: string
  readonly prompt: string
  readonly cue: string
  readonly explanation: string
  readonly highlightCells?: readonly number[]
  readonly highlightCentres?: readonly number[]
}

type TechniqueSpec = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  readonly exercises: readonly ExerciseSpec[]
}

function edgeName(board: GalaxyBoard, edge: string): string {
  const [a, b] = edge.split(':').map(Number) as [number, number]
  return `${galaxyCoordinate(board.size, a)} and ${galaxyCoordinate(board.size, b)}`
}

/**
 * Certify one exercise against the public-clue engine. Throws at module load
 * if the board is not uniquely solvable from public clues, if the target edge
 * is not the engine's proven action at the initial wall state, or if any
 * initial wall is not a real edge on the board.
 */
function prepareExercise(spec: ExerciseSpec, technique: string, index: number): GalaxyLesson {
  const { board, initialWalls, targetEdge } = spec
  const guidance: GalaxyLessonGuidance = index === 0 ? 'guided' : 'practice'

  // All initial walls must be real edges on this board.
  const edgeIds = new Set(galaxyEdges(board.size).map(e => e.id))
  for (const wall of initialWalls) {
    if (!edgeIds.has(wall)) throw new Error(`Galaxy lesson ${spec.id}: unknown initial wall ${wall}`)
  }
  if (!edgeIds.has(targetEdge)) throw new Error(`Galaxy lesson ${spec.id}: unknown target edge ${targetEdge}`)

  // The board must have a unique solution provable from public clues alone.
  const trace = deduceGalaxies(board)
  if (trace.status !== 'complete') {
    throw new Error(`Galaxy lesson ${spec.id}: board is ${trace.status}, expected complete`)
  }

  // The target must be the engine's proven action at the initial wall state.
  const walls = new Set(initialWalls)
  const hint = findGalaxyLogicHint(board, walls)
  if (hint.kind !== 'draw' || hint.edge !== targetEdge) {
    throw new Error(
      `Galaxy lesson ${spec.id}: expected draw ${targetEdge}, got ${hint.kind === 'draw' || hint.kind === 'erase' ? `${hint.kind} ${hint.edge}` : hint.kind}`,
    )
  }

  // Collect every provable draw edge at the initial state. Practice exercises
  // accept all of them; guided exercises constrain to the highlighted target.
  const accepted = new Set<string>()
  for (const step of trace.steps) {
    if (!('a' in step) || step.rule !== 'different') continue
    const edge = `${step.a}:${step.b}`
    if (!walls.has(edge)) accepted.add(edge)
  }
  if (!accepted.has(targetEdge)) {
    throw new Error(`Galaxy lesson ${spec.id}: target ${targetEdge} not in provable set`)
  }

  // The solution walls must pass the game's own solver check.
  const solution = trace.domains.map(d => d[0]!)
  const solutionWalls = galaxySolutionWalls(board, solution)
  if (!checkGalaxies(board, solutionWalls).startsWith('Solved!')) {
    throw new Error(`Galaxy lesson ${spec.id}: solution fails checkGalaxies`)
  }

  return {
    id: spec.id,
    technique,
    exerciseNumber: index + 1,
    guidance,
    board,
    initialWalls,
    targetEdge,
    acceptedEdges: guidance === 'guided' ? [targetEdge] : [...accepted],
    title: spec.title,
    prompt: spec.prompt,
    cue: spec.cue,
    explanation: spec.explanation,
    highlightCells: spec.highlightCells ?? [],
    highlightCentres: spec.highlightCentres ?? [],
    proof: hint.proof,
  }
}

const TECHNIQUE_SPECS: readonly TechniqueSpec[] = [
  {
    id: 'footprint',
    title: 'Circle footprint',
    stage: 'First deductions',
    introduction:
      'Every cell touching a circle belongs to that circle’s galaxy — no wall can separate them. ' +
      'When two touching cells each touch a different circle, a wall must divide them.',
    exercises: [
      {
        id: 'galaxies-footprint-guided',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: [],
        targetEdge: '4:5',
        title: 'Walls between footprints',
        prompt: 'Draw the wall between the two cells that touch different circles.',
        cue: 'The highlighted cells each touch a circle. Cells touching different circles must be separated by a wall.',
        explanation:
          'R2C1 touches circle #1 and R2C2 touches circle #2. Each galaxy holds exactly one circle, ' +
          'so a wall between them is forced. The same rule gives the other footprint walls on this board.',
        highlightCells: [4, 5],
        highlightCentres: [0, 1],
      },
      {
        id: 'galaxies-footprint-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: [],
        targetEdge: '1:2',
        title: 'Find the footprint wall',
        prompt: 'Draw a wall forced by the circle footprints.',
        cue: 'Look for adjacent cells that each touch a different circle.',
        explanation:
          'R1C2 touches circle #1 and R1C3 touches circle #2. They cannot belong to the same galaxy, ' +
          'so the wall between them is forced. Other footprint walls on this board follow the same rule.',
        highlightCells: [1, 2],
        highlightCentres: [0, 1],
      },
      {
        id: 'galaxies-footprint-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: [],
        targetEdge: '3:6',
        title: 'Footprints on a small board',
        prompt: 'Draw a wall forced by the circle footprints.',
        cue: 'Three circles, three galaxies. Where do their footprints meet?',
        explanation:
          'R2C1 touches circle #1 and R3C1 touches circle #3. A wall between them keeps the galaxies separate. ' +
          'Every wall on this board follows from footprint and half-turn reasoning.',
        highlightCells: [3, 6],
        highlightCentres: [0, 2],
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
    exercises: [
      {
        id: 'galaxies-half-turn-guided',
        board: { size: 4, centres: [[2, 4], [6, 4]] },
        initialWalls: ['5:6', '9:10'],
        targetEdge: '1:2',
        title: 'Off-board partners rule a circle out',
        prompt: 'Draw the wall forced by half-turn symmetry.',
        cue: 'Turn R1C2 halfway around each circle. For one circle the partner lands off the board.',
        explanation:
          'A half-turn of R1C2 around circle #1 lands off the board, so circle #1 cannot take R1C2. ' +
          'A half-turn around circle #2 lands in R1C3, which already belongs to circle #2’s footprint. ' +
          'Only circle #2 can take R1C2, and the wall between R1C2 and R1C3 is forced.',
        highlightCells: [1, 2],
        highlightCentres: [0, 1],
      },
      {
        id: 'galaxies-half-turn-practice-1',
        board: { size: 4, centres: [[2, 4], [6, 4]] },
        initialWalls: ['5:6', '9:10', '1:2'],
        targetEdge: '13:14',
        title: 'The mirror image wall',
        prompt: 'Draw the wall that mirrors the one you just learned.',
        cue: 'The bottom row mirrors the top. Where does the same half-turn argument apply?',
        explanation:
          'R4C2 and R4C3 mirror R1C2 and R1C3 under a half-turn. The same off-board exclusion forces ' +
          'the wall between R4C2 and R4C3, completing the vertical divide.',
        highlightCells: [13, 14],
        highlightCentres: [0, 1],
      },
      {
        id: 'galaxies-half-turn-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10'],
        targetEdge: '1:2',
        title: 'Half-turns with three circles',
        prompt: 'Draw the wall forced by half-turn symmetry on this three-circle board.',
        cue: 'With the footprint walls drawn, check where each remaining cell’s half-turn partners land.',
        explanation:
          'R1C2’s half-turn around circle #2 lands off the board, and around circle #3 it lands in a cell ' +
          'already owned by circle #3. Only circle #2 can take R1C2. Its partner R1C3 belongs to circle #3, ' +
          'so the wall between them is forced.',
        highlightCells: [1, 2],
        highlightCentres: [1, 2],
      },
    ],
  },
  {
    id: 'forced-owner',
    title: 'Forced ownership',
    stage: 'Combining deductions',
    introduction:
      'When every circle but one is ruled out for a cell, that circle must take it. ' +
      'Forced ownership settles walls between different galaxies — and shows where no wall belongs.',
    exercises: [
      {
        id: 'galaxies-forced-owner-guided',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: ['3:6', '4:5', '4:7'],
        targetEdge: '1:2',
        title: 'Only one circle remains',
        prompt: 'Draw the wall forced when only one circle can take a cell.',
        cue: 'R1C2 cannot belong to circle #1 (its partner is off-board) or circle #3 (its partner is owned). Only circle #2 remains.',
        explanation:
          'R1C2’s half-turn around circle #1 lands off the board, and around circle #3 it lands in a cell ' +
          'already owned by circle #2. Only circle #2 can take R1C2. R1C3 belongs to circle #3’s footprint, ' +
          'so the wall between R1C2 and R1C3 separates the two galaxies.',
        highlightCells: [1, 2],
        highlightCentres: [1, 2],
      },
      {
        id: 'galaxies-forced-owner-practice-1',
        board: { size: 4, centres: [[2, 2], [6, 2], [4, 6]] },
        initialWalls: ['1:2', '5:6', '5:9', '6:10'],
        targetEdge: '4:8',
        title: 'Forced ownership on a larger board',
        prompt: 'Draw the wall forced by elimination on this board.',
        cue: 'With the footprint walls drawn, which cells have only one possible circle left?',
        explanation:
          'R2C1’s half-turn partners rule out circles #1 and #2, leaving only circle #3. ' +
          'R3C1 belongs to circle #3’s footprint. The wall between R2C1 and R3C1 separates ' +
          'circle #3’s forced cell from circle #1’s territory below.',
        highlightCells: [4, 8],
        highlightCentres: [0, 2],
      },
      {
        id: 'galaxies-forced-owner-practice-2',
        board: { size: 3, centres: [[2, 2], [5, 3], [2, 5]] },
        initialWalls: ['3:6', '4:5', '4:7', '1:2'],
        targetEdge: '7:8',
        title: 'The last forced wall',
        prompt: 'Draw the final wall forced by elimination.',
        cue: 'One wall remains. Which two cells belong to different galaxies?',
        explanation:
          'R3C2 is forced to circle #3 by elimination — its half-turn around circle #1 lands off the board, ' +
          'and around circle #2 it lands in an owned cell. R3C3 belongs to circle #2. ' +
          'The wall between R3C2 and R3C3 completes the partition.',
        highlightCells: [7, 8],
        highlightCentres: [1, 2],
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
    exercises: [
      {
        id: 'galaxies-connectivity-guided',
        board: { size: 6, centres: [[1, 5], [1, 7], [6, 6], [11, 6]] },
        initialWalls: ['12:18', '12:13', '16:17', '18:19', '22:23'],
        targetEdge: '6:12',
        title: 'When the path is blocked',
        prompt: 'Draw the wall forced by blocked routes and ruled-out partners.',
        cue: 'R2C1 cannot reach circle #1: its half-turn partner is ruled out and the drawn walls block every path. Only circle #2 remains.',
        explanation:
          'R2C1’s half-turn around circle #1 lands in a cell already ruled out for circle #1. ' +
          'The drawn walls also block every connected path from R2C1 back to circle #1. ' +
          'Only circle #2 can take R2C1, and the wall between R2C1 and R3C1 is forced.',
        highlightCells: [6, 12],
        highlightCentres: [0, 2],
      },
      {
        id: 'galaxies-connectivity-practice-1',
        board: { size: 6, centres: [[1, 5], [1, 7], [6, 6], [11, 6]] },
        initialWalls: ['12:18', '12:13', '16:17', '18:19', '22:23', '6:12'],
        targetEdge: '18:24',
        title: 'Connectivity on the lower half',
        prompt: 'Draw the next wall forced by blocked routes.',
        cue: 'The same connectivity argument applies to the mirrored cells below.',
        explanation:
          'R4C1 mirrors R2C1 under a half-turn around the board’s middle. The same blocked-path ' +
          'and ruled-out-partner reasoning forces the wall between R4C1 and R5C1.',
        highlightCells: [18, 24],
        highlightCentres: [1, 2],
      },
      {
        id: 'galaxies-connectivity-practice-2',
        board: { size: 4, centres: [[1, 4], [3, 4], [6, 4]] },
        initialWalls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14'],
        targetEdge: '0:1',
        title: 'Blocked partners on a small board',
        prompt: 'Draw the wall forced by blocked half-turn partners.',
        cue: 'R1C1’s half-turn around circle #2 lands in a cell owned by circle #3. Around circle #3 it lands off the board. Only circle #1 remains.',
        explanation:
          'R1C1’s half-turn around circle #2 lands in R1C4, which belongs to circle #3 — so circle #2 ' +
          'cannot take R1C1. Around circle #3 the partner lands off the board. Only circle #1 can take R1C1. ' +
          'R1C2 belongs to circle #2, so the wall between R1C1 and R1C2 is forced.',
        highlightCells: [0, 1],
        highlightCentres: [0, 1],
      },
    ],
  },
]

export const GALAXY_TECHNIQUES: readonly GalaxyTechnique[] = TECHNIQUE_SPECS.map(spec => ({
  id: spec.id,
  title: spec.title,
  stage: spec.stage,
  introduction: spec.introduction,
  exercises: spec.exercises.map((exercise, index) => prepareExercise(exercise, spec.id, index)),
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
