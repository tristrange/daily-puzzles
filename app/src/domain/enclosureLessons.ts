import catalog from '../data/enclosure-lessons.json'
import { EnclosureGrid, enclosureScoreBreakdown, escapeWitness, evaluate } from './enclosure'

/**
 * Horse Enclosure Learn course: small dedicated boards with posed objectives.
 * Every board's declared optimum and objective attainability are certified by
 * independent exhaustive enumeration in enclosureLessons.test.ts; this module
 * only performs cheap load-time validation (grid legality, example legality).
 * Objectives are checked against the player's actual walls with the production
 * evaluator, so every layout that fulfils the posed goal is accepted — wall
 * lists are never matched against an answer key.
 */

type RawObjective = { kind: string; target?: number; maxWalls?: number }
type RawBoard = {
  size: number
  water: number[]
  horse: number
  wallBudget: number
  mechanics?: { version: number; tiles: [number, number][]; portal: number[] }
}
type RawExercise = {
  id: string
  title: string
  guidance: string
  prompt: string
  board: RawBoard
  objective: RawObjective
  optimalScore: number
  exampleWalls?: number[]
  suggestFromWitness?: boolean
  alternatives?: { label: string; walls: number[] }[]
}
type RawTechnique = { id: string; title: string; stage: string; introduction: string; exercises: RawExercise[] }

const raw = catalog as unknown as { techniques: RawTechnique[] }

export type EnclosureObjective =
  | { readonly kind: 'enclose' }
  | { readonly kind: 'score'; readonly target: number }
  | { readonly kind: 'efficiency'; readonly target: number; readonly maxWalls: number }

export type EnclosureAlternative = { readonly label: string; readonly walls: readonly number[] }

export type EnclosureLesson = {
  readonly id: string
  readonly technique: string
  readonly title: string
  readonly exerciseNumber: number
  readonly guidance: 'guided' | 'practice'
  readonly prompt: string
  readonly grid: EnclosureGrid
  readonly objective: EnclosureObjective
  /** Certified by exhaustive enumeration in the domain test; bounds-checked here. */
  readonly optimalScore: number
  /** One example layout for guided exercises; never the only accepted answer. */
  readonly exampleWalls: readonly number[] | null
  readonly suggestFromWitness: boolean
  readonly alternatives: readonly EnclosureAlternative[]
}

export type EnclosureTechnique = {
  readonly id: string
  readonly title: string
  readonly stage: string
  readonly introduction: string
  readonly exercises: readonly EnclosureLesson[]
}

function prepareObjective(rawObjective: RawObjective, wallBudget: number): EnclosureObjective {
  if (rawObjective.kind === 'enclose') return { kind: 'enclose' }
  if (rawObjective.kind === 'score' && Number.isInteger(rawObjective.target)) return { kind: 'score', target: rawObjective.target! }
  if (rawObjective.kind === 'efficiency' && Number.isInteger(rawObjective.target) && Number.isInteger(rawObjective.maxWalls)
    && rawObjective.maxWalls! >= 0 && rawObjective.maxWalls! <= wallBudget) {
    return { kind: 'efficiency', target: rawObjective.target!, maxWalls: rawObjective.maxWalls! }
  }
  throw new Error(`Invalid enclosure lesson objective: ${JSON.stringify(rawObjective)}`)
}

function meetsObjective(objective: EnclosureObjective, walls: readonly number[], escaped: boolean, score: number): boolean {
  if (escaped) return false
  if (objective.kind === 'enclose') return true
  if (score < objective.target) return false
  return objective.kind !== 'efficiency' || walls.length <= objective.maxWalls
}

function prepareLesson(raw: RawExercise, techniqueId: string, index: number): EnclosureLesson {
  const board = raw.board
  const grid = new EnclosureGrid(board.size, board.water, board.horse, board.wallBudget,
    raw.optimalScore, board.mechanics ?? null)
  const objective = prepareObjective(raw.objective, grid.wallBudget)
  const guidance = index === 0 ? 'guided' : 'practice'
  if (raw.guidance !== guidance) throw new Error(`Enclosure lesson ${raw.id} must be ${guidance}`)
  const exampleWalls = raw.exampleWalls ? [...raw.exampleWalls] : null
  if (exampleWalls) {
    const result = evaluate(grid, exampleWalls)
    if (!meetsObjective(objective, exampleWalls, result.escaped, result.score)) {
      throw new Error(`Enclosure lesson ${raw.id} example walls do not meet its objective`)
    }
  }
  const alternatives = raw.alternatives
    ? raw.alternatives.map(alternative => {
      evaluate(grid, alternative.walls)
      return { label: alternative.label, walls: [...alternative.walls] }
    })
    : []
  return {
    id: raw.id, technique: techniqueId, title: raw.title, exerciseNumber: index + 1, guidance,
    prompt: raw.prompt, grid, objective, optimalScore: raw.optimalScore, exampleWalls,
    suggestFromWitness: raw.suggestFromWitness === true,
    alternatives,
  }
}

