import { afterEach, describe, expect, it, vi } from 'vitest'
import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { puzzleIdFor } from '../domain/dates'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import {
  STATS_STORAGE_KEY,
  addSolve,
  clearStats,
  bestStreak,
  currentStreak,
  formatSolveCounts,
  importStoredStats,
  mergeStats,
  mostRecentSolves,
  parseStats,
  readStoredStats,
  storeSolve,
  storeSolveCoordinated,
  summarise,
  type SolveRecord,
} from './stats'

function record(over: Partial<SolveRecord> & { id: string }): SolveRecord {
  return {
    puzzleType: 'queens',
    size: 8,
    elapsedMs: 300_000,
    hints: 0,
    solvedAt: 1_789_000_000_000,
    ...over,
  }
}

const stored = (...records: SolveRecord[]) => JSON.stringify(records)

describe('STATS_STORAGE_KEY', () => {
  it('is namespaced and separate from the theme', () => {
    expect(STATS_STORAGE_KEY).toBe('daily-puzzles:stats')
    expect(STATS_STORAGE_KEY).not.toBe('daily-puzzles:theme')
  })
})

describe('parseStats', () => {
  it('reads records back oldest day first', () => {
    const parsed = parseStats(stored(record({ id: '2026-09-28' }), record({ id: '2026-09-26' })))
    expect(parsed.map((held) => held.id)).toEqual(['2026-09-26', '2026-09-28'])
  })

  it('is empty for absent, empty and unparseable storage', () => {
    expect(parseStats(null)).toEqual([])
    expect(parseStats(undefined)).toEqual([])
    expect(parseStats('')).toEqual([])
    expect(parseStats('{not json')).toEqual([])
    expect(parseStats('"a string"')).toEqual([])
    expect(parseStats('null')).toEqual([])
  })

  it('drops entries that are not records and keeps the rest', () => {
    const parsed = parseStats(
      stored(
        record({ id: '2026-09-26' }),
        { id: 'yesterday' } as unknown as SolveRecord,
        { ...record({ id: '2026-09-27' }), elapsedMs: 'quickly' } as unknown as SolveRecord,
        // A record from a future version that gained a field it no longer agrees with.
        { ...record({ id: '2026-09-28' }), puzzleType: 'sudoku' } as unknown as SolveRecord,
        null as unknown as SolveRecord,
      ),
    )
    expect(parsed.map((held) => held.id)).toEqual(['2026-09-26'])
  })

  it('drops a record missing a field rather than reading it as undefined', () => {
    const { hints: _hints, ...withoutHints } = record({ id: '2026-09-26' })
    expect(parseStats(stored(withoutHints as SolveRecord))).toEqual([])
  })

  it('accepts a zero-length solve and a small board', () => {
    // A bound stricter than "is it a number" would quietly drop real records.
    const parsed = parseStats(stored(record({ id: '2026-09-26', elapsedMs: 0, size: 3 })))
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.elapsedMs).toBe(0)
  })

  it('drops a record whose id names a different family', () => {
    const parsed = parseStats(
      stored(
        record({ id: '2026-10-01' }),
        record({ id: '2026-10-01', puzzleType: 'star-battle' }),
        record({ id: '2026-10-01-star', puzzleType: 'queens' }),
        record({ id: '2026-10-01-tracks', puzzleType: 'trio' }),
      ),
    )

    expect(parsed.map((held) => held.id)).toEqual(['2026-10-01'])
  })

  it('keeps the earliest solve when a day appears twice', () => {
    const parsed = parseStats(
      stored(
        // A later, faster-looking attempt at the same day.
        record({ id: '2026-09-26', elapsedMs: 100_000, solvedAt: 200 }),
        record({ id: '2026-09-26', elapsedMs: 900_000, solvedAt: 100 }),
      ),
    )
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.solvedAt).toBe(100)
    expect(parsed[0]?.elapsedMs).toBe(900_000)
  })
})

