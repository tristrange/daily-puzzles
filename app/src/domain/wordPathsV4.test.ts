/**
 * Tests for V4 version-gated multiset Word Paths support.
 *
 * Verifies that V1-V3 semantics are preserved exactly while V4 enables
 * duplicate word lengths for fully-covered boards.
 */
import { describe, expect, it } from 'vitest'
import { WordGrid, WordGridError } from './wordPaths'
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
    expect(() => new WordGrid(3, 2, ['A','B','C','D','E','F'], [3, 3], 5 as 1)).toThrow('unsupported')
  })

  it('V1-V3 still accept distinct lengths', () => {
    for (const version of [1, 2, 3] as const) {
      const grid = new WordGrid(3, 2, ['A','B','C','D','E','F'], [6], version)
      expect(grid.wordLengths).toEqual([6])
    }
  })
})

describe('V4 wordGame multiplicity support', () => {
  // 6x6 fully-covered board with lengths (5,5,5,5,5,5,6) = 36
  // Simple test grid: 3x2 with lengths (3,3)
  const letters = ['C','A','T','D','O','G'] as (string | null)[]

  it('remainingCounts tracks multiplicities', () => {
    const grid = new WordGrid(3, 2, letters, [3, 3], 4)
    const game = createWordGame(grid)
    const counts = remainingCounts(game)
    expect(counts.get(3)).toBe(2)
  })

  it('submitWord allows multiple words of the same length for V4', () => {
    const grid = new WordGrid(3, 2, letters, [3, 3], 4)
    let game = createWordGame(grid)

    // Submit CAT (cells 0,1,2)
    const r1 = submitWord({ ...game, trace: [0, 1, 2] })
    expect(r1.accepted).toBe(true)
    game = r1.game

    // Submit DOG (cells 3,4,5) — same length, should be accepted for V4
    const r2 = submitWord({ ...game, trace: [3, 4, 5] })
    expect(r2.accepted).toBe(true)
    game = r2.game

    expect(game.words).toHaveLength(2)
    expect(isWordSolved(game)).toBe(true)
  })

  it('V1-V3 submitWord still rejects second word of same length', () => {
    // V1-V3 reject duplicate lengths at construction, so this scenario
    // cannot occur. Verify the construction-time rejection.
    expect(() => new WordGrid(3, 2, letters, [3, 3], 1)).toThrow('distinct')
    expect(() => new WordGrid(3, 2, letters, [3, 3], 2)).toThrow('distinct')
    expect(() => new WordGrid(3, 2, letters, [3, 3], 3)).toThrow('distinct')
  })

  it('submitWord rejects duplicate words for V4', () => {
    const lettersDup = ['C','A','T','C','A','T'] as (string | null)[]
    const grid = new WordGrid(3, 2, lettersDup, [3, 3], 4)
    let game = createWordGame(grid)

    const r1 = submitWord({ ...game, trace: [0, 1, 2] }) // CAT
    expect(r1.accepted).toBe(true)
    game = r1.game

    // Try to submit CAT again from the other set of cells
    const r2 = submitWord({ ...game, trace: [3, 4, 5] }) // CAT again
    expect(r2.accepted).toBe(false)
    expect(r2.message).toContain('already accepted')
  })

  it('V1-V3 submitWord still rejects second word of same length', () => {
    // V1-V3 reject duplicate lengths at construction, so this scenario
    // cannot occur. Verify the construction-time rejection.
    expect(() => new WordGrid(3, 2, letters, [3, 3], 1)).toThrow('distinct')
    expect(() => new WordGrid(3, 2, letters, [3, 3], 2)).toThrow('distinct')
    expect(() => new WordGrid(3, 2, letters, [3, 3], 3)).toThrow('distinct')
  })

  it('undoWord works correctly for V4', () => {
    const grid = new WordGrid(3, 2, letters, [3, 3], 4)
    let game = createWordGame(grid)

    const r1 = submitWord({ ...game, trace: [0, 1, 2] })
    game = r1.game
    const r2 = submitWord({ ...game, trace: [3, 4, 5] })
    game = r2.game

    expect(game.words).toHaveLength(2)

    game = undoWord(game)
    expect(game.words).toHaveLength(1)

    const counts = remainingCounts(game)
    expect(counts.get(3)).toBe(1)
  })

  it('removeWord removes first matching length for V4', () => {
    const grid = new WordGrid(3, 2, letters, [3, 3], 4)
    let game = createWordGame(grid)

    const r1 = submitWord({ ...game, trace: [0, 1, 2] })
    game = r1.game
    const r2 = submitWord({ ...game, trace: [3, 4, 5] })
    game = r2.game

    game = removeWord(game, 3)
    expect(game.words).toHaveLength(1)

    const counts = remainingCounts(game)
    expect(counts.get(3)).toBe(1)
  })

  it('isWordSolved returns false with remaining counts for V4', () => {
    const grid = new WordGrid(3, 2, letters, [3, 3], 4)
    let game = createWordGame(grid)

    const r1 = submitWord({ ...game, trace: [0, 1, 2] })
    game = r1.game

    expect(isWordSolved(game)).toBe(false)

    const r2 = submitWord({ ...game, trace: [3, 4, 5] })
    game = r2.game

    expect(isWordSolved(game)).toBe(true)
  })

  it('V1-V3 isWordSolved behavior unchanged', () => {
    // V1 board with distinct lengths
    const grid = new WordGrid(3, 1, ['C','A','T'], [3], 1)
    let game = createWordGame(grid)
    expect(isWordSolved(game)).toBe(false)

    const r1 = submitWord({ ...game, trace: [0, 1, 2] })
    game = r1.game
    expect(isWordSolved(game)).toBe(true)
  })
})

describe('V4 fully-covered 6x6 board', () => {
  it('constructs a valid V4 grid with multiset lengths summing to 36', () => {
    // Simulate a generated board shape (letters are placeholders)
    const letters = Array(36).fill('A') as string[]
    const grid = new WordGrid(6, 6, letters, [5, 5, 5, 5, 5, 5, 6], 4)
    expect(grid.wordLengths).toEqual([5, 5, 5, 5, 5, 5, 6])
    expect(grid.cellCount).toBe(36)
    expect(grid.letters.every((l) => l !== null)).toBe(true)
  })

  it('remainingCounts shows multiplicity for default V4 lengths', () => {
    const letters = Array(36).fill('A') as string[]
    const grid = new WordGrid(6, 6, letters, [5, 5, 5, 5, 5, 5, 6], 4)
    const game = createWordGame(grid)
    const counts = remainingCounts(game)
    expect(counts.get(5)).toBe(6)
    expect(counts.get(6)).toBe(1)
  })
})