export const ENCLOSURE_TECHNIQUES: readonly EnclosureTechnique[] = raw.techniques.map(technique => ({
  id: technique.id,
  title: technique.title,
  stage: technique.stage,
  introduction: technique.introduction,
  exercises: technique.exercises.map((exercise, index) => prepareLesson(exercise, technique.id, index)),
}))

export const ENCLOSURE_LESSONS: readonly EnclosureLesson[] = ENCLOSURE_TECHNIQUES.flatMap(technique => technique.exercises)

export type EnclosureObjectiveCheck = {
  readonly result: ReturnType<typeof evaluate>
  readonly met: boolean
  readonly reason: 'escaped' | 'below-target' | 'over-wall-limit' | 'met'
  /** One shortest escape route while the horse is escaping; null when enclosed. */
  readonly witness: readonly number[] | null
}

/** Evaluates the player's actual walls against the posed objective. */
export function checkEnclosureObjective(lesson: EnclosureLesson, walls: readonly number[]): EnclosureObjectiveCheck {
  const result = evaluate(lesson.grid, walls)
  const witness = result.escaped ? escapeWitness(lesson.grid, walls) : null
  if (result.escaped) return { result, met: false, reason: 'escaped', witness }
  const objective = lesson.objective
  if (objective.kind !== 'enclose' && result.score < objective.target) {
    return { result, met: false, reason: 'below-target', witness: null }
  }
  if (objective.kind === 'efficiency' && walls.length > objective.maxWalls) {
    return { result, met: false, reason: 'over-wall-limit', witness: null }
  }
  return { result, met: true, reason: 'met', witness: null }
}

/**
 * One legal wall cell on the current shortest escape route, for guided
 * exercises. Blocking it closes that route; the horse may still escape
 * another way, so this is a suggestion, never a forced move.
 */
export function enclosureSuggestion(grid: EnclosureGrid, walls: readonly number[]): number | null {
  const witness = escapeWitness(grid, walls)
  if (!witness) return null
  for (const cell of witness) {
    if (grid.wallAllowed(cell) && !walls.includes(cell)) return cell
  }
  return null
}

export function enclosureCellName(grid: EnclosureGrid, cell: number): string {
  return `row ${Math.floor(cell / grid.size) + 1}, column ${cell % grid.size + 1}`
}

export function enclosureObjectiveText(objective: EnclosureObjective): string {
  switch (objective.kind) {
    case 'enclose': return 'Goal: enclose the horse — no route to any edge cell.'
    case 'score': return `Goal: enclose the horse with a score of at least ${objective.target}.`
    case 'efficiency': return `Goal: enclose the horse with a score of at least ${objective.target} using at most ${objective.maxWalls} walls.`
  }
}

/** Human-readable evidence for the player's current position. */
export function enclosureStatusText(lesson: EnclosureLesson, check: EnclosureObjectiveCheck, walls: readonly number[]): string {
  const { result, reason, witness } = check
  const grid = lesson.grid
  if (reason === 'escaped' && witness && witness.length > 0) {
    const exit = witness[witness.length - 1]!
    return `The horse can still escape. One shortest route is ${witness.length} ${witness.length === 1 ? 'cell' : 'cells'} long and leaves the board at ${enclosureCellName(grid, exit)}.`
  }
  const breakdown = enclosureScoreBreakdown(grid, result.reachable)
  const parts = [`area ${breakdown.area}`]
  if (breakdown.bonus !== 0) parts.push(`bonus +${breakdown.bonus}`)
  if (breakdown.penalty !== 0) parts.push(`penalty ${breakdown.penalty}`)
  const scoreText = `score ${result.score} (${parts.join(', ')})`
  if (reason === 'below-target' && lesson.objective.kind !== 'enclose') {
    return `Enclosed, but ${scoreText} is below the goal of ${lesson.objective.target}.`
  }
  if (reason === 'over-wall-limit' && lesson.objective.kind === 'efficiency') {
    return `Enclosed with ${scoreText}, but ${walls.length} walls are placed — the goal allows at most ${lesson.objective.maxWalls}.`
  }
  return `Enclosed with ${scoreText} using ${walls.length} ${walls.length === 1 ? 'wall' : 'walls'}.`
}
