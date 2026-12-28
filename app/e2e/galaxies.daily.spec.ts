import { expect, test, type Locator, type Page } from '@playwright/test'
import { galaxySymmetryBounds, type GalaxyBoard } from '../src/domain/galaxies'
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
  await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
  await dismissOnboarding(page)
}

async function openDaily(page: Page, id = DAILY_ID): Promise<void> {
  await page.goto(`#/archive/${id}`)
  await expectDailyReady(page)
}

/** Public puzzle board (size + centre coordinates) for a daily archive id. */
async function galaxyBoard(page: Page, id: string): Promise<GalaxyBoard> {
  const response = await page.request.get(`${BASE}/puzzles/${id}.json`)
  expect(response.ok()).toBeTruthy()
  const puzzle = (await response.json()) as { board: GalaxyBoard }
  return puzzle.board
}

/** The symmetry guide's geometry in half-cell units, parsed from its inline calc() styles. */
async function guideHalfUnits(
  guide: Locator,
): Promise<{ x: number; y: number; w: number; h: number } | null> {
  try {
    return await guide.evaluate(el => {
      const units = (value: string) => {
        const match = /^calc\(\s*(-?\d+)\s*\*\s*var\(--half\)\s*\)$/.exec(value)
        return match ? Number(match[1]) : null
      }
      const style = (el as HTMLElement).style
      const x = units(style.left)
      const y = units(style.top)
      const w = units(style.width)
      const h = units(style.height)
      return x === null || y === null || w === null || h === null ? null : { x, y, w, h }
    })
  } catch {
    return null
  }
}

/**
 * Assert the guide shows exactly the public symmetry bounds of the given
 * centre, retried through render, and that its visible rectangle is centred
 * on that circle (a centre is always the exact midpoint of its bounds).
 * `centreNumber` is the 1-based circle number from its "Select centre N"
 * label. Normalized half-cell units keep this independent of scroll and theme.
 */
async function expectGuideForCentre(
  guide: Locator,
  circle: Locator,
  board: GalaxyBoard,
  centreNumber: number,
): Promise<void> {
  const [x0, y0, x1, y1] = galaxySymmetryBounds(board.size, board.centres[centreNumber - 1]!)
  await expect.poll(() => guideHalfUnits(guide)).toEqual({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  await expect
    .poll(async () => {
      const guideBox = await guide.boundingBox()
      const circleBox = await circle.boundingBox()
      if (!guideBox || !circleBox) return false
      const dx = Math.abs(guideBox.x + guideBox.width / 2 - (circleBox.x + circleBox.width / 2))
      const dy = Math.abs(guideBox.y + guideBox.height / 2 - (circleBox.y + circleBox.height / 2))
      return dx <= 2 && dy <= 2
    })
    .toBe(true)
}

/** A board-background point whose topmost element is the board itself (no edge diamond or circle there). */
async function boardBackgroundSpot(page: Page): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate(() => {
    const board = document.querySelector('.galaxy-board')!
    const rect = board.getBoundingClientRect()
    for (let fy = 0.05; fy < 1; fy += 0.05) {
      for (let fx = 0.05; fx < 1; fx += 0.05) {
        const x = rect.left + rect.width * fx
        const y = rect.top + rect.height * fy
        if (document.elementFromPoint(x, y) === board) return { x, y }
      }
    }
    return null
  })
  if (!spot) throw new Error('No board background point found')
  return spot
}

/** An unmarked ownership-mode cell whose midpoint hit-tests to the cell button itself (not covered by a circle). */
async function tappableUnmarkedCell(page: Page): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate(() => {
    const marked = new Set([...document.querySelectorAll('.galaxy-cell-note')].map(n => n.getAttribute('data-cell')))
    for (const cell of document.querySelectorAll('[data-galaxy-cell]')) {
      if (marked.has(cell.getAttribute('data-galaxy-cell'))) continue
      const rect = cell.getBoundingClientRect()
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      if (document.elementFromPoint(x, y) === cell) return { x, y }
    }
    return null
  })
  if (!spot) throw new Error('No tappable unmarked cell found')
  return spot
}

