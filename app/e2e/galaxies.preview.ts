import certificates from '../../conformance/galaxies/certificates.json' with { type: 'json' }
import { expect, test, type Locator } from '@playwright/test'
import { measureGalaxyModePicker } from './helpers'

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
  // The tap pins the symmetry guide; no contextual rule text appears.
  await expect(page.locator('.galaxy-symmetry-guide')).toBeVisible()
  await expect(page.locator('#galaxy-rule')).toHaveCount(0)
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
  await expect(page.locator('.galaxy-hint-panel')).toBeVisible()
  await expect(page.locator('.galaxy-hint-panel')).toContainText('No solution asset is used')
  if (process.env['GALAXY_SCREENSHOTS']) await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}.png`, scale: 'css' })
  await expect(drawn).toHaveCount(2)
})

test('practice Hint teaches a public expandable proof and keeps its visit-local count', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  await page.getByRole('button', { name: 'Hint', exact: true }).tap()
  const panel = page.locator('.galaxy-hint-panel')
  await expect(panel).toContainText('Public-clue hint')
  await expect(panel).toContainText('No solution asset is used')
  await expect(page.locator('[data-galaxy-edge][data-hint="target"]')).toBeVisible()
  await expect(page.locator('[data-galaxy-hint-cell][data-hint="support"]')).toHaveCount(2)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')

  // A mouse preview is independent of the lesson, including in a touch
  // browser context: it must not dismiss the panel or spend another hint.
  const centre = page.locator('.galaxy-centre').first()
  await centre.dispatchEvent('pointerover', { pointerType: 'mouse' })
  await expect(page.locator('.galaxy-symmetry-guide')).toBeVisible()
  await expect(panel).toBeVisible()
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await centre.dispatchEvent('pointerout', { pointerType: 'mouse' })
  await expect(page.locator('.galaxy-symmetry-guide')).toHaveCount(0)
  await expect(panel).toBeVisible()

  const details = page.locator('.galaxy-proof-details')
  await details.locator('summary').tap()
  await expect(details).toHaveJSProperty('open', true)
  await expect(panel.locator('.galaxy-proof-group')).toHaveCount(3)
  if (process.env['GALAXY_SCREENSHOTS']) {
    await panel.evaluate(element => { element.scrollTop = 0 })
    await page.screenshot({ path: `../docs/screenshots/galaxies/teaching-practice-${info.project.name}.png`, scale: 'css' })
  }
  await page.getByRole('button', { name: 'Apply move' }).tap()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
})

for (const mode of ['Ownership', 'Erase notes'] as const) {
  test(`practice show hint target focuses the hinted edge with note cells in ${mode}`, async ({ page }, info) => {
    await page.goto('/#/preview/galaxies')
    await page.getByRole('combobox').selectOption({ label: 'Four corners' })
    const activate = async (target: Locator) => {
      if (info.project.use.hasTouch) await target.tap()
      else await target.click()
    }
    const modeOption = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
    await activate(modeOption('Ownership'))
    await activate(page.getByRole('button', { name: 'Select centre 1', exact: true }))
    await activate(page.locator('[data-galaxy-cell="0"]'))
    await expect(page.locator('.galaxy-cell-note')).toHaveCount(2)
    if (mode === 'Erase notes') await activate(modeOption(mode))
    await activate(page.getByRole('button', { name: 'Hint', exact: true }))

    const target = page.locator('[data-galaxy-edge="1:2"][data-hint="target"]')
    const location = page.locator('.hint-location')
    await expect(target).toBeVisible()
    await expect(location).toBeVisible()
    await expect(page.locator('[data-galaxy-cell]')).toHaveCount(mode === 'Ownership' ? 16 : 2)
    await expect(page.locator('[data-galaxy-cell]').first()).toHaveAttribute('data-galaxy-cell', '0')
    const expectTargetFocus = async () => {
      expect(await page.evaluate(() => ({
        edge: document.activeElement?.getAttribute('data-galaxy-edge'),
        cell: document.activeElement?.getAttribute('data-galaxy-cell'),
      }))).toEqual({ edge: '1:2', cell: null })
      await expect(target).toBeInViewport({ ratio: 1 })
    }

    await activate(location)
    await expectTargetFocus()
    await location.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
    await expect(location).toBeFocused()
    await page.keyboard.press('Enter')
    await expectTargetFocus()
    await expect(page.locator('.galaxy-hint-panel')).toBeVisible()
    await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  })
}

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
  // Hovering a circle previews its symmetry guide — no contextual text.
  await centre.hover()
  await expect(page.locator('.galaxy-symmetry-guide')).toBeVisible()
  await expect(page.locator('#galaxy-rule')).toHaveCount(0)
  await expect(centre).toHaveText('')
  const labels = certificates.find(row => row.name === '7×7 · 02')!.solutions[0]!
  const invalid = await page.locator('.galaxy-edge').evaluateAll((buttons, owners) =>
    buttons.map(b => b.getAttribute('data-galaxy-edge')!).find(id => {
      const [a, b] = id.split(':').map(Number)
      return owners[a!] === owners[b!]
    }), labels)
  await page.locator(`[data-galaxy-edge="${invalid}"]`).tap()
  await expect(page.locator('.galaxy-centre[aria-invalid=true]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(page.locator('.galaxy-centre[aria-invalid=true]')).toHaveCount(0)
})

test('symmetry guide appears on centre tap, updates on change, hides on deselect', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  const guide = page.locator('.galaxy-symmetry-guide')

  // 7×7 board: tap centre, guide appears; tap another, guide moves; tap again, guide hides.
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  await expect(guide).toHaveCount(0)
  const centre1 = page.getByRole('button', { name: 'Select centre 1', exact: true })
  const centre2 = page.getByRole('button', { name: 'Select centre 2', exact: true })
  await centre1.tap()
  await expect(guide).toBeVisible()
  await expect(centre1).toHaveAttribute('aria-pressed', 'true')
  const box1 = (await guide.boundingBox())!
  expect(box1.width).toBeGreaterThan(0)
  expect(box1.height).toBeGreaterThan(0)

  await centre2.tap()
  await expect(guide).toBeVisible()
  await expect(centre1).toHaveAttribute('aria-pressed', 'false')
  await expect(centre2).toHaveAttribute('aria-pressed', 'true')
  const box2 = (await guide.boundingBox())!
  // The guide moved or resized for the new centre.
  expect(box2.x !== box1.x || box2.y !== box1.y || box2.width !== box1.width || box2.height !== box1.height).toBe(true)

  await centre2.tap()
  await expect(guide).toHaveCount(0)
  await expect(centre2).toHaveAttribute('aria-pressed', 'false')

  // 9×9 board: same behavior.
  await page.getByRole('combobox').selectOption({ label: '9×9 · 01' })
  await expect(guide).toHaveCount(0)
  const centre5 = page.getByRole('button', { name: 'Select centre 5', exact: true })
  await centre5.tap()
  await expect(guide).toBeVisible()
  const box9 = (await guide.boundingBox())!
  expect(box9.width).toBeGreaterThan(0)
  expect(box9.height).toBeGreaterThan(0)
  await centre5.tap()
  await expect(guide).toHaveCount(0)

  if (process.env['GALAXY_SCREENSHOTS']) {
    await centre5.tap()
    await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}-symmetry-guide.png`, scale: 'css' })
  }
})

