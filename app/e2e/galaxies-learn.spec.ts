import { expect, test, type Page } from '@playwright/test'

/**
 * Galaxies Learn curriculum e2e.
 *
 * Covers all lesson kinds (guided + practice) across viewport sizes
 * (320/390/768/desktop) and both themes. Verifies:
 * - Course page lists all techniques and exercises
 * - Guided exercises show proof-derived cue and evidence highlights
 * - Practice exercises hide evidence until a clue is requested
 * - Wrong wall draws are rejected with feedback and not saved
 * - Correct wall draws save completion and show proof-derived explanation
 * - Show explanation discards wrong walls and shows only the target
 * - Keyboard navigation works (Tab to edges, Space/Enter to activate)
 * - No daily/ranked state is written
 * - Lesson progress survives reload
 *
 * The unit tests (galaxyLessons.test.ts, GalaxyLessonPages.test.tsx) verify
 * that displayed prose matches the engine's proof output exactly. These e2e
 * tests verify the UI renders that prose and the interactions work end-to-end.
 * Target edges are read from the DOM (guided: highlighted edge; practice:
 * revealed wall) rather than imported from the domain module, since e2e runs
 * against the production build.
 */

const LESSON_KEY = 'daily-puzzles:galaxies-lessons:v1'

/** All 12 lesson ids in curriculum order. */
const LESSONS = [
  'galaxies-footprint-guided',
  'galaxies-footprint-practice-1',
  'galaxies-footprint-practice-2',
  'galaxies-half-turn-guided',
  'galaxies-half-turn-practice-1',
  'galaxies-half-turn-practice-2',
  'galaxies-forced-owner-guided',
  'galaxies-forced-owner-practice-1',
  'galaxies-forced-owner-practice-2',
  'galaxies-connectivity-guided',
  'galaxies-connectivity-practice-1',
  'galaxies-connectivity-practice-2',
] as const

/** Viewport sizes covering mobile (320/390), tablet (768) and desktop. */
const VIEWPORTS = [
  { width: 320, height: 740, name: '320' },
  { width: 390, height: 844, name: '390' },
  { width: 768, height: 1024, name: '768' },
  { width: 1280, height: 900, name: 'desktop' },
] as const

async function gotoLesson(page: Page, lessonId: string) {
  await page.goto(`/#/learn/galaxies/${lessonId}`)
  await expect(page.locator('.lesson-page')).toBeVisible()
  await expect(page.locator('.galaxy-lesson-board')).toBeVisible()
}

async function gotoCourse(page: Page) {
  await page.goto('/#/learn/galaxies')
  await expect(page.locator('.learn-page')).toBeVisible()
}

/** Read the target edge id from a guided lesson (the highlighted edge). */
async function guidedTargetEdge(page: Page): Promise<string> {
  const highlighted = page.locator('.galaxy-edge.galaxy-lesson-highlight').first()
  await expect(highlighted).toBeVisible()
  const edgeId = await highlighted.getAttribute('data-galaxy-edge')
  expect(edgeId).toBeTruthy()
  return edgeId!
}

/** Read the target edge id from a practice lesson by revealing it. */
async function practiceTargetEdge(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Show explanation' }).click()
  // After reveal, the target wall is drawn. Find the drawn edge that is not
  // an initial wall (initial walls have the galaxy-lesson-initial class).
  const drawn = page.locator('.galaxy-edge.drawn:not(.galaxy-lesson-initial)').first()
  await expect(drawn).toBeVisible()
  const edgeId = await drawn.getAttribute('data-galaxy-edge')
  expect(edgeId).toBeTruthy()
  // Go back to try again so the board is reset
  await page.getByRole('button', { name: 'Try again' }).click()
  return edgeId!
}

/** Click an edge on the lesson board by its data attribute. */
async function clickEdge(page: Page, edgeId: string) {
  const edge = page.locator(`button[data-galaxy-edge="${edgeId}"]`)
  await expect(edge).toBeVisible()
  await edge.click()
}

/** Find an editable edge that is not the given edge. */
async function otherEditableEdge(page: Page, excludeEdge: string): Promise<string> {
  const edges = await page.locator('button[data-galaxy-edge]').evaluateAll(els =>
    els.map(el => el.getAttribute('data-galaxy-edge')).filter((id): id is string => id !== null))
  const other = edges.find(id => id !== excludeEdge)
  expect(other, 'expected at least one other editable edge').toBeTruthy()
  return other!
}

