/**
 * Personal progress rendering on the stats page: like-with-like recent medians
 * and the next-puzzle suggestion, against a stubbed local history.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PuzzleType } from '../domain/board'
import { puzzleIdsForDay, puzzleTypeOf } from '../domain/dates'
import { STATS_STORAGE_KEY } from '../lib/stats'
import { StatsPage } from './StatsPage'

type Stored = {
  readonly id: string
  readonly puzzleType: string
  readonly size: number
  readonly elapsedMs: number
  readonly hints: number
  readonly solvedAt: number
}

const solve = (id: string, puzzleType: string, solvedAt: number, over: Partial<Stored> = {}): Stored => ({
  id,
  puzzleType,
  size: 9,
  elapsedMs: 60_000,
  hints: 0,
  solvedAt,
  ...over,
})

/** Render the page against a history written to a stubbed `localStorage`. */
function renderHistory(records: readonly Stored[], url = '/stats'): string {
  const stored = new Map<string, string>([[STATS_STORAGE_KEY, JSON.stringify(records)]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  })
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <StatsPage />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('recent medians', () => {
  it('shows a median with its sample count once a group has enough solves', () => {
    const html = renderHistory([
      solve('2026-11-01', 'queens', 1, { elapsedMs: 120_000 }),
      solve('2026-11-02', 'queens', 2, { elapsedMs: 180_000 }),
      solve('2026-11-03', 'queens', 3, { elapsedMs: 240_000 }),
    ], '/stats?game=queens')
    expect(html).toContain('Recent median')
    expect(html).toContain('9×9')
    expect(html).toContain('median 3:00 over your last 3 solves')
    expect(html).toContain('Boards vary in difficulty.')
  })

  it('explains the minimum sample instead of showing a thin median', () => {
    const html = renderHistory([
      solve('2026-11-01', 'queens', 1),
      solve('2026-11-02', 'queens', 2),
    ], '/stats?game=queens')
    expect(html).toContain('A recent median appears after 3 solves of the same game, level and size.')
    expect(html).not.toContain('over your last')
  })

  it('keeps board sizes apart within one family', () => {
    const html = renderHistory([
      ...[1, 2, 3].map((day) => solve(`2026-11-0${day}`, 'queens', day, { size: 9, elapsedMs: 60_000 })),
      ...[4, 5, 6].map((day) => solve(`2026-11-0${day}`, 'queens', day, { size: 12, elapsedMs: 600_000 })),
    ], '/stats?game=queens')
    expect(html).toContain('median 1:00 over your last 3 solves')
    expect(html).toContain('median 10:00 over your last 3 solves')
    expect(html).toContain('12×12')
  })

  it('never lets one mode pollute another: levels, families and sizes stay separate', () => {
    const records = [
      ...[1, 2, 3].map((day) => solve(`2026-11-0${day}-sudoku-easy`, 'sudoku', day, { elapsedMs: 120_000 })),
      ...[1, 2, 3].map((day) => solve(`2026-11-0${day}-sudoku-hard`, 'sudoku', day, { elapsedMs: 900_000 })),
      ...[1, 2, 3].map((day) => solve(`2026-11-0${day}-killer-sudoku-easy`, 'killer-sudoku', day, { elapsedMs: 480_000 })),
      ...[1, 2, 3].map((day) => solve(`2026-11-0${day}`, 'queens', day, { size: 12, elapsedMs: 600_000 })),
    ]
    const easy = renderHistory(records, '/stats?game=sudoku&variant=easy')
    expect(easy).toContain('median 2:00 over your last 3 solves')
    expect(easy).not.toContain('median 15:00')
    expect(easy).not.toContain('median 8:00')
    expect(easy).not.toContain('median 10:00')
    const hard = renderHistory(records, '/stats?game=sudoku&variant=hard')
    expect(hard).toContain('median 15:00 over your last 3 solves')
    expect(hard).not.toContain('median 2:00')
    const killer = renderHistory(records, '/stats?game=killer-sudoku&variant=easy')
    expect(killer).toContain('median 8:00 over your last 3 solves')
    expect(killer).not.toContain('median 2:00')
  })

  it('shows no median section for Horse Enclosure, whose score is not a time', () => {
    const html = renderHistory([
      solve('2026-11-01-enclosure', 'enclosure', 1, { size: 7 }),
      solve('2026-11-02-enclosure', 'enclosure', 2, { size: 7 }),
      solve('2026-11-03-enclosure', 'enclosure', 3, { size: 7 }),
    ], '/stats?game=enclosure')
    expect(html).toContain('<dt>Solved</dt><dd>3</dd>')
    expect(html).not.toContain('Recent median')
  })

  it('renders old records that predate the optional attempt fields', () => {
    const html = renderHistory([
      solve('2026-11-01', 'queens', 1, { elapsedMs: 60_000 }),
      solve('2026-11-02', 'queens', 2, { elapsedMs: 120_000 }),
      solve('2026-11-03', 'queens', 3, { elapsedMs: 180_000 }),
    ], '/stats?game=queens')
    expect(html).toContain('median 2:00 over your last 3 solves')
  })

  it('labels the section by its heading for assistive technology', () => {
    const html = renderHistory([
      solve('2026-11-01', 'queens', 1),
      solve('2026-11-02', 'queens', 2),
      solve('2026-11-03', 'queens', 3),
    ], '/stats?game=queens')
    expect(html).toContain('aria-labelledby="recent-median-heading"')
    expect(html).toContain('id="recent-median-heading"')
    expect(html.indexOf('id="recent-median-heading"')).toBeGreaterThan(html.indexOf('Queens stats'))
  })
})

describe('the next-puzzle suggestion', () => {
  it('suggests an unsolved puzzle from today, continuing the latest family', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
    const html = renderHistory([
      solve('2026-11-20-sudoku-easy', 'sudoku', 1),
      solve('2026-11-21-sudoku-easy', 'sudoku', 2),
      solve('2026-11-22-sudoku-easy', 'sudoku', 3),
    ])
    expect(html).toContain('Suggested next puzzle')
    expect(html).toContain('href="/archive/2026-12-01-sudoku-easy"')
    expect(html).toContain('Sudoku Easy')
  })

  it('says nothing when every published puzzle today is solved', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
    // Both this day and the next, so the answer does not depend on the zone the
    // test happens to run in.
    const records = ['2026-12-01', '2026-12-02'].flatMap((day) =>
      puzzleIdsForDay(day).map((id, index) =>
        solve(id, puzzleTypeOf(id) as PuzzleType, index)))
    const html = renderHistory(records)
    expect(html).not.toContain('Suggested next puzzle')
  })

  it('says nothing with an empty history', () => {
    const html = renderHistory([])
    expect(html).not.toContain('Suggested next puzzle')
  })

  it('links the suggestion with a discernible name', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
    const html = renderHistory([solve('2026-11-20', 'queens', 1)])
    const link = html.match(/<a href="\/archive\/2026-12-01"[^>]*>([^<]+)<\/a>/)
    expect(link).not.toBeNull()
    expect(link?.[1]).toContain('Queens')
  })
})