describe('addSolve', () => {
  it('adds a solve and keeps the list sorted', () => {
    const added = addSolve([record({ id: '2026-09-28' })], record({ id: '2026-09-26' }))
    expect(added.map((held) => held.id)).toEqual(['2026-09-26', '2026-09-28'])
  })

  it('keeps the first solve of a day and ignores a replay', () => {
    const first = record({ id: '2026-09-26', elapsedMs: 600_000, solvedAt: 100 })
    const replay = record({ id: '2026-09-26', elapsedMs: 60_000, solvedAt: 900 })
    const added = addSolve([first], replay)
    expect(added).toEqual([first])
  })

  it("records both of a day's puzzles, which is what the -star id is for", () => {
    // Without the suffix the day's two puzzles would share an id and first-solve-
    // wins would silently drop one of them: solve Queens, and the Star Battle
    // could never be recorded at all.
    const queens = record({ id: '2026-10-05', elapsedMs: 600_000, solvedAt: 100 })
    const star = record({ id: '2026-10-05-star', puzzleType: 'star-battle', solvedAt: 200 })

    const afterQueens = addSolve([], queens)
    const afterBoth = addSolve(afterQueens, star)

    expect(afterBoth.map((held) => held.id)).toEqual(['2026-10-05', '2026-10-05-star'])
  })
})

describe('currentStreak', () => {
  it('counts three same-day Train Tracks sizes independently without extending the streak', () => {
    let records: readonly SolveRecord[] = []
    for (const [name, size] of [['small', 8], ['medium', 10], ['large', 12]] as const) {
      records = addSolve(records, record({
        id: `2026-10-17-tracks-${name}`, puzzleType: 'train-tracks', size,
      }))
    }
    const firstSmall = records.find((r) => r.id.endsWith('-small'))!
    records = addSolve(records, { ...firstSmall, elapsedMs: 1 })
    const summary = summarise(records, '2026-10-17')
    expect(summary.solved).toBe(3)
    expect(summary.byType['train-tracks']).toBe(3)
    expect(summary.currentStreak).toBe(1)
    expect(records.find((r) => r.id.endsWith('-small'))).toEqual(firstSmall)
  })

  it('counts consecutive days ending today', () => {
    const records = [
      record({ id: '2026-09-30' }),
      record({ id: '2026-09-29' }),
      record({ id: '2026-09-28' }),
    ]
    expect(currentStreak(records, '2026-09-30')).toBe(3)
  })

  it('survives a today that has not been played yet', () => {
    // Otherwise the streak reads zero every morning, which makes it useless.
    const records = [record({ id: '2026-09-29' }), record({ id: '2026-09-28' })]
    expect(currentStreak(records, '2026-09-30')).toBe(2)
  })

  it('stops at a missed day', () => {
    const records = [record({ id: '2026-09-30' }), record({ id: '2026-09-28' })]
    expect(currentStreak(records, '2026-09-30')).toBe(1)
  })

  it('is zero once two days have been missed', () => {
    const records = [record({ id: '2026-09-28' }), record({ id: '2026-09-27' })]
    expect(currentStreak(records, '2026-09-30')).toBe(0)
  })

  it('is zero with no history', () => {
    expect(currentStreak([], '2026-09-30')).toBe(0)
  })

  it('crosses a month boundary', () => {
    const records = [
      record({ id: '2026-10-02' }),
      record({ id: '2026-10-01' }),
      record({ id: '2026-09-30' }),
    ]
    expect(currentStreak(records, '2026-10-02')).toBe(3)
  })

  it('does not count a future day as part of today', () => {
    const records = [record({ id: '2026-10-05' }), record({ id: '2026-09-30' })]
    expect(currentStreak(records, '2026-09-30')).toBe(1)
  })
})