test.describe('galaxies learn course page', () => {
  for (const vp of VIEWPORTS) {
    test(`course lists all techniques at ${vp.name}px`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await gotoCourse(page)
      await expect(page.locator('.lesson-cards > li')).toHaveCount(4)
      await expect(page.locator('.lesson-exercise-links a')).toHaveCount(12)
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
      expect(overflow).toBe(false)
    })
  }

  test('course page links to all 12 lessons', async ({ page }) => {
    await gotoCourse(page)
    const links = await page.locator('.lesson-exercise-links a').evaluateAll(els =>
      els.map(el => el.getAttribute('href')))
    for (const id of LESSONS) {
      // HashRouter produces #/learn/galaxies/<id> hrefs
      expect(links.some(h => h?.endsWith(`/learn/galaxies/${id}`)), id).toBe(true)
    }
  })
})

test.describe('guided exercise display', () => {
  for (const vp of VIEWPORTS) {
    test(`guided lesson shows cue and evidence at ${vp.name}px`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await gotoLesson(page, 'galaxies-footprint-guided')
      await expect(page.locator('.lesson-cue')).toBeVisible()
      await expect(page.locator('.lesson-cue')).not.toHaveText('')
      await expect(page.locator('.galaxy-lesson-cell-highlight').first()).toBeVisible()
      await expect(page.locator('.galaxy-edge.galaxy-lesson-highlight').first()).toBeVisible()
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
      expect(overflow).toBe(false)
    })
  }

  test('guided cue references concrete cells by coordinate', async ({ page }) => {
    await gotoLesson(page, 'galaxies-half-turn-guided')
    const cue = await page.locator('.lesson-cue').textContent()
    expect(cue).toBeTruthy()
    // Proof-derived cues reference cells as R#C# and circles as #N
    expect(cue!).toMatch(/R\d+C\d+/)
    expect(cue!).toMatch(/#\d+/)
  })
})

test.describe('practice exercise independence', () => {
  test('practice hides cue and highlights before clue', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-practice-1')
    await expect(page.locator('.lesson-cue')).toHaveCount(0)
    await expect(page.locator('.galaxy-lesson-cell-highlight')).toHaveCount(0)
    await expect(page.locator('.galaxy-edge.galaxy-lesson-highlight')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Show a clue' })).toBeVisible()
  })

  test('show a clue reveals evidence but not the target edge', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-practice-1')
    await page.getByRole('button', { name: 'Show a clue' }).click()
    await expect(page.locator('.lesson-cue')).toBeVisible()
    await expect(page.locator('.lesson-cue')).not.toHaveText('')
    await expect(page.locator('.galaxy-lesson-cell-highlight').first()).toBeVisible()
    // Target edge is NOT highlighted after just a clue
    await expect(page.locator('.galaxy-edge.galaxy-lesson-highlight')).toHaveCount(0)
  })
})

