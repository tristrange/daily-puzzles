import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spellPath, type WordGrid } from './wordPaths'
import { WORD_PATHS_V3_VOCABULARY } from './wordVocabulary'
import { createWordGame, isWordSolved, submitWord, traceCell, type WordGame } from './wordGame'
import { findWordTeachHint } from './wordTeachHints'
import {
  WORD_PATHS_WALKTHROUGH_GRID,
  WORD_PATHS_WALKTHROUGH_MISTAKE,
  WORD_PATHS_WALKTHROUGH_SOLUTION,
  WORD_PATHS_WALKTHROUGH_STEPS,
  wordPathsWalkthroughInitial,
  wordPathsWalkthroughRehearsalComplete,
  wordPathsWalkthroughSnapshot,
  type WordPathsWalkthroughStep,
} from './wordPathsWalkthrough'

/**
 * The walkthrough must teach only publicly forced moves, never solution
 * reveals. Each submit rehearsal's word is verified against the same
 * public-clue teaching engine the live game uses for explained hints:
 * from the state the step opens with, `findWordTeachHint` must prove exactly
 * that word. The mistake step's dead end must be the engine's own certified
 * output. The fixture must admit exactly one cover and match no published
 * board.
 */

const grid = WORD_PATHS_WALKTHROUGH_GRID
const steps = WORD_PATHS_WALKTHROUGH_STEPS

/** Accept a path through the real selection rules, throwing unless accepted. */
function accept(game: WordGame, path: readonly number[]): WordGame {
  let next = game
  for (const cell of path) next = traceCell(next, cell)
  const result = submitWord(next)
  if (!result.accepted) throw new Error(`path not accepted: ${result.message}`)
  return result.game
}

