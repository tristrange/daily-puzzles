/**
 * Word Paths Learn curriculum: synthetic small boards whose intended move is
 * provably forced by public clues — visible letters, length slots, blocked
 * cells and accepted words — under the frozen v1 vocabulary.
 *
 * Honesty rules:
 * - Every accepted answer is verified by exact, exhaustive enumeration of all
 *   full covers from the prepared state. The shipped solution is never
 *   consulted, and a bounded search reports 'limit' instead of claiming
 *   uniqueness or forcedness from partial data.
 * - Explanations are generated only from verified enumeration data: direct
 *   forced-slot / forced-cell conclusions from this module's own domain
 *   enumeration, or the evidence-first teaching hint module's propagated
 *   conclusion when its highlighted path matches exactly.
 * - Fixtures that fail any check throw at load time, so a misleading lesson
 *   cannot ship silently.
 */
import catalog from '../data/word-paths-lessons.json'
import { WORD_PATHS_VOCABULARY, WordGrid, spellPath } from './wordPaths'
import { WORD_PATHS_V2_VOCABULARY, WORD_PATHS_V3_VOCABULARY } from './wordVocabulary'
import { createWordGame, submitWord, type WordGame } from './wordGame'
import { findWordTeachHint } from './wordTeachHints'

interface CandidatePath {
  cells: readonly number[]
  mask: number
  word: string
}

const dictionaries = new Map<number, { words: Set<string>; prefixes: Set<string> }>()
function dictionary(version: 1 | 2 | 3) {
  let result = dictionaries.get(version)
  if (!result) {
    // Lessons pin the frozen v1 list; other versions stay supported for tests.
    const source = version === 1 ? WORD_PATHS_VOCABULARY : version === 2 ? WORD_PATHS_V2_VOCABULARY : WORD_PATHS_V3_VOCABULARY
    const words = new Set(source)
    const prefixes = new Set<string>()
    for (const word of words) for (let n = 1; n <= word.length; n++) prefixes.add(word.slice(0, n))
    result = { words, prefixes }
    dictionaries.set(version, result)
  }
  return result
}

function neighbours(grid: WordGrid, cell: number): number[] {
  return rawNeighbours(grid, cell).filter((other) => grid.letters[other] !== null)
}

function rawNeighbours(grid: WordGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width), col = cell % grid.width
  return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
    .filter((other) => other >= 0)
}

export function wordCellName(grid: WordGrid, cell: number): string {
  return `row ${Math.floor(cell / grid.width) + 1}, column ${cell % grid.width + 1}`
}

/** One bit per letter cell; distinct lengths 3–7 allow at most 25 letters. */
function letterBits(grid: WordGrid): number[] {
  let bit = 0
  return grid.letters.map((letter) => (letter === null ? 0 : 1 << bit++))
}

function occupiedMaskOf(bits: readonly number[], accepted: readonly (readonly number[])[]): number {
  let mask = 0
  for (const path of accepted) for (const cell of path) mask |= bits[cell]!
  return mask
}

function remainingLengths(grid: WordGrid, accepted: readonly (readonly number[])[]): number[] {
  const filled = new Set(accepted.map((path) => path.length))
  return grid.wordLengths.filter((n) => !filled.has(n))
}

/** Every legal candidate path per remaining slot, avoiding accepted cells. */
function enumerateDomain(
  grid: WordGrid,
  remaining: readonly number[],
  occupiedMask: number,
  bits: readonly number[],
  cap: number,
): { byLength: Map<number, CandidatePath[]>; steps: number; limit: boolean } {
  const { words, prefixes } = dictionary(grid.vocabularyVersion)
  const byLength = new Map(remaining.map((n) => [n, [] as CandidatePath[]]))
  const seen = new Set<string>()
  const longest = Math.max(...remaining)
  const adjacent = grid.letters.map((letter, cell) => (letter === null ? [] : neighbours(grid, cell)))
  let steps = 0
  const exhausted = new Error('word lesson domain limit')
  const walk = (cell: number, prefix: string, cells: readonly number[], mask: number): void => {
    if (++steps > cap) throw exhausted
    const word = prefix + grid.letters[cell]!
    if (!prefixes.has(word)) return
    const next = [...cells, cell], used = mask | bits[cell]!
    if (byLength.has(next.length) && words.has(word)) {
      // Multiple traversals of the same (word, cell set) are one choice,
      // matching the Python engine and the teaching hint module.
      const key = `${word}:${used}`
      if (!seen.has(key)) {
        seen.add(key)
        byLength.get(next.length)!.push({ cells: next, mask: used, word })
      }
    }
    if (next.length === longest) return
    for (const other of adjacent[cell]!) {
      if (!((used | occupiedMask) & bits[other]!)) walk(other, word, next, used)
    }
  }
  try {
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (bits[cell] && !(occupiedMask & bits[cell]!)) walk(cell, '', [], 0)
    }
    return { byLength, steps, limit: false }
  } catch (error) {
    if (error === exhausted) return { byLength, steps, limit: true }
    throw error
  }
}

