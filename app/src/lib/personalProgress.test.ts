import { describe, expect, it } from 'vitest'
import type { PuzzleType } from '../domain/board'
import type { SolveRecord } from './stats'
import {
  COMPARISON_MIN_SAMPLE,
  COMPARISON_WINDOW,
  comparisonGroupOf,
  recentMedians,
} from './personalProgress'

function record(over: Partial<SolveRecord> & { id: string }): SolveRecord {
  return {
    puzzleType: 'queens',
    size: 9,
    elapsedMs: 300_000,
    hints: 0,
    solvedAt: 1_789_000_000_000,
    ...over,
  }
}

/** `n` solves of one group, one per day, oldest first. */
function solves(
  idFor: (day: string) => string,
  type: PuzzleType,
  size: number,
  timesMs: readonly number[],
  startDay = 1,
): SolveRecord[] {
  return timesMs.map((elapsedMs, index) => {
    const day = `2026-11-${String(startDay + index).padStart(2, '0')}`
    return record({
      id: idFor(day),
      puzzleType: type,
      size,
      elapsedMs,
      solvedAt: 1_789_000_000_000 + (startDay + index) * 1000,
    })
  })
}

const queens = (day: string) => day
const sudokuEasy = (day: string) => `${day}-sudoku-easy`
const sudokuHard = (day: string) => `${day}-sudoku-hard`
const killerEasy = (day: string) => `${day}-killer-sudoku-easy`

describe('comparisonGroupOf', () => {
  it('groups by family, variant and size, all read from the existing record', () => {
    const group = comparisonGroupOf(record({ id: '2026-11-01-sudoku-easy', puzzleType: 'sudoku', size: 9 }))
    expect(group).toMatchObject({ key: 'sudoku|easy|9', type: 'sudoku', variant: 'easy', size: 9, label: 'Easy 9×9' })
  })

  it('separates levels of the same family', () => {
    const easy = comparisonGroupOf(record({ id: '2026-11-01-sudoku-easy', puzzleType: 'sudoku' }))
    const hard = comparisonGroupOf(record({ id: '2026-11-01-sudoku-hard', puzzleType: 'sudoku' }))
    expect(easy?.key).not.toBe(hard?.key)
  })

  it('separates unlike families that share a level name', () => {
    const sudoku = comparisonGroupOf(record({ id: '2026-11-01-sudoku-easy', puzzleType: 'sudoku' }))
    const killer = comparisonGroupOf(record({ id: '2026-11-01-killer-sudoku-easy', puzzleType: 'killer-sudoku' }))
    expect(sudoku?.key).not.toBe(killer?.key)
  })

  it('separates board sizes within one family', () => {
    const small = comparisonGroupOf(record({ id: '2026-11-01', size: 9 }))
    const large = comparisonGroupOf(record({ id: '2026-11-02', size: 12 }))
    expect(small?.key).not.toBe(large?.key)
    expect(small?.label).toBe('9×9')
    expect(large?.label).toBe('12×12')
  })

  it('separates Train Tracks sizes and reads legacy ids as Original', () => {
    const small = comparisonGroupOf(record({ id: '2026-11-01-tracks-small', puzzleType: 'train-tracks', size: 8 }))
    const medium = comparisonGroupOf(record({ id: '2026-11-01-tracks-medium', puzzleType: 'train-tracks', size: 10 }))
    const original = comparisonGroupOf(record({ id: '2026-10-16-tracks', puzzleType: 'train-tracks', size: 10 }))
    expect(small?.key).not.toBe(medium?.key)
    expect(original?.variant).toBe('original')
    expect(original?.label).toBe('Original 10×10')
    expect(small?.label).toBe('Small 8×8')
  })

  it('leaves Horse Enclosure out: its score is enclosed area, not time', () => {
    expect(comparisonGroupOf(record({ id: '2026-11-01-enclosure', puzzleType: 'enclosure', size: 7 }))).toBeNull()
  })

  it('excludes variant-bearing records whose id names no known variant', () => {
    // Storage parsing only admits canonical ids, so this guards hand-built
    // records and future variant renames: an unknown mode is excluded, never
    // bucketed beside or merged into the known ones — and an unrecognized
    // Tracks suffix cannot disguise itself as the known Original mode.
    expect(comparisonGroupOf(record({ id: '2026-11-01-sudoku', puzzleType: 'sudoku', size: 9 }))).toBeNull()
    expect(comparisonGroupOf(record({ id: '2026-11-01-sudoku-x', puzzleType: 'sudoku', size: 9 }))).toBeNull()
    expect(comparisonGroupOf(record({ id: '2026-11-01-killer-sudoku-x', puzzleType: 'killer-sudoku', size: 9 }))).toBeNull()
    expect(comparisonGroupOf(record({ id: '2026-11-01-tracks-huge', puzzleType: 'train-tracks', size: 14 }))).toBeNull()
  })

  it('keeps variant-free families in their single known mode', () => {
    const group = comparisonGroupOf(record({ id: '2026-11-01-trio', puzzleType: 'trio', size: 9 }))
    expect(group).toMatchObject({ key: 'trio||9', variant: null, label: '9×9' })
  })
})