test('symmetry guide pin releases on board edits while mirrored drawing and undo keep working', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const guide = page.locator('.galaxy-symmetry-guide')
  // Stable locator: the accessible name gains ", wall inside galaxy" once
  // the drawn wall turns out to cut through this circle's galaxy.
  const centre = page.locator('.galaxy-centre').first()
  await centre.tap()
  await expect(guide).toBeVisible()

  // Drawing a wall releases the pin, but the selection survives: the
  // mirror is still drawn around the tapped circle.
  const edge = page.locator('[data-galaxy-edge="0:1"]')
  await edge.tap()
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
  await expect(guide).toHaveCount(0)
  await expect(centre).toHaveAttribute('aria-pressed', 'true')

  // Undo and redo never restore the released pin.
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(0)
  await expect(guide).toHaveCount(0)

  await page.getByRole('button', { name: 'Redo last move' }).tap()
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
  await expect(guide).toHaveCount(0)
})

test('symmetry guide is visible in both light and dark themes', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const guide = page.locator('.galaxy-symmetry-guide')
  const centre = page.getByRole('button', { name: 'Select centre 1', exact: true })
  await centre.tap()
  await expect(guide).toBeVisible()

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, theme)
    await expect(guide).toBeVisible()
    const bg = await guide.evaluate((el) => getComputedStyle(el).backgroundColor)
    const outline = await guide.evaluate((el) => getComputedStyle(el).outlineColor)
    // Both themes must produce a non-transparent background tint and outline.
    expect(bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(bg).not.toBe('transparent')
    expect(outline).not.toBe('rgba(0, 0, 0, 0)')
    expect(outline).not.toBe('transparent')
    if (process.env['GALAXY_SCREENSHOTS']) {
      await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}-symmetry-${theme}.png`, scale: 'css' })
    }
  }
})

test('completed-region shading follows drawn walls on the practice boards', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  const name = '7×7 · 01'
  await page.getByRole('combobox').selectOption({ label: name })
  const certificate = certificates.find(entry => entry.name === name)!
  const solution = certificate.solutions[0]! as number[]
  const size = 7
  const owner = solution[0]!
  const regionSize = solution.filter(value => value === owner).length
  // Boundary walls of the galaxy owning cell 0, in the app's edge ids.
  const walls: string[] = []
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const a = r * size + c
    if (c + 1 < size && solution[a] !== solution[a + 1] && (solution[a] === owner || solution[a + 1] === owner)) walls.push(`${a}:${a + 1}`)
    if (r + 1 < size && solution[a] !== solution[a + size] && (solution[a] === owner || solution[a + size] === owner)) walls.push(`${a}:${a + size}`)
  }
  const shaded = page.locator('.galaxy-complete')
  const ownerCells = solution.map((value, cell) => value === owner ? cell : -1).filter(cell => cell >= 0)
  const shadedOwner = () => page.evaluate((owned) => [...document.querySelectorAll('.galaxy-complete')]
    .filter(el => owned.includes(Number(el.getAttribute('data-cell')))).length, ownerCells)
  await expect.poll(shadedOwner).toBe(0)
  for (const wall of walls.slice(0, -1)) await page.locator(`[data-galaxy-edge="${wall}"]`).tap()
  await expect.poll(shadedOwner).toBe(0)
  await page.locator(`[data-galaxy-edge="${walls[walls.length - 1]!}"]`).tap()
  await expect.poll(shadedOwner).toBe(regionSize)
  await expect(shaded).not.toHaveCount(0)
  // The fill is a real painted background in both themes.
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, theme)
    const bg = await shaded.first().evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(bg).not.toBe('transparent')
    if (process.env['GALAXY_SCREENSHOTS']) {
      await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}-complete-region-${theme}.png`, scale: 'css' })
    }
  }
  // Erasing one boundary wall clears the shading.
  await page.locator(`[data-galaxy-edge="${walls[0]!}"]`).tap()
  await expect.poll(shadedOwner).toBe(0)
})

