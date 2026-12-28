import { expect, test, type Page } from '@playwright/test'
import { dismissOnboarding, measureGalaxyModePicker, playTimer, redoButton, resetBoard, undoButton } from './helpers'

/**
 * Galaxies daily e2e against a disposable production build under the real Pages
 * prefix. Galaxies is enabled in the committed manifest; the build uses the
 * committed published puzzles and solution assets directly.
 *
 * Prerequisite: `bash scripts/build-galaxies-e2e.sh` builds the output.
 * Every context blocks non-local HTTP and WebSocket traffic, including
 * leaderboard requests.
 */

const BASE = '/daily-puzzles'
const DAILY_ID = '2026-09-26-galaxies'
const PROGRESS_KEY = `daily-puzzles.galaxies.v1.${DAILY_ID}`
const PUZZLE_PATH = `${BASE}/puzzles/${DAILY_ID}.json`
const SOLUTION_PATH = `${BASE}/solutions/galaxies/${DAILY_ID}.json`

type StoredProgress = {
  walls: string[]
  notes?: { cells: [number, number][]; edges: string[] }
  elapsedMs: number
  attemptElapsedMs?: number
  hints: number
  revision?: string
  savedAt?: number
}

type SolutionAsset = {
  solution: number[]
  board: { size: number; centres: number[][] }
}

test.beforeEach(async ({ context, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const isLocalFixture = (raw: string) => {
    const url = new URL(raw)
    return url.origin === origin && url.pathname.startsWith(`${BASE}/`)
  }
  await context.route('**/*', route =>
    isLocalFixture(route.request().url()) ? route.continue() : route.abort('blockedbyclient'))
  await context.routeWebSocket('**/*', async socket => {
    if (isLocalFixture(socket.url())) socket.connectToServer()
    else await socket.close({ code: 1008, reason: 'External network blocked by fixture test' })
  })
})

async function expectDailyReady(page: Page): Promise<void> {
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.galaxy-board')).toBeVisible()
  await dismissOnboarding(page)
}

async function openDaily(page: Page, id = DAILY_ID): Promise<void> {
  await page.goto(`#/archive/${id}`)
  await expectDailyReady(page)
}

async function storedProgress(page: Page, id = DAILY_ID): Promise<StoredProgress | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as StoredProgress : null
  }, `daily-puzzles.galaxies.v1.${id}`)
}

async function requiredProgress(page: Page): Promise<StoredProgress> {
  const progress = await storedProgress(page)
  if (!progress) throw new Error('Expected saved Galaxies progress')
  return progress
}

async function solutionWalls(page: Page): Promise<string[]> {
  const response = await page.request.get(SOLUTION_PATH)
  expect(response.ok()).toBe(true)
  const asset = await response.json() as SolutionAsset
  const { size, solution } = { size: asset.board.size, solution: asset.solution }
  const walls: string[] = []
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const cell = row * size + column
      if (column + 1 < size && solution[cell] !== solution[cell + 1]) walls.push(`${cell}:${cell + 1}`)
      if (row + 1 < size && solution[cell] !== solution[cell + size]) walls.push(`${cell}:${cell + size}`)
    }
  }
  return walls
}

async function drawWalls(page: Page, walls: readonly string[]): Promise<void> {
  for (const wall of walls) await page.locator(`[data-galaxy-edge="${wall}"]`).click()
}

async function cacheEntry(page: Page, path: string): Promise<{ name: string; ok: boolean } | null> {
  return page.evaluate(async (url) => {
    for (const name of await caches.keys()) {
      const response = await (await caches.open(name)).match(url)
      if (response) return { name, ok: response.ok }
    }
    return null
  }, path)
}

async function expectCheckUnavailable(page: Page, expectedHints = 0): Promise<void> {
  if (await page.locator('.galaxy-edge.drawn').count() === 0) {
    await page.locator('[data-galaxy-edge="0:1"]').click()
  }
  await page.getByRole('button', { name: 'Check progress' }).click()
  await expect(page.locator('.game-check-result [role="status"]')).toContainText(
    'needs the verified solution',
    { timeout: 10_000 },
  )
  await expect(page.locator('.game-check-result button')).toHaveCount(0)
  expect((await storedProgress(page))?.hints ?? 0).toBe(expectedHints)
}