export interface WordCoverSearch {
  kind: 'ok' | 'limit'
  /** Number of complete covers found; 0 means the position is a dead end. */
  count: number
  steps: number
  remaining: readonly number[]
  /** Per remaining slot, the cell-set masks used across all covers. */
  maskSets: ReadonlyMap<number, ReadonlySet<number>>
}

/** Runtime budget for exact cover enumeration during lesson play. */
export const WORD_LESSON_SEARCH_CAP = 400_000

/**
 * Exhaustively enumerate every full cover from the accepted words: one
 * disjoint candidate path per remaining slot. Disjoint paths whose lengths
 * sum to the remaining letter count cover every letter exactly once, so full
 * coverage is automatic. Returns 'limit' when the budget runs out — partial
 * data never supports a conclusion.
 */
export function searchWordCovers(
  grid: WordGrid,
  accepted: readonly (readonly number[])[],
  cap = WORD_LESSON_SEARCH_CAP,
): WordCoverSearch {
  const bits = letterBits(grid)
  const occupiedMask = occupiedMaskOf(bits, accepted)
  const remaining = remainingLengths(grid, accepted)
  if (remaining.length === 0) return { kind: 'ok', count: 1, steps: 0, remaining, maskSets: new Map() }
  const domain = enumerateDomain(grid, remaining, occupiedMask, bits, cap)
  if (domain.limit) return { kind: 'limit', count: 0, steps: domain.steps, remaining, maskSets: new Map() }
  const byLength = domain.byLength
  for (const length of remaining) {
    if (byLength.get(length)!.length === 0) return { kind: 'ok', count: 0, steps: domain.steps, remaining, maskSets: new Map() }
  }
  const order = [...remaining].sort((a, b) => byLength.get(a)!.length - byLength.get(b)!.length)
  const maskSets = new Map(remaining.map((n) => [n, new Set<number>()]))
  let count = 0
  let steps = domain.steps
  const exhausted = new Error('word lesson cover limit')
  const step = () => { if (++steps > cap) throw exhausted }
  try {
    const chosen: [number, number][] = []
    const cover = (index: number, used: number): void => {
      step()
      if (index === order.length) {
        count++
        for (const [length, mask] of chosen) maskSets.get(length)!.add(mask)
        return
      }
      const length = order[index]!
      for (const path of byLength.get(length)!) {
        step()
        if (used & path.mask) continue
        chosen.push([length, path.mask])
        cover(index + 1, used | path.mask)
        chosen.pop()
      }
    }
    cover(0, occupiedMask)
    return { kind: 'ok', count, steps, remaining, maskSets }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit', count, steps, remaining, maskSets }
    throw error
  }
}

export interface ForcedWord {
  path: readonly number[]
  word: string
  length: number
  mask: number
}

/**
 * Words that appear in every full cover from the accepted words, verified by
 * exact enumeration. A slot whose covers all use one cell set forces that
 * word; slots with several cover masks force nothing.
 */
export function forcedWords(
  grid: WordGrid,
  accepted: readonly (readonly number[])[],
  cap = WORD_LESSON_SEARCH_CAP,
): { kind: 'ok'; forced: ForcedWord[]; count: number; steps: number } | { kind: 'limit'; steps: number } {
  const search = searchWordCovers(grid, accepted, cap)
  if (search.kind === 'limit') return { kind: 'limit', steps: search.steps }
  if (search.count === 0) return { kind: 'ok', forced: [], count: 0, steps: search.steps }
  const bits = letterBits(grid)
  const domain = enumerateDomain(grid, search.remaining, occupiedMaskOf(bits, accepted), bits, cap)
  if (domain.limit) return { kind: 'limit', steps: domain.steps }
  const forced: ForcedWord[] = []
  for (const length of search.remaining) {
    const masks = search.maskSets.get(length)!
    if (masks.size !== 1) continue
    const mask = [...masks][0]!
    const entry = domain.byLength.get(length)!.find((path) => path.mask === mask)
    if (!entry) throw new Error('forced word missing from its domain')
    forced.push({ path: entry.cells, word: entry.word, length, mask })
  }
  return { kind: 'ok', forced, count: search.count, steps: search.steps }
}

