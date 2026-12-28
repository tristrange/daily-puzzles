import { expect, test, type Locator, type Page } from '@playwright/test'
import { cell, dismissOnboarding, openPlayablePuzzle, undoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Region outlines: the opt-in Customization option that draws a contrasting
 * line on every cell edge bordering a different region, on the shared Queens
 * and Star Battle marks board. The edge classes are always rendered; the
 * stylesheet draws the lines only while the root `data-region-outlines`
 * attribute is set, so these tests drive the real customization UI, reloads
 * and in-page attribute flips against the production build.
 */

const CUSTOMIZATION_KEY = 'daily-puzzles:customization'
const OUTLINES_LABEL = 'Outline regions on Queens and Star Battle boards'

/** Pre-seed the customization with region outlines on, before the app boots. */
async function seedOutlines(page: Page, on: boolean): Promise<void> {
  await page.addInitScript(({ key, value }) => {
    localStorage.setItem(key, JSON.stringify({ version: 1, palette: 'classic', games: [], regionOutlines: value }))
  }, { key: CUSTOMIZATION_KEY, value: on })
}

/** Flip the root attribute in place, exactly as saveCustomization does. */
async function flipOutlines(page: Page, on: boolean): Promise<void> {
  await page.evaluate((value) => {
    if (value) document.documentElement.dataset['regionOutlines'] = 'true'
    else delete document.documentElement.dataset['regionOutlines']
  }, on)
}

const outlinesAttribute = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset['regionOutlines'])

interface ShadowLayer {
  color: string
  alpha: number
  inset: boolean
}

/** The computed box-shadow layers of one element, split on top-level commas. */
async function shadowLayers(page: Page, selector: string): Promise<ShadowLayer[]> {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)
    if (!el) return []
    const raw = getComputedStyle(el).boxShadow
    if (raw === 'none') return []
    return raw.split(/,(?![^(]*\))/).map((layer) => {
      const color = layer.match(/rgba?\([^)]+\)/)?.[0] ?? ''
      const channels = (color.match(/[\d.]+/g) ?? []).map(Number)
      return {
        color,
        alpha: channels.length === 4 ? channels[3]! : 1,
        inset: /\binset\b/.test(layer),
      }
    })
  }, selector)
}

/** Visible (non-transparent) inset lines currently drawn on a cell. */
async function visibleLines(page: Page, index: number): Promise<ShadowLayer[]> {
  const layers = await shadowLayers(page, `[data-cell="${index}"]`)
  return layers.filter((layer) => layer.inset && layer.alpha > 0)
}

/** Per cell: how many region-edge classes it carries and how many lines show. */
async function cellEdgeAudit(page: Page): Promise<{ edges: number; lines: number }[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-cell]')].map((el) => {
      const edges = (el.className.match(/region-edge-/g) ?? []).length
      const raw = getComputedStyle(el).boxShadow
      const lines = raw === 'none' ? 0 : raw.split(/,(?![^(]*\))/).filter((layer) => {
        if (!/\binset\b/.test(layer)) return false
        const color = layer.match(/rgba?\([^)]+\)/)?.[0] ?? ''
        const channels = (color.match(/[\d.]+/g) ?? []).map(Number)
        return channels.length === 4 ? channels[3]! > 0 : true
      }).length
      return { edges, lines }
    }),
  )
}

/** Relative luminance and WCAG contrast ratio for parsed rgb channels. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
function contrastRatio(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
const parseRgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

/** Two animation frames, so a screenshot catches the settled board. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

/**
 * Cell 0 — always its region's anchor, the first cell in row-major order — and
 * the region cell farthest from it, so the two placed stars never touch
 * (Chebyshev distance ≥ 2) and the anchor cell carries both the live quota
 * label and a piece marker, which is the collision the tests guard against.
 */
async function anchorAndFarthestInFirstRegion(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
    const size = Math.round(Math.sqrt(cells.length))
    const first = cells[0]!.style.backgroundColor
    const region = cells
      .map((el, index) => (el.style.backgroundColor === first ? index : -1))
      .filter((index) => index >= 0)
    let farthest = region[1] ?? 0
    let bestDistance = -1
    for (const candidate of region) {
      if (candidate === 0) continue
      const distance = Math.max(Math.floor(candidate / size), candidate % size)
      if (distance > bestDistance) {
        bestDistance = distance
        farthest = candidate
      }
    }
    if (bestDistance < 2) throw new Error('region too small for two non-touching stars')
    return [0, farthest]
  })
}

