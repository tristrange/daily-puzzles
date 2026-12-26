import certificates from '../../conformance/galaxies/certificates.json' with { type: 'json' }
import { expect, test } from '@playwright/test'

test('two-edge strokes, mirrored erase, cancellation, keyboard and whole-board drawing', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '9×9 · 01' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const centre = button('Select centre 5')
  const edge = (id: string) => page.locator(`[data-galaxy-edge="${id}"]`)
  const drawn = page.locator('.galaxy-edge.drawn')
  const viewport = page.locator('.galaxy-viewport')
  const toolbar = page.locator('.game-toolbar')
  await centre.tap()
  await expect(centre).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/The circle is the center/)).toBeVisible()
  expect((await viewport.boundingBox())!.width).toBeCloseTo((await toolbar.boundingBox())!.width)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const first = edge('0:9')
  const box = (await first.boundingBox())!
  const step = (await edge('1:10').boundingBox())!.x - box.x
  await expect(page.locator('.galaxy-board')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: /^(Draw|Pan|Overview|Check)$/ })).toHaveCount(0)
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const drag = async () => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + step, y, { steps: 8 })
    await page.mouse.up()
  }
  await drag()
  await expect(drawn).toHaveCount(4)
  for (const id of ['0:9', '1:10', '9:18', '10:19']) await expect(edge(id)).toHaveAttribute('aria-pressed', 'true')
  await button('Undo last move').tap()
  await expect(drawn).toHaveCount(0)
  await button('Redo last move').tap()
  await drag()
  await expect(drawn).toHaveCount(0)
  await button('Undo last move').tap()
  await expect(drawn).toHaveCount(4)
  await first.tap()
  await expect(drawn).toHaveCount(2)
  await first.press('Space')
  await expect(drawn).toHaveCount(4)
  await first.press('Enter')
  await expect(drawn).toHaveCount(2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(drawn).toHaveCount(4)
  await first.dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  await expect(drawn).toHaveCount(2)
  await button('Hint').tap()
  await expect(page.locator('.hinted')).toHaveCount(1)
  if (process.env['GALAXY_SCREENSHOTS']) await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}.png`, scale: 'css' })
  await expect(drawn).toHaveCount(2)
})

test('touch stroke on a narrow phone', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Touch injection uses the Chromium protocol')
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '9×9 · 01' })
  await page.getByRole('button', { name: 'Select centre 5', exact: true }).tap()
  const session = await page.context().newCDPSession(page)
  const box = (await page.locator('[data-galaxy-edge="0:9"]').boundingBox())!
  const swipe = async (from: number, to: number) => {
    const y = box.y + box.height / 2
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(box.x + box.width / 2, box.x + box.width * 1.5)
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(4)
})

test('finish a certified board through the editable controls', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  const board = certificates.find(row => row.name === '7×7 · 08')!
  await page.getByRole('combobox').selectOption({ label: board.name })
  const solution = board.solutions[0]!
  for (const [i, owner] of solution.entries()) {
    for (const j of [i + 1, i + 7]) {
      if (j >= solution.length || (j === i + 1 && j % 7 === 0) || solution[j] === owner) continue
      await page.locator(`[data-galaxy-edge="${i}:${j}"]`).press('Enter')
    }
  }
  await expect(page.locator('.galaxy-preview').getByRole('status')).toContainText('Solved!')
})

test('centre feedback follows incorrect walls and clears on undo', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const centre = page.locator('.galaxy-centre').first()
  await centre.hover()
  await expect(page.locator('#galaxy-rule')).toBeVisible()
  await expect(centre).toHaveText('')
  const labels = certificates.find(row => row.name === '7×7 · 02')!.solutions[0]!
  const invalid = await page.locator('.galaxy-edge').evaluateAll((buttons, owners) =>
    buttons.map(b => b.getAttribute('data-galaxy-edge')!).find(id => {
      const [a, b] = id.split(':').map(Number)
      return owners[a!] === owners[b!]
    }), labels)
  await page.locator(`[data-galaxy-edge="${invalid}"]`).tap()
  await expect(page.locator('.galaxy-centre[aria-invalid=true]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Hint', exact: true }).tap()
  await expect(page.locator('.hinted')).toHaveAttribute('data-galaxy-edge', invalid!)
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(page.locator('.galaxy-centre[aria-invalid=true]')).toHaveCount(0)
})