describe('recentMedians', () => {
  it('is empty for no records and for groups below the minimum sample', () => {
    expect(recentMedians([])).toEqual([])
    const thin = solves(queens, 'queens', 9, [60_000, 120_000])
    expect(thin).toHaveLength(COMPARISON_MIN_SAMPLE - 1)
    expect(recentMedians(thin)).toEqual([])
  })

  it('reports the median with its sample count once the minimum is reached', () => {
    const medians = recentMedians(solves(queens, 'queens', 9, [120_000, 180_000, 240_000]))
    expect(medians).toHaveLength(1)
    expect(medians[0]).toMatchObject({ label: '9×9', medianMs: 180_000, sample: 3 })
  })

  it('averages the middle two for an even sample', () => {
    const medians = recentMedians(solves(queens, 'queens', 9, [60_000, 120_000, 180_000, 300_000]))
    expect(medians[0]?.medianMs).toBe(150_000)
    expect(medians[0]?.sample).toBe(4)
  })

  it('is robust to one outlier board, where a mean would not be', () => {
    const medians = recentMedians(solves(queens, 'queens', 9, [60_000, 60_000, 60_000, 600_000]))
    expect(medians[0]?.medianMs).toBe(60_000)
  })

  it('takes the median over the most recent solves only', () => {
    const times = [999_000, 999_000, ...Array.from({ length: COMPARISON_WINDOW }, () => 100_000)]
    const medians = recentMedians(solves(queens, 'queens', 9, times))
    expect(medians[0]?.medianMs).toBe(100_000)
    expect(medians[0]?.sample).toBe(COMPARISON_WINDOW)
  })

  it('orders groups by most recent activity', () => {
    const older = solves(queens, 'queens', 9, [60_000, 60_000, 60_000], 1)
    const newer = solves(sudokuEasy, 'sudoku', 9, [120_000, 120_000, 120_000], 10)
    const medians = recentMedians([...older, ...newer])
    expect(medians.map((median) => median.label)).toEqual(['Easy 9×9', '9×9'])
  })

  it('never mixes unlike groups into one median', () => {
    const records = [
      ...solves(sudokuEasy, 'sudoku', 9, [100_000, 100_000, 100_000], 1),
      ...solves(sudokuHard, 'sudoku', 9, [900_000, 900_000, 900_000], 1),
      ...solves(killerEasy, 'killer-sudoku', 9, [500_000, 500_000, 500_000], 1),
      ...solves(queens, 'queens', 12, [700_000, 700_000, 700_000], 1),
    ]
    const medians = recentMedians(records)
    expect(medians).toHaveLength(4)
    // Keyed by group, not label: Sudoku Easy and Killer Sudoku Easy share the
    // player-facing label "Easy 9×9" and must still never average together.
    const byKey = new Map(medians.map((median) => [median.key, median.medianMs]))
    expect(byKey.get('sudoku|easy|9')).toBe(100_000)
    expect(byKey.get('sudoku|hard|9')).toBe(900_000)
    expect(byKey.get('killer-sudoku|easy|9')).toBe(500_000)
    expect(byKey.get('queens||12')).toBe(700_000)
  })

  it('never merges unknown-variant records into known groups or their samples', () => {
    const records = [
      ...solves(sudokuEasy, 'sudoku', 9, [100_000, 100_000, 100_000], 1),
      record({ id: '2026-11-02-sudoku-x', puzzleType: 'sudoku', size: 9, elapsedMs: 999_000, solvedAt: 9_999_999_999_999 }),
      record({ id: '2026-11-03-tracks-huge', puzzleType: 'train-tracks', size: 14, elapsedMs: 999_000, solvedAt: 9_999_999_999_998 }),
    ]
    const medians = recentMedians(records)
    expect(medians).toHaveLength(1)
    expect(medians[0]).toMatchObject({ key: 'sudoku|easy|9', medianMs: 100_000, sample: 3 })
  })

  it('ignores Horse Enclosure records entirely', () => {
    const enclosure = solves((day) => `${day}-enclosure`, 'enclosure', 7, [60_000, 60_000, 60_000, 60_000, 60_000])
    expect(recentMedians(enclosure)).toEqual([])
  })

  it('reads old records that predate the optional attempt fields', () => {
    // No attemptElapsedMs, no enclosure fields: the shape the first versions wrote.
    const old = solves(queens, 'queens', 9, [60_000, 120_000, 180_000]).map((held) => ({
      id: held.id,
      puzzleType: held.puzzleType,
      size: held.size,
      elapsedMs: held.elapsedMs,
      hints: held.hints,
      solvedAt: held.solvedAt,
    }))
    expect(recentMedians(old)[0]?.medianMs).toBe(120_000)
  })
})