describe('streaks with both puzzles of a day', () => {
  const star = (id: string) => record({ id, puzzleType: 'star-battle' })

  it('credits a current streak to a player who only plays Star Battle', () => {
    // The day key is the bare date, so a record keyed `2026-10-01-star` has to be
    // collapsed onto `2026-10-01` or this player reads a streak of zero.
    const records = [star('2026-10-01-star'), star('2026-09-30-star'), star('2026-09-29-star')]

    expect(currentStreak(records, '2026-10-01')).toBe(3)
  })

  it('counts a day once when both of its puzzles are solved', () => {
    // The duplicate has to land in the *middle* of the run to be visible: sorted,
    // a companion sits just after its sibling, resets the run to one, and then
    // the next real day only reaches two — so three played days read as two. (At
    // the end of a run the maximum hides it, which is why this case is here.)
    const records = [
      record({ id: '2026-10-01' }),
      record({ id: '2026-10-02' }),
      star('2026-10-02-star'),
      record({ id: '2026-10-03' }),
    ]

    expect(bestStreak(records)).toBe(3)
  })

  it('reports one day for a single day played twice', () => {
    expect(bestStreak([record({ id: '2026-10-01' }), star('2026-10-01-star')])).toBe(1)
  })

  it('gives a current streak of three across both puzzles of the middle day', () => {
    const records = [
      record({ id: '2026-10-03' }),
      star('2026-10-02-star'),
      record({ id: '2026-10-02' }),
      star('2026-10-01-star'),
    ]

    expect(currentStreak(records, '2026-10-03')).toBe(3)
  })
})

describe('bestStreak', () => {
  it('finds the longest historical run', () => {
    const records = [
      record({ id: '2026-09-30' }),
      record({ id: '2026-09-24' }),
      record({ id: '2026-09-23' }),
      record({ id: '2026-09-22' }),
    ]
    expect(bestStreak(records)).toBe(3)
  })

  it('is zero with no history', () => {
    expect(bestStreak([])).toBe(0)
  })
})

describe('mostRecentSolves', () => {
  it('orders by when the solve happened, not by which day it is', () => {
    // Ten newer days on record, then a return to an older puzzle completed
    // today. Ordered by puzzle id it would fall off the end of the list.
    const records = [
      ...['2026-09-20', '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24',
        '2026-09-25', '2026-09-26', '2026-09-27', '2026-09-28', '2026-09-29',
      ].map((id, index) => record({ id, solvedAt: index })),
      record({ id: '2026-09-05', solvedAt: 100 }),
    ]
    const recent = mostRecentSolves(records, 3)
    expect(recent.map((held) => held.id)).toEqual(['2026-09-05', '2026-09-29', '2026-09-28'])
  })

  it('keeps every solve when there are fewer than the limit', () => {
    const records = [record({ id: '2026-09-30', solvedAt: 2 }), record({ id: '2026-09-29', solvedAt: 1 })]
    expect(mostRecentSolves(records, 10)).toHaveLength(2)
  })

  it('is empty for no history and for a zero limit', () => {
    expect(mostRecentSolves([], 10)).toEqual([])
    expect(mostRecentSolves([record({ id: '2026-09-30' })], 0)).toEqual([])
  })

  it('breaks a tie on the same completion time by day, newest first', () => {
    const records = [record({ id: '2026-09-28', solvedAt: 5 }), record({ id: '2026-09-30', solvedAt: 5 })]
    expect(mostRecentSolves(records, 2).map((held) => held.id)).toEqual(['2026-09-30', '2026-09-28'])
  })

  it('does not reorder the records it was given', () => {
    const records = [record({ id: '2026-09-28', solvedAt: 1 }), record({ id: '2026-09-30', solvedAt: 2 })]
    mostRecentSolves(records, 2)
    expect(records.map((held) => held.id)).toEqual(['2026-09-28', '2026-09-30'])
  })
})

