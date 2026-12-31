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
 * - word-corridor-1 forces LEAF at [8, 11, 10, 9]; SEA at [4, 7, 10] and YES at
 *   [6, 3, 0] are valid English but unforced, and CLOSE at [5, 2, 1, 4, 7]
 *   becomes forced only after YES is accepted (guess-then-forced circumvention).
 * - word-corridor-2 forces BEE at [1, 3, 5] and STAGE at [7, 6, 4, 2, 0];
 *   EAT at [5, 4, 6] is valid English but unforced.
 */

const GUIDED = 'word-corridor-1'
const PRACTICE = 'word-corridor-2'

declare global {
  interface Window { __storageEvents: number }
}

async function cellCenter(page: Page, index: number) {
  return page.evaluate((i) => {
    const rect = document.querySelector(`[data-cell="${i}"]`)!.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }, index)
}

/** Letters the path spells, read from the board itself. */
async function pathLetters(page: Page, path: number[]): Promise<string[]> {
  return page.evaluate((cells) => cells.map((cell) =>
    document.querySelector(`[data-cell="${cell}"] span`)!.textContent ?? ''), path)
}

/**
 * Confirm every drag point hit-tests to its own cell before starting. A board
 * taller than the viewport cannot be drag-traced in one gesture; fail loudly
 * here instead of stalling silently mid-drag.
 */
async function expectPointsOnCells(page: Page, path: number[], points: { x: number; y: number }[]) {
  const missed = await page.evaluate(({ cells, pts }) => pts
    .map((point, i) => document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-cell]')?.dataset['cell'] === String(cells[i]) ? -1 : i)
    .filter((i) => i >= 0), { cells: path, pts: points })
  expect(missed, `drag points miss their cells (is the whole board inside the viewport?): ${JSON.stringify(missed)}`).toEqual([])
}

/** Real mouse drag through every cell of the path; release submits. */
async function dragTrace(page: Page, path: number[]): Promise<void> {
  await expect(page.locator('.word-board')).toBeVisible()
  await page.locator('.word-board').scrollIntoViewIfNeeded()
  const letters = await pathLetters(page, path)
  const first = await cellCenter(page, path[0]!)
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  // Wait for each cell to register in the selection output before moving on:
  // the next event must see the committed trace, not a stale closure.
  await expect(page.locator('output')).toHaveText(letters[0]!)
  for (let i = 1; i < path.length; i++) {
    const point = await cellCenter(page, path[i]!)
    await page.mouse.move(point.x, point.y, { steps: 4 })
    await expect(page.locator('output')).toHaveText(letters.slice(0, i + 1).join(''))
  }
  await page.mouse.up()
}

/**
 * Real touch drag. Chromium gets CDP touch input; WebKit gets synthetic touch
 * pointer events (CDP sessions are Chromium-only). Either way each move waits
 * for the selection output to show the committed trace before the next event,
 * so no move is dispatched against a stale render.
 */
async function touchDragTrace(page: Page, path: number[]): Promise<void> {
  await expect(page.locator('.word-board')).toBeVisible()
  const browserName = page.context().browser()?.browserType().name()
  // WebKit can replay a mouse move after scrolling. The synthetic touch shares
  // mouse ID 1, and the last "Try again" click would land on A after the scroll.
  if (browserName === 'webkit') await page.mouse.move(0, 0)
  await page.locator('.word-board').scrollIntoViewIfNeeded()
  const points = []
  for (const cell of path) points.push(await cellCenter(page, cell))
  await expectPointsOnCells(page, path, points)
  const letters = await pathLetters(page, path)
  const output = page.locator('output')
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0]!.x, y: points[0]!.y, id: 1 }] })
    await expect(output).toHaveText(letters[0]!)
    for (let i = 1; i < points.length; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: points[i]!.x, y: points[i]!.y, id: 1 }] })
      await expect(output).toHaveText(letters.slice(0, i + 1).join(''))
    }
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
  await expect(output).toHaveText(letters[0]!)
  for (let i = 1; i < path.length; i++) {
    await fire('pointermove', 'grid', path[i]!, points[i]!)
    await expect(output).toHaveText(letters.slice(0, i + 1).join(''))
  }
  await fire('pointerup', 'grid', path[path.length - 1]!, points[points.length - 1]!)
}