/** Click or tap a raw point, matching the project's input modality. */
async function tapPoint(page: Page, isMobile: boolean | undefined, spot: { x: number; y: number }): Promise<void> {
  if (isMobile) await page.touchscreen.tap(spot.x, spot.y)
  else await page.mouse.click(spot.x, spot.y)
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

  test('daily symmetry guide previews on hover, pins on click and releases on board edits', async ({ page, isMobile }) => {
    const activate = async (control: ReturnType<Page['locator']>) => {
      if (isMobile) await control.tap()
      else await control.click()
    }
    // Move the pointer somewhere neutral so a resting hover cannot keep a
    // preview alive on desktop (touch has no hover at all).
    const park = async () => {
      if (!isMobile) await page.locator('h1').hover()
    }
    const guide = page.locator('.galaxy-symmetry-guide')
    for (const [id, first, second] of [
      ['2026-12-27-galaxies', 6, 1],
      ['2026-12-28-galaxies', 1, 2],
    ] as const) {
      await openDaily(page, id)
      await park()
      await expect(guide).toHaveCount(0)
      const board = await galaxyBoard(page, id)
      const centre = page.getByRole('button', { name: `Select centre ${first}`, exact: true })
      const other = page.getByRole('button', { name: `Select centre ${second}`, exact: true })
      if (!isMobile) {
        // Hover previews the guide transiently without selecting anything.
        await centre.hover()
        await expect(guide).toBeVisible()
        await expect(centre).toHaveAttribute('aria-pressed', 'false')
        await expectGuideForCentre(guide, centre, board, first)
        await park()
        await expect(guide).toHaveCount(0)
      }
      await activate(centre)
      await expect(centre).toHaveAttribute('aria-pressed', 'true')
      await expect(guide).toBeVisible()
      await expect(guide).toHaveCSS('pointer-events', 'none')
      await expectGuideForCentre(guide, centre, board, first)
      for (const theme of ['Light', 'Dark']) {
        // The pin survives the pointer leaving the circle for the toolbar.
        await activate(page.getByRole('button', { name: theme, exact: true }))
        await expect(guide).toBeVisible()
        const background = await guide.evaluate(el => getComputedStyle(el).backgroundColor)
        expect(background).not.toBe('rgba(0, 0, 0, 0)')
        await expect(guide).toHaveCSS('outline-style', 'solid')
      }
      if (id === '2026-12-27-galaxies') {
        // The circle at (9,9) reflects edge 16:17 onto 47:48. Editing an
        // edge releases the pin, but the selection survives, so the wall
        // still mirrors around the selected circle.
        await activate(page.locator('[data-galaxy-edge="16:17"]'))
        await expect(page.locator('[data-galaxy-edge="16:17"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('[data-galaxy-edge="47:48"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
        await expect(guide).toHaveCount(0)
        await expect(centre).toHaveAttribute('aria-pressed', 'true')
        await activate(undoButton(page))
        await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
        await expect(guide).toHaveCount(0)
      }
      await activate(other)
      await expect(other).toHaveAttribute('aria-pressed', 'true')
      await expect(guide).toBeVisible()
      // The guide now shows the other circle's exact public bounds, centred
      // on that circle — not the previous circle's rectangle.
      await expectGuideForCentre(guide, other, board, second)
      await activate(other)
      await expect(other).toHaveAttribute('aria-pressed', 'false')
      if (!isMobile) {
        // The pointer still rests on the circle, so hover keeps previewing
        // until it moves away; the released pin does not restore the guide.
        await expect(guide).toBeVisible()
        await expectGuideForCentre(guide, other, board, second)
      }
      await park()
      await expect(guide).toHaveCount(0)
    }
  })

  test('no contextual rule text appears on hover or click, on desktop and mobile', async ({ page, isMobile }) => {
    await openDaily(page)
    const guide = page.locator('.galaxy-symmetry-guide')
    const centre = page.getByRole('button', { name: 'Select centre 1', exact: true })
    // The contextual paragraph is gone; the normal mode hint stays.
    await expect(page.locator('#galaxy-rule')).toHaveCount(0)
    await expect(page.locator('.galaxies-feedback')).toContainText('Tap or drag along edges')
    // The rule text survives only inside the how-to-play details.
    const contextualText = () => page.evaluate(() => {
      const rule = 'The circle is the center of its rotational symmetry'
      return [...document.querySelectorAll('p')].some(p =>
        p.textContent?.includes(rule) && !p.closest('details'))
    })
    expect(await contextualText()).toBe(false)

    if (isMobile) {
      // Touch has no hover: a tap pins the guide and selects the circle.
      await centre.tap()
      await expect(guide).toBeVisible()
      await expect(centre).toHaveAttribute('aria-pressed', 'true')
    } else {
      // Mouse hover previews the guide without selecting or changing text.
      const feedback = page.locator('.galaxies-feedback')
      const before = await feedback.textContent()
      await centre.hover()
      await expect(guide).toBeVisible()
      await expect(centre).toHaveAttribute('aria-pressed', 'false')
      await expect(feedback).toHaveText(before!)
      // Pointer leave clears the preview immediately.
      await page.locator('h1').hover()
      await expect(guide).toHaveCount(0)
      // Clicking pins the guide; moving the pointer away keeps it visible.
      await centre.click()
      await expect(guide).toBeVisible()
      await page.locator('h1').hover()
      await expect(guide).toBeVisible()
      // Clicking the same circle again releases the pin; once the pointer
      // leaves, the guide is gone.
      await centre.click()
      await expect(centre).toHaveAttribute('aria-pressed', 'false')
      await page.locator('h1').hover()
      await expect(guide).toHaveCount(0)
    }
    expect(await contextualText()).toBe(false)
    await expect(page.locator('#galaxy-rule')).toHaveCount(0)
  })

  test('pointer clicks on board background, controls or mode picker dismiss the pin, selection kept', async ({ page, isMobile }) => {
    await openDaily(page)
    const guide = page.locator('.galaxy-symmetry-guide')
    const centre = page.getByRole('button', { name: 'Select centre 1', exact: true })
    const other = page.getByRole('button', { name: 'Select centre 2', exact: true })
    const activate = async (target: ReturnType<Page['locator']>) => {
      if (isMobile) await target.tap()
      else await target.click()
    }
    await activate(centre)
    await expect(guide).toBeVisible()
    await expect(centre).toHaveAttribute('aria-pressed', 'true')

    // Inert board background click releases the pin; selection and board
    // are untouched.
    await tapPoint(page, isMobile, await boardBackgroundSpot(page))
    await expect(guide).toHaveCount(0)
    await expect(centre).toHaveAttribute('aria-pressed', 'true')

    // Switching circles with a real click moves the pin, no premature clear.
    await activate(other)
    await expect(guide).toBeVisible()
    await expect(other).toHaveAttribute('aria-pressed', 'true')
    await expect(centre).toHaveAttribute('aria-pressed', 'false')

    // Toolbar control click dismisses; the control's own action still runs.
    await activate(page.getByRole('button', { name: 'Check progress' }))
    await expect(guide).toHaveCount(0)
    await expect(other).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.game-check-result')).toContainText('No walls are drawn yet')

    // Mode picker click dismisses as well.
    await activate(centre)
    await expect(guide).toBeVisible()
    await activate(page.locator('.galaxy-mode-picker .tool-option', { hasText: 'Cross out' }))
    await expect(guide).toHaveCount(0)
    await expect(centre).toHaveAttribute('aria-pressed', 'true')
  })

  test('clicking the still-selected circle re-pins in one click; mirroring and ownership keep working', async ({ page, isMobile }) => {
    await openDaily(page)
    const guide = page.locator('.galaxy-symmetry-guide')
    const centre = page.getByRole('button', { name: 'Select centre 1', exact: true })
    const activate = async (target: ReturnType<Page['locator']>) => {
      if (isMobile) await target.tap()
      else await target.click()
    }
    // Park the pointer on the heading so guide visibility asserts the pin,
    // not a resting hover preview (touch has no hover at all).
    const park = async () => {
      if (!isMobile) await page.locator('h1').hover()
    }

    // Pin, then dismiss via an inert board background click: the selection
    // is kept but the pin is released.
    await activate(centre)
    await park()
    await expect(guide).toBeVisible()
    await tapPoint(page, isMobile, await boardBackgroundSpot(page))
    await expect(guide).toHaveCount(0)
    await expect(centre).toHaveAttribute('aria-pressed', 'true')

    // One click on the still-selected circle re-pins immediately.
    await activate(centre)
    await park()
    await expect(guide).toBeVisible()
    await expect(centre).toHaveAttribute('aria-pressed', 'true')

    // Mirrored drawing still mirrors around the re-pinned circle (centre 1
    // reflects edge 0:1 onto 2:3 on this board).
    await activate(page.locator('[data-galaxy-edge="0:1"]'))
    await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
    await expect(centre).toHaveAttribute('aria-pressed', 'true')

    // Ownership: notes keep assigning to the selected circle, and clicking
    // the circle re-pins without losing the selection.
    await activate(page.locator('.galaxy-mode-picker .tool-option', { hasText: 'Ownership' }))
    await activate(page.locator('[data-galaxy-cell="0"]'))
    const notes = page.locator('.galaxy-cell-note[data-centre-number="1"]')
    await expect(notes).toHaveCount(2)
    await activate(centre)
    await park()
    await expect(guide).toBeVisible()
    await expect(centre).toHaveAttribute('aria-pressed', 'true')
    await tapPoint(page, isMobile, await tappableUnmarkedCell(page))
    await expect.poll(async () => notes.count()).toBeGreaterThan(2)

    // Toggling the still-pinned circle off keeps the existing deselection.
    await activate(centre)
    await park()
    await expect(guide).toBeVisible()
    await activate(centre)
    await expect(centre).toHaveAttribute('aria-pressed', 'false')
    await park()
    await expect(guide).toHaveCount(0)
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

  test('circle hover preserves the public proof; activation pins and invalidates it separately', async ({ page, isMobile }) => {
    await page.route(`**${SOLUTION_PATH}`, route => route.abort())
    await openDaily(page)
    const activate = async (target: Locator) => {
      if (isMobile) await target.tap()
      else await target.click()
    }
    await activate(page.locator('[data-galaxy-edge="0:1"]'))
    await activate(page.getByRole('button', { name: 'Get an explained hint' }))
    const panel = page.locator('.galaxy-hint-panel')
    const guide = page.locator('.galaxy-symmetry-guide')
    const centre = page.locator('.galaxy-centre').first()
    await expect(panel).toBeVisible()
    await expect.poll(async () => (await storedProgress(page))?.hints).toBe(1)

    if (isMobile) {
      // Touch enter is not hover and must not create a phantom guide or
      // dismiss the lesson.
      await centre.dispatchEvent('pointerover', { pointerType: 'touch' })
      await expect(guide).toHaveCount(0)
      await expect(panel).toBeVisible()
    } else {
      await centre.hover()
      await expect(guide).toBeVisible()
      await expect(panel).toBeVisible()
      await expect.poll(async () => (await storedProgress(page))?.hints).toBe(1)
      await page.locator('h1').hover()
      await expect(guide).toHaveCount(0)
      await expect(panel).toBeVisible()
    }

    // Activation is a distinct action: it pins the guide and invalidates the
    // now-stale proof without spending another hint.
    await activate(centre)
    await expect(panel).toHaveCount(0)
    await expect(centre).toHaveAttribute('aria-pressed', 'true')
    if (!isMobile) await page.locator('h1').hover()
    await expect(guide).toBeVisible()
    await expect.poll(async () => (await storedProgress(page))?.hints).toBe(1)
  })

  for (const mode of ['Ownership', 'Erase notes'] as const) {
    test(`show hint target focuses the hinted edge with note cells in ${mode}`, async ({ page, isMobile }) => {
      await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 })
      await page.route(`**${SOLUTION_PATH}`, route => route.abort())
      await openDaily(page)
      const activate = async (target: Locator) => {
        if (isMobile) await target.tap()
        else await target.click()
      }
      const modeOption = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
      await activate(modeOption('Ownership'))
      await activate(page.getByRole('button', { name: 'Select centre 1', exact: true }))
      await activate(page.locator('[data-galaxy-cell="0"]'))
      await expect(page.locator('.galaxy-cell-note')).toHaveCount(2)
      if (mode === 'Erase notes') await activate(modeOption(mode))
      await activate(page.getByRole('button', { name: 'Get an explained hint' }))

      const target = page.locator('[data-galaxy-edge="1:8"][data-hint="target"]')
      const location = page.locator('.hint-location')
      await expect(target).toBeVisible()
      await expect(location).toBeVisible()
      await expect(page.locator('[data-galaxy-cell]')).toHaveCount(mode === 'Ownership' ? 49 : 2)
      await expect(page.locator('[data-galaxy-cell]').first()).toHaveAttribute('data-galaxy-cell', '0')
      const expectTargetFocus = async () => {
        expect(await page.evaluate(() => ({
          edge: document.activeElement?.getAttribute('data-galaxy-edge'),
          cell: document.activeElement?.getAttribute('data-galaxy-cell'),
        }))).toEqual({ edge: '1:8', cell: null })
        await expect(target).toBeInViewport({ ratio: 1 })
      }

      await activate(location)
      await expectTargetFocus()
      await location.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
      await expect(location).toBeFocused()
      await page.keyboard.press('Enter')
      await expectTargetFocus()
      await expect(page.locator('.galaxy-hint-panel')).toBeVisible()
      expect((await storedProgress(page))?.hints).toBe(1)
    })
  }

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
      const activatePointer = async (target: Locator): Promise<number> => {
        // Sample after Playwright's actionability scrolling, during click
        // capture and before React handles the activation.
        const atClick = panel.evaluate(element => new Promise<number>(resolve => {
          element.addEventListener('click', () => resolve(element.scrollTop), { capture: true, once: true })
        }))
        await activate(target)
        return atClick
      }
      const details = panel.locator('.galaxy-proof-details')
      await activate(details.locator('summary').first())
      await expect(details).toHaveJSProperty('open', true)
      const group = panel.locator('.galaxy-proof-group').nth(viewport.width === 390 ? 60 : 74)
      await group.scrollIntoViewIfNeeded()
      const highlight = group.locator('.galaxy-proof-group-heading .galaxy-proof-highlight')
      await expect(highlight).toHaveCount(1)
      await highlight.scrollIntoViewIfNeeded()
      const panelScroll = await activatePointer(highlight)
      await expect(highlight).toHaveAttribute('aria-pressed', 'true')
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
        const toggleScroll = await activatePointer(toggle)
        await expect(panel).toHaveClass(/galaxy-hint-board-view/)
        await expect(toggle).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await geometry()).visible).toBe(true)
        expect(await panel.evaluate(element => element.scrollTop)).toBe(toggleScroll)
        if (process.env['GALAXY_SCREENSHOTS'] && phone && theme === 'Light') {
          await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-board-view-${viewport.width}-${info.project.name}.png`, scale: 'css' })
        }
        const returnScroll = await activatePointer(toggle)
        await expect(panel).not.toHaveClass(/galaxy-hint-board-view/)
        await expect(toggle).toHaveAttribute('aria-pressed', 'false')
        expect(await panel.evaluate(element => element.scrollTop)).toBe(returnScroll)
        await expect(details).toHaveJSProperty('open', true)
        await expect(highlight).toHaveAttribute('aria-pressed', 'true')
      }

      // WebKit does not consistently focus buttons for pointer/touch input.
      // Keyboard activation has a separate contract: focus and pressed state
      // survive both highlighting and board-view entry/return, without scroll.
      const keyboardScroll = await panel.evaluate(element => element.scrollTop)
      await highlight.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
      await expect(highlight).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(highlight).toHaveAttribute('aria-pressed', 'false')
      await expect(highlight).toBeFocused()
      expect(await panel.evaluate(element => element.scrollTop)).toBe(keyboardScroll)
      await page.keyboard.press('Enter')
      await expect(highlight).toHaveAttribute('aria-pressed', 'true')
      await expect(highlight).toBeFocused()
      await expect(details).toHaveJSProperty('open', true)
      expect(await panel.evaluate(element => element.scrollTop)).toBe(keyboardScroll)
      await expect.poll(async () => {
        const current = await geometry()
        return current.visible || current.boardView
      }).toBe(true)

      const toggle = page.locator('.galaxy-hint-board-toggle')
      if (await toggle.count()) {
        await expect(toggle).toBeVisible()
        await toggle.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
        await expect(toggle).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(toggle).toBeFocused()
        await expect(toggle).toHaveAttribute('aria-pressed', 'true')
        await expect(panel).toHaveClass(/galaxy-hint-board-view/)
        await expect.poll(async () => (await geometry()).visible).toBe(true)
        expect(await panel.evaluate(element => element.scrollTop)).toBe(keyboardScroll)
        await page.keyboard.press('Enter')
        await expect(toggle).toBeFocused()
        await expect(toggle).toHaveAttribute('aria-pressed', 'false')
        await expect(panel).not.toHaveClass(/galaxy-hint-board-view/)
        expect(await panel.evaluate(element => element.scrollTop)).toBe(keyboardScroll)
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
    // Deselect centre to avoid mirroring on later wall taps: the first click
    // re-pins the still-selected circle, the second toggles it off.
    const centre1 = page.getByRole('button', { name: 'Select centre 1', exact: true })
    await centre1.click()
    await centre1.click()
    await expect(centre1).toHaveAttribute('aria-pressed', 'false')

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
      // Deselect: the first click re-pins the still-selected circle, the
      // second toggles it off.
      await page.locator('.galaxy-centre').first().click()
      await page.locator('.galaxy-centre').first().click()
      await expect(page.locator('.galaxy-centre').first()).toHaveAttribute('aria-pressed', 'false')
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