describe('summarise', () => {
  it('is all zeroes with no history', () => {
    expect(summarise([], '2026-09-30')).toEqual({
      solved: 0,
      currentStreak: 0,
      bestStreak: 0,
      fastestMs: null,
      averageMs: null,
      hints: 0,
      byType: { queens: 0, 'star-battle': 0, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 },
    })
  })

  it('has a bucket for every registered family, so none is folded into a total', () => {
    const byType = summarise([], '2026-09-30').byType
    expect(Object.keys(byType).sort()).toEqual([...PUZZLE_TYPES].sort())
  })

  it('adds up times, hints and puzzle types', () => {
    const stats = summarise(
      [
        record({ id: '2026-09-30', elapsedMs: 100_000, hints: 1 }),
        record({ id: '2026-09-29', elapsedMs: 300_000, hints: 2, puzzleType: 'star-battle' }),
        record({ id: '2026-09-28', elapsedMs: 200_000, hints: 0 }),
      ],
      '2026-09-30',
    )
    expect(stats).toEqual({
      solved: 3,
      currentStreak: 3,
      bestStreak: 3,
      fastestMs: 100_000,
      averageMs: 200_000,
      hints: 3,
      byType: { queens: 2, 'star-battle': 1, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 },
    })
  })

  it('tallies each family without naming any of them', () => {
    const stats = summarise(
      PUZZLE_TYPES.map((type, index) =>
        record({ id: puzzleIdFor('2026-09-30', type), puzzleType: type, elapsedMs: (index + 1) * 1000 }),
      ),
      '2026-09-30',
    )
    for (const type of PUZZLE_TYPES) expect(stats.byType[type]).toBe(1)
  })

  it('rounds the average to whole seconds rather than showing milliseconds', () => {
    const stats = summarise(
      [record({ id: '2026-09-30', elapsedMs: 100_001 }), record({ id: '2026-09-29', elapsedMs: 100_000 })],
      '2026-09-30',
    )
    expect(stats.averageMs).toBe(100_001)
    expect(Number.isInteger(stats.averageMs)).toBe(true)
  })
})

describe('formatSolveCounts', () => {
  it('spells out both families with their counts', () => {
    expect(formatSolveCounts({ queens: 3, 'star-battle': 5, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 })).toBe(
      '3 Queens and 5 Star Battle',
    )
  })

  it('says nothing rather than reporting a family the player has not played', () => {
    // The line used to gate on Star Battle alone, so a Queens-only history saw
    // no split at all while a Star Battle-only one read "0 Queens and 5 Star
    // Battle." A split of one is the total again, whichever family it is.
    expect(formatSolveCounts({ queens: 12, 'star-battle': 0, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 })).toBeNull()
    expect(formatSolveCounts({ queens: 0, 'star-battle': 5, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 })).toBeNull()
    expect(formatSolveCounts({ queens: 0, 'star-battle': 0, 'train-tracks': 0, 'word-paths': 0, trio: 0, tents: 0, sudoku: 0, nurikabe: 0, 'killer-sudoku': 0, enclosure: 0, galaxies: 0 })).toBeNull()
  })

  it('names every registered family with a count, from the registry rather than the copy', () => {
    const byType = Object.fromEntries(PUZZLE_TYPES.map((type, index) => [type, index + 1])) as Record<
      PuzzleType,
      number
    >
    // `?? ''` so that a formatter returning null fails here on the first family
    // rather than on a separate assertion about being non-empty.
    const sentence = formatSolveCounts(byType) ?? ''
    for (const type of PUZZLE_TYPES) {
      expect(sentence).toContain(`${byType[type]} ${PUZZLE_TYPE_LABEL[type]}`)
    }
  })
})

/**
 * A `localStorage` stand-in, because these are the only functions that touch a
 * player's actual data and they had no coverage at all: the rest of this file
 * tests the arithmetic, which is pure. A Map is enough — the interface used is
 * getItem, setItem and removeItem.
 */
