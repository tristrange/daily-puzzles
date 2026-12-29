import { describe, expect, it } from 'vitest'
import { WORD_PATHS_VOCABULARY, WordGrid, spellPath } from './wordPaths'
import { createWordGame, submitWord, type WordGame } from './wordGame'
import { findWordTeachHint } from './wordTeachHints'
import {
  WORD_LESSON_SEARCH_CAP, WORD_PATHS_LESSONS, WORD_PATHS_TECHNIQUES,
  evaluateWordLessonMove, forcedWords, searchWordCovers, wordLessonEvidence,
} from './wordLessons'

/**
 * Independent brute force, deliberately separate from the module under test:
 * full cover lists, explicit full-coverage checks and cell-set keys.
 */
const VOCAB = new Set(WORD_PATHS_VOCABULARY)
const PREFIXES = new Set<string>()
for (const word of VOCAB) for (let n = 1; n <= word.length; n++) PREFIXES.add(word.slice(0, n))

function neighborsOf(grid: WordGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width), col = cell % grid.width
  return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
    .filter((other) => other >= 0 && grid.letters[other] !== null)
}

function rawNeighborsOf(grid: WordGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width), col = cell % grid.width
  return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
    .filter((other) => other >= 0)
}

interface BrutePath { cells: number[]; word: string }
const keyOf = (path: { cells: readonly number[]; word: string }) =>
  `${path.word}:${[...path.cells].sort((a, b) => a - b).join(',')}`

function bruteDomain(grid: WordGrid, accepted: readonly (readonly number[])[]): Map<number, BrutePath[]> {
  const occupied = new Set(accepted.flat())
  const filled = new Set(accepted.map((p) => p.length))
  const remaining = grid.wordLengths.filter((n) => !filled.has(n))
  const byLength = new Map(remaining.map((n) => [n, [] as BrutePath[]]))
  const seen = new Set<string>()
  const longest = Math.max(...remaining)
  const walk = (cell: number, prefix: string, cells: number[]): void => {
    const word = prefix + grid.letters[cell]!
    if (!PREFIXES.has(word)) return
    const next = [...cells, cell]
    if (byLength.has(next.length) && VOCAB.has(word)) {
      const path = { cells: next, word }
      const key = keyOf(path)
      if (!seen.has(key)) { seen.add(key); byLength.get(next.length)!.push(path) }
    }
    if (next.length === longest) return
    for (const other of neighborsOf(grid, cell)) {
      if (!occupied.has(other) && !next.includes(other)) walk(other, word, next)
    }
  }
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (grid.letters[cell] !== null && !occupied.has(cell)) walk(cell, '', [])
  }
  return byLength
}

function bruteCovers(grid: WordGrid, accepted: readonly (readonly number[])[]): BrutePath[][] {
  const domain = bruteDomain(grid, accepted)
  const filled = new Set(accepted.map((p) => p.length))
  const remaining = grid.wordLengths.filter((n) => !filled.has(n))
  const covers: BrutePath[][] = []
  const order = [...remaining].sort((a, b) => domain.get(a)!.length - domain.get(b)!.length)
  const chosen: BrutePath[] = []
  const used = new Set(accepted.flat())
  const rec = (index: number): void => {
    if (index === order.length) {
      // Explicit full-coverage and non-overlap proof, independent of the module.
      const letterCells = new Set<number>()
      for (let c = 0; c < grid.cellCount; c++) if (grid.letters[c] !== null) letterCells.add(c)
      const covered = new Set(accepted.flat())
      for (const path of chosen) for (const c of path.cells) {
        expect(covered.has(c), 'overlap').toBe(false)
        covered.add(c)
      }
      expect(covered.size, 'full coverage').toBe(letterCells.size)
      covers.push([...chosen])
      return
    }
    for (const path of domain.get(order[index]!)!) {
      if (path.cells.some((c) => used.has(c))) continue
      chosen.push(path)
      for (const c of path.cells) used.add(c)
      rec(index + 1)
      for (const c of path.cells) used.delete(c)
      chosen.pop()
    }
  }
  rec(0)
  return covers
}