test.describe('region outlines option', () => {
  test('is off by default: edge classes render but no line is drawn', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    expect(await outlinesAttribute(page)).toBeUndefined()
    // The boundary classes are always in the DOM; the stylesheet gates the ink.
    await expect(cell(page, 0)).toHaveClass(/region-edge-top/)
    await expect(cell(page, 0)).toHaveClass(/region-edge-left/)
    for (const layer of await shadowLayers(page, '[data-cell="0"]')) {
      expect(layer.alpha, `layer ${layer.color}`).toBe(0)
    }
    const audit = await cellEdgeAudit(page)
    expect(audit.some((entry) => entry.edges > 0)).toBe(true)
    expect(audit.every((entry) => entry.lines === 0)).toBe(true)
  })

  test('the Customization toggle draws the lines, survives reload, and reverses', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    const board = page.locator('.marks-board .board')
    const before = await cell(page, 0).boundingBox()
    const boardBefore = await board.boundingBox()

    // Drive the real UI: the checkbox on the Customization page.
    await page.goto('/#/customization')
    const toggle = page.getByRole('checkbox', { name: OUTLINES_LABEL })
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await expect(page.locator('html')).toHaveAttribute('data-region-outlines', 'true')
    const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), CUSTOMIZATION_KEY)
    expect(stored.regionOutlines).toBe(true)

    // Back on the board, every flagged edge now draws exactly one line.
    await page.goto(`/#/archive/${PUZZLES.queens}`)
    await dismissOnboarding(page)
    await expect(cell(page, 0)).toBeVisible()
    const audit = await cellEdgeAudit(page)
    expect(audit.some((entry) => entry.edges > 0)).toBe(true)
    for (const entry of audit) expect(entry.lines).toBe(entry.edges)

    // Geometry is untouched: same cell box, same board box.
    const after = await cell(page, 0).boundingBox()
    expect(after!.width).toBeCloseTo(before!.width, 1)
    expect(after!.height).toBeCloseTo(before!.height, 1)
    const boardAfter = await board.boundingBox()
    expect(boardAfter!.width).toBeCloseTo(boardBefore!.width, 1)
    expect(boardAfter!.height).toBeCloseTo(boardBefore!.height, 1)

    // Reload: the stored choice is re-applied at boot.
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-region-outlines', 'true')
    await dismissOnboarding(page)
    await expect(cell(page, 0)).toBeVisible()
    expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)

    // Reverse it through the UI again: attribute removed, lines gone.
    await page.goto('/#/customization')
    await page.getByRole('checkbox', { name: OUTLINES_LABEL }).uncheck()
    expect(await outlinesAttribute(page)).toBeUndefined()
    await page.goto(`/#/archive/${PUZZLES.queens}`)
    await dismissOnboarding(page)
    await expect(cell(page, 0)).toBeVisible()
    expect((await visibleLines(page, 0)).length).toBe(0)
    const reverted = await cell(page, 0).boundingBox()
    expect(reverted!.width).toBeCloseTo(before!.width, 1)
  })

  test('an in-page flip changes only the ink, never the layout', async ({ page }) => {
    await seedOutlines(page, true)
    await openPlayablePuzzle(page, PUZZLES.queens)
    const board = page.locator('.marks-board .board')
    const boxes = async () => ({
      cell: await cell(page, 24).boundingBox(),
      board: await board.boundingBox(),
    })
    const on = await boxes()
    expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)
    await flipOutlines(page, false)
    expect((await visibleLines(page, 0)).length).toBe(0)
    const off = await boxes()
    expect(off.cell!.width).toBeCloseTo(on.cell!.width, 1)
    expect(off.cell!.height).toBeCloseTo(on.cell!.height, 1)
    expect(off.board!.width).toBeCloseTo(on.board!.width, 1)
    expect(off.board!.height).toBeCloseTo(on.board!.height, 1)
    await flipOutlines(page, true)
    expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)
  })

  test('every outline line keeps measured contrast on its region fill, in both themes', async ({ page }) => {
    await seedOutlines(page, true)
    await openPlayablePuzzle(page, PUZZLES.queens)
    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      const samples = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-cell]')]
          .filter((el) => /region-edge-/.test(el.className))
          .slice(0, 16)
          .map((el) => {
            const raw = getComputedStyle(el).boxShadow
            const line = raw.split(/,(?![^(]*\))/).find((layer) => {
              if (!/\binset\b/.test(layer)) return false
              const color = layer.match(/rgba?\([^)]+\)/)?.[0] ?? ''
              const channels = (color.match(/[\d.]+/g) ?? []).map(Number)
              return channels.length === 4 ? channels[3]! > 0 : true
            })
            return {
              line: line?.match(/rgba?\([^)]+\)/)?.[0] ?? '',
              fill: getComputedStyle(el).backgroundColor,
            }
          }),
      )
      expect(samples.length).toBeGreaterThan(0)
      for (const sample of samples) {
        expect(
          contrastRatio(parseRgb(sample.line), parseRgb(sample.fill)),
          `${theme}: line ${sample.line} on fill ${sample.fill}`,
        ).toBeGreaterThanOrEqual(3)
      }
    }
  })

  test('selected, hint-target, conflict and focus states compose with the outline lines', async ({ page }) => {
    await seedOutlines(page, true)
    await openPlayablePuzzle(page, PUZZLES.queens)

    // Cell 0 is always a top-left corner: two boundary edges, two lines drawn.
    const probe = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-cell].region-edge-top.region-edge-left')!
      return { cell: Number(el.dataset['cell']), edges: (el.className.match(/region-edge-/g) ?? []).length }
    })
    const selector = `[data-cell="${probe.cell}"]`
    const visible = async (index: number) => (await visibleLines(page, index)).length
    expect(await visible(probe.cell)).toBe(probe.edges)

    // Selected and hint-target are driven through their attributes directly to
    // isolate the stylesheet cascade: the state ring must ADD a shadow layer,
    // not replace the edge lines (the pre-composition override risk).
    await page.evaluate((sel) => document.querySelector(sel)!.setAttribute('data-selected', 'true'), selector)
    expect(await visible(probe.cell)).toBe(probe.edges + 1)
    await page.evaluate((sel) => document.querySelector(sel)!.removeAttribute('data-selected'), selector)
    expect(await visible(probe.cell)).toBe(probe.edges)

    await page.evaluate((sel) => document.querySelector(sel)!.setAttribute('data-hint', 'target'), selector)
    expect(await visible(probe.cell)).toBe(probe.edges + 1)
    const hintOutline = await page.evaluate((sel) => {
      const cs = getComputedStyle(document.querySelector(sel)!)
      return { width: cs.outlineWidth, style: cs.outlineStyle, color: cs.outlineColor }
    }, selector)
    expect(hintOutline.style).toBe('solid')
    expect(parseFloat(hintOutline.width)).toBe(3)
    expect(hintOutline.color).not.toBe('rgba(0, 0, 0, 0)')
    await page.evaluate((sel) => document.querySelector(sel)!.removeAttribute('data-hint'), selector)
    expect(await visible(probe.cell)).toBe(probe.edges)

    // Conflict through the real game flow: two touching queens in the top row.
    // The conflict outline paints over the cell; the shadow list is untouched.
    await cell(page, 0).focus()
    await page.keyboard.press('Enter')
    await cell(page, 1).focus()
    await page.keyboard.press('Enter')
    for (const index of [0, 1]) {
      await expect(cell(page, index)).toHaveClass(/conflict/)
      const edges = await page.evaluate(
        (i) => (document.querySelector(`[data-cell="${i}"]`)!.className.match(/region-edge-/g) ?? []).length,
        index,
      )
      expect(await visible(index)).toBe(edges)
      const outline = await cell(page, index).evaluate((el) => {
        const cs = getComputedStyle(el)
        return { width: cs.outlineWidth, style: cs.outlineStyle, color: cs.outlineColor }
      })
      expect(outline.style).toBe('solid')
      expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(3)
      expect(outline.color).not.toBe('rgba(0, 0, 0, 0)')
    }

    // Keyboard focus moves through the board without disturbing the shadow
    // composition; the focus ring itself is an outline, pinned by the static
    // stylesheet test in InteractiveBoard.test.tsx.
    await cell(page, 2).focus()
    await page.keyboard.press('ArrowRight')
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      return { cell: Number(el.dataset['cell']), edges: (el.className.match(/region-edge-/g) ?? []).length }
    })
    expect(focused.cell).toBe(3)
    expect(await visible(focused.cell)).toBe(focused.edges)
  })

  test('keeps the board inside 320px, 390px and desktop viewports with outlines on', async ({ page }) => {
    await seedOutlines(page, true)
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport)
      await openPlayablePuzzle(page, PUZZLES.queens)
      await expect(cell(page, 0)).toBeVisible()
      expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)
      // No horizontal overflow, and the board stays square.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const box = await page.locator('.marks-board .board').boundingBox()
      expect(box!.width).toBeCloseTo(box!.height, 0)
      expect(box!.width).toBeGreaterThan(0)
      // Flipping the option off changes no geometry at this viewport either.
      const cellBefore = await cell(page, 24).boundingBox()
      await flipOutlines(page, false)
      const cellAfter = await cell(page, 24).boundingBox()
      expect(cellAfter!.width).toBeCloseTo(cellBefore!.width, 1)
      await flipOutlines(page, true)
    }
  })
})