function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  })
  return map
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the stored history', () => {
  const solve = { id: '2026-09-30', puzzleType: 'queens' as const, size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 1 }

  it('records a solve and reads it back', () => {
    const map = stubStorage()
    storeSolve(solve)
    expect(readStoredStats()).toEqual([solve])
    expect(map.get(STATS_STORAGE_KEY)).toBe('[{"id":"2026-09-30","puzzleType":"queens","size":8,"elapsedMs":60000,"hints":0,"solvedAt":1}]')
  })

  it('moves a solve of the repurposed 2026-09-26 Star Battle to its new id', () => {
    // That board shipped under the bare date id before every day had a
    // companion, and the bare date now holds a Queens puzzle. Left alone, the
    // legacy record would read as a solve of the new puzzle and first-solve-wins
    // would block the player's real Queens solve for that date, for ever.
    stubStorage({
      [STATS_STORAGE_KEY]: JSON.stringify([
        { id: '2026-09-26', puzzleType: 'star-battle', size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 1 },
      ]),
    })

    const records = readStoredStats()

    expect(records.map((held) => held.id)).toEqual(['2026-09-26-star'])
    expect(records[0]?.puzzleType).toBe('star-battle')
    expect(records[0]?.elapsedMs).toBe(60_000)
  })

  it('leaves a Queens solve of the repurposed id alone', () => {
    // The migration keys off the puzzle's family, so a record written *after* the
    // id was reused must not be swept up and moved to a puzzle it was not solved on.
    const queens = { id: '2026-09-26', puzzleType: 'queens' as const, size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 2 }
    stubStorage({ [STATS_STORAGE_KEY]: JSON.stringify([queens]) })

    expect(readStoredStats()).toEqual([queens])
  })

  it('lets a Queens solve of the repurposed date be recorded after the migration', () => {
    // The bug this exists for: the legacy record and the new Queens record share
    // an id, so without the migration the second is treated as a replay.
    stubStorage({
      [STATS_STORAGE_KEY]: JSON.stringify([
        { id: '2026-09-26', puzzleType: 'star-battle', size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 1 },
      ]),
    })

    storeSolve({ id: '2026-09-26', puzzleType: 'queens', size: 8, elapsedMs: 90_000, hints: 0, solvedAt: 2 })

    expect(readStoredStats().map((held) => `${held.id}:${held.puzzleType}`)).toEqual([
      '2026-09-26:queens',
      '2026-09-26-star:star-battle',
    ])
  })

  it('returns nothing when storage is empty', () => {
    stubStorage()
    expect(readStoredStats()).toEqual([])
  })

  it('survives a value it cannot read, keeping what is still valid', () => {
    stubStorage({ [STATS_STORAGE_KEY]: '{"not":"an array"}' })
    expect(readStoredStats()).toEqual([])
  })

  it('survives storage that throws on access, as private browsing does', () => {
    // Reading throws, not just writing, and this has to be worth having.
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    })
    expect(readStoredStats()).toEqual([])
    expect(() => storeSolve(solve)).not.toThrow()
    expect(importStoredStats(stored(solve)).persisted).toBe(false)
    expect(clearStats()).toEqual([])
  })

  it('does not overwrite the first solve of a day when replayed', () => {
    stubStorage()
    storeSolve({ ...solve, elapsedMs: 600_000 })
    storeSolve({ ...solve, elapsedMs: 30_000 })
    const records = readStoredStats()
    expect(records).toHaveLength(1)
    expect(records[0]?.elapsedMs).toBe(600_000)
  })

  it('keeps the history sorted by day however it arrives', () => {
    stubStorage()
    storeSolve({ ...solve, id: '2026-09-28' })
    storeSolve({ ...solve, id: '2026-09-30' })
    storeSolve({ ...solve, id: '2026-09-29' })
    expect(readStoredStats().map((held) => held.id)).toEqual(['2026-09-28', '2026-09-29', '2026-09-30'])
  })
})

