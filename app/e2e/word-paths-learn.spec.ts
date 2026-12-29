import { expect, test, type Page } from '@playwright/test'

/**
 * Browser regressions for the Word Paths Learn course.
 *
 * Covers: responsive lesson layout at phone/tablet/desktop widths, real touch
 * drag tracing with auto-submit, tap tracing, keyboard-only tracing, the
 * guided/practice wrong/right/reveal flows, equivalent forced answers, and
 * that lessons make no external requests and write no daily-game progress.
 *
 * Fixture facts (verified by src/domain/wordLessons.test.ts):
 * - word-corridor-1 forces LEAF at [8, 11, 10, 9]; SEA at [4, 7, 10] is valid
 *   English but forced by no completion.
 * - word-corridor-2 forces BEE at [1, 3, 5] and STAGE at [7, 6, 4, 2, 0];
 *   EAT at [5, 4, 6] is valid English but unforced.
 */

const GUIDED = 'word-corridor-1'
const PRACTICE = 'word-corridor-2'

async function cellCenter(page: Page, index: number) {
  return page.evaluate((i) => {
    const rect = document.querySelector(`[data-cell="${i}"]`)!.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }, index)
}

/** Real mouse drag through every cell of the path; release submits. */
async function dragTrace(page: Page, path: number[]): Promise<void> {
  await expect(page.locator('.word-board')).toBeVisible()
  await page.locator('.word-board').scrollIntoViewIfNeeded()
  const first = await cellCenter(page, path[0]!)
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (const cell of path.slice(1)) {
    const point = await cellCenter(page, cell)
    await page.mouse.move(point.x, point.y, { steps: 4 })
  }
  await page.mouse.up()
}

/**
 * Real touch drag. Chromium gets CDP touch input with pauses so each move
 * renders before the next; WebKit gets synthetic touch pointer events with
 * the same pauses (CDP sessions are Chromium-only).
 */
async function touchDragTrace(page: Page, path: number[]): Promise<void> {
  await expect(page.locator('.word-board')).toBeVisible()
  await page.locator('.word-board').scrollIntoViewIfNeeded()
  const points = []
  for (const cell of path) points.push(await cellCenter(page, cell))
  const browserName = page.context().browser()?.browserType().name()
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0]!.x, y: points[0]!.y, id: 1 }] })
    for (const point of points.slice(1)) {
      await page.waitForTimeout(40)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y, id: 1 }] })
    }
    await page.waitForTimeout(40)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
    return
  }
  const fire = (type: string, target: 'cell' | 'grid', index: number, point: { x: number; y: number }) =>
    page.evaluate(({ type, target, index, point }) => {
      const el = target === 'cell'
        ? document.querySelector(`[data-cell="${index}"]`)!
        : document.querySelector('[role="grid"]')!
      el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
        clientX: point.x, clientY: point.y, button: 0,
        buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
      }))
    }, { type, target, index, point })
  await fire('pointerdown', 'cell', path[0]!, points[0]!)
  for (let i = 1; i < path.length; i++) {
    await page.waitForTimeout(40)
    await fire('pointermove', 'grid', path[i]!, points[i]!)
  }
  await page.waitForTimeout(40)
  await fire('pointerup', 'grid', path[path.length - 1]!, points[points.length - 1]!)
}

const feedback = (page: Page) => page.locator('.lesson-feedback')
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('daily-puzzles:word-paths-lessons:v1'))

test.describe('word paths learn course', () => {
  for (const [width, height] of [[320, 740], [390, 844], [768, 1024], [1280, 900]] as const) {
    test(`guided lesson fits ${width}px without horizontal overflow${width === 390 ? ' @smoke' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(`/#/learn/word-paths/${GUIDED}`)
      await expect(page.locator('.word-board')).toBeVisible()
      await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
      await expect(page.locator('[data-hint="support"]')).toHaveCount(3)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
      expect(overflow).toBe(false)
    })
  }

  test('touch drag traces and submits the guided word @smoke', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    await touchDragTrace(page, [8, 11, 10, 9])
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED])
    await expect(page.locator('.lesson-explanation')).toContainText('row 4, column 3')
  })

  test('mouse drag traces and submits the guided word', async ({ page }) => {
    // Touch projects do not deliver mouse drags; touchDragTrace covers them.
    test.skip(await page.evaluate(() => navigator.maxTouchPoints > 0), 'mouse input is not delivered on touch projects')
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    await dragTrace(page, [8, 11, 10, 9])
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED])
  })

  test('tap tracing plus Submit works', async ({ page }) => {
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    for (const c of [8, 11, 10, 9]) await page.locator(`[data-cell="${c}"]`).click()
    await expect(page.locator('output')).toHaveText('LEAF')
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('Lesson complete')
  })

  test('keyboard-only tracing submits the guided word', async ({ page }) => {
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    await page.locator('[data-cell="0"]').focus()
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Space', 'ArrowDown', 'Space', 'ArrowLeft', 'Space', 'ArrowLeft', 'Space']) {
      await page.keyboard.press(key)
    }
    await expect(page.locator('output')).toHaveText('LEAF')
    await page.keyboard.press('Enter')
    await expect(feedback(page)).toContainText('Lesson complete')
  })

  test('a valid but unforced word is honestly rejected and undo removes it', async ({ page }) => {
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    for (const c of [4, 7, 10]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('“SEA” fits the rules, but')
    expect(await stored(page)).toBeNull()
    await expect(page.locator('.lesson-explanation')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.locator('.word-slots')).not.toContainText('SEA')
  })

  test('practice: clue, wrong word, reveal, then either forced word @smoke', async ({ page }) => {
    // A viewport tall enough to fit the whole board, as a player would use.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/#/learn/word-paths/${PRACTICE}`)
    await expect(page.locator('[data-hint]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Show a clue' }).click()
    // The clue marks only the bottleneck cell, without revealing the word.
    await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
    await expect(page.locator('.word-hint-order')).toHaveCount(0)
    for (const c of [5, 4, 6]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('“EAT” fits the rules, but')
    expect(await stored(page)).toBeNull()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await page.getByRole('button', { name: 'Show explanation' }).click()
    await expect(feedback(page)).toContainText('Example shown')
    await expect(page.locator('.lesson-explanation')).toContainText('BEE')
    expect(await stored(page)).toBeNull()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('[data-hint]')).toHaveCount(0)
    // The other forced word is accepted too, with its own explanation.
    await touchDragTrace(page, [7, 6, 4, 2, 0])
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([PRACTICE])
    await expect(page.locator('.lesson-explanation')).toContainText('STAGE')
  })

  test('lessons make no external requests and write no daily-game progress', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    await page.goto(`/#/learn/word-paths/${PRACTICE}`)
    for (const c of [1, 3, 5]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('Lesson complete')
    const origin = new URL(page.url()).origin
    const external = requests.filter((url) => {
      if (url.startsWith('data:') || url.startsWith('blob:')) return false
      try { return new URL(url).origin !== origin } catch { return true }
    })
    expect(external).toEqual([])
    const daily = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('daily-puzzles.word-progress')))
    expect(daily).toEqual([])
  })
})