export type WordLessonRule = 'forced-slot' | 'forced-cell' | 'disjoint-elimination'

export interface WordLessonEvidence {
  rule: WordLessonRule
  /** True when the conclusion needed disjoint-candidate propagation. */
  propagated: boolean
  /** Cell to highlight as the primary target (solid outline). */
  target: number
  /** Cells to highlight as supporting evidence (dashed outline). */
  support: readonly number[]
  /** Human-readable explanation, generated from verified enumeration data. */
  reasons: readonly string[]
  /** Optional practice clue that constrains the search without naming the word. */
  clue: { cell?: number; text: string }
}

/**
 * Evidence for one forced word from public state only. Direct conclusions
 * come from this module's own exhaustive domain enumeration; anything else
 * must match the teaching hint module's propagated conclusion exactly,
 * otherwise the word has no readable proof and returns null.
 *
 * Callers must ensure the position is solvable first (evaluateWordLessonMove
 * does): in a dead-end position the direct rules can still fire on domains
 * that no complete cover uses.
 */
export function wordLessonEvidence(
  grid: WordGrid,
  accepted: readonly (readonly number[])[],
  path: readonly number[],
  cap = WORD_LESSON_SEARCH_CAP,
): WordLessonEvidence | null {
  const bits = letterBits(grid)
  const remaining = remainingLengths(grid, accepted)
  const length = path.length
  if (!remaining.includes(length)) return null
  const pathMask = path.reduce((mask, cell) => mask | bits[cell]!, 0)
  const domain = enumerateDomain(grid, remaining, occupiedMaskOf(bits, accepted), bits, cap)
  if (domain.limit) return null
  const byLength = domain.byLength
  const word = spellPath(grid, path)
  const start = wordCellName(grid, path[0]!)

  // 1. Direct forced slot: exactly one candidate for this length.
  const slot = byLength.get(length)!
  if (slot.length === 1 && slot[0]!.mask === pathMask) {
    return {
      rule: 'forced-slot', propagated: false, target: path[0]!, support: path.slice(1),
      reasons: [
        `Only one ${length}-letter word can be traced through the uncovered letters.`,
        `It spells “${word}”, starting at ${start}. Trace it and submit to confirm.`,
      ],
      clue: { text: `One ${length}-letter slot has only a single possible word.` },
    }
  }

  // 2. Direct forced cell: some letter in the word has exactly one covering path.
  const coverage = new Map<number, CandidatePath[]>()
  for (const n of remaining) {
    for (const candidate of byLength.get(n)!) {
      for (const cell of candidate.cells) {
        const list = coverage.get(cell) ?? []
        list.push(candidate)
        coverage.set(cell, list)
      }
    }
  }
  const degree = (cell: number) => neighbours(grid, cell).length
  const unique = path.filter((cell) => {
    const covering = coverage.get(cell) ?? []
    return covering.length === 1 && covering[0]!.mask === pathMask
  })
  if (unique.length > 0) {
    const target = [...unique].sort((a, b) => degree(a) - degree(b) || a - b)[0]!
    return {
      rule: 'forced-cell', propagated: false, target, support: path.filter((cell) => cell !== target),
      reasons: [
        `The letter at ${wordCellName(grid, target)} (${grid.letters[target]}) can be covered by only one possible word path.`,
        `Every letter must be used, so that path is forced. It spells “${word}”, starting at ${start}.`,
      ],
      clue: { cell: target, text: `Only one remaining word path can cover the letter at ${wordCellName(grid, target)}.` },
    }
  }

  // 3. Propagated conclusion, adopted only when the teaching hint module
  //    highlights exactly this word. Its reasons are evidence-first and name
  //    the actual rival paths eliminated during propagation.
  const game: WordGame = { grid, words: accepted, trace: [] }
  const teach = findWordTeachHint(game, cap)
  if (teach.kind !== 'hint') return null
  if (teach.hint.rule === 'dead-end') return null
  const teachMask = teach.hint.path.reduce((mask, cell) => mask | bits[cell]!, 0)
  if (teachMask !== pathMask) return null
  const clue = teach.hint.rule === 'forced-cell'
    ? { cell: teach.hint.target, text: `Comparing the remaining paths, only one can still cover the letter at ${wordCellName(grid, teach.hint.target)}.` }
    : teach.hint.rule === 'forced-slot'
      ? { text: `One ${length}-letter slot has only a single surviving word.` }
      : { cell: teach.hint.target, text: `Compare the rival ${length}-letter words: each one blocks paths another slot needs.` }
  return {
    rule: teach.hint.rule, propagated: true,
    target: teach.hint.target, support: teach.hint.support, reasons: teach.hint.reasons, clue,
  }
}

