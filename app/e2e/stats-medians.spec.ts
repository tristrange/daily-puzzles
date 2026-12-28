import { expect, test, type Page } from '@playwright/test'
import { clearAllStorage } from './helpers'

/**
 * Production-browser regression for the stats page's personal progress
 * medians ([lib/personalProgress.ts](../src/lib/personalProgress.ts)).
 *
 * Runs against the production build in every project (chromium, webkit,
 * iphone); only the mobile-layout test is project-specific. Not tagged
 * @offline: no service worker behavior is under test, and the stats page
 * itself must need no network at all — one test asserts that.
 *
 * History is seeded through `page.evaluate` rather than `addInitScript`, so a
 * later reload cannot re-seed and make a post-import assertion vacuous (the
 * same rule offline.spec.ts follows).
 */

type Stored = {
  readonly id: string
  readonly puzzleType: string
  readonly size: number
  readonly elapsedMs: number
  readonly hints: number
  readonly solvedAt: number
}

const solve = (
  id: string,
  puzzleType: string,
  solvedAt: number,
  over: Partial<Stored> = {},
): Stored => ({ id, puzzleType, size: 9, elapsedMs: 60_000, hints: 0, solvedAt, ...over })

const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}`
const at = (d: number, h = 18) => Date.UTC(2026, 11, d, h)

/** Open the stats page with a seeded local history. */
async function seedHistory(page: Page, records: readonly Stored[], url = '/#/stats'): Promise<void> {
  await page.goto(url)
  await page.evaluate((history) => {
    localStorage.setItem('daily-puzzles:stats', JSON.stringify(history))
  }, records)
  await page.reload()
}

const medians = (page: Page) => page.locator('.recent-medians')

/**
 * A realistic local history: several families, two Queens sizes, two Sudoku
 * levels and a Killer level, all inside the committed archive window.
 * Expected medians (see the tests): Queens 9×9 6:02 over 5, Queens 11×11 9:00
 * over 3, Sudoku Easy 3:37 over 4, Sudoku Hard 12:00 over 3, Killer Easy 6:40
 * over 3.
 */
function realisticHistory(): Stored[] {
  return [
    // Queens 9×9 — five solves
    ...[[1, 330], [2, 370], [3, 295], [4, 440], [5, 362]].map(([d, s], i) =>
      solve(day(d!), 'queens', at(d!), { elapsedMs: s! * 1000, hints: i % 2 })),
    // Queens 11×11 — three solves
    ...[[6, 540], [7, 630], [8, 525]].map(([d, s]) =>
      solve(day(d!), 'queens', at(d!), { size: 11, elapsedMs: s! * 1000 })),
    // Sudoku Easy — four solves
    ...[[1, 190], [2, 245], [3, 178], [4, 330]].map(([d, s], i) =>
      solve(`${day(d!)}-sudoku-easy`, 'sudoku', at(d!, 20), { elapsedMs: s! * 1000, hints: i > 1 ? 1 : 0 })),
    // Sudoku Hard — three solves
    ...[[1, 720], [2, 870], [3, 675]].map(([d, s]) =>
      solve(`${day(d!)}-sudoku-hard`, 'sudoku', at(d!, 21), { elapsedMs: s! * 1000 })),
    // Killer Sudoku Easy — three solves
    ...[[2, 400], [3, 455], [4, 380]].map(([d, s]) =>
      solve(`${day(d!)}-killer-sudoku-easy`, 'killer-sudoku', at(d!, 19), { elapsedMs: s! * 1000 })),
    // Other families, so the all-games summary is realistic too
    solve(`${day(9)}-star`, 'star-battle', at(9, 9), { size: 8, elapsedMs: 300_000 }),
    solve(`${day(10)}-tents`, 'tents', at(10, 9), { size: 8, elapsedMs: 240_000 }),
  ]
}

test('medians stay within the same family, level and size', async ({ page }) => {
  await seedHistory(page, realisticHistory(), '/#/stats?game=queens')

  await expect(page.getByRole('heading', { name: 'Recent median' })).toBeVisible()
  await expect(medians(page)).toContainText('9×9')
  await expect(medians(page)).toContainText('median 6:02 over your last 5 solves')
  await expect(medians(page)).toContainText('11×11')
  await expect(medians(page)).toContainText('median 9:00 over your last 3 solves')
  // No other family's median leaks into the Queens view.
  await expect(medians(page)).not.toContainText('Easy')
  await expect(medians(page)).not.toContainText('median 3:37')

  await page.goto('/#/stats?game=sudoku')
  await expect(medians(page)).toContainText('Easy 9×9')
  await expect(medians(page)).toContainText('median 3:37 over your last 4 solves')
  await expect(medians(page)).toContainText('Hard 9×9')
  await expect(medians(page)).toContainText('median 12:00 over your last 3 solves')
  // Killer Sudoku Easy shares the "Easy" level name but is another family.
  await expect(medians(page)).not.toContainText('median 6:40')
  await expect(medians(page)).not.toContainText('median 6:02')

  await page.goto('/#/stats?game=killer-sudoku')
  await expect(medians(page)).toContainText('median 6:40 over your last 3 solves')
  await expect(medians(page)).not.toContainText('median 3:37')
})

test('sparse history shows the minimum-sample note instead of a median', async ({ page }) => {
  await seedHistory(page, [
    solve(day(1), 'queens', at(1), { elapsedMs: 120_000 }),
    solve(day(2), 'queens', at(2), { elapsedMs: 180_000 }),
    solve(`${day(1)}-sudoku-easy`, 'sudoku', at(1, 20), { elapsedMs: 120_000 }),
  ], '/#/stats?game=queens')

  await expect(medians(page)).toContainText(
    'A recent median appears after 3 solves of the same game, level and size.',
  )
  await expect(medians(page)).not.toContainText('over your last')

  // One solve of a level is just as thin.
  await page.goto('/#/stats?game=sudoku')
  await expect(medians(page)).toContainText('A recent median appears after 3 solves')
  await expect(medians(page)).not.toContainText('over your last')

  // A family with no solves at all gets no medians section.
  await page.goto('/#/stats?game=tents')
  await expect(medians(page)).toHaveCount(0)
})

test('one outlier board does not move the median', async ({ page }) => {
  // Four ordinary solves and one blowout: the median stays 1:00 where the
  // mean would read 2:48.
  await seedHistory(page, [
    ...[1, 2, 3, 4].map((d) => solve(day(d), 'queens', at(d), { elapsedMs: 60_000 })),
    solve(day(5), 'queens', at(5), { elapsedMs: 600_000 }),
  ], '/#/stats?game=queens')

  await expect(medians(page)).toContainText('median 1:00 over your last 5 solves')
  await expect(medians(page)).not.toContainText('2:48')
})

test('invalid records are dropped, never merged into a known mode', async ({ page }) => {
  await seedHistory(page, [
    ...[1, 2, 3].map((d) => solve(`${day(d)}-sudoku-easy`, 'sudoku', at(d), { elapsedMs: 120_000 })),
    // Hand-edited entries: an id no family claims, and a non-id at all.
    solve(`${day(4)}-sudoku-x`, 'sudoku', at(4), { elapsedMs: 999_000 }),
    solve('not-a-puzzle', 'sudoku', at(5), { elapsedMs: 999_000 }),
  ], '/#/stats?game=sudoku')

  // The known group keeps its real sample of three; the invalid entries
  // neither inflate it nor appear in the recent solves list.
  await expect(medians(page)).toContainText('median 2:00 over your last 3 solves')
  await expect(medians(page)).not.toContainText('over your last 4 solves')
  await expect(page.locator('.recent-solves')).not.toContainText('sudoku-x')
  await expect(page.locator('.recent-solves')).not.toContainText('not-a-puzzle')
})

test('backup export and import round-trips the history and its medians', async ({ page }) => {
  const history = [
    solve(day(1), 'queens', at(1), { elapsedMs: 120_000 }),
    solve(day(2), 'queens', at(2), { elapsedMs: 180_000 }),
    solve(day(3), 'queens', at(3), { elapsedMs: 240_000 }),
  ]
  await seedHistory(page, history, '/#/stats?game=queens')
  await expect(medians(page)).toContainText('median 3:00 over your last 3 solves')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('daily-puzzles-backup.json')
  const path = await download.path()
  expect(path).not.toBeNull()

  await clearAllStorage(page)
  await page.reload()
  await expect(page.getByText('Nothing yet')).toBeVisible()
  await expect(medians(page)).toHaveCount(0)

  await page.locator('input[type="file"]').setInputFiles(path!)
  await expect(page.locator('.stats-notice')).toContainText('Backup imported')
  await expect(page.locator('.stats-notice')).toContainText('merged 3 solves')
  await expect(medians(page)).toContainText('median 3:00 over your last 3 solves')
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('daily-puzzles:stats')))
    .toContain(day(1))
})

test('rendering the page fetches no puzzle data and rewrites no scores', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))

  const history = [
    solve(day(1), 'queens', at(1), { elapsedMs: 120_000 }),
    solve(day(2), 'queens', at(2), { elapsedMs: 180_000 }),
    solve(day(3), 'queens', at(3), { elapsedMs: 240_000 }),
  ]
  await seedHistory(page, history, '/#/stats?game=queens')
  await expect(medians(page)).toContainText('median 3:00 over your last 3 solves')

  const origin = new URL(page.url()).origin
  for (const url of requests) {
    expect(url.startsWith(origin) || url.startsWith('data:') || url.startsWith('blob:'), `unexpected request ${url}`).toBe(true)
    expect(url).not.toContain('/puzzles/')
    expect(url).not.toContain('/solutions/')
    expect(url).not.toContain('archive-index')
  }

  // Reading the page must not rewrite the stored history.
  const stored = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
  expect(stored).toBe(JSON.stringify(history))
})

test('mobile layout stacks the medians without sideways scrolling', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'mobile layout runs in the iphone project')
  await seedHistory(page, realisticHistory(), '/#/stats?game=sudoku')

  await expect(medians(page)).toContainText('median 3:37 over your last 4 solves')
  await expect(medians(page)).toContainText('median 12:00 over your last 3 solves')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // Every median row fits inside the viewport, stacked rather than overflowing.
  const rows = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.recent-medians li'), (li) => {
      const rect = li.getBoundingClientRect()
      return { left: rect.left, right: rect.right, width: rect.width }
    }),
  )
  expect(rows.length).toBeGreaterThanOrEqual(2)
  for (const row of rows) {
    expect(row.left).toBeGreaterThanOrEqual(-1)
    expect(row.right).toBeLessThanOrEqual(390 + 1)
    expect(row.width).toBeGreaterThan(0)
  }
})
