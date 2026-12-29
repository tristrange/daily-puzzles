import { expect, test } from '@playwright/test'
import {
  appStorageKeys,
  dismissOnboarding,
  openPuzzle,
  playTimer,
} from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * First-run onboarding and accessibility regression (A3).
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into a family is exactly what a new player sees.
 */

const ONBOARDING_KEY = 'daily-puzzles:onboarding'

function onboardingDialog(page: import('@playwright/test').Page) {
  return page.locator('.onboarding-panel')
}

async function introducedFamilies(page: import('@playwright/test').Page): Promise<string[]> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
  if (!raw) return []
  return Object.keys((JSON.parse(raw) as { introduced: Record<string, number> }).introduced)
}

test.describe('first-run onboarding', () => {
  test('first entry shows a dialog, keeps the background inert, and traps focus', async ({ page }) => {
    await openPuzzle(page, PUZZLES.queens)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('role', 'dialog')

    // The board and page controls behind the overlay are inert: the overlay
    // inerts the siblings of its ancestors, so check the closest inert ancestor.
    const undoInert = await page.evaluate(() =>
      document.querySelector('button[aria-label="Undo last move"]')?.closest('[inert]') !== null,
    )
    expect(undoInert).toBe(true)
    const boardInert = await page.evaluate(() =>
      document.querySelector('[data-cell="0"]')?.closest('[inert]') !== null,
    )
    expect(boardInert).toBe(true)

    // Focus starts inside the dialog.
    const active = await page.evaluate(() => document.activeElement?.closest('.onboarding-panel') !== null)
    expect(active).toBe(true)
  })

  test('acknowledging persists per family across reloads and variants', async ({ page }) => {
    await openPuzzle(page, PUZZLES.tracks)
    await expect(onboardingDialog(page)).toBeVisible()
    // Train Tracks greets first-timers with the interactive walkthrough.
    await expect(onboardingDialog(page).locator('.tracks-walkthrough')).toBeVisible()
    await onboardingDialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(onboardingDialog(page)).toBeHidden()
    expect(await introducedFamilies(page)).toContain('train-tracks')

    // A reload does not show it again.
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await expect(onboardingDialog(page)).toBeHidden()

    // A variant board of the same family (tracks-small) is already known.
    await openPuzzle(page, '2026-09-26-tracks-small')
    await expect(onboardingDialog(page)).toBeHidden()

    // A different family still gets its own introduction.
    await openPuzzle(page, PUZZLES.queens)
    await expect(onboardingDialog(page)).toBeVisible()
  })

  test('existing solve history for a family counts as already introduced', async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(
        key,
        JSON.stringify([
          { id: '2026-09-26-star', puzzleType: 'star-battle', size: 8, elapsedMs: 60_000, hints: 0, solvedAt: 1_800_000_000_000 },
        ]),
      )
    }, 'daily-puzzles:stats')
    await openPuzzle(page, PUZZLES.star)
    await expect(page.locator('article.puzzle')).toBeVisible()
    await expect(onboardingDialog(page)).toBeHidden()
  })

  test('Escape dismisses and focus leaves the dialog', async ({ page }) => {
    await openPuzzle(page, PUZZLES.queens)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await introducedFamilies(page)).toContain('queens')
    const active = await page.evaluate(() => document.activeElement?.closest('.onboarding-panel') !== null)
    expect(active).toBe(false)
  })

  test('the guided lesson opens and returns to the original puzzle', async ({ page }) => {
    await openPuzzle(page, PUZZLES.queens)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()
    await dialog.getByRole('link', { name: /guided.*lesson/i }).click()
    await expect(page).toHaveURL(/#\/learn\/queens/)
    await expect(page.locator('.lesson-return')).toBeVisible()
    await page.getByRole('link', { name: /Return to puzzle/ }).click()
    await expect(page).toHaveURL(new RegExp(`#/archive/${PUZZLES.queens}`))
    await expect(page.locator('article.puzzle')).toBeVisible()
    // Taking the lesson also acknowledges the family.
    await expect(onboardingDialog(page)).toBeHidden()
  })

  test('manual Rules access opens the family section in a new tab', async ({ page, context }) => {
    await openPuzzle(page, PUZZLES.queens)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()
    const popupPromise = context.waitForEvent('page')
    await dialog.getByRole('link', { name: /full .* rules/i }).click()
    const popup = await popupPromise
    await expect(popup).toHaveURL(/#\/how-to-play#queens/)
    await popup.close()
  })

  test('the play clock is paused while onboarding owns the screen and resumes immediately', async ({ page }) => {
    await openPuzzle(page, PUZZLES.queens)
    await expect(onboardingDialog(page)).toBeVisible()
    const timer = playTimer(page)
    await expect(timer).toBeVisible()
    const atOpen = await timer.textContent()
    await page.waitForTimeout(1600)
    expect(await timer.textContent()).toBe(atOpen)

    // Queens is a walkthrough family: "Skip walkthrough" is available on
    // every step; "Start playing" only appears on the final step.
    await onboardingDialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(onboardingDialog(page)).toBeHidden()
    await expect
      .poll(async () => timer.textContent(), { timeout: 8000 })
      .not.toBe(atOpen)
  })
})

test.describe('themes', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`onboarding and board render in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await page.goto('/#/')
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await openPuzzle(page, PUZZLES.queens)
      await expect(onboardingDialog(page)).toBeVisible()
      await dismissOnboarding(page)
      await expect(page.locator('[data-cell]').first()).toBeVisible()
    })
  }
})

test('mobile onboarding actions are reachable in a narrow viewport', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone', 'iPhone emulation project only')
  await openPuzzle(page, PUZZLES.queens)
  const dialog = onboardingDialog(page)
  await expect(dialog).toBeVisible()
  // Queens is a walkthrough family: "Skip walkthrough" is available on
  // every step; "Start playing" only appears on the final step.
  const skip = dialog.getByRole('button', { name: 'Skip walkthrough' })
  await expect(skip).toBeVisible()
  // Tappable without scrolling the panel into an unusable state.
  await skip.click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
  // The onboarding record persisted, so a reload stays dismissed on mobile too.
  await page.reload()
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(onboardingDialog(page)).toBeHidden()
  expect((await appStorageKeys(page))).toContain(ONBOARDING_KEY)
})