test('note modes: ownership marks mirror, crosses never erase walls, wall clears cross in one undo', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  // The radio inputs are sr-only; click the visible tool-face label instead.
  const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
  const edge = (id: string) => page.locator(`[data-galaxy-edge="${id}"]`)
  const cell = (id: number) => page.locator(`[data-galaxy-cell="${id}"]`)
  const drawn = page.locator('.galaxy-edge.drawn')
  const crosses = page.locator('.galaxy-edge-cross')
  const cellNotes = page.locator('.galaxy-cell-note')

  // Default mode is Walls; the picker is visible and compact.
  await expect(page.getByRole('radio', { name: 'Walls', exact: true })).toBeChecked()
  await expect(mode('Ownership')).toBeVisible()
  await expect(mode('Cross out')).toBeVisible()
  await expect(mode('Erase notes')).toBeVisible()

  // Ownership: select a centre, then tap a cell — the half-turn partner is
  // marked too, as one undoable move.
  await mode('Ownership').click()
  await page.getByRole('button', { name: 'Select centre 1', exact: true }).tap()
  await cell(0).tap()
  await expect(cellNotes).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(cellNotes).toHaveCount(0)
  await page.getByRole('button', { name: 'Redo last move' }).tap()
  await expect(cellNotes).toHaveCount(2)
  // Deselect the centre so later wall taps are not mirrored: the first tap
  // re-pins the still-selected circle, the second toggles it off.
  const centre1 = page.getByRole('button', { name: 'Select centre 1', exact: true })
  await centre1.tap()
  await centre1.tap()
  await expect(centre1).toHaveAttribute('aria-pressed', 'false')

  // Cross out: place a cross on an empty edge.
  await mode('Cross out').click()
  await edge('0:1').tap()
  await expect(crosses).toHaveCount(1)
  await expect(drawn).toHaveCount(0)

  // A cross never removes a wall: draw a wall, then try to cross it.
  await mode('Walls').click()
  await edge('5:6').tap()
  await expect(drawn).toHaveCount(1)
  await mode('Cross out').click()
  await edge('5:6').tap()
  await expect(crosses).toHaveCount(1)
  await expect(drawn).toHaveCount(1)

  // Drawing a wall on a crossed edge clears the cross in the same undo.
  await mode('Walls').click()
  await edge('0:1').tap()
  await expect(drawn).toHaveCount(2)
  await expect(crosses).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo last move' }).tap()
  await expect(drawn).toHaveCount(1)
  await expect(crosses).toHaveCount(1)

  // Erase notes removes notes without touching walls.
  await mode('Erase notes').click()
  await edge('0:1').tap()
  await expect(crosses).toHaveCount(0)
  await expect(drawn).toHaveCount(1)
  await cell(0).tap()
  await expect(cellNotes).toHaveCount(1)
  await expect(drawn).toHaveCount(1)
})