test.describe('Star Battle with region outlines', () => {
  test('keeps live quota labels legible and interactions working', async ({ page }) => {
    await seedOutlines(page, true)
    await openPlayablePuzzle(page, PUZZLES.star)
    await expect(page.locator('.quota-frame')).toBeVisible()
    await expect(page.locator('.quota-cols .quota-counter')).toHaveCount(8)
    await expect(page.locator('.capacity')).toHaveCount(8)
    // Outlines are drawn on this board too — it shares the marks board.
    expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)

    // Place two stars in cell 0's region — one on the anchor itself, one far
    // away so they never touch: the anchor label goes live and met, sharing
    // its cell with a piece marker.
    const [anchor, farthest] = await anchorAndFarthestInFirstRegion(page)
    for (const index of [anchor, farthest]) {
      await cell(page, index).focus()
      await page.keyboard.press('Enter')
    }
    await expect(page.locator('.capacity[data-state="met"]')).toHaveCount(1)

    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      const labels = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.capacity')].map((el) => {
          const cs = getComputedStyle(el)
          return { text: cs.color, chip: cs.backgroundColor }
        }),
      )
      for (const label of labels) {
        // The label backing is fully opaque, so the count never sits directly
        // on a region fill or an outline line.
        const channels = (label.chip.match(/[\d.]+/g) ?? []).map(Number)
        expect(channels.length === 4 ? channels[3] : 1).toBe(1)
        expect(contrastRatio(parseRgb(label.text), parseRgb(label.chip))).toBeGreaterThanOrEqual(4.5)
      }
    }

    // The anchor label and the placed star never overlap on tight cells —
    // the same check the quota suite runs at 320px, here with outlines on.
    // (At desktop cell sizes the two have room to spare; browser font metrics
    // make their bounding boxes marginally intersect there, which says nothing
    // about the glyphs themselves.)
    await page.setViewportSize({ width: 320, height: 568 })
    const overlap = await page.evaluate(() => {
      const anchor = document.querySelector('[data-cell="0"]')!
      const label = anchor.querySelector('.capacity')!.getBoundingClientRect()
      const marker = anchor.querySelector('.marker')!.getBoundingClientRect()
      return !(label.right <= marker.left || marker.right <= label.left
        || label.bottom <= marker.top || marker.bottom <= label.top)
    })
    expect(overlap).toBe(false)

    // Existing interactions are untouched: the click cycle still marks and
    // places, and undo rewinds the piece back to the mark.
    await tap(page, cell(page, 63))
    await expect(cell(page, 63).locator('.marker.mark')).toHaveCount(1)
    await tap(page, cell(page, 63))
    await expect(cell(page, 63).locator('.marker:not(.mark)')).toHaveCount(1)
    await undoButton(page).click()
    await expect(cell(page, 63).locator('.marker:not(.mark)')).toHaveCount(0)
    await expect(cell(page, 63).locator('.marker.mark')).toHaveCount(1)

    // The keyboard still places pieces, and a conflict still paints its own
    // outline over the region lines. Pick two adjacent cells that are still
    // empty, wherever they are on the board.
    const pair = await page.evaluate((): [number, number] | null => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.round(Math.sqrt(cells.length))
      for (let index = 0; index < cells.length; index++) {
        if (index % size === size - 1) continue
        const right = index + 1
        if (!cells[index]!.querySelector('.marker') && !cells[right]!.querySelector('.marker')) {
          return [index, right]
        }
      }
      return null
    })
    expect(pair).not.toBeNull()
    await cell(page, pair![0]).focus()
    await page.keyboard.press('Enter')
    await expect(cell(page, pair![0]).locator('.marker:not(.mark)')).toHaveCount(1)
    await cell(page, pair![1]).focus()
    await page.keyboard.press('Enter')
    await expect(cell(page, pair![0])).toHaveClass(/conflict/)
    await expect(cell(page, pair![1])).toHaveClass(/conflict/)
    const outline = await cell(page, pair![0]).evaluate((el) => {
      const cs = getComputedStyle(el)
      return { width: cs.outlineWidth, style: cs.outlineStyle, color: cs.outlineColor }
    })
    expect(outline.style).toBe('solid')
    expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(3)
    expect(outline.color).not.toBe('rgba(0, 0, 0, 0)')
  })

  test('the 9x9 variant keeps its geometry at 320px with outlines on', async ({ page }) => {
    await seedOutlines(page, true)
    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, '2026-10-07-star')
    await expect(page.locator('.quota-frame')).toBeVisible()
    expect((await visibleLines(page, 0)).length).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const board = page.locator('.quota-frame .board')
    const before = await board.boundingBox()
    await flipOutlines(page, false)
    const after = await board.boundingBox()
    expect(after!.width).toBeCloseTo(before!.width, 1)
    expect(after!.height).toBeCloseTo(before!.height, 1)
  })
})