export interface WordLessonAnswer extends ForcedWord {
  evidence: WordLessonEvidence
}

export type WordLessonVerdict =
  | { kind: 'correct'; answer: WordLessonAnswer }
  | { kind: 'not-forced'; word: string; length: number; inSomeCover: boolean }
  | { kind: 'unexplainable'; word: string }
  | { kind: 'dead-end' }
  | { kind: 'limit' }

/**
 * Judge one submitted word against the current position, before it is
 * applied. 'correct' only when exact enumeration proves the word appears in
 * every cover and a readable, verified explanation exists. 'not-forced'
 * distinguishes words no completion uses from words some completion avoids.
 */
export function evaluateWordLessonMove(
  grid: WordGrid,
  accepted: readonly (readonly number[])[],
  submitted: readonly number[],
  cap = WORD_LESSON_SEARCH_CAP,
): WordLessonVerdict {
  const word = spellPath(grid, submitted)
  const length = submitted.length
  const search = searchWordCovers(grid, accepted, cap)
  if (search.kind === 'limit') return { kind: 'limit' }
  if (search.count === 0) return { kind: 'dead-end' }
  const bits = letterBits(grid)
  const mask = submitted.reduce((m, cell) => m | bits[cell]!, 0)
  const slotMasks = search.maskSets.get(length)
  if (!slotMasks?.has(mask)) return { kind: 'not-forced', word, length, inSomeCover: false }
  if (slotMasks.size > 1) return { kind: 'not-forced', word, length, inSomeCover: true }
  const evidence = wordLessonEvidence(grid, accepted, submitted, cap)
  if (!evidence) return { kind: 'unexplainable', word }
  return { kind: 'correct', answer: { path: submitted, word, length, mask, evidence } }
}

export interface WordLessonTechnique {
  id: string
  title: string
  intro: string
}

export interface WordLesson {
  id: string
  technique: string
  exerciseNumber: number
  guidance: 'guided' | 'practice'
  grid: WordGrid
  /** Accepted words fixed by the lesson; players cannot remove them. */
  prepared: readonly (readonly number[])[]
  prompt: string
  answers: readonly WordLessonAnswer[]
}

const LOAD_CAP = 2_000_000

function buildLesson(
  exercise: { id: string; guidance: string; prompt: string; board: { width: number; height: number; letters: (string | null)[]; wordLengths: number[] }; prepared?: number[][] },
  techniqueId: string,
  exerciseNumber: number,
): WordLesson {
  const grid = new WordGrid(exercise.board.width, exercise.board.height, exercise.board.letters, exercise.board.wordLengths, 1)
  const prepared = exercise.prepared ?? []
  // Replay the prepared words through the production rules: vocabulary,
  // length slots, legal traces and non-overlap are all enforced here.
  let game = createWordGame(grid)
  for (const path of prepared) {
    const result = submitWord({ ...game, trace: path })
    if (!result.accepted) throw new Error(`Invalid prepared word in lesson ${exercise.id}: ${result.message}`)
    game = result.game
  }
  const search = searchWordCovers(grid, prepared, LOAD_CAP)
  if (search.kind === 'limit') throw new Error(`Lesson ${exercise.id} exceeds the exact search budget`)
  if (search.count === 0) throw new Error(`Lesson ${exercise.id} has no completion from its prepared state`)
  if (search.steps > WORD_LESSON_SEARCH_CAP / 4) throw new Error(`Lesson ${exercise.id} is too large for runtime verification`)
  const forced = forcedWords(grid, prepared, LOAD_CAP)
  if (forced.kind === 'limit') throw new Error(`Lesson ${exercise.id} forced-word search hit its limit`)
  const answers = forced.forced.map((entry) => {
    const evidence = wordLessonEvidence(grid, prepared, entry.path, LOAD_CAP)
    if (!evidence) throw new Error(`Lesson ${exercise.id} answer “${entry.word}” has no verifiable explanation`)
    return { ...entry, evidence }
  })
  if (answers.length === 0) throw new Error(`Lesson ${exercise.id} forces no word`)
  if (answers.length > 3) throw new Error(`Lesson ${exercise.id} forces too many words to teach`)
  if (exercise.guidance === 'guided' && answers.length !== 1) throw new Error(`Guided lesson ${exercise.id} must force exactly one word`)
  if (exercise.guidance !== 'guided' && exercise.guidance !== 'practice') throw new Error(`Invalid guidance in lesson ${exercise.id}`)
  const upper = exercise.prompt.toUpperCase()
  for (const answer of answers) {
    if (upper.includes(answer.word)) throw new Error(`Lesson ${exercise.id} prompt reveals an answer`)
  }
  return {
    id: exercise.id, technique: techniqueId, exerciseNumber,
    guidance: exercise.guidance as 'guided' | 'practice',
    grid, prepared, prompt: exercise.prompt, answers,
  }
}