test('note mode picker meets 44px targets and does not shift the board at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const board = page.locator('.galaxy-board')
  const beforeBox = await board.boundingBox()
  for (const name of ['Walls', 'Ownership', 'Cross out', 'Erase notes']) {
    const option = page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
    const box = await option.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
  // Switching modes does not resize or move the board.
  await page.locator('.galaxy-mode-picker .tool-option', { hasText: 'Ownership' }).click()
  const afterBox = await board.boundingBox()
  expect(afterBox!.width).toBeCloseTo(beforeBox!.width, 0)
  expect(afterBox!.height).toBeCloseTo(beforeBox!.height, 0)
  // No horizontal overflow.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('mode picker is a board-width tiled surface: equal-width single-line buttons, 4-across when labels fit, 2×2 fallback', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })

  // (viewport, expected columns): 4-across whenever the longest label fits
  // on one line at its natural size with headroom; 2×2 below the container
  // query breakpoint (23rem) where it would be too tight.
  const cases = [
    { width: 1280, height: 800, columns: 4, label: 'desktop' },
    { width: 1280, height: 600, columns: 4, label: 'short desktop' },
    { width: 768, height: 1024, columns: 4, label: 'iPad portrait' },
    { width: 1024, height: 768, columns: 4, label: 'iPad landscape' },
    { width: 430, height: 932, columns: 4, label: 'large phone' },
    { width: 390, height: 812, columns: 2, label: 'phone 390' },
    { width: 320, height: 640, columns: 2, label: 'phone 320' },
  ]

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, theme)
    for (const vp of cases) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      const layout = await measureGalaxyModePicker(page)
      const label = `${theme} ${vp.label} (${vp.width}x${vp.height})`

      // Outer width matches the toolbar and board exactly.
      expect(layout.matchesToolbar, `${label}: picker width ${layout.pickerWidth} != toolbar ${layout.toolbarWidth}`).toBe(true)
      expect(layout.matchesBoard, `${label}: picker width ${layout.pickerWidth} != board ${layout.boardWidth}`).toBe(true)

      // Equal-width buttons, 44px touch targets, single-line labels.
      expect(layout.equalWidths, `${label}: option widths ${layout.optionWidths}`).toBe(true)
      expect(layout.allMeet44px, `${label}: option heights ${layout.optionHeights}`).toBe(true)
      expect(layout.singleLine, `${label}: a label wrapped or overflowed its face`).toBe(true)

      // Expected column count for this width.
      expect(layout.columns, `${label}: expected ${vp.columns} columns, got ${layout.columns}`).toBe(vp.columns)
      expect(layout.rows, `${label}: expected ${4 / vp.columns} rows, got ${layout.rows}`).toBe(4 / vp.columns)

      // No horizontal document overflow.
      expect(layout.documentOverflow, `${label}: document overflows by ${layout.documentOverflow}px`).toBe(0)
    }
  }
})