describe('word paths walkthrough fixture', () => {
  it('is a compact synthetic board with distinct listed lengths', () => {
    expect(grid.width).toBe(4)
    expect(grid.height).toBe(4)
    expect(grid.vocabularyVersion).toBe(3)
    expect([...grid.wordLengths].sort((a, b) => a - b)).toEqual([4, 5, 6])
    expect(grid.letters.filter((letter) => letter === null)).toHaveLength(1)
  })

  it('matches no published daily, preview or conformance board', () => {
    const signature = (width: number, height: number, letters: readonly (string | null)[], lengths: readonly number[]) =>
      `${width}x${height}:${letters.map((l) => l ?? '■').join('')}:${[...lengths].sort((a, b) => a - b).join(',')}`
    const published = new Set<string>()
    const puzzlesDir = join(__dirname, '../../public/puzzles')
    for (const file of readdirSync(puzzlesDir).filter((f) => f.endsWith('-words.json'))) {
      const data = JSON.parse(readFileSync(join(puzzlesDir, file), 'utf8')) as {
        type: string
        board?: { width: number; height: number; letters: (string | null)[]; wordLengths: number[] }
      }
      if (data.type === 'word-paths' && data.board) {
        published.add(signature(data.board.width, data.board.height, data.board.letters, data.board.wordLengths))
      }
    }
    const conformanceDir = join(__dirname, '../../../conformance/word-paths')
    const collect = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) { collect(path); continue }
        if (!entry.name.endsWith('-words.json')) continue
        const data = JSON.parse(readFileSync(path, 'utf8')) as {
          type?: string
          board?: { width: number; height: number; letters: (string | null)[]; wordLengths: number[] }
        }
        if (data.type === 'word-paths' && data.board) {
          published.add(signature(data.board.width, data.board.height, data.board.letters, data.board.wordLengths))
        }
      }
    }
    collect(conformanceDir)
    expect(published.size).toBeGreaterThan(0)
    expect(published.has(signature(grid.width, grid.height, grid.letters, grid.wordLengths))).toBe(false)
  })

  it('admits exactly one cover, which is the taught solution', () => {
    // Enumerate every candidate path per slot with the same prefix-pruned
    // walk the teaching engine uses, deduplicated by word + cell set.
    const words = new Set(WORD_PATHS_V3_VOCABULARY)
    const prefixes = new Set<string>()
    for (const word of words) for (let n = 1; n <= word.length; n++) prefixes.add(word.slice(0, n))
    const neighbours = (cell: number): number[] => {
      const row = Math.floor(cell / grid.width), col = cell % grid.width
      return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
        row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
        .filter((other) => other >= 0 && grid.letters[other] !== null)
    }
    const byLength = new Map<number, { word: string; cells: readonly number[]; mask: Set<number> }[]>()
    for (const length of grid.wordLengths) byLength.set(length, [])
    const seen = new Set<string>()
    const longest = Math.max(...grid.wordLengths)
    const walk = (cell: number, prefix: string, cells: readonly number[], used: Set<number>) => {
      const word = prefix + grid.letters[cell]!
      if (!prefixes.has(word)) return
      const nextCells = [...cells, cell]
      const nextUsed = new Set(used).add(cell)
      if (byLength.has(nextCells.length) && words.has(word)) {
        const key = `${word}:${[...nextUsed].sort((a, b) => a - b).join(',')}`
        if (!seen.has(key)) {
          seen.add(key)
          byLength.get(nextCells.length)!.push({ word, cells: nextCells, mask: nextUsed })
        }
      }
      if (nextCells.length === longest) return
      for (const other of neighbours(cell)) {
        if (!nextUsed.has(other)) walk(other, word, nextCells, nextUsed)
      }
    }
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (grid.letters[cell] !== null) walk(cell, '', [], new Set())
    }

    // Count complete covers: one candidate per slot, pairwise disjoint,
    // union equal to every letter cell.
    const letterCells = new Set<number>()
    grid.letters.forEach((letter, cell) => { if (letter !== null) letterCells.add(cell) })
    const lengths = [...grid.wordLengths].sort((a, b) => a - b)
    const covers: { word: string; cells: readonly number[] }[][] = []
    const choose = (index: number, used: Set<number>, chosen: { word: string; cells: readonly number[] }[]) => {
      if (index === lengths.length) {
        if (used.size === letterCells.size) covers.push([...chosen])
        return
      }
      for (const candidate of byLength.get(lengths[index]!) ?? []) {
        if ([...candidate.mask].some((cell) => used.has(cell))) continue
        choose(index + 1, new Set([...used, ...candidate.mask]), [...chosen, candidate])
      }
    }
    choose(0, new Set(), [])
    expect(covers).toHaveLength(1)
    const cover = covers[0]!
    const taught = [WORD_PATHS_WALKTHROUGH_SOLUTION.bush, WORD_PATHS_WALKTHROUGH_SOLUTION.chest, WORD_PATHS_WALKTHROUGH_SOLUTION.jacket]
      .map((path) => ({ word: spellPath(grid, path), cells: path }))
    for (const entry of taught) {
      expect(cover.some((c) => c.word === entry.word && c.cells.join(',') === entry.cells.join(','))).toBe(true)
    }
  })
})

