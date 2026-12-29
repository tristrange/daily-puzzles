/**
 * Tests for V4 version-gated multiset Word Paths support.
 *
 * Verifies that V1-V3 semantics are preserved exactly while V4 enables
 * duplicate word lengths for fully-covered boards.
 */
import stalled from '@shared/conformance/word-paths/v4/stall.json'
import sample from '@shared/conformance/word-paths/v4/2026-09-26-words.json'
import { parsePuzzle } from './puzzle'
import { walkWordProof } from './wordProof'
import { findWordTeachHint } from './wordTeachHints'
import { checkWordProgress, findWordHint } from './wordHints'
import { describe, expect, it } from 'vitest'
import { WordGrid, spellPath } from './wordPaths'
import {
  createWordGame,
  isWordSolved,
  remainingCounts,
  removeWord,
  submitWord,
  undoWord,
} from './wordGame'

describe('V4 WordGrid version-gated validation', () => {
  it('V1-V3 reject duplicate lengths', () => {
    for (const version of [1, 2, 3] as const) {
      expect(() => new WordGrid(3, 2, ['A','B','C','D','E','F'], [3, 3], version)).toThrow('distinct')
    }
  })

  it('V4 allows duplicate lengths', () => {
    const grid = new WordGrid(3, 2, ['A','B','C','D','E','F'], [3, 3], 4)
    expect(grid.wordLengths).toEqual([3, 3])
    expect(grid.vocabularyVersion).toBe(4)
  })

  it('V4 rejects more than 12 word lengths', () => {
    const letters = Array(49).fill('A') as string[]
    const lengths = Array(13).fill(3) as number[]
    expect(() => new WordGrid(7, 7, letters, lengths, 4)).toThrow('at most 12')
  })

  it('V4 rejects wrong letter sum', () => {
    expect(() => new WordGrid(3, 2, ['A','B','C','D','E','F'], [3, 4], 4)).toThrow('cover every letter')
  })

  it('V5+ is rejected', () => {
    expect(() => new WordGrid(3, 2, ['A','B','C','D','E','F'], [3, 3], 5)).toThrow('unsupported')
  })

  it('V1-V3 still accept distinct lengths', () => {
    for (const version of [1, 2, 3] as const) {
      const grid = new WordGrid(3, 2, ['A','B','C','D','E','F'], [6], version)
      expect(grid.wordLengths).toEqual([6])
    }
  })
})

describe('V4 accepted words', () => {
  const grid = new WordGrid(3, 2, [...'CATDOG'], [3, 3], 4)
  const fresh = createWordGame(grid)
  const cat = submitWord({ ...fresh, trace: [0, 1, 2] }).game
  const both = submitWord({ ...cat, trace: [3, 4, 5] }).game

  it('uses each length once per occurrence and restores counts on undo', () => {
    expect(remainingCounts(fresh).get(3)).toBe(2)
    expect(remainingCounts(cat).get(3)).toBe(1)
    expect(isWordSolved(cat)).toBe(false)
    expect(remainingCounts(both).size).toBe(0)
    expect(isWordSolved(both)).toBe(true)
    expect(undoWord(both)).toEqual(cat)
  })

  it('removes just the selected word even when two words have the same length', () => {
    expect(removeWord(both, 3)).toBe(both)
    expect(removeWord(both, both.words[1]!)).toEqual(cat)
    expect(removeWord(both, both.words[0]!).words).toEqual([[3, 4, 5]])
  })

  it('rejects a second spelling even when disjoint cells and a length remain', () => {
    const grid = new WordGrid(3, 2, [...'CATCAT'], [3, 3], 4)
    const first = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] })
    const second = submitWord({ ...first.game, trace: [3, 4, 5] })
    expect(second.accepted).toBe(false)
    expect(second.message).toContain('already accepted')
  })
})