test('notes are visible in both light and dark themes', async ({ page }, info) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
  await mode('Cross out').click()
  await page.locator('[data-galaxy-edge="0:1"]').tap()
  await page.locator('[data-galaxy-edge="5:6"]').tap()
  await mode('Ownership').click()
  await page.getByRole('button', { name: 'Select centre 1', exact: true }).tap()
  await page.locator('[data-galaxy-cell="0"]').tap()
  // Deselect (first tap re-pins the still-selected circle, second toggles
  // it off) and draw a wall for a representative screenshot.
  const centre1 = page.getByRole('button', { name: 'Select centre 1', exact: true })
  await centre1.tap()
  await centre1.tap()
  await expect(centre1).toHaveAttribute('aria-pressed', 'false')
  await mode('Walls').click()
  await page.locator('[data-galaxy-edge="2:9"]').tap()

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, theme)
    const cross = page.locator('.galaxy-edge-cross').first()
    await expect(cross).toBeVisible()
    const crossBg = await cross.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)
    expect(crossBg).not.toBe('rgba(0, 0, 0, 0)')
    const note = page.locator('.galaxy-cell-note').first()
    await expect(note).toBeVisible()
    const noteBg = await note.evaluate((el) => getComputedStyle(el, '::after').backgroundColor)
    expect(noteBg).not.toBe('rgba(0, 0, 0, 0)')
    if (process.env['GALAXY_SCREENSHOTS']) {
      await page.screenshot({ path: `../docs/screenshots/galaxies/${info.project.name}-working-notes-${theme}.png`, scale: 'css' })
    }
  }
})