/** Technique-specific pedagogy guards, verified against exact enumeration. */
function assertTechnique(lesson: WordLesson): void {
  const blockers = lesson.grid.letters.filter((letter) => letter === null).length
  if (lesson.technique === 'corridor') {
    if (blockers !== 0) throw new Error(`Corridor lesson ${lesson.id} must not use blockers`)
    for (const answer of lesson.answers) {
      if (answer.evidence.rule !== 'forced-cell' || answer.evidence.propagated) throw new Error(`Corridor lesson ${lesson.id} must teach a direct forced cell`)
      if (neighbours(lesson.grid, answer.evidence.target).length > 2) throw new Error(`Corridor lesson ${lesson.id} target is not a corridor cell`)
    }
  }
  if (lesson.technique === 'bottleneck') {
    if (blockers < 2) throw new Error(`Bottleneck lesson ${lesson.id} needs blockers`)
    for (const answer of lesson.answers) {
      if (answer.evidence.rule !== 'forced-cell' || answer.evidence.propagated) throw new Error(`Bottleneck lesson ${lesson.id} must teach a direct forced cell`)
      const hemmed = rawNeighbours(lesson.grid, answer.evidence.target).some((cell) => lesson.grid.letters[cell] === null)
      if (!hemmed) throw new Error(`Bottleneck lesson ${lesson.id} target is not beside a blocker`)
    }
  }
  if (lesson.technique === 'competition') {
    for (const answer of lesson.answers) {
      if (!answer.evidence.propagated) throw new Error(`Competition lesson ${lesson.id} must need rival elimination`)
    }
  }
  if (lesson.technique === 'combine') {
    if (lesson.prepared.length === 0) throw new Error(`Combine lesson ${lesson.id} needs prepared words`)
    const empty = forcedWords(lesson.grid, [], LOAD_CAP)
    if (empty.kind === 'limit') throw new Error(`Combine lesson ${lesson.id} empty-board search hit its limit`)
    const emptyMasks = new Set(empty.forced.map((entry) => entry.mask))
    for (const answer of lesson.answers) {
      if (emptyMasks.has(answer.mask)) throw new Error(`Combine lesson ${lesson.id} answer was already forced without the prepared words`)
    }
  }
}

export const WORD_PATHS_TECHNIQUES: readonly WordLessonTechnique[] = catalog.map((technique) => ({
  id: technique.id, title: technique.title, intro: technique.intro,
}))

export const WORD_PATHS_LESSONS: readonly WordLesson[] = catalog.flatMap((technique) => {
  if (technique.exercises.length !== 3) throw new Error(`Technique ${technique.id} must have exactly 3 exercises`)
  return technique.exercises.map((exercise, index) => {
    if ((index === 0) !== (exercise.guidance === 'guided')) throw new Error(`Technique ${technique.id} exercise ${index + 1} must be ${index === 0 ? 'guided' : 'practice'}`)
    const lesson = buildLesson(exercise, technique.id, index + 1)
    assertTechnique(lesson)
    return lesson
  })
})

{
  const ids = new Set<string>()
  const boards = new Set<string>()
  for (const lesson of WORD_PATHS_LESSONS) {
    if (ids.has(lesson.id)) throw new Error(`Duplicate lesson id: ${lesson.id}`)
    ids.add(lesson.id)
    const signature = JSON.stringify([lesson.grid.width, lesson.grid.height, lesson.grid.letters, lesson.grid.wordLengths, lesson.prepared])
    if (boards.has(signature)) throw new Error(`Duplicate lesson board: ${lesson.id}`)
    boards.add(signature)
  }
}