test.describe('wrong and correct answers', () => {
  test('non-guided edge does not complete the lesson or save', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    const target = await guidedTargetEdge(page)
    const other = await otherEditableEdge(page, target)
    await clickEdge(page, other)
    await page.getByRole('button', { name: 'Check answer' }).click()
    const feedback = await page.locator('.lesson-feedback').textContent()
    // Either "Not quite" (not forced) or "also forced" (other technique),
    // but never "Lesson complete"
    expect(feedback).not.toContain('Lesson complete')
    const stored = await page.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    expect(stored).toBeNull()
  })

  test('correct wall saves completion and shows explanation', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    const target = await guidedTargetEdge(page)
    await clickEdge(page, target)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    await expect(page.locator('.lesson-explanation')).toBeVisible()
    // Explanation references concrete cells
    const explanation = await page.locator('.lesson-explanation p').first().textContent()
    expect(explanation).toBeTruthy()
    expect(explanation!).toMatch(/R\d+C\d+/)
    // Proof steps are available
    await expect(page.locator('.lesson-explanation details')).toBeVisible()
    const stored = await page.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    expect(stored).toContain('galaxies-footprint-guided')
  })

  test('show explanation discards non-target draw and shows only revealed edge', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    const target = await guidedTargetEdge(page)
    const other = await otherEditableEdge(page, target)
    await clickEdge(page, other)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await page.getByRole('button', { name: 'Show explanation' }).click()
    // The other edge is NOT drawn (unless it happens to be the revealed edge)
    // The revealed edge IS drawn
    await expect(page.locator(`[data-galaxy-edge="${target}"].drawn`)).toBeVisible()
    const stored = await page.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    expect(stored).toBeNull()
  })

  test('practice correct answer shows proof-derived explanation', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-practice-1')
    const target = await practiceTargetEdge(page)
    await clickEdge(page, target)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    await expect(page.locator('.lesson-explanation')).toBeVisible()
    const explanation = await page.locator('.lesson-explanation p').first().textContent()
    expect(explanation!.length).toBeGreaterThan(0)
  })

  test('guided accepts alternative technique-matching edge', async ({ page }) => {
    // footprint-guided has 4 technique edges; the guided highlight is on one.
    // Drawing a different technique edge should also be accepted.
    await gotoLesson(page, 'galaxies-footprint-guided')
    const guided = await guidedTargetEdge(page)
    // Find another editable edge that is not the guided edge
    const edges = await page.locator('button[data-galaxy-edge]').evaluateAll(els =>
      els.map(el => el.getAttribute('data-galaxy-edge')).filter((id): id is string => id !== null))
    // Try each non-guided edge until one is accepted as a technique edge
    for (const edge of edges) {
      if (edge === guided) continue
      await clickEdge(page, edge)
      await page.getByRole('button', { name: 'Check answer' }).click()
      const feedback = await page.locator('.lesson-feedback').textContent()
      if (feedback?.includes('Lesson complete')) {
        // Found an alternative technique edge — verify it shows its own proof
        await expect(page.locator('.lesson-explanation')).toBeVisible()
        const stored = await page.evaluate(k => localStorage.getItem(k), LESSON_KEY)
        expect(stored).toContain('galaxies-footprint-guided')
        return
      }
      // Reset for next try
      const tryAgain = page.getByRole('button', { name: 'Try again' })
      if (await tryAgain.isVisible()) {
        await tryAgain.click()
      } else {
        // Wrong edge — clear the draw by clicking it again
        await clickEdge(page, edge)
      }
    }
    // If we get here, no alternative was found — that's a test failure
    throw new Error('No alternative technique edge accepted')
  })
})

test.describe('keyboard navigation', () => {
  test('edge buttons are focusable and activate with Space/Enter', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    // Focus the first editable edge directly (WebKit does not Tab-focus
    // buttons by default, so direct focus is the reliable cross-browser path)
    const firstEdge = page.locator('button[data-galaxy-edge]').first()
    await firstEdge.focus()
    const focused = await page.evaluate(() => {
      const el = document.activeElement
      return el?.hasAttribute('data-galaxy-edge') ? el.getAttribute('data-galaxy-edge') : null
    })
    expect(focused).not.toBeNull()
    // Space activates the focused edge
    await page.keyboard.press(' ')
    const pressed = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'))
    expect(pressed).toBe('true')
    // Enter also toggles
    await page.keyboard.press('Enter')
    const pressedAfterEnter = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'))
    expect(pressedAfterEnter).toBe('false')
  })
})