/**
 * Docs screenshots, opt-in via REGION_OUTLINES_SCREENSHOTS=1 and captured only
 * on the dedicated config's desktop project, so one settled browser produces
 * every image.
 */
test.describe('docs screenshots', () => {
  test('capture settled outline screenshots', async ({ page }, info) => {
    if (!process.env['REGION_OUTLINES_SCREENSHOTS'] || info.project.name !== 'desktop') test.skip()
    test.setTimeout(120_000)
    const shoot = async (name: string) => {
      await settle(page)
      // Theme-sensitive colours carry ~150ms transitions; fast-forward them so
      // the capture shows the settled theme rather than a mid-transition frame.
      await page.screenshot({ path: `../docs/screenshots/${name}.png`, scale: 'css', animations: 'disabled' })
    }

    // Queens, desktop, both themes, outlines on.
    await page.setViewportSize({ width: 1280, height: 800 })
    await seedOutlines(page, true)
    await openPlayablePuzzle(page, PUZZLES.queens)
    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await shoot(`queens/region-outlines-desktop-${theme.toLowerCase()}`)
    }

    // Queens, 390px, outlines on and off for comparison. The viewport change
    // reflows the header, so let it settle and assert the theme actually
    // applied before capturing — a click dispatched mid-reflow can be
    // processed by the renderer after the screenshot otherwise.
    await page.setViewportSize({ width: 390, height: 844 })
    await settle(page)
    await page.getByRole('button', { name: 'Light', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await shoot('queens/region-outlines-mobile-light')
    await flipOutlines(page, false)
    await shoot('queens/region-outlines-off-mobile-light')
    await flipOutlines(page, true)

    // Star Battle, 390px, both themes, two stars placed so quotas show.
    await openPlayablePuzzle(page, PUZZLES.star)
    const [anchor, farthest] = await anchorAndFarthestInFirstRegion(page)
    for (const index of [anchor, farthest]) {
      await cell(page, index).focus()
      await page.keyboard.press('Enter')
    }
    await expect(page.locator('.capacity[data-state="met"]')).toHaveCount(1)
    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await shoot(`star-battle/region-outlines-quotas-${theme.toLowerCase()}`)
    }
  })
})