describe('real V4 public proof', () => {
  const { board } = parsePuzzle(sample)
  if (!(board instanceof WordGrid)) throw new Error('Expected word grid')
  const grid = board
  const fresh = createWordGame(grid)

  it('uses the V4 schema only and covers all 36 cells with named deductions', () => {
    for (const generatorVersion of [1, 2, 3, 5]) {
      expect(() => parsePuzzle({ ...sample, generatorVersion })).toThrow()
    }
    expect(grid.letters).not.toContain(null)
    const proof = walkWordProof(grid)
    expect(proof.kind).toBe('solved')
    expect(proof.steps.map(step => [step.rule, spellPath(grid, step.path)])).toEqual([
      ['forced-cell', 'MAIL'], ['cell-overlap', 'VISIT'], ['cell-overlap', 'NICE'],
      ['forced-slot-group', 'NEARBY'], ['forced-slot-group', 'ARRIVE'],
      ['forced-slot', 'SPOON'], ['forced-slot', 'NATURE'],
    ])
    expect(proof.steps[0]?.target).toBe(33)
    expect(proof.steps[3]?.reasons.join(' ')).toContain('3 different 6-letter words')
    expect(proof.steps[4]?.reasons.join(' ')).toContain('2 different 6-letter words')
    expect(new Set(proof.steps.flatMap(step => step.path)).size).toBe(36)
    expect(walkWordProof(grid)).toEqual(proof)
  })

  it('keeps a path covering both cells and lists every overlap, even above cell 31', () => {
    const afterMail = submitWord({ ...fresh, trace: [33, 32, 31, 30] }).game
    const hint = findWordTeachHint(afterMail)
    expect(hint).toMatchObject({ kind: 'hint', hint: {
      rule: 'cell-overlap', target: 23, witness: 34, path: [23, 29, 35, 34, 28],
      reasons: [
        'Every cell needs a word. Only these paths cover row 6, column 5: “VISIT” (r4c6→r5c6→r6c6→r6c5→r5c5), “SITAR” (r6c6→r6c5→r5c5→r4c5→r4c4).',
        'Of the 2 paths through row 4, column 6, rule out 1. Words cannot share cells.',
        '“VITA” (r4c6→r5c6→r5c5→r4c5) misses r6c5 and overlaps those paths at r4c6, r5c5, respectively.',
        'That leaves “VISIT” (r4c6→r5c6→r6c6→r6c5→r5c5).',
      ],
    } })
    expect(findWordTeachHint({ ...afterMail, trace: [23, 29, 28, 22] })).toEqual(hint)
  })

  it('distinguishes two rival BRIE traces and rules out both before teaching NICE', () => {
    const move = walkWordProof(grid).steps[2]!
    expect(move).toMatchObject({ target: 3, witness: 22, path: [0, 1, 2, 3] })
    expect(move.reasons[0]).toContain('“BARN” (r3c5→r4c5→r4c4→r5c4), “ARRIVE” (r4c5→r4c4→r3c4→r2c4→r2c3→r2c2)')
    expect(move.reasons.slice(2, 4)).toEqual([
      '“BRIE” (r3c5→r2c5→r2c4→r1c4) misses r4c5 and overlaps those paths at r3c5, r2c4, respectively.',
      '“BRIE” (r3c5→r3c4→r2c4→r1c4) misses r4c5 and overlaps those paths at r3c5, r3c4, respectively.',
    ])
  })

  it('checks independently, accepts NICE before MAIL and never reveals a completion', () => {
    const nice = submitWord({ ...fresh, trace: [0, 1, 2, 3] })
    expect(nice.accepted).toBe(true)
    expect(remainingCounts(nice.game).get(4)).toBe(1)
    expect(checkWordProgress(nice.game)).toBe('possible')
    expect(findWordHint(nice.game)).toEqual({ kind: 'none' })
    expect(findWordTeachHint(nice.game)).toMatchObject({ kind: 'hint', hint: { path: [33, 32, 31, 30] } })
    expect(checkWordProgress(nice.game, 0)).toBe('limit')
    expect(walkWordProof(grid, 0)).toEqual({ kind: 'limit', steps: [] })
  })

  it('stops after SIGNAL even though Check can find a complete cover', () => {
    const { board } = parsePuzzle({ ...sample, ...stalled })
    if (!(board instanceof WordGrid)) throw new Error('Expected word grid')
    const proof = walkWordProof(board)
    expect(proof.kind).toBe('stall')
    expect(proof.steps.map(step => spellPath(board, step.path))).toEqual(['SIGNAL'])
    const game = submitWord({ ...createWordGame(board), trace: proof.steps[0]!.path }).game
    expect(checkWordProgress(game)).toBe('possible')
    expect(findWordTeachHint(game)).toEqual({ kind: 'stall' })
  })

  it('never chooses a spelling when opposite readings of the same cells both work', () => {
    const ambiguous = new WordGrid(3, 2, [...'DOGRAT'], [3, 3], 4)
    for (const trace of [[0, 1, 2], [2, 1, 0]]) {
      const first = submitWord({ ...createWordGame(ambiguous), trace })
      expect(first.accepted).toBe(true)
      expect(checkWordProgress(first.game)).toBe('possible')
    }
    expect(walkWordProof(ambiguous)).toEqual({ kind: 'stall', steps: [] })
  })

  it('rejects duplicate spellings, reused cells and a false singleton', () => {
    const duplicate = createWordGame(new WordGrid(7, 1, ['C','A','T',null,'C','A','T'], [3,3], 4))
    expect(isWordSolved({ ...duplicate, words: [[0,1,2], [4,5,6]] })).toBe(false)
    expect(isWordSolved({ ...duplicate, words: [[0,1,2], [0,1,2]] })).toBe(false)
    expect(findWordTeachHint(duplicate).kind).toBe('dead-end')
    expect(checkWordProgress(duplicate)).toBe('dead-end')
    const partial = submitWord({ ...duplicate, trace: [0,1,2] }).game
    expect(findWordTeachHint(partial).kind).toBe('dead-end')
    expect(checkWordProgress(partial)).toBe('dead-end')
    const one = new WordGrid(6, 1, [...'CATZZZ'], [3,3], 4)
    expect(findWordTeachHint(createWordGame(one)).kind).toBe('dead-end')
  })
})