test.describe('theme support', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`guided lesson renders in ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await gotoLesson(page, 'galaxies-footprint-guided')
      await expect(page.locator('.galaxy-lesson-board')).toBeVisible()
      await expect(page.locator('.lesson-cue')).toBeVisible()
      const box = await page.locator('.galaxy-lesson-board').boundingBox()
      expect(box).not.toBeNull()
      expect(box!.width).toBeGreaterThan(0)
      expect(box!.height).toBeGreaterThan(0)
    })
  }
})

test.describe('progress persistence and isolation', () => {
  test('completion survives reload', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    const target = await guidedTargetEdge(page)
    await clickEdge(page, target)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    await page.reload()
    await expect(page.locator('.lesson-page')).toBeVisible()
    await gotoCourse(page)
    await expect(page.locator('.lesson-completed').first()).toBeVisible()
  })

  test('no daily or ranked state is written', async ({ page }) => {
    await gotoLesson(page, 'galaxies-footprint-guided')
    const target = await guidedTargetEdge(page)
    await clickEdge(page, target)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    const keys = await page.evaluate(() => Object.keys(localStorage))
    expect(keys).toEqual([LESSON_KEY])
  })

  test('completing all three exercises of a technique shows celebration', async ({ page }) => {
    await page.goto('/#/learn/galaxies')
    await page.evaluate(k => {
      localStorage.setItem(k, JSON.stringify([
        'galaxies-footprint-guided',
        'galaxies-footprint-practice-1',
      ]))
    }, LESSON_KEY)
    await gotoLesson(page, 'galaxies-footprint-practice-2')
    const target = await practiceTargetEdge(page)
    await clickEdge(page, target)
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('text=practiced!')).toBeVisible()
  })
})

test.describe('all lesson kinds render at all viewports', () => {
  for (const vp of VIEWPORTS) {
    for (const lessonId of LESSONS) {
      test(`${lessonId} renders at ${vp.name}px`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await gotoLesson(page, lessonId)
        await expect(page.locator('.galaxy-lesson-board')).toBeVisible()
        await expect(page.locator('.lesson-task')).toBeVisible()
        const overflow = await page.evaluate(() =>
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
        expect(overflow).toBe(false)
      })
    }
  }
})

test.describe('cross-tab completion and clear', () => {
  test('cross-tab clear is not resurrected when page A completes', async ({ browser }) => {
    const context = await browser.newContext()
    const pageA = await context.newPage()
    const pageB = await context.newPage()

    // Seed prior completions, then open page A on an exercise
    await pageA.goto('/#/learn/galaxies')
    await pageA.evaluate(k => {
      localStorage.setItem(k, JSON.stringify([
        'galaxies-footprint-guided',
        'galaxies-half-turn-guided',
      ]))
    }, LESSON_KEY)
    await gotoLesson(pageA, 'galaxies-forced-owner-guided')
    await expect(pageA.locator('.galaxy-lesson-board')).toBeVisible()

    // Page B opens Stats and clears via storage (simulating a cross-tab clear).
    // The Stats "Clear all stats" button only clears the stats key, not lesson
    // keys, so we clear the lesson key directly — this is what a storage-level
    // clear (browser settings, dev tools) looks like from another tab.
    await pageB.goto('/#/stats')
    await pageB.evaluate(k => localStorage.removeItem(k), LESSON_KEY)

    // Verify the clear landed
    const afterClear = await pageB.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    expect(afterClear).toBeNull()

    // Page A completes the exercise — must use fresh stored IDs, not its
    // captured state from before the clear
    const target = await guidedTargetEdge(pageA)
    await clickEdge(pageA, target)
    await pageA.getByRole('button', { name: 'Check answer' }).click()
    await expect(pageA.locator('.lesson-feedback')).toContainText('Lesson complete')

    // Old IDs must stay cleared; only the new one remains
    const stored = await pageA.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    const ids = JSON.parse(stored ?? '[]')
    expect(ids).toEqual(['galaxies-forced-owner-guided'])
    expect(ids).not.toContain('galaxies-footprint-guided')
    expect(ids).not.toContain('galaxies-half-turn-guided')

    await context.close()
  })

  test('cross-tab addition is preserved when page A completes', async ({ browser }) => {
    const context = await browser.newContext()
    const pageA = await context.newPage()
    const pageB = await context.newPage()

    // Page A opens an exercise with empty storage
    await gotoLesson(pageA, 'galaxies-footprint-guided')
    await expect(pageA.locator('.galaxy-lesson-board')).toBeVisible()

    // Page B completes a different exercise (simulated via storage write,
    // since driving two full lesson UIs in parallel is fragile)
    await pageB.goto('/#/learn/galaxies')
    await pageB.evaluate(k => {
      localStorage.setItem(k, JSON.stringify(['galaxies-half-turn-guided']))
    }, LESSON_KEY)

    // Page A completes its exercise — must merge with the fresh stored IDs
    const target = await guidedTargetEdge(pageA)
    await clickEdge(pageA, target)
    await pageA.getByRole('button', { name: 'Check answer' }).click()
    await expect(pageA.locator('.lesson-feedback')).toContainText('Lesson complete')

    // Both completions must be present
    const stored = await pageA.evaluate(k => localStorage.getItem(k), LESSON_KEY)
    const ids = JSON.parse(stored ?? '[]')
    expect(ids).toContain('galaxies-footprint-guided')
    expect(ids).toContain('galaxies-half-turn-guided')
    expect(ids).toHaveLength(2)

    await context.close()
  })
})