describe('merging a backup', () => {
  it('keeps the earliest solve for an id and the union of the histories', () => {
    const merged = mergeStats(
      [record({ id: '2026-09-29', solvedAt: 200, elapsedMs: 90_000 })],
      [
        record({ id: '2026-09-29', solvedAt: 100, elapsedMs: 10_000 }),
        record({ id: '2026-09-28', solvedAt: 300 }),
      ],
    )

    expect(merged.map((held) => held.id)).toEqual(['2026-09-28', '2026-09-29'])
    expect(merged[1]?.solvedAt).toBe(100)
    expect(merged[1]?.elapsedMs).toBe(10_000)
  })

  it('moves a legacy id before de-duplicating it', () => {
    // A backup can carry both the old bare-date Star Battle and the replacement
    // companion id. Migrating after de-duplication would leave two records for
    // the same puzzle and double-count the day.
    const merged = mergeStats(
      [record({ id: '2026-09-26-star', puzzleType: 'star-battle', solvedAt: 200 })],
      [record({ id: '2026-09-26', puzzleType: 'star-battle', solvedAt: 100 })],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0]?.id).toBe('2026-09-26-star')
    expect(merged[0]?.solvedAt).toBe(100)
  })
})

describe('importStoredStats', () => {
  it('merges a valid backup into storage and returns the combined history', () => {
    const map = stubStorage()
    storeSolve(record({ id: '2026-09-29', solvedAt: 200, elapsedMs: 90_000 }))

    const result = importStoredStats(stored(
      record({ id: '2026-09-29', solvedAt: 100, elapsedMs: 10_000 }),
      record({ id: '2026-09-28', solvedAt: 300 }),
      { id: 'yesterday' } as unknown as SolveRecord,
    ))

    expect(result.imported).toBe(2)
    expect(result.persisted).toBe(true)
    expect(result.records.map((held) => held.id)).toEqual(['2026-09-28', '2026-09-29'])
    expect(result.records[1]?.solvedAt).toBe(100)
    expect(map.get(STATS_STORAGE_KEY)).toBe(JSON.stringify(result.records))
    expect(readStoredStats()).toEqual(result.records)
  })

  it('rejects a backup record whose id names another family', () => {
    const map = stubStorage()
    storeSolve(record({ id: '2026-10-01', solvedAt: 200 }))

    const result = importStoredStats(stored(
      record({ id: '2026-10-01', puzzleType: 'star-battle', solvedAt: 100 }),
    ))

    expect(result.imported).toBe(0)
    expect(result.records).toEqual([record({ id: '2026-10-01', solvedAt: 200 })])
    expect(map.get(STATS_STORAGE_KEY)).toContain('"puzzleType":"queens"')
  })

  it('leaves storage untouched when the file has no valid records', () => {
    const map = stubStorage()
    storeSolve(record({ id: '2026-09-29' }))
    const before = map.get(STATS_STORAGE_KEY)

    const result = importStoredStats('{not json')

    expect(result.imported).toBe(0)
    expect(result.persisted).toBe(false)
    expect(map.get(STATS_STORAGE_KEY)).toBe(before)
  })
})

describe('clearStats', () => {
  it('removes the key rather than leaving an empty one behind', () => {
    const map = stubStorage()
    storeSolve({ id: '2026-09-30', puzzleType: 'queens', size: 8, elapsedMs: 1_000, hints: 0, solvedAt: 1 })
    expect(map.has(STATS_STORAGE_KEY)).toBe(true)

    expect(clearStats()).toEqual([])
    expect(map.has(STATS_STORAGE_KEY)).toBe(false)
    expect(readStoredStats()).toEqual([])
  })

  it('leaves the theme alone', () => {
    // A player who has cleared their history should not also lose a preference
    // they set once, and it lives under its own key.
    const map = stubStorage({ 'daily-puzzles:theme': 'dark' })
    storeSolve({ id: '2026-09-30', puzzleType: 'queens', size: 8, elapsedMs: 1_000, hints: 0, solvedAt: 1 })

    clearStats()
    expect(map.get('daily-puzzles:theme')).toBe('dark')
  })

  it('is harmless when there is nothing to clear', () => {
    const map = stubStorage()
    expect(clearStats()).toEqual([])
    expect(map.size).toBe(0)
  })
})