test.describe('galaxies daily route', () => {
  test('opens a dated puzzle and all assets through the Pages prefix', async ({ page }) => {
    const puzzleRequests: string[] = []
    page.on('request', request => {
      if (request.url().includes('/puzzles/')) puzzleRequests.push(new URL(request.url()).pathname)
    })
    await openDaily(page)
    await expect(page.locator('h1')).toHaveText('Galaxies')
    await expect(page.locator('.galaxy-centre')).toHaveCount(9)
    await expect(page.locator('[data-galaxy-edge]').first()).toBeVisible()
    expect(new URL(await page.evaluate(() => document.baseURI)).pathname).toBe(`${BASE}/`)
    expect(puzzleRequests).toContain(PUZZLE_PATH)
  })

  test('Today links to a published 9×9 Galaxies board', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'))
    await page.goto('#/')
    await page.locator('a[href="#/archive/2026-12-28-galaxies"]').click()
    await expectDailyReady(page)
    await expect(page.locator('h1')).toHaveText('Galaxies')
    await expect(page.locator('.galaxy-centre')).toHaveCount(17)
    await expect(page.getByText('Mon, Dec 28, 2026 · 9×9 grid')).toBeVisible()
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await page.reload()
    await expectDailyReady(page)
    await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')
  })

  test('draws and erases walls with atomic undo across reload', async ({ page }) => {
    await openDaily(page)
    const edge = page.locator('[data-galaxy-edge="0:1"]')
    await edge.click()
    await expect(edge).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(1)
    expect((await storedProgress(page))?.walls).toEqual(['0:1'])

    await page.reload()
    await expectDailyReady(page)
    await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(1)

    // Undo history is visit-local; a second click erases the restored wall.
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
    expect((await storedProgress(page))?.walls).toEqual([])
  })

  test('mirrored drawing is one undoable and redoable stroke', async ({ page }) => {
    await openDaily(page)
    // The oldest published 7×7 board has centre (4,1), reflecting edge 0:1 to 2:3.
    const centre = page.getByRole('button', { name: 'Select centre 1', exact: true })
    await centre.click()
    await expect(centre).toHaveAttribute('aria-pressed', 'true')
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
    expect((await storedProgress(page))?.walls).toEqual(['0:1', '2:3'])

    await undoButton(page).click()
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
    expect((await storedProgress(page))?.walls).toEqual([])
    await redoButton(page).click()
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
    expect((await storedProgress(page))?.walls).toEqual(['0:1', '2:3'])
  })

  test('daily symmetry guide is visible on mobile, follows selection and preserves wall gestures', async ({ page, isMobile }) => {
    const activate = async (control: ReturnType<Page['locator']>) => {
      if (isMobile) await control.tap()
      else await control.click()
    }
    const guide = page.locator('.galaxy-symmetry-guide')
    for (const [id, first, second] of [
      ['2026-12-27-galaxies', 6, 1],
      ['2026-12-28-galaxies', 1, 2],
    ] as const) {
      await openDaily(page, id)
      await expect(guide).toHaveCount(0)
      const centre = page.getByRole('button', { name: `Select centre ${first}`, exact: true })
      const other = page.getByRole('button', { name: `Select centre ${second}`, exact: true })
      await activate(centre)
      await expect(centre).toHaveAttribute('aria-pressed', 'true')
      await expect(guide).toBeVisible()
      await expect(guide).toHaveCSS('pointer-events', 'none')
      const box = await guide.boundingBox()
      expect(box).not.toBeNull()
      for (const theme of ['Light', 'Dark']) {
        await activate(page.getByRole('button', { name: theme, exact: true }))
        await expect(guide).toBeVisible()
        const background = await guide.evaluate(el => getComputedStyle(el).backgroundColor)
        expect(background).not.toBe('rgba(0, 0, 0, 0)')
        await expect(guide).toHaveCSS('outline-style', 'solid')
      }
      if (id === '2026-12-27-galaxies') {
        // The circle at (9,9) reflects edge 16:17 onto 47:48.
        await activate(page.locator('[data-galaxy-edge="16:17"]'))
        await expect(page.locator('[data-galaxy-edge="16:17"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('[data-galaxy-edge="47:48"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
        await activate(undoButton(page))
        await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
        await expect(guide).toBeVisible()
      }
      await activate(other)
      await expect(other).toHaveAttribute('aria-pressed', 'true')
      await expect(guide).toBeVisible()
      expect(await guide.boundingBox()).not.toEqual(box)
      await activate(other)
      await expect(guide).toHaveCount(0)
    }
  })

  test('hint teaches from public clues while the solution asset is blocked', async ({ page }) => {
    await page.route(`**${SOLUTION_PATH}`, route => route.abort())
    await openDaily(page)
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await page.getByRole('button', { name: 'Get an explained hint' }).click()
    await expect(page.locator('.galaxy-hint-panel')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.galaxy-hint-panel')).toContainText('Public-clue hint')
    await expect(page.locator('.galaxy-hint-panel')).toContainText('No solution asset is used')
    await expect(page.locator('[data-hint="target"]')).toBeVisible()
    expect((await storedProgress(page))?.hints).toBe(1)
  })

  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    test(`Dec 26 9x9 teaching proof is highlighted and navigable at ${viewport.width}px`, async ({ page }, info) => {
      const id = '2026-12-26-galaxies'
      await page.setViewportSize(viewport)
      await page.route(`**${BASE}/solutions/galaxies/${id}.json`, route => route.abort())
      await openDaily(page, id)
      await page.getByRole('button', { name: 'Get an explained hint' }).click()
      const panel = page.locator('.galaxy-hint-panel')
      await expect(panel).toContainText('R2C1 touches circle #3')
      await expect(panel).toContainText('R3C1 touches circle #5')
      await expect(panel).toContainText('just one circle')
      await expect(page.locator('[data-galaxy-edge][data-hint="target"]')).toHaveAttribute('data-galaxy-edge', '9:18')
      await expect(page.locator('[data-galaxy-hint-cell][data-hint="support"]')).toHaveCount(2)
      await expect(page.locator('.galaxy-centre.hint-centre.numbered')).toHaveCount(2)
      const summary = panel.locator('.galaxy-hint-summary')
      const status = page.locator('.galaxies-feedback')
      await expect(status).toContainText('Hint open')
      expect(await status.textContent()).not.toBe(await summary.textContent())
      expect(await panel.getAttribute('aria-describedby')).toBe(await summary.getAttribute('id'))
      const readingScroll = await page.evaluate(() => scrollY)
      const details = page.locator('.galaxy-proof-details')
      await details.locator('summary').click()
      await expect(details).toHaveJSProperty('open', true)
      await expect(panel.locator('.galaxy-proof-group')).toHaveCount(3)
      expect(await page.evaluate(() => scrollY)).toBe(readingScroll)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect((await storedProgress(page, id))?.hints).toBe(1)
      if (process.env['GALAXY_SCREENSHOTS']) {
        await panel.evaluate(element => { element.scrollTop = 0 })
        await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-dec26-${viewport.width}-${info.project.name}.png`, scale: 'css' })
      }
    })
  }

  test('Oct 7 competition proof corrects an erroneous wall without solution data', async ({ page }, info) => {
    const id = '2026-10-07-galaxies'
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route(`**${BASE}/solutions/galaxies/${id}.json`, route => route.abort())
    await openDaily(page, id)
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await page.getByRole('button', { name: 'Get an explained hint' }).click()
    const panel = page.locator('.galaxy-hint-panel')
    await expect(panel).toContainText('Erase this wall')
    await expect(panel).toContainText('competing-owner')
    await expect(panel).toContainText('R6C5')
    await expect(panel).toContainText('No solution asset is used')
    await expect(page.locator('[data-galaxy-edge][data-hint="target"]')).toHaveAttribute('data-galaxy-edge', '0:1')
    const details = page.locator('.galaxy-proof-details')
    await details.locator('summary').first().click()
    await expect(details).toHaveJSProperty('open', true)
    await expect(panel.locator('.galaxy-proof-group').filter({ hasText: 'Competing ownership requirements' })).toHaveCount(2)
    await expect(panel.locator('.galaxy-proof-list')).toContainText('clash at R6C5')
    expect((await storedProgress(page, id))?.hints).toBe(1)
    if (process.env['GALAXY_SCREENSHOTS']) {
      await panel.evaluate(element => { element.scrollTop = 0 })
      await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-competition-${info.project.name}.png`, scale: 'css' })
    }
    await page.getByRole('button', { name: 'Apply move' }).click()
    await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'false')
    expect((await storedProgress(page, id))?.hints).toBe(1)
  })

  test('deep proof highlighting remains inspectable in both themes', async ({ page }, info) => {
    const id = '2026-10-07-galaxies'
    await page.route(`**${BASE}/solutions/galaxies/${id}.json`, route => route.abort())
    const phone = info.project.use.hasTouch === true
    const cases = phone
      ? [{ width: 320, height: 400 }, { width: 390, height: 844 }]
      : [{ width: 1280, height: 800 }]
    const activate = async (target: ReturnType<Page['locator']>) => {
      if (phone) await target.tap()
      else await target.click()
    }
    const geometry = () => page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.galaxy-hint-panel')!
      const panelRect = panel.getBoundingClientRect()
      const fixed = getComputedStyle(panel).position === 'fixed'
      const bottom = fixed ? panelRect.top : innerHeight
      const headerBottom = document.querySelector<HTMLElement>('.site-header')?.getBoundingClientRect().bottom ?? 0
      const top = Math.max(8, headerBottom + 8)
      const targets = [...document.querySelectorAll<HTMLElement>(
        '.galaxies-game [data-galaxy-hint-cell][data-hint="support"], .galaxies-game .galaxy-centre.hint-centre',
      )].map(element => element.getBoundingClientRect())
      const toggle = document.querySelector<HTMLElement>('.galaxy-hint-board-toggle')
      return {
        visible: targets.length > 0 && targets.every(rect =>
          rect.top >= top - 2 && rect.bottom <= bottom + 2 && rect.left >= -2 && rect.right <= innerWidth + 2),
        boardView: toggle !== null && toggle.getClientRects().length > 0 && getComputedStyle(toggle).visibility !== 'hidden',
      }
    })

    for (const viewport of cases) for (const theme of ['Light', 'Dark']) {
      await page.setViewportSize(viewport)
      await page.goto(`#/archive/${id}`)
      await page.evaluate(() => localStorage.clear())
      await page.reload()
      await expectDailyReady(page)
      await activate(page.getByRole('button', { name: theme, exact: true }))
      await activate(page.locator('[data-galaxy-edge="0:1"]'))
      await activate(page.getByRole('button', { name: 'Get an explained hint' }))
      const panel = page.locator('.galaxy-hint-panel')
      await expect(panel).toBeVisible()
      await expect(panel).toContainText('No solution asset is used')
      const details = panel.locator('.galaxy-proof-details')
      await activate(details.locator('summary').first())
      await expect(details).toHaveJSProperty('open', true)
      const group = panel.locator('.galaxy-proof-group').nth(viewport.width === 390 ? 60 : 74)
      await group.scrollIntoViewIfNeeded()
      const highlight = group.locator('.galaxy-proof-group-heading .galaxy-proof-highlight')
      await expect(highlight).toHaveCount(1)
      await activate(highlight)
      await expect(highlight).toHaveAttribute('aria-pressed', 'true')
      expect(await highlight.evaluate(element => document.activeElement === element)).toBe(true)
      const panelScroll = await panel.evaluate(element => element.scrollTop)
      await expect(details).toHaveJSProperty('open', true)

      await expect.poll(async () => {
        const current = await geometry()
        return current.visible || current.boardView
      }).toBe(true)
      expect(await panel.evaluate(element => element.scrollTop)).toBe(panelScroll)
      if (process.env['GALAXY_SCREENSHOTS'] && theme === 'Light' && viewport.width === 390 && (await geometry()).visible) {
        await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-highlight-390-${info.project.name}.png`, scale: 'css' })
      }
      if (viewport.width === 320) expect((await geometry()).visible).toBe(false)
      if (!(await geometry()).visible) {
        const toggle = page.locator('.galaxy-hint-board-toggle')
        await expect(toggle).toBeVisible()
        await activate(toggle)
        await expect(panel).toHaveClass(/galaxy-hint-board-view/)
        expect(await toggle.evaluate(element => document.activeElement === element)).toBe(true)
        await expect.poll(async () => (await geometry()).visible).toBe(true)
        expect(await panel.evaluate(element => element.scrollTop)).toBe(panelScroll)
        if (process.env['GALAXY_SCREENSHOTS'] && phone && theme === 'Light') {
          await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-board-view-${viewport.width}-${info.project.name}.png`, scale: 'css' })
        }
        await activate(toggle)
        await expect(panel).not.toHaveClass(/galaxy-hint-board-view/)
        expect(await toggle.evaluate(element => document.activeElement === element)).toBe(true)
        expect(await panel.evaluate(element => element.scrollTop)).toBe(panelScroll)
        await expect(details).toHaveJSProperty('open', true)
        await expect(highlight).toHaveAttribute('aria-pressed', 'true')
      }
      expect((await storedProgress(page, id))?.hints).toBe(1)
      await page.reload()
      await expectDailyReady(page)
      expect((await storedProgress(page, id))?.hints).toBe(1)
      await expect(page.locator('.game-status')).toContainText('Hints used: 1')
    }
  })

  test('check progress reports status without spending a hint', async ({ page }) => {
    await openDaily(page)
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await page.getByRole('button', { name: 'Check progress' }).click()
    await expect(page.locator('.game-check-result')).toBeVisible({ timeout: 10_000 })
    expect((await storedProgress(page))?.hints).toBe(0)
  })

  test('solves and records local stats without a solution asset or leaderboard submission', async ({ page }) => {
    // Read the fixture through the test runner, then deny it to the app.
    const walls = await solutionWalls(page)
    await page.route(`**${SOLUTION_PATH}`, route => route.abort())
    await openDaily(page)
    await drawWalls(page, walls)

    await expect(page.locator('.solved-banner')).toBeVisible({ timeout: 5_000 })
    await expect.poll(() => page.evaluate(() => {
      const raw = localStorage.getItem('daily-puzzles:stats')
      return raw ? (JSON.parse(raw) as unknown[]).length : 0
    })).toBe(1)
    await expect.poll(() => storedProgress(page)).toBeNull()
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('daily-puzzles:stats')!) as unknown[])
    expect(stats[0]).toMatchObject({ id: DAILY_ID, puzzleType: 'galaxies' })
    const keys = await page.evaluate(() => Object.keys(localStorage))
    expect(keys.filter(key => key.includes('leaderboard'))).toEqual([])
  })

  test('missing solution asset leaves Check unavailable without charging a hint', async ({ page }) => {
    await page.route(`**${SOLUTION_PATH}`, route => route.abort())
    await openDaily(page)
    await expectCheckUnavailable(page)
    expect(await cacheEntry(page, SOLUTION_PATH)).toBeNull()
  })

  test('corrupt solution asset is not cached and leaves Check unavailable without charging a hint', async ({ page }) => {
    await page.route(`**${SOLUTION_PATH}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"id":',
    }))
    await openDaily(page)
    await expectCheckUnavailable(page)
    expect(await cacheEntry(page, SOLUTION_PATH)).toBeNull()
  })

  test('cached board and solution genuinely work with no network', async ({ page, context }) => {
    await openDaily(page)
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await expect.poll(() => cacheEntry(page, PUZZLE_PATH)).toMatchObject({ ok: true })
    await expect.poll(() => cacheEntry(page, SOLUTION_PATH)).toMatchObject({ ok: true })
    expect((await cacheEntry(page, PUZZLE_PATH))?.name).toContain('daily-puzzles.puzzles:')
    expect((await cacheEntry(page, SOLUTION_PATH))?.name).toContain('daily-puzzles.galaxy-solutions:')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

    await context.setOffline(true)
    try {
      await page.reload()
      await expectDailyReady(page)
      await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: 'Get an explained hint' }).click()
      await expect(page.locator('.hint-panel')).toBeVisible({ timeout: 10_000 })
      await expect(page.locator('[data-hint="target"]')).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
  })

  test('timer, cancelled gesture and reload preserve the committed attempt', async ({ page }) => {
    await openDaily(page)
    await expect(playTimer(page)).toContainText(/0:0[1-9]/, { timeout: 5_000 })
    await page.locator('[data-galaxy-edge="0:1"]').click()
    const before = await requiredProgress(page)
    expect(before.elapsedMs).toBeGreaterThan(0)

    await page.locator('[data-galaxy-edge="5:6"]').dispatchEvent('pointerdown', {
      pointerId: 42, button: 0, clientX: 0, clientY: 0,
    })
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
    await page.locator('.galaxy-board').dispatchEvent('pointercancel', { pointerId: 42 })
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(1)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))

    const after = await requiredProgress(page)
    expect(after.walls).toEqual(['0:1'])
    expect(after.revision).toBe(before.revision)
    expect(after.savedAt).toBe(before.savedAt)
    expect(after.hints).toBe(before.hints)
    expect(after.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs)

    await page.reload()
    await expectDailyReady(page)
    await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-galaxy-edge="5:6"]')).toHaveAttribute('aria-pressed', 'false')
    expect((await requiredProgress(page)).elapsedMs).toBeGreaterThanOrEqual(after.elapsedMs)
  })

  test('two tabs preserve newer walls when a stale tab blurs', async ({ context }) => {
    const tabA = await context.newPage()
    await openDaily(tabA)
    await tabA.locator('[data-galaxy-edge="0:1"]').click()
    await expect(tabA.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')

    const tabB = await context.newPage()
    await openDaily(tabB)
    await tabB.locator('[data-galaxy-edge="5:6"]').click()
    await expect(tabB.locator('[data-galaxy-edge="5:6"]')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => (await storedProgress(tabB))?.walls).toEqual(['0:1', '5:6'])

    // Tab A still renders only its own wall; its clock flush must not replace
    // the newer board committed by tab B.
    const wallsAfterBlur = await tabA.evaluate((key) => {
      window.dispatchEvent(new Event('blur'))
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as StoredProgress).walls : null
    }, PROGRESS_KEY)
    expect(wallsAfterBlur).toEqual(['0:1', '5:6'])
  })

  test('a solve in one tab is not resurrected by a stale tab blur', async ({ context }) => {
    const tabA = await context.newPage()
    await openDaily(tabA)
    await tabA.locator('[data-galaxy-edge="0:1"]').click()

    const tabB = await context.newPage()
    await openDaily(tabB)
    const walls = await solutionWalls(tabB)
    await resetBoard(tabB)
    await expect(tabB.locator('.galaxy-edge.drawn')).toHaveCount(0)
    await drawWalls(tabB, walls)
    await expect(tabB.locator('.solved-banner')).toBeVisible({ timeout: 5_000 })
    await expect.poll(() => storedProgress(tabB)).toBeNull()

    const afterBlur = await tabA.evaluate((key) => {
      window.dispatchEvent(new Event('blur'))
      return localStorage.getItem(key)
    }, PROGRESS_KEY)
    expect(afterBlur).toBeNull()
  })

  test('notes persist across reload alongside walls', async ({ page }) => {
    await openDaily(page)
    const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })

    // Draw a wall.
    await page.locator('[data-galaxy-edge="0:1"]').click()
    // Add a cross on another edge.
    await mode('Cross out').click()
    await page.locator('[data-galaxy-edge="5:6"]').click()
    // Add ownership marks.
    await mode('Ownership').click()
    await page.getByRole('button', { name: 'Select centre 1', exact: true }).click()
    await page.locator('[data-galaxy-cell="0"]').click()
    // Deselect centre to avoid mirroring on later wall taps.
    await page.getByRole('button', { name: 'Select centre 1', exact: true }).click()

    const before = await requiredProgress(page)
    expect(before.walls).toEqual(['0:1'])
    expect(before.notes?.edges).toEqual(['5:6'])
    expect(before.notes?.cells).toHaveLength(2)

    await page.reload()
    await expectDailyReady(page)
    await expect(page.locator('[data-galaxy-edge="0:1"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)
    await expect(page.locator('.galaxy-cell-note')).toHaveCount(2)

    const after = await requiredProgress(page)
    expect(after.walls).toEqual(['0:1'])
    expect(after.notes?.edges).toEqual(['5:6'])
    expect(after.notes?.cells).toHaveLength(2)
  })

  test('9×9 working notes remain usable on a narrow phone and reload', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 680 })
    await openDaily(page, '2026-09-27-galaxies')
    const tap = async (target: ReturnType<Page['locator']>) => {
      if (info.project.use.hasTouch) await target.tap()
      else await target.click()
    }
    const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
    await tap(mode('Ownership'))
    await tap(page.getByRole('button', { name: 'Select centre 8', exact: true }))
    await tap(page.locator('[data-galaxy-cell="10"]'))
    await expect(page.locator('.galaxy-cell-note[data-cell="10"]')).toHaveAttribute('data-centre-number', '8')
    await expect(page.locator('.galaxy-cell-note[data-cell="51"]')).toHaveAttribute('data-centre-number', '8')
    await tap(mode('Cross out'))
    await tap(page.locator('[data-galaxy-edge="0:1"]'))
    await expect(page.locator('.galaxy-edge-cross[data-edge="0:1"]')).toBeVisible()
    await page.reload()
    await expectDailyReady(page)
    await expect(page.locator('.galaxy-cell-note')).toHaveCount(2)
    await expect(page.locator('.galaxy-edge-cross[data-edge="0:1"]')).toBeVisible()
    await expect(page.locator('.galaxy-centre.numbered[data-centre-number="8"]')).toBeVisible()
  })

  test('drawing a wall clears a contradictory cross in the same saved revision', async ({ page }) => {
    await openDaily(page)
    const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })

    await mode('Cross out').click()
    await page.locator('[data-galaxy-edge="0:1"]').click()
    expect((await requiredProgress(page)).notes?.edges).toEqual(['0:1'])

    await mode('Walls').click()
    await page.locator('[data-galaxy-edge="0:1"]').click()
    const progress = await requiredProgress(page)
    expect(progress.walls).toEqual(['0:1'])
    expect(progress.notes?.edges ?? []).toEqual([])

    // One undo restores the cross and removes the wall.
    await undoButton(page).click()
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
  })

  test('two tabs preserve newer notes when a stale tab blurs', async ({ context }) => {
    const tabA = await context.newPage()
    await openDaily(tabA)
    await tabA.locator('[data-galaxy-edge="0:1"]').click()

    const tabB = await context.newPage()
    await openDaily(tabB)
    const modeB = (name: string) => tabB.locator('.galaxy-mode-picker .tool-option', { hasText: name })
    await modeB('Cross out').click()
    await tabB.locator('[data-galaxy-edge="5:6"]').click()
    await expect.poll(async () => (await storedProgress(tabB))?.notes?.edges).toEqual(['5:6'])

    // Tab A still renders only its own wall; its clock flush must not replace
    // the newer notes committed by tab B.
    const notesAfterBlur = await tabA.evaluate((key) => {
      window.dispatchEvent(new Event('blur'))
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as StoredProgress).notes?.edges : null
    }, PROGRESS_KEY)
    expect(notesAfterBlur).toEqual(['5:6'])
  })

  test('reset clears notes and walls; solve clears everything', async ({ page }) => {
    await openDaily(page)
    const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })

    // Set up walls and notes.
    await page.locator('[data-galaxy-edge="0:1"]').click()
    await mode('Cross out').click()
    await page.locator('[data-galaxy-edge="5:6"]').click()

    // Reset clears both.
    await resetBoard(page)
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(0)
    const afterReset = await requiredProgress(page)
    expect(afterReset.walls).toEqual([])
    expect(afterReset.notes).toBeUndefined()

    // Solve clears the progress key entirely. Switch back to Walls mode first.
    await mode('Walls').click()
    const walls = await solutionWalls(page)
    await drawWalls(page, walls)
    await expect(page.locator('.solved-banner')).toBeVisible({ timeout: 5_000 })
    await expect.poll(() => storedProgress(page)).toBeNull()
  })

  test('erase mode: interior cell note and adjacent edge cross are independently reachable by real pointer', async ({ page }) => {
    for (const id of ['2026-09-26-galaxies', '2026-09-27-galaxies']) {
      await openDaily(page, id)
      const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
      const size = id === '2026-09-26-galaxies' ? 7 : 9

      // Interior cell and its right edge.
      const cell = size * 2 + 2
      const rightEdge = `${cell}:${cell + 1}`

      // Place an ownership note and an edge cross.
      await mode('Ownership').click()
      await page.locator('.galaxy-centre').first().click()
      await page.locator(`[data-galaxy-cell="${cell}"]`).click()
      await page.locator('.galaxy-centre').first().click() // deselect
      await mode('Cross out').click()
      await page.locator(`[data-galaxy-edge="${rightEdge}"]`).click()
      await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)

      // Erase mode: real pointer clicks (with hit-target checks) on each.
      await mode('Erase notes').click()
      await page.locator(`[data-galaxy-cell="${cell}"]`).click()
      await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(0)
      await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)

      await page.locator(`[data-galaxy-edge="${rightEdge}"]`).click()
      await expect(page.locator('.galaxy-edge-cross')).toHaveCount(0)

      // Undo/redo restores and re-erases both.
      await undoButton(page).click()
      await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)
      await undoButton(page).click()
      await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(1)
      await redoButton(page).click()
      await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(0)
      await redoButton(page).click()
      await expect(page.locator('.galaxy-edge-cross')).toHaveCount(0)
    }
  })

  test('mode picker is a board-width tiled surface: equal-width single-line buttons, 4-across when labels fit, 2×2 fallback', async ({ page }) => {
    await openDaily(page)

    // The daily workspace width is min(100%, 38rem, max(19rem, 100svh - 22rem)),
    // so it depends on viewport height as well as width. These cases cover
    // wide/short desktop, iPad, and phone widths in both themes.
    const cases = [
      { width: 1280, height: 800, columns: 4, label: 'desktop' },
      { width: 1280, height: 600, columns: 2, label: 'short desktop (workspace hits 19rem floor)' },
      { width: 768, height: 1024, columns: 4, label: 'iPad portrait' },
      { width: 1024, height: 768, columns: 4, label: 'iPad landscape' },
      { width: 430, height: 932, columns: 4, label: 'large phone' },
      { width: 390, height: 812, columns: 2, label: 'phone 390' },
      { width: 320, height: 680, columns: 2, label: 'phone 320' },
    ]

    for (const theme of ['Light', 'Dark']) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      for (const vp of cases) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        const layout = await measureGalaxyModePicker(page)
        const label = `${theme} ${vp.label} (${vp.width}x${vp.height})`

        expect(layout.matchesToolbar, `${label}: picker width ${layout.pickerWidth} != toolbar ${layout.toolbarWidth}`).toBe(true)
        expect(layout.matchesBoard, `${label}: picker width ${layout.pickerWidth} != board ${layout.boardWidth}`).toBe(true)
        expect(layout.equalWidths, `${label}: option widths ${layout.optionWidths}`).toBe(true)
        expect(layout.allMeet44px, `${label}: option heights ${layout.optionHeights}`).toBe(true)
        expect(layout.singleLine, `${label}: a label wrapped or overflowed its face`).toBe(true)
        expect(layout.columns, `${label}: expected ${vp.columns} columns, got ${layout.columns}`).toBe(vp.columns)
        expect(layout.rows, `${label}: expected ${4 / vp.columns} rows, got ${layout.rows}`).toBe(4 / vp.columns)
        expect(layout.documentOverflow, `${label}: document overflows by ${layout.documentOverflow}px`).toBe(0)
      }
    }
  })
})