test('keyboard: mode picker radios and cell targets are reachable and operable', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })

  // Arrow-key navigation within the radio group.
  await page.getByRole('radio', { name: 'Walls', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Ownership', exact: true })).toBeChecked()

  // Select a centre, then tab to a cell and mark it with Enter.
  await page.getByRole('button', { name: 'Select centre 1', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.locator('[data-galaxy-cell="0"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.galaxy-cell-note')).toHaveCount(2)

  // Undo button reverts the note placement.
  await page.getByRole('button', { name: 'Undo last move' }).click()
  await expect(page.locator('.galaxy-cell-note')).toHaveCount(0)
})

test('erase mode: interior cell note and adjacent edge cross are independently reachable by real touch', async ({ page }) => {
  for (const board of ['7×7 · 02', '9×9 · 01']) {
    await page.goto('/#/preview/galaxies')
    await page.getByRole('combobox').selectOption({ label: board })
    const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })
    const size = board.startsWith('7') ? 7 : 9

    // Pick an interior cell (not on the board edge) and one of its edges.
    const cell = size * 2 + 2 // row 2, col 2 — interior for both sizes
    const rightEdge = `${cell}:${cell + 1}` // vertical edge on the cell's right

    // Place an ownership note on the cell (partner is auto-marked too).
    await mode('Ownership').click()
    await page.locator('.galaxy-centre').first().tap()
    await page.locator(`[data-galaxy-cell="${cell}"]`).tap()
    // Deselect: the first tap re-pins the still-selected circle, the second
    // toggles it off.
    await page.locator('.galaxy-centre').first().tap()
    await page.locator('.galaxy-centre').first().tap()
    await expect(page.locator('.galaxy-centre').first()).toHaveAttribute('aria-pressed', 'false')
    const notesAfterMark = await page.locator('.galaxy-cell-note').count()
    expect(notesAfterMark).toBeGreaterThanOrEqual(1)

    // Place a cross on the cell's right edge.
    await mode('Cross out').click()
    await page.locator(`[data-galaxy-edge="${rightEdge}"]`).tap()
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)

    // Erase mode: both targets must be independently reachable.
    await mode('Erase notes').click()

    // Real touch tap on the cell note centre erases the note, not the cross.
    // locator.tap() performs Playwright's hit-target check: if an edge
    // diamond covered the cell centre, this would fail or hit the edge.
    await page.locator(`[data-galaxy-cell="${cell}"]`).tap()
    await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(0)
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)

    // Real touch tap on the edge cross midpoint erases the cross.
    await page.locator(`[data-galaxy-edge="${rightEdge}"]`).tap()
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(0)

    // Undo restores the cross, then the note; redo re-erases both.
    await page.getByRole('button', { name: 'Undo last move' }).tap()
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(1)
    await page.getByRole('button', { name: 'Undo last move' }).tap()
    await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(1)
    await page.getByRole('button', { name: 'Redo last move' }).tap()
    await expect(page.locator(`[data-galaxy-cell="${cell}"]`)).toHaveCount(0)
    await page.getByRole('button', { name: 'Redo last move' }).tap()
    await expect(page.locator('.galaxy-edge-cross')).toHaveCount(0)
  }
})

test('erase mode: a cell note under a centre circle remains erasable by real touch', async ({ page }) => {
  await page.goto('/#/preview/galaxies')
  await page.getByRole('combobox').selectOption({ label: '7×7 · 02' })
  const mode = (name: string) => page.locator('.galaxy-mode-picker .tool-option', { hasText: name })

  // Find a centre that sits on a cell centre and compute the covered cell.
  await mode('Ownership').click()
  const found = await page.evaluate(() => {
    const board = document.querySelector<HTMLElement>('.galaxy-board')!
    const size = Number(board.style.getPropertyValue('--size'))
    const centres = [...document.querySelectorAll<HTMLElement>('.galaxy-centre')]
    const boardRect = board.getBoundingClientRect()
    const cellSize = boardRect.width / size
    for (let i = 0; i < centres.length; i++) {
      const rect = centres[i]!.getBoundingClientRect()
      const cx = rect.x + rect.width / 2 - boardRect.left
      const cy = rect.y + rect.height / 2 - boardRect.top
      const col = Math.floor(cx / cellSize)
      const row = Math.floor(cy / cellSize)
      const fx = (cx / cellSize) - col
      const fy = (cy / cellSize) - row
      if (fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.7) return { centreIndex: i, cell: row * size + col }
    }
    return null
  })
  expect(found).not.toBeNull()

  // Select that specific centre via keyboard, then mark the covered cell
  // via keyboard (pointer taps are intercepted by the circle in this mode).
  await page.locator('.galaxy-centre').nth(found!.centreIndex).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.galaxy-centre').nth(found!.centreIndex)).toHaveAttribute('aria-pressed', 'true')
  await page.locator(`[data-galaxy-cell="${found!.cell}"]`).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-galaxy-cell="${found!.cell}"]`)).toHaveAttribute('aria-pressed', 'true')

  // Switch to erase mode. The note under the centre circle must be
  // erasable by a real touch tap — the cell target stacks above the
  // centre button via z-index in erase mode.
  await mode('Erase notes').click()
  await page.locator(`[data-galaxy-cell="${found!.cell}"]`).tap()
  await expect(page.locator(`[data-galaxy-cell="${found!.cell}"]`)).toHaveCount(0)
})