it('retains valid latest-attempt metadata and preserves old results with malformed decoration', () => {
  const legacy = { id: '2026-10-19', puzzleType: 'queens', size: 7, elapsedMs: 60000, hints: 2, solvedAt: 1000 }
  for (const attemptElapsedMs of [0, 1000, 60000]) {
    expect(parseStats(JSON.stringify([{ ...legacy, attemptElapsedMs }]))).toEqual([{ ...legacy, attemptElapsedMs }])
  }
  for (const attemptElapsedMs of [undefined, null, -1, .5, 60001, Number.MAX_SAFE_INTEGER + 1, '10']) {
    expect(parseStats(JSON.stringify([{ ...legacy, attemptElapsedMs }]))).toEqual([legacy])
  }
  const first = { ...legacy, puzzleType: 'queens' as const, attemptElapsedMs: 1000 }
  expect(addSolve([first], { ...first, attemptElapsedMs: 0, elapsedMs: 1 })).toEqual([first])
  expect(summarise([first], legacy.id)).toMatchObject({ averageMs: 60000, fastestMs: 60000 })
})

describe('storeSolveCoordinated', () => {
  const solve = { id: '2026-09-30', puzzleType: 'queens' as const, size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 1 }

  it('writes directly when Web Locks is unavailable', async () => {
    stubStorage()
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    try {
      const result = await storeSolveCoordinated(solve)
      expect(result).toMatchObject({ persisted: true, firstSolve: null })
      expect(readStoredStats()).toEqual([solve])
    } finally {
      delete (navigator as { locks?: unknown }).locks
    }
  })

  it('serializes through navigator.locks so concurrent tabs keep both records', async () => {
    stubStorage()
    const names: string[] = []
    let queue: Promise<unknown> = Promise.resolve()
    const locks = {
      request: (name: string, callback: () => unknown) => {
        names.push(name)
        const run = queue.then(callback)
        queue = run.then(() => undefined, () => undefined)
        return run
      },
    }
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
    try {
      const [a, b] = await Promise.all([
        storeSolveCoordinated(solve),
        storeSolveCoordinated({ ...solve, id: '2026-10-01', solvedAt: 2 }),
      ])
      expect(names).toEqual(['daily-puzzles:stats', 'daily-puzzles:stats'])
      expect(a.persisted).toBe(true)
      expect(b.persisted).toBe(true)
      expect(b.firstSolve).toBeNull()
      expect(readStoredStats().map((held) => held.id)).toEqual(['2026-09-30', '2026-10-01'])
    } finally {
      delete (navigator as { locks?: unknown }).locks
    }
  })

  it('falls back to a direct write when the lock cannot be acquired', async () => {
    // Restricted contexts can expose navigator.locks while request() rejects
    // with a SecurityError; the rejection must not escape — the caller gets
    // the ordinary persisted/not-persisted result instead.
    stubStorage()
    Object.defineProperty(navigator, 'locks', {
      value: { request: () => Promise.reject(new DOMException('denied', 'SecurityError')) },
      configurable: true,
    })
    try {
      const result = await storeSolveCoordinated(solve)
      expect(result).toMatchObject({ persisted: true, firstSolve: null })
      expect(readStoredStats()).toEqual([solve])
    } finally {
      delete (navigator as { locks?: unknown }).locks
    }
  })

  it('reports a replay as not-first under the lock', async () => {
    stubStorage()
    Object.defineProperty(navigator, 'locks', { value: { request: (_: string, cb: () => unknown) => Promise.resolve(cb()) }, configurable: true })
    try {
      await storeSolveCoordinated(solve)
      const replay = await storeSolveCoordinated({ ...solve, elapsedMs: 30_000, solvedAt: 2 })
      expect(replay.firstSolve).toEqual(solve)
      expect(replay.persisted).toBe(true)
      expect(readStoredStats()).toEqual([solve])
    } finally {
      delete (navigator as { locks?: unknown }).locks
    }
  })
})