function bruteForcedKeys(grid: WordGrid, accepted: readonly (readonly number[])[]): Set<string> {
  const covers = bruteCovers(grid, accepted)
  if (covers.length === 0) return new Set()
  const filled = new Set(accepted.map((p) => p.length))
  const remaining = grid.wordLengths.filter((n) => !filled.has(n))
  const forced = new Set<string>()
  for (const length of remaining) {
    const keys = new Set(covers.map((cover) => keyOf(cover.find((p) => p.cells.length === length)!)))
    if (keys.size === 1) forced.add([...keys][0]!)
  }
  return forced
}

const CAP = 2_000_000

describe('word paths learn catalog', () => {
  it('has four techniques of one guided and two practice exercises on distinct boards', () => {
    expect(WORD_PATHS_TECHNIQUES.map((t) => t.id)).toEqual(['corridor', 'bottleneck', 'competition', 'combine'])
    expect(WORD_PATHS_LESSONS).toHaveLength(12)
    expect(new Set(WORD_PATHS_LESSONS.map((l) => l.id)).size).toBe(12)
    const boards = new Set(WORD_PATHS_LESSONS.map((l) => JSON.stringify([l.grid.width, l.grid.height, l.grid.letters, l.grid.wordLengths, l.prepared])))
    expect(boards.size).toBe(12)
    for (const technique of WORD_PATHS_TECHNIQUES) {
      const lessons = WORD_PATHS_LESSONS.filter((l) => l.technique === technique.id)
      expect(lessons.map((l) => l.guidance)).toEqual(['guided', 'practice', 'practice'])
      expect(lessons.map((l) => l.exerciseNumber)).toEqual([1, 2, 3])
    }
  })

  it('matches independent exhaustive enumeration for every lesson', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      const covers = bruteCovers(lesson.grid, lesson.prepared)
      expect(covers.length, lesson.id).toBeGreaterThan(0)
      const search = searchWordCovers(lesson.grid, lesson.prepared, CAP)
      expect(search.kind, lesson.id).toBe('ok')
      if (search.kind !== 'ok') continue
      expect(search.count, lesson.id).toBe(covers.length)
      const filled = new Set(lesson.prepared.map((p) => p.length))
      for (const length of lesson.grid.wordLengths.filter((n) => !filled.has(n))) {
        const bruteMasks = new Set(covers.map((cover) => keyOf(cover.find((p) => p.cells.length === length)!)))
        expect(search.maskSets.get(length)!.size, `${lesson.id} slot ${length}`).toBe(bruteMasks.size)
      }
      const forcedKeys = bruteForcedKeys(lesson.grid, lesson.prepared)
      const answerKeys = new Set(lesson.answers.map((a) => keyOf({ cells: a.path, word: a.word })))
      expect(answerKeys, lesson.id).toEqual(forcedKeys)
      // Runtime verification must stay far inside its budget.
      expect(search.steps, lesson.id).toBeLessThan(WORD_LESSON_SEARCH_CAP / 4)
      const forced = forcedWords(lesson.grid, lesson.prepared, CAP)
      expect(forced.kind, lesson.id).toBe('ok')
      if (forced.kind === 'ok') {
        expect(forced.forced.map((f) => keyOf({ cells: f.path, word: f.word }))).toEqual([...forcedKeys])
        for (const f of forced.forced) expect(f.key).toBe(keyOf({ cells: f.path, word: f.word }))
      }
    }
  })

  it('demonstrates no ambiguous same-cell spellings in any prepared state', () => {
    // A forced occupancy mask is not necessarily a forced spelling: group the
    // independent domain by cell set and prove every set carries one word.
    for (const lesson of WORD_PATHS_LESSONS) {
      const domain = bruteDomain(lesson.grid, lesson.prepared)
      const wordsByCells = new Map<string, Set<string>>()
      for (const paths of domain.values()) {
        for (const path of paths) {
          const cells = [...path.cells].sort((a, b) => a - b).join(',')
          if (!wordsByCells.has(cells)) wordsByCells.set(cells, new Set())
          wordsByCells.get(cells)!.add(path.word)
        }
      }
      for (const [cells, words] of wordsByCells) {
        expect([...words], `${lesson.id} cells ${cells}`).toHaveLength(1)
      }
    }
  })

  it('matches the exact word and cells, not just the cell set', () => {
    const lesson = WORD_PATHS_LESSONS.find((l) => l.id === 'word-corridor-1')!
    const leaf = lesson.answers[0]!
    expect(leaf.word).toBe('LEAF')
    expect(leaf.key).toBe(`LEAF:${[...leaf.path].sort((a, b) => a - b).join(',')}`)
    // The same word spelled over a different cell set is a different path and
    // is not the forced answer.
    const otherTraversal = evaluateWordLessonMove(lesson.grid, lesson.prepared, [8, 7, 10, 9], CAP)
    expect(otherTraversal.kind).toBe('not-forced')
    // Evidence is adopted only for the exact word over the exact cells.
    expect(wordLessonEvidence(lesson.grid, lesson.prepared, [8, 7, 10, 9], CAP)).toBeNull()
  })

  it('gives every answer an explanation whose premises re-check independently', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      const domain = bruteDomain(lesson.grid, lesson.prepared)
      const game: WordGame = { grid: lesson.grid, words: lesson.prepared, trace: [] }
      for (const answer of lesson.answers) {
        const evidence = answer.evidence
        expect(answer.path).toContain(evidence.target)
        expect(evidence.support.every((c) => answer.path.includes(c))).toBe(true)
        expect(evidence.support).not.toContain(evidence.target)
        expect(evidence.reasons.join(' ')).toContain(answer.word)
        expect(evidence.clue.text.toUpperCase()).not.toContain(answer.word)
        if (!evidence.propagated && evidence.rule === 'forced-slot') {
          const slot = domain.get(answer.length)!
          expect(slot, lesson.id).toHaveLength(1)
          expect(keyOf(slot[0]!)).toBe(keyOf({ cells: answer.path, word: answer.word }))
        }
        if (!evidence.propagated && evidence.rule === 'forced-cell') {
          const covering = [...domain.values()].flat().filter((p) => p.cells.includes(evidence.target))
          expect(covering, lesson.id).toHaveLength(1)
          expect(keyOf(covering[0]!)).toBe(keyOf({ cells: answer.path, word: answer.word }))
        }
        if (evidence.propagated) {
          const teach = findWordTeachHint(game, CAP)
          expect(teach.kind, lesson.id).toBe('hint')
          if (teach.kind === 'hint') {
            expect([...teach.hint.path].sort((a, b) => a - b), lesson.id).toEqual([...answer.path].sort((a, b) => a - b))
            expect(evidence.reasons).toEqual(teach.hint.reasons)
            expect(evidence.rule).toBe(teach.hint.rule)
          }
        }
      }
    }
  })

  it('enforces technique pedagogy against independent recomputation', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      const blockers = lesson.grid.letters.filter((l) => l === null).length
      if (lesson.technique === 'corridor') {
        expect(blockers, lesson.id).toBe(0)
        for (const a of lesson.answers) {
          expect(a.evidence.rule, lesson.id).toBe('forced-cell')
          expect(a.evidence.propagated, lesson.id).toBe(false)
          expect(neighborsOf(lesson.grid, a.evidence.target).length, lesson.id).toBeLessThanOrEqual(2)
        }
      }
      if (lesson.technique === 'bottleneck') {
        expect(blockers, lesson.id).toBeGreaterThanOrEqual(2)
        for (const a of lesson.answers) {
          expect(a.evidence.rule, lesson.id).toBe('forced-cell')
          expect(a.evidence.propagated, lesson.id).toBe(false)
          expect(rawNeighborsOf(lesson.grid, a.evidence.target).some((c) => lesson.grid.letters[c] === null), lesson.id).toBe(true)
        }
      }
      if (lesson.technique === 'competition') {
        for (const a of lesson.answers) expect(a.evidence.propagated, lesson.id).toBe(true)
      }
      if (lesson.technique === 'combine') {
        expect(lesson.prepared.length, lesson.id).toBeGreaterThanOrEqual(1)
        const emptyForced = bruteForcedKeys(lesson.grid, [])
        for (const a of lesson.answers) {
          expect(emptyForced.has(keyOf({ cells: a.path, word: a.word })), `${lesson.id} ${a.word}`).toBe(false)
        }
      }
    }
  })

  it('keeps prompts answer-free and prepared words legal', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      const upper = lesson.prompt.toUpperCase()
      for (const a of lesson.answers) expect(upper.includes(a.word), lesson.id).toBe(false)
      let game = createWordGame(lesson.grid)
      const used = new Set<number>()
      for (const path of lesson.prepared) {
        const result = submitWord({ ...game, trace: path })
        expect(result.accepted, lesson.id).toBe(true)
        game = result.game
        for (const c of path) { expect(used.has(c), lesson.id).toBe(false); used.add(c) }
        expect(VOCAB.has(spellPath(lesson.grid, path)), lesson.id).toBe(true)
      }
      if (lesson.guidance === 'guided') expect(lesson.answers, lesson.id).toHaveLength(1)
      else expect(lesson.answers.length, lesson.id).toBeGreaterThanOrEqual(1)
    }
  })

  it('judges every candidate submission by exact enumeration', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      for (const answer of lesson.answers) {
        const verdict = evaluateWordLessonMove(lesson.grid, lesson.prepared, answer.path, CAP)
        expect(verdict.kind, `${lesson.id} ${answer.word}`).toBe('correct')
        if (verdict.kind === 'correct') {
          expect(verdict.answer.word).toBe(answer.word)
          expect(verdict.answer.evidence.reasons).toEqual(answer.evidence.reasons)
        }
      }
      const domain = bruteDomain(lesson.grid, lesson.prepared)
      const forcedKeys = bruteForcedKeys(lesson.grid, lesson.prepared)
      const covers = bruteCovers(lesson.grid, lesson.prepared)
      for (const paths of domain.values()) {
        for (const path of paths) {
          const key = keyOf(path)
          if (forcedKeys.has(key)) continue
          const verdict = evaluateWordLessonMove(lesson.grid, lesson.prepared, path.cells, CAP)
          expect(verdict.kind, `${lesson.id} ${path.word}`).toBe('not-forced')
          if (verdict.kind === 'not-forced') {
            const inSomeCover = covers.some((cover) => cover.some((p) => keyOf(p) === key))
            expect(verdict.inSomeCover, `${lesson.id} ${path.word}`).toBe(inSomeCover)
          }
          expect(wordLessonEvidence(lesson.grid, lesson.prepared, path.cells, CAP), `${lesson.id} ${path.word}`).toBeNull()
        }
      }
    }
  })

  it('reports dead ends and search limits honestly', () => {
    // Accepting CAT strands the 4-letter slot: X is walled off by CAT and the edge.
    const grid = new WordGrid(4, 2, ['C', 'A', 'T', 'X', 'D', 'O', 'G', null], [3, 4])
    expect(evaluateWordLessonMove(grid, [[0, 1, 2]], [4, 5, 6], CAP).kind).toBe('dead-end')
    const lesson = WORD_PATHS_LESSONS[0]!
    expect(evaluateWordLessonMove(lesson.grid, lesson.prepared, lesson.answers[0]!.path, 1).kind).toBe('limit')
    expect(searchWordCovers(lesson.grid, lesson.prepared, 1).kind).toBe('limit')
    expect(forcedWords(lesson.grid, lesson.prepared, 1).kind).toBe('limit')
    expect(wordLessonEvidence(lesson.grid, lesson.prepared, lesson.answers[0]!.path, 1)).toBeNull()
  })

  it('cross-checks the teaching hint module on every prepared state', () => {
    for (const lesson of WORD_PATHS_LESSONS) {
      const game: WordGame = { grid: lesson.grid, words: lesson.prepared, trace: [] }
      const teach = findWordTeachHint(game, CAP)
      expect(teach.kind, lesson.id).not.toBe('dead-end')
      if (teach.kind === 'hint') {
        const forcedKeys = bruteForcedKeys(lesson.grid, lesson.prepared)
        const key = keyOf({ cells: teach.hint.path, word: spellPath(lesson.grid, teach.hint.path) })
        expect(forcedKeys.has(key), lesson.id).toBe(true)
      }
    }
  })
})
