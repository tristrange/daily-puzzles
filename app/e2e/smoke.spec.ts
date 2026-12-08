import { expect, test } from '@playwright/test'
import { cell, dismissOnboarding, openPuzzle, pinClockToPublishedDay } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Smoke suite (`npm run test:e2e:smoke`, runs in PR CI on Chromium only):
 * the deployed shape of the site works — home, archive, hash-routed puzzle
 * pages, and one real board interaction. Date-independent: fixtures are
 * committed archive puzzles, never "today".
 */

test('home lists today’s puzzles and a card opens a playable puzzle @smoke', async ({ page }) => {
  // Pin the clock to a published day: the archive's last day is 2026-12-10,
  // so "today" renders the same cards on any run date.
  await pinClockToPublishedDay(page)
  await page.goto('/#/')
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  // Today's ids are date-dependent; match the id shape instead of a fixed date.
  const card = page.locator('a[href*="#/archive/"]').first()
  await expect(card).toBeVisible()
  const href = await card.getAttribute('href')
  expect(href).toMatch(/#\/archive\/\d{4}-\d{2}-\d{2}(-|$)/)
  await card.click()
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
})

test('archive lists puzzles and a listed entry opens through the hash route @smoke', async ({ page }) => {
  await pinClockToPublishedDay(page)
  await page.goto('/#/archive')
  // The archive window is relative to today, so follow whatever entry it
  // lists first rather than a fixed date; the committed fixture's direct
  // route is covered by the next test.
  const link = page.locator('.archive-page a[href*="#/archive/"]').first()
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  expect(href).toMatch(/#\/archive\/\d{4}-\d{2}-\d{2}/)
  await link.click()
  await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
})

test('a committed fixture opens directly with its expected board size @smoke', async ({ page }) => {
  await openPuzzle(page, PUZZLES.queens)
  // The fixture is a 7x7 queens board: 49 cells.
  await expect(page.locator('[data-cell]')).toHaveCount(49)
})

test('direct hash URL opens a committed puzzle without visiting home @smoke', async ({ page }) => {
  await openPuzzle(page, PUZZLES.queens)
  await dismissOnboarding(page)
  await expect(page.getByRole('grid')).toBeVisible()
})

test('a marks cell cycles empty → mark → piece on click @smoke', async ({ page }) => {
  await openPuzzle(page, PUZZLES.queens)
  await dismissOnboarding(page)
  const first = cell(page, 0)
  await expect(first).toHaveAttribute('aria-label', /empty/)
  await first.click()
  await expect(first).toHaveAttribute('aria-label', /marked/)
  await first.click()
  await expect(first).toHaveAttribute('aria-label', /queen/)
  await first.click()
  await expect(first).toHaveAttribute('aria-label', /empty/)
})

test('an unknown puzzle id reports an error instead of a blank page @smoke', async ({ page }) => {
  await page.goto('/#/archive/2026-01-01')
  await expect(page.locator('.status.error, .status')).toBeVisible()
})