const feedback = (page: Page) => page.locator('.lesson-feedback')
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('daily-puzzles:word-paths-lessons:v1'))

/** Real rendered geometry of the lesson workspace, not just CSS classes. */
async function workspaceGeometry(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const box = element.getBoundingClientRect()
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height }
    }
    return {
      board: rect('.word-board'),
      controls: rect('.word-selection'),
      slots: rect('.word-slots'),
      viewportWidth: document.documentElement.clientWidth,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }
  })
}

test.describe('word paths learn course', () => {
  for (const [width, height] of [[320, 740], [390, 844], [768, 1024], [1024, 768], [1440, 900]] as const) {
    for (const [lessonId, path, name] of [[GUIDED, [8, 11, 10, 9], 'guided'], [PRACTICE, [1, 3, 5], 'practice']] as const) {
      test(`${name} lesson keeps board, controls and slots correctly placed at ${width}px${width === 390 && lessonId === GUIDED ? ' @smoke' : ''}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await page.goto(`/#/learn/word-paths/${lessonId}`)
        await expect(page.locator('.word-board')).toBeVisible()
        await expect(page.locator('.word-slots')).toBeVisible()
        if (lessonId === GUIDED) await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
        const geometry = await workspaceGeometry(page)
        expect(geometry.overflow).toBe(false)
        const { board, controls, slots } = geometry
        expect(board).not.toBeNull()
        expect(controls).not.toBeNull()
        expect(slots).not.toBeNull()
        // Controls stay grouped with the board: same left edge, directly below
        // it — never auto-placed beside the board in the second grid column.
        expect(Math.abs(controls!.left - board!.left)).toBeLessThanOrEqual(2)
        expect(controls!.top).toBeGreaterThanOrEqual(board!.bottom - 2)
        // Slots are reachable and never clipped horizontally.
        expect(slots!.width).toBeGreaterThan(0)
        expect(slots!.height).toBeGreaterThan(0)
        expect(slots!.left).toBeGreaterThanOrEqual(-1)
        expect(slots!.right).toBeLessThanOrEqual(geometry.viewportWidth + 1)
        if (width >= 768) {
          // Two-column workspace: slots sit beside the board, not below it.
          expect(slots!.left).toBeGreaterThanOrEqual(board!.right - 2)
        } else {
          // Narrow stack: slots follow the controls below the board.
          expect(slots!.top).toBeGreaterThanOrEqual(controls!.bottom - 2)
        }
        // The lesson stays playable at this width: tap-trace and submit.
        for (const cell of path) await page.locator(`[data-cell="${cell}"]`).click()
        await page.getByRole('button', { name: 'Submit word' }).click()
        await expect(feedback(page)).toContainText('Lesson complete')
      })
    }
  }

  for (const [width, height] of [[768, 1024], [1024, 768], [1440, 900]] as const) {
    test(`keyboard-only tracing submits the guided word in the two-column layout at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(`/#/learn/word-paths/${GUIDED}`)
      await page.locator('[data-cell="0"]').focus()
      for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Space', 'ArrowDown', 'Space', 'ArrowLeft', 'Space', 'ArrowLeft', 'Space']) {
        await page.keyboard.press(key)
      }
      await expect(page.locator('output')).toHaveText('LEAF')
      await page.keyboard.press('Enter')
      await expect(feedback(page)).toContainText('Lesson complete')
    })
  }

  test('touch drag traces and submits the guided word in the two-column layout at 768px', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    await touchDragTrace(page, [8, 11, 10, 9])
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED])
  })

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

  test('a raw fast gesture with no pauses between moves still traces and submits @smoke', async ({ page }) => {
    // The whole gesture is dispatched in one synchronous task, so no render
    // can commit between the pointer events: every move must be processed
    // against the latest trace, not a stale render-captured one.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    await expect(page.locator('.word-board')).toBeVisible()
    await page.locator('.word-board').scrollIntoViewIfNeeded()
    const path = [8, 11, 10, 9]
    const points = []
    for (const cell of path) points.push(await cellCenter(page, cell))
    await expectPointsOnCells(page, path, points)
    await page.evaluate(({ path, points }) => {
      const grid = document.querySelector('[role="grid"]')!
      const fire = (type: string, target: Element, point: { x: number; y: number }) =>
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: point.x, clientY: point.y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      fire('pointerdown', document.querySelector(`[data-cell="${path[0]}"]`)!, points[0]!)
      for (let i = 1; i < path.length; i++) fire('pointermove', grid, points[i]!)
      fire('pointerup', grid, points[points.length - 1]!)
    }, { path, points })
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED])
    await expect(page.locator('.lesson-explanation')).toContainText('LEAF')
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

  test('a valid but unforced word stays an editable trace, never an accepted word', async ({ page }) => {
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    for (const c of [4, 7, 10]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('“SEA” fits the rules, but')
    await expect(page.locator('output')).toHaveText('SEA') // retained as the editable attempt
    await expect(page.locator('.word-slots')).not.toContainText('SEA') // never committed
    expect(await stored(page)).toBeNull()
    await expect(page.locator('.lesson-explanation')).toHaveCount(0)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('output')).toHaveText('Select letters')
  })

  test('guess-then-forced circumvention is blocked: guesses never commit', async ({ page }) => {
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    // YES [6,3,0] is valid and in some completion, but not forced.
    for (const c of [6, 3, 0]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('“YES” fits the rules, but')
    await expect(page.locator('.word-slots')).not.toContainText('YES')
    // CLOSE [5,2,1,4,7] becomes forced only after YES is accepted; with the
    // guess never committed it must still be judged against the prepared board.
    await page.getByRole('button', { name: 'Clear selection' }).click()
    for (const c of [5, 2, 1, 4, 7]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('“CLOSE” fits the rules, but')
    await expect(feedback(page)).not.toContainText('Lesson complete')
    await expect(page.locator('.word-slots')).not.toContainText('CLOSE')
    expect(await stored(page)).toBeNull()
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
    await expect(page.locator('output')).toHaveText('EAT') // retained as editable trace
    await expect(page.locator('.word-slots')).not.toContainText('EAT') // never committed
    expect(await stored(page)).toBeNull()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('output')).toHaveText('Select letters')
    await page.getByRole('button', { name: 'Show explanation' }).click()
    await expect(feedback(page)).toContainText('Example shown')
    await expect(page.locator('.lesson-explanation')).toContainText('BEE')
    await expect(page.locator('.word-slots')).toContainText('BEE') // true answer in its slot
    await expect(page.locator('.word-slots')).not.toContainText('EAT')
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

  test('cross-tab addition, clear and Stats-UI restore stay fresh', async ({ page, context }) => {
    const pageB = await context.newPage()
    try {
      // Tab B watches the course page while tab A plays.
      await pageB.goto('/#/learn/word-paths')
      await expect(pageB.locator('.status').first()).toContainText('0 of 12 completed')
      // Cross-tab addition: completing in tab A updates tab B live.
      await page.goto(`/#/learn/word-paths/${GUIDED}`)
      for (const c of [8, 11, 10, 9]) await page.locator(`[data-cell="${c}"]`).click()
      await page.getByRole('button', { name: 'Submit word' }).click()
      await expect(feedback(page)).toContainText('Lesson complete')
      await expect(pageB.locator('.status').first()).toContainText('1 of 12 completed')
      // Export a backup through the Stats UI before clearing.
      await page.goto('/#/stats')
      const downloadPromise = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Export backup' }).click()
      const download = await downloadPromise
      const backupPath = await download.path()
      expect(backupPath).toBeTruthy()
      // Cross-tab clear: removing the key in tab A updates tab B live.
      await page.evaluate(() => localStorage.removeItem('daily-puzzles:word-paths-lessons:v1'))
      await expect(pageB.locator('.status').first()).toContainText('0 of 12 completed')
      // Restore through the Stats UI import in tab A; tab B updates live again.
      await page.locator('input[type="file"]').setInputFiles(backupPath!)
      await expect(page.locator('.stats-notice')).toContainText('Backup imported')
      await expect(pageB.locator('.status').first()).toContainText('1 of 12 completed')
    } finally {
      await pageB.close()
    }
  })

  test('a failed save says so, keeps the badge until leaving, and never claims a save', async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).includes('word-paths-lessons')) throw new Error('blocked')
        return original.call(this, key, value)
      }
    })
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    for (const c of [8, 11, 10, 9]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('Lesson complete')
    await expect(feedback(page)).toContainText('could not save')
    await expect(feedback(page)).not.toContainText('Saved in this browser')
    // The completion is shown on this exercise until leaving, per the copy.
    await expect(page.locator('.eyebrow')).toContainText('Completed')
    expect(await stored(page)).toBeNull()
    // Leaving (reload) drops the unsaved marker; nothing was ever stored.
    await page.reload()
    await expect(page.locator('.word-board')).toBeVisible()
    await expect(page.locator('.eyebrow')).not.toContainText('Completed')
    expect(await stored(page)).toBeNull()
  })

  test('cross-tab refresh keeps an unsaved badge but never stores or resurrects it', async ({ page, context }) => {
    // Tab A cannot write lesson progress; tab B can.
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).includes('word-paths-lessons')) throw new Error('blocked')
        return original.call(this, key, value)
      }
      window.__storageEvents = 0
      window.addEventListener('storage', () => { window.__storageEvents += 1 })
    })
    await page.goto(`/#/learn/word-paths/${GUIDED}`)
    for (const c of [8, 11, 10, 9]) await page.locator(`[data-cell="${c}"]`).click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await expect(feedback(page)).toContainText('could not save')
    await expect(page.locator('.eyebrow')).toContainText('Completed')
    const pageB = await context.newPage()
    try {
      await pageB.goto('/#/learn/word-paths')
      // Tab B stores a different lesson; tab A refreshes on the storage event.
      await pageB.evaluate(() => localStorage.setItem('daily-puzzles:word-paths-lessons:v1', JSON.stringify(['word-corridor-2'])))
      await expect.poll(() => page.evaluate(() => window.__storageEvents)).toBe(1)
      // The refresh re-read storage, yet the unsaved badge survives it.
      await expect(page.locator('.eyebrow')).toContainText('Completed')
      await expect(feedback(page)).toContainText('could not save')
      // The failed completion was not resurrected into storage.
      expect(JSON.parse((await stored(page))!)).toEqual(['word-corridor-2'])
      // Tab B clears; the refresh drops stored completions but not the badge.
      await pageB.evaluate(() => localStorage.removeItem('daily-puzzles:word-paths-lessons:v1'))
      await expect.poll(() => page.evaluate(() => window.__storageEvents)).toBe(2)
      await expect(page.locator('.eyebrow')).toContainText('Completed')
      expect(await stored(page)).toBeNull()
      // Leaving drops the ephemeral marker entirely.
      await page.reload()
      await expect(page.locator('.word-board')).toBeVisible()
      await expect(page.locator('.eyebrow')).not.toContainText('Completed')
      expect(await stored(page)).toBeNull()
    } finally {
      await pageB.close()
    }
  })
})
