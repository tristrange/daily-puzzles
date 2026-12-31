import { expect, test, type Locator, type Page } from '@playwright/test'
import { cell, checkButton, hintButton, hintPanel, redoButton, resetButton, undoButton } from './helpers'
import boards from '../src/data/queens-challenge-v1.json' with { type: 'json' }
import traces from '../../engine/tests/fixtures/queens-challenges.json' with { type: 'json' }

test.use({ serviceWorkers: 'block' })

const path = '/#/preview/queens/challenges'
const prefix = 'daily-puzzles.queens-challenge.v1.'

async function openChallenge(page: Page, id: string) {
  const picker = page.getByRole('combobox', { name: 'Challenge' })
  await page.goto(`${path}?board=${id}`)
  await expect(picker).toHaveValue(id)
  expect((await picker.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  return { picker }
}

test.beforeEach(async ({ page }) => {
  await page.route(/\/solutions\/|\/rest\/v1\/|\.supabase\.co\//, route => {
    void route.abort()
    throw Error(`Unexpected request to ${route.request().url()}`)
  })
})

test.afterEach(async ({ page }) => {
  const writes = await page.evaluate(key => Object.keys(localStorage)
    .filter(name => name.startsWith('daily-puzzles') && !name.startsWith(key)), prefix)
  expect(writes).toEqual([])
})

for (const { id, size } of boards) {
  test(`${id} saves separately and checks mistakes`, async ({ page, hasTouch }) => {
    test.setTimeout(120_000)
    const press = (target: Locator) => hasTouch ? target.tap() : target.click()
    const { picker } = await openChallenge(page, id)
    const geometry = await page.locator('[role="grid"]').evaluate(el => {
      const cells = [...el.querySelectorAll('[data-cell]')].map(c => c.getBoundingClientRect())
      return {
        cells: cells.length, min: Math.min(...cells.map(c => Math.min(c.width, c.height))),
        fits: cells.every(c => c.left >= 0 && c.right <= innerWidth) && document.documentElement.scrollWidth <= innerWidth,
      }
    })
    expect(geometry.cells).toBe(size * size)
    expect(geometry.min).toBeGreaterThanOrEqual(24)
    expect(geometry.fits).toBe(true)
    console.log(id, page.viewportSize()?.width, geometry.min)

    const last = cell(page, size * size - 1)
    await press(last)
    await expect(last).toHaveAttribute('aria-label', /, marked/)
    await picker.selectOption(boards.find(b => b.id !== id)!.id)
    await expect(page.locator('[aria-label*=", marked"]')).toHaveCount(0)
    await picker.selectOption(id)
    await page.reload()
    await expect(last).toHaveAttribute('aria-label', /, marked/)
    await expect(undoButton(page)).toBeDisabled()
    await press(cell(page, 0))
    await press(cell(page, 0))
    await press(cell(page, 1))
    await press(cell(page, 1))
    await press(checkButton(page))
    await expect(page.locator('.game-check-result')).toContainText('disagrees')
    await press(page.getByRole('button', { name: 'Show the mistake' }))
    await expect(hintPanel(page)).toContainText('Checked against the unique solution')
    await press(page.getByRole('button', { name: 'Apply move' }))
    page.once('dialog', dialog => dialog.accept())
    await press(resetButton(page))
    await expect(last).toHaveAttribute('aria-label', /, empty/)
    await press(undoButton(page))
    await expect(last).toHaveAttribute('aria-label', /, marked/)
    await press(redoButton(page))
    await page.reload()
    await expect(resetButton(page)).toBeDisabled()
    await expect(page.locator('.game-status')).toContainText('Hints used: 1')

    await press(hintButton(page))
    await press(page.getByRole('button', { name: 'Apply move' }))
    await press(checkButton(page))
    await expect(page.locator('.game-check-result')).toContainText('agree with the verified unique solution')
  })

  test(`${id} finishes by public Hint and Apply without Check`, async ({ page, hasTouch }) => {
    test.setTimeout(120_000)
    const press = (target: Locator) => hasTouch ? target.tap() : target.click()
    await openChallenge(page, id)
    const apply = page.getByRole('button', { name: 'Apply move' })
    let triple = false
    const trace = traces[id as keyof typeof traces]
    for (const [index, [rule, target]] of trace.entries()) {
      await press(hintButton(page))
      await expect(hintPanel(page)).toContainText('Deduced from the public rules alone')
      await expect(page.locator('[data-hint="target"]')).toHaveAttribute('data-cell', String(target))
      const inspect = !triple && rule === 'triple'
      if (inspect) {
        triple = true
        await press(hintPanel(page).locator('summary'))
        await expect(hintPanel(page)).toContainText('conflicts with')
        await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await press(hintPanel(page).getByRole('button', { name: /Show hint target/ }))
        await expect(page.locator('[data-hint="target"]')).toBeFocused()
        await expect(page.locator('[data-hint="target"]')).toBeInViewport({ ratio: 1 })
        if (process.env['QUEENS_CAPTURE']) {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
          await page.screenshot({ path: `playwright-results/${id}-${test.info().project.name}.png`, fullPage: true, scale: 'css' })
        }
      }
      await press(apply)
      if (inspect) {
        await page.reload()
        await expect(page.locator('.game-status')).toContainText(`Hints used: ${index + 1}`)
        await expect(undoButton(page)).toBeDisabled()
      }
    }
    expect(triple).toBe(true)
    await expect(page.locator('.game-status')).toContainText(`Hints used: ${trace.length}`)
    await expect(page.locator('.marks-game .status')).toContainText('Preview solved')
    await expect(page.getByRole('button', { name: /share|submit/i })).toHaveCount(0)
    expect(await page.evaluate(key => localStorage.getItem(key), prefix + id)).toBeNull()
  })
}
