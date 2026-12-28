import { describe, expect, it } from 'vitest'
import { puzzleIdsForDay, puzzleTypeOf } from '../domain/dates'
import type { PuzzleType } from '../domain/board'
import type { SolveRecord } from './stats'
import {
  COMPARISON_MIN_SAMPLE,
  COMPARISON_WINDOW,
  comparisonGroupOf,
  recentMedians,
  suggestNextPuzzle,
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

  it('handles a record whose id carries no known variant without crashing', () => {
    // Storage parsing only admits canonical ids, so this is defense in depth for
    // a hand-built record: it still gets a stable group rather than throwing.
    const group = comparisonGroupOf(record({ id: '2026-11-01-sudoku', puzzleType: 'sudoku', size: 9 }))
    expect(group?.variant).toBeNull()
    expect(group?.key).toBe('sudoku||9')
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

describe('suggestNextPuzzle', () => {
  const today = '2026-12-01'

  it('says nothing with no history at all', () => {
    expect(suggestNextPuzzle([], today)).toBeNull()
  })

  it('says nothing when every published puzzle today is already solved', () => {
    // Both this day and the next, so the answer does not depend on the zone the
    // test happens to run in.
    const records = [today, '2026-12-02'].flatMap((day) =>
      puzzleIdsForDay(day).map((id, index) =>
        record({ id, puzzleType: puzzleTypeOf(id) as PuzzleType, size: 9, solvedAt: index })),
    )
    expect(suggestNextPuzzle(records, today)).toBeNull()
    expect(suggestNextPuzzle(records, '2026-12-02')).toBeNull()
  })

  it('continues the family and variant of the most recent solve when one is unsolved', () => {
    const records = [
      ...solves(queens, 'queens', 9, [60_000, 60_000, 60_000], 1),
      record({ id: '2026-11-20-sudoku-easy', puzzleType: 'sudoku', size: 9, solvedAt: 9_999_999_999_999 }),
    ]
    const suggestion = suggestNextPuzzle(records, today)
    expect(suggestion).toEqual({ id: `${today}-sudoku-easy`, label: 'Sudoku Easy' })
  })

  it('falls back to the same family when that variant is already solved today', () => {
    const records = [
      record({ id: `${today}-sudoku-hard`, puzzleType: 'sudoku', size: 9, solvedAt: 2 }),
      record({ id: '2026-11-20-sudoku-hard', puzzleType: 'sudoku', size: 9, solvedAt: 1 }),
    ]
    const suggestion = suggestNextPuzzle(records, today)
    expect(suggestion?.id).toBe(`${today}-sudoku-easy`)
    expect(suggestion?.label).toBe('Sudoku Easy')
  })

  it('falls back to the catalog order when the latest family is finished for today', () => {
    const records = [
      record({ id: today, puzzleType: 'queens', size: 9, solvedAt: 2 }),
      record({ id: '2026-11-20-star', puzzleType: 'star-battle', size: 8, solvedAt: 1 }),
    ]
    const suggestion = suggestNextPuzzle(records, today)
    expect(suggestion).toEqual({ id: `${today}-star`, label: 'Star Battle' })
  })

  it('names sized variants in the label', () => {
    const records = [record({ id: '2026-11-20-tracks-small', puzzleType: 'train-tracks', size: 8, solvedAt: 1 })]
    const suggestion = suggestNextPuzzle(records, today)
    expect(suggestion).toEqual({ id: `${today}-tracks-small`, label: 'Train Tracks Small' })
  })

  it('still suggests after a Horse Enclosure solve: suggesting is not scoring', () => {
    const records = [record({ id: '2026-11-20-enclosure', puzzleType: 'enclosure', size: 7, solvedAt: 1 })]
    const suggestion = suggestNextPuzzle(records, today)
    expect(suggestion).toEqual({ id: `${today}-enclosure`, label: 'Horse Enclosure' })
  })
})