describe('word paths walkthrough steps', () => {
  it('has between 5 and 7 steps, starting empty and ending solved', () => {
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(7)
    expect(steps[0]!.words).toHaveLength(0)
    expect(steps[0]!.trace ?? []).toHaveLength(0)
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    expect(isWordSolved(wordPathsWalkthroughSnapshot(grid, last))).toBe(true)
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices and traceable paths', () => {
    for (const step of steps) {
      for (const cell of [...(step.highlightCells ?? []), ...(step.supportCells ?? []), ...(step.strandedCells ?? [])]) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(grid.cellCount)
      }
      for (const path of step.words) expect(() => spellPath(grid, path)).not.toThrow()
      if (step.trace) expect(() => spellPath(grid, step.trace!)).not.toThrow()
      if (step.rehearse) expect(() => spellPath(grid, step.rehearse!.path)).not.toThrow()
    }
  })

  it('opens each rehearsal without its targets and completes onto the snapshot', () => {
    for (const step of steps) {
      const initial = wordPathsWalkthroughInitial(grid, step)
      const snapshot = wordPathsWalkthroughSnapshot(grid, step)
      if (!step.rehearse) {
        expect(initial).toEqual(snapshot)
        continue
      }
      // The rehearsal's targets are absent from the opening state.
      expect(wordPathsWalkthroughRehearsalComplete(step, initial)).toBe(false)
      if (step.rehearse.kind === 'trace') {
        expect(initial.trace).toHaveLength(0)
      } else {
        expect(initial.words.some((path) => path.join(',') === step.rehearse!.path.join(','))).toBe(false)
      }
      // Performing the taught move through the real rules reaches the snapshot.
      let game = initial
      for (const cell of step.rehearse.path) game = traceCell(game, cell)
      if (step.rehearse.kind === 'submit') {
        const result = submitWord(game)
        expect(result.accepted).toBe(true)
        game = result.game
      }
      expect(wordPathsWalkthroughRehearsalComplete(step, game)).toBe(true)
      expect(game.words.map((path) => path.join(','))).toEqual(snapshot.words.map((path) => path.join(',')))
      expect(game.trace.join(',')).toBe(snapshot.trace.join(','))
    }
  })

  it('proves every submit rehearsal word forced from the state the step opens with', () => {
    for (const step of steps) {
      if (step.rehearse?.kind !== 'submit') continue
      const initial = wordPathsWalkthroughInitial(grid, step)
      const hint = findWordTeachHint(initial)
      expect(hint.kind, `step ${step.id}: engine produced ${hint.kind}`).toBe('hint')
      if (hint.kind !== 'hint') continue
      expect(hint.hint.path.join(','), `step ${step.id}: engine proved a different word`).toBe(step.rehearse.path.join(','))
      expect(spellPath(grid, hint.hint.path)).toBe(spellPath(grid, step.rehearse.path))
    }
  })

  it('certifies the mistake step dead end with the engine’s own reasons', () => {
    const mistake = steps.find((step) => step.mistakeReasons !== undefined)
    expect(mistake).toBeDefined()
    // The what-if branches from the empty board: BACK is accepted through the
    // real rules, and the engine must then prove the dead end verbatim.
    expect(mistake!.words.map((path) => path.join(','))).toEqual([WORD_PATHS_WALKTHROUGH_MISTAKE.path.join(',')])
    const after = accept(createWordGame(grid), WORD_PATHS_WALKTHROUGH_MISTAKE.path)
    expect(spellPath(grid, WORD_PATHS_WALKTHROUGH_MISTAKE.path)).toBe(WORD_PATHS_WALKTHROUGH_MISTAKE.word)
    const hint = findWordTeachHint(after)
    expect(hint.kind).toBe('dead-end')
    if (hint.kind !== 'dead-end') return
    expect([...hint.reasons]).toEqual([...mistake!.mistakeReasons!])
    // The stranded cell the step rings is the letter the engine names.
    expect(hint.reasons[0]).toContain(`row ${Math.floor(WORD_PATHS_WALKTHROUGH_MISTAKE.strandedCell / grid.width) + 1}, column ${WORD_PATHS_WALKTHROUGH_MISTAKE.strandedCell % grid.width + 1}`)
    expect(mistake!.strandedCells).toEqual([WORD_PATHS_WALKTHROUGH_MISTAKE.strandedCell])
  })

  it('walks the full engine chain from empty to solved through the taught words', () => {
    let game = createWordGame(grid)
    const taught = [WORD_PATHS_WALKTHROUGH_SOLUTION.bush, WORD_PATHS_WALKTHROUGH_SOLUTION.chest, WORD_PATHS_WALKTHROUGH_SOLUTION.jacket]
    for (const path of taught) {
      const hint = findWordTeachHint(game)
      expect(hint.kind).toBe('hint')
      if (hint.kind !== 'hint') return
      expect(hint.hint.path.join(',')).toBe(path.join(','))
      game = accept(game, path)
    }
    expect(isWordSolved(game)).toBe(true)
    expect(findWordTeachHint(game).kind).toBe('none')
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })
})

describe('word paths walkthrough step data helpers', () => {
  it('snapshots carry the step words and trace', () => {
    const step: WordPathsWalkthroughStep = {
      id: 'x', title: 'x', body: 'x',
      words: [WORD_PATHS_WALKTHROUGH_SOLUTION.bush],
      trace: [9, 8],
    }
    const snapshot = wordPathsWalkthroughSnapshot(grid as WordGrid, step)
    expect(snapshot.words).toEqual([WORD_PATHS_WALKTHROUGH_SOLUTION.bush])
    expect(snapshot.trace).toEqual([9, 8])
  })
})
