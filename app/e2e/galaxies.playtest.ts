import { expect, test } from '@playwright/test'
import { isolateDaily } from './galaxyDaily'

test.use({ serviceWorkers: 'block' })

test('unranked Galaxies playtest uses the live tools and public lessons in isolation', async ({ page, context, baseURL, isMobile }) => {
  await isolateDaily(context, baseURL!)
  const forbidden: string[] = []
  page.on('request', request => {
    if (/\/solutions\/|\/puzzles\/|\/rest\/v1\//.test(request.url()) || request.method() !== 'GET') {
      forbidden.push(request.url())
    }
  })
  await page.route('**/solutions/**', route => route.abort())
  await page.goto('#/preview/galaxies/experimental?board=galaxies-preview-v1-03')
  const picker = page.getByRole('combobox', { name: 'Preview' })
  await expect(picker).toHaveValue('galaxies-preview-v1-03')
  await expect(page.locator('.galaxy-centre')).toHaveCount(13)
  await expect(page.locator('.puzzle-detail')).toContainText('Unranked')
  await picker.selectOption('galaxies-preview-v1-01')
  await expect(page).toHaveURL(/board=galaxies-preview-v1-01$/)
  await expect(page.locator('.galaxy-centre')).toHaveCount(12)
  const fits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const board = await page.locator('.galaxy-board').boundingBox()
    expect(board!.x).toBeGreaterThanOrEqual(0)
    expect(board!.x + board!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
  await fits()
  const guide = page.locator('.galaxy-symmetry-guide')
  const circle = page.locator('.galaxy-centre').first()
  if (isMobile) {
    await circle.tap()
  } else {
    await circle.hover()
    await expect(guide).toBeVisible()
    await expect(circle).toHaveAttribute('aria-pressed', 'false')
    await page.mouse.move(0, 0)
    await expect(guide).toHaveCount(0)
    await circle.click()
    await page.mouse.move(0, 0)
  }
  await expect(circle).toHaveAttribute('aria-pressed', 'true')
  await expect(guide).toBeVisible()
  for (const mode of ['Ownership', 'Cross out', 'Erase notes', 'Walls']) {
    await page.locator('.galaxy-mode-picker label').filter({ hasText: mode }).click()
    await expect(page.getByRole('radio', { name: mode })).toBeChecked()
    await expect(page.locator('.galaxy-mode-picker input:checked')).toHaveCount(1)
  }
  await expect(guide).toHaveCount(0)
  const hint = page.getByRole('button', { name: 'Get an explained hint' })
  const apply = page.getByRole('button', { name: 'Apply move' })
  const drawn = page.locator('.galaxy-edge.drawn')
  await hint.click()
  await expect(page.locator('.galaxy-hint-summary')).toContainText(/R\dC\d/)
  await expect(page.locator('.galaxy-edge[data-hint="target"]')).toHaveCount(1)
  await page.locator('.galaxy-proof-details summary').first().click()
  await expect(page.locator('.galaxy-proof-group').first()).toBeVisible()
  await fits()
  await apply.click()
  await expect(drawn).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo last move' }).click()
  await expect(drawn).toHaveCount(0)
  await page.getByRole('button', { name: 'Redo last move' }).click()
  await page.reload()
  await expect(drawn).toHaveCount(1)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await expect(page.getByRole('button', { name: 'Undo last move' })).toBeDisabled()
  await page.getByRole('button', { name: 'Check progress' }).click()
  await expect(page.locator('.game-check-result')).toContainText('Correct so far')
  await fits()
  // Finish via the same two actions without waiting for pointer travel on every draw.
  for (let count = 1; count < 64; count++) {
    await hint.evaluate(button => (button as HTMLButtonElement).click())
    await apply.evaluate(button => (button as HTMLButtonElement).click())
  }
  await expect(page.locator('.galaxies-feedback.solved')).toContainText('64 hints')
  await expect(page.locator('.solved-panel')).toHaveCount(0)
  expect(forbidden).toEqual([])
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('daily-puzzles')))).toEqual([])
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name))).not.toContain('daily-puzzles.galaxies')
})
