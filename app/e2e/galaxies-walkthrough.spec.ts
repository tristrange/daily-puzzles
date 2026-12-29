import { expect, test } from '@playwright/test'

/**
 * Galaxies first-run walkthrough e2e.
 *
 * The walkthrough replaces the old decorative glyph-grid example with an
 * interactive step-by-step teaching board that uses the same visual
 * primitives as the live GalaxyStage. These tests verify the first-run entry
 * point, step navigation, the rehearsal interaction, the solved fixture, and
 * the rules-page access path.
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into Galaxies is exactly what a new player sees.
 */

const GALAXIES_PUZZLE = '2026-09-26-galaxies'
const ONBOARDING_KEY = 'daily-puzzles:onboarding'

/** Open a galaxies puzzle, waiting for the galaxy board (not marks cells). */
async function openGalaxiesPuzzle(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(`/#/archive/${GALAXIES_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  // Galaxies boards render .galaxy-board, not [data-cell].
  await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
}

function onboardingDialog(page: import('@playwright/test').Page) {
  return page.locator('.onboarding-panel')
}

function walkthrough(page: import('@playwright/test').Page) {
  return page.locator('.galaxy-walkthrough')
}

function walkthroughBoard(page: import('@playwright/test').Page) {
  return page.locator('.galaxy-walkthrough-board')
}

function drawnWalls(page: import('@playwright/test').Page) {
  return page.locator('.galaxy-walkthrough-board .galaxy-edge.drawn')
}

test.describe('galaxies first-run walkthrough', () => {
  test('first entry shows the walkthrough instead of a static example', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()

    // The walkthrough is rendered inside the onboarding panel.
    await expect(walkthrough(page)).toBeVisible()
    await expect(walkthroughBoard(page)).toBeVisible()

    // No static example grid for galaxies.
    await expect(dialog.locator('.onboarding-example-grid')).toHaveCount(0)

    // The board uses production galaxy CSS classes.
    await expect(walkthroughBoard(page)).toHaveClass(/galaxy-board/)
    await expect(page.locator('.galaxy-walkthrough-board .galaxy-centre')).toHaveCount(3)

    // Starts on step 1 with an empty board.
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.galaxy-walkthrough-title')).toContainText('Meet the circles')
    await expect(drawnWalls(page)).toHaveCount(0)

    // A "Skip walkthrough" button is always available.
    await expect(dialog.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    const titles = [
      'Meet the circles',
      'Cells touching a circle stay together',
      'One circle per galaxy',
      'Half-turn symmetry',
      'When the half-turn lands off the board',
      'Solved!',
    ]

    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.galaxy-walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.galaxy-walkthrough-progress')).toContainText(`Step ${i + 1} of 6`)
      if (i < titles.length - 1) {
        await page.getByRole('button', { name: 'Next step' }).click()
      }
    }

    // Final step: all 8 walls drawn, complete-region shading visible.
    await expect(drawnWalls(page)).toHaveCount(8)
    await expect(page.locator('.galaxy-walkthrough-board .galaxy-complete')).toHaveCount(16)

    // Tools reference is shown on the final step.
    await expect(page.locator('.galaxy-walkthrough-tools')).toBeVisible()
    await expect(page.locator('.galaxy-walkthrough-tools')).toContainText('Walls')
    await expect(page.locator('.galaxy-walkthrough-tools')).toContainText('Ownership')
    await expect(page.locator('.galaxy-walkthrough-tools')).toContainText('Cross out')
    await expect(page.locator('.galaxy-walkthrough-tools')).toContainText('Erase notes')

    // The final button says "Start playing".
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('navigates backward and forward', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    // Back is disabled on step 1.
    await expect(page.getByRole('button', { name: 'Previous step' })).toBeDisabled()

    // Go forward twice.
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 3 of 6')

    // Go back once.
    await page.getByRole('button', { name: 'Previous step' }).click()
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 2 of 6')

    // Go back to step 1.
    await page.getByRole('button', { name: 'Previous step' }).click()
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.getByRole('button', { name: 'Previous step' })).toBeDisabled()
  })

  test('lets the learner rehearse a wall placement on step 3', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    // Navigate to step 3 (the rehearse step).
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.galaxy-walkthrough-title')).toContainText('One circle per galaxy')

    // The rehearse prompt is visible.
    await expect(page.locator('.galaxy-walkthrough-rehearse-prompt')).toBeVisible()

    // The rehearse edge is a button with a dashed outline.
    const rehearseEdge = page.locator('.galaxy-edge.walkthrough-rehearse')
    await expect(rehearseEdge).toBeVisible()

    // Step 3 shows 3 walls (4 minus the hidden rehearse edge).
    await expect(drawnWalls(page)).toHaveCount(3)

    // Tap the rehearse edge.
    await rehearseEdge.click()

    // Success message appears.
    await expect(page.locator('.galaxy-walkthrough-rehearse-success')).toBeVisible()

    // Now all 4 walls are drawn.
    await expect(drawnWalls(page)).toHaveCount(4)
  })

  test('keyboard rehearsal preserves focus and Escape dismissal', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    const dialog = onboardingDialog(page)
    await dialog.getByRole('button', { name: 'Next step' }).click()
    await dialog.getByRole('button', { name: 'Next step' }).click()
    const rehearsal = dialog.getByRole('button', { name: /Draw wall between row/ })
    await rehearsal.focus()
    await page.keyboard.press('Enter')
    await expect(drawnWalls(page)).toHaveCount(4)
    await expect(dialog.locator('.galaxy-walkthrough-title')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('skip walkthrough dismisses the overlay and marks the family introduced', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog).toBeHidden()

    // The family is marked as introduced.
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(raw).not.toBeNull()
    const record = JSON.parse(raw!) as { introduced: Record<string, number> }
    expect(typeof record.introduced['galaxies']).toBe('number')

    // The board is now visible and interactive.
    await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
  })

  test('completing the walkthrough and clicking Start playing dismisses the overlay', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    // Navigate to the final step.
    for (let i = 0; i < 5; i++) {
      await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.galaxy-walkthrough-title')).toContainText('Solved!')

    // Click Start playing.
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(onboardingDialog(page)).toBeHidden()

    // The family is marked as introduced.
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    const record = JSON.parse(raw!) as { introduced: Record<string, number> }
    expect(typeof record.introduced['galaxies']).toBe('number')
  })

  test('Escape dismisses the walkthrough overlay', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    await expect(onboardingDialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(onboardingDialog(page)).toBeHidden()
  })

  test('focus trap keeps Tab inside the dialog', async ({ page }) => {
    await openGalaxiesPuzzle(page)
    const dialog = onboardingDialog(page)
    await expect(dialog).toBeVisible()

    // Focus starts inside the dialog.
    const activeInside = await page.evaluate(
      () => document.activeElement?.closest('.onboarding-panel') !== null,
    )
    expect(activeInside).toBe(true)
    const next = dialog.getByRole('button', { name: 'Next step' })
    const rules = dialog.getByRole('link', { name: /Read the full Galaxies rules/ })
    await next.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()

    // Next programmatically focuses a non-tabbable step heading. A backward
    // Tab from that heading must also wrap rather than leave the dialog.
    await next.press('Enter')
    const heading = dialog.locator('.galaxy-walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await page.keyboard.press('Tab')
    const back = dialog.getByRole('button', { name: 'Previous step' })
    await expect(back).toBeFocused()
    await back.press('Enter')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
  })

  test('no horizontal overflow at 320px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(hasOverflow).toBe(false)

    // Navigate through all steps, checking overflow at each.
    for (let i = 0; i < 5; i++) {
      await page.getByRole('button', { name: 'Next step' }).click()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)
    }
  })

  test('no horizontal overflow at 390px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openGalaxiesPuzzle(page)
    await expect(walkthrough(page)).toBeVisible()

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(hasOverflow).toBe(false)
  })

  test('walkthrough is accessible from the How to play page', async ({ page }) => {
    // Navigate directly to the rules page, no onboarding involved.
    await page.goto('/#/how-to-play#galaxies')
    await expect(page.locator('#galaxies')).toBeVisible()

    // The walkthrough is inside a collapsed details element. Several families
    // now offer one, so scope to the details holding the galaxies walkthrough.
    const details = page.locator('.rules-walkthrough', { has: page.locator('.galaxy-walkthrough') })
    await expect(details).toBeVisible()

    // Expand it.
    await details.locator('summary').click()
    await expect(walkthrough(page)).toBeVisible()
    await expect(walkthroughBoard(page)).toBeVisible()

    // Navigate through a step.
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 2 of 6')

    for (let i = 0; i < 4; i++) {
      await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(drawnWalls(page)).toHaveCount(8)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(drawnWalls(page)).toHaveCount(0)
    await expect(page.locator('.galaxy-walkthrough-progress')).toContainText('Step 1 of 6')

    // No onboarding record is written by viewing the rules page walkthrough.
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(raw).toBeNull()
  })

  test('returning user with saved attempt is not re-onboarded', async ({ page }) => {
    // Simulate an existing player with a saved galaxies attempt.
    const { board } = await (await page.request.get(`/puzzles/${GALAXIES_PUZZLE}.json`)).json()
    await page.addInitScript(fingerprint => {
      localStorage.setItem(
        'daily-puzzles.galaxies.v1.2026-09-26-galaxies',
        JSON.stringify({ version: 1, board: fingerprint, walls: [], notes: { cells: [], edges: [] }, elapsedMs: 42000, hints: 0 }),
      )
    }, JSON.stringify([board.size, board.centres]))
    await openGalaxiesPuzzle(page)

    // No onboarding dialog for returning users.
    await expect(onboardingDialog(page)).toBeHidden()
    // The board is directly visible.
    await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
  })
})

test.describe('galaxies walkthrough themes', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`renders in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await openGalaxiesPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(walkthrough(page)).toBeVisible()
      await expect(walkthroughBoard(page)).toBeVisible()
    })
  }
})
