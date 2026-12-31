import { expect, test, type Locator } from '@playwright/test'
import { cell, hintButton, hintPanel, redoButton, undoButton } from './helpers'

test.use({ serviceWorkers: 'block' })

const challenges = [
  { id: 'nurikabe-preview-v2-1', steps: 73, firstSea: 57 },
  { id: 'nurikabe-preview-v2-2', steps: 73, firstSea: 22 },
  { id: 'nurikabe-preview-v2-3', steps: 71, firstSea: 1 },
]

async function observePreviousBoardSave(oldCell: Locator, legacy: string) {
  // The new board can be visible before the old play clock's cleanup runs.
  // Capture the first successful write after the old board detaches, so a regular
  // clock tick before the switch can't satisfy the wait.
  const exitSave = await oldCell.evaluateHandle((oldCell, key) => {
    const save = { raw: null as string | null }
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      write.call(this, name, value)
      if (this === localStorage && name === key && !oldCell.isConnected) {
        save.raw = value
        Storage.prototype.setItem = write
      }
    }
    return save
  }, legacy)
  return async () => {
    await expect.poll(() => exitSave.jsonValue(), 'Previous board clock cleanup').toEqual({ raw: expect.any(String) })
    const { raw: oldSave } = await exitSave.jsonValue()
    await exitSave.dispose()
    expect(await oldCell.page().evaluate(k => localStorage.getItem(k), legacy)).toBe(oldSave)
    return oldSave
  }
}

for (const family of ['killer-sudoku', 'nurikabe']) {
  test(`${family} unranked playtest saves separately and finishes through public hints`, async ({ page, hasTouch }) => {
    test.setTimeout(90_000)
    const killer = family === 'killer-sudoku'
    const prefix = killer ? 'killer' : 'nurikabe'
    const id = `${prefix}-preview-v1-50014`
    const path = `/#/preview/${family}?board=${id}`
    const key = `daily-puzzles.${killer ? 'sudoku' : 'nurikabe'}-preview.v1.`
    const blocked: string[] = []
    await page.route(/\/solutions\/|\/rest\/v1\/|\.supabase\.co\//, route => {
      blocked.push(route.request().url())
      return route.abort()
    })
    await page.goto(path)
    const picker = page.getByRole('combobox', { name: 'Choose a board' })
    await expect(picker).toHaveValue(id)
    await expect(page.locator('.puzzle-detail')).toContainText('Unranked preview')
    await expect(page.locator('.puzzle-detail')).toContainText('Experimental harder candidate 1')
    expect(await picker.locator('option').evaluateAll(options => options.map(o => o.getAttribute('value'))))
      .toEqual(['1', '2', '3', id, `${prefix}-preview-v1-${killer ? 50025 : 50026}`, `${prefix}-preview-v1-${killer ? 50027 : 50035}`, ...(killer ? [] : challenges.map(board => board.id))])
    const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
      .filter(([k]) => k === 'daily-puzzles:stats' || k.startsWith('daily-puzzles:leaderboard:') || /^daily-puzzles\.(sudoku|nurikabe)\./.test(k))))
    const before = await snapshot()
    const press = (button: Locator) => hasTouch ? button.tap() : button.click()
    const apply = page.getByRole('button', { name: 'Apply move' })
    const target = cell(page, killer ? 45 : 7)
    const placed = killer ? /Row 6, column 1, 1,/ : /Row 2, column 1, Sea/
    await press(hintButton(page))
    await expect(target).toHaveAttribute('data-hint', 'target')
    await expect(hintPanel(page).locator('h2')).toHaveText(killer ? 'Place 1' : 'Shade sea')
    if (killer) {
      await expect(hintPanel(page)).toContainText('22 + 15 + 18 = 55')
      await expect(hintPanel(page)).toContainText('55 − 45 = 10')
      await expect(hintPanel(page)).toContainText('R6C1, R9C4, R9C5 must total 10')
    } else {
      await expect(hintPanel(page)).toContainText('The 1-island is complete')
      await expect(cell(page, 0)).toHaveAttribute('data-hint', 'support')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await press(apply)
    await expect(target).toHaveAttribute('aria-label', placed)
    await press(undoButton(page))
    await expect(target).toHaveAttribute('aria-label', killer ? /, Empty/ : /, Unmarked/)
    await press(redoButton(page))
    await page.reload()
    await expect(target).toHaveAttribute('aria-label', placed)
    await expect(page.locator('.game-status')).toContainText('Hints used: 1')
    await expect(undoButton(page)).toBeDisabled()

    await picker.selectOption('1')
    await expect(page.locator('.puzzle-detail')).toContainText('Preview · Board 1')
    await press(hintButton(page))
    await press(apply)
    const legacy = key + prefix + '-preview-1'
    const previousSave = await observePreviousBoardSave(target, legacy)
    await picker.selectOption(id)
    expect(page.url()).toContain(path)
    await expect(target).toHaveAttribute('aria-label', placed)
    await expect(undoButton(page)).toBeDisabled()
    const oldSave = await previousSave()

    for (let step = 2; step <= (killer ? 79 : 41); step++) {
      await press(hintButton(page))
      if (!killer && step === 21) {
        await expect(cell(page, 22)).toHaveAttribute('data-hint', 'target')
        await expect(hintPanel(page)).toContainText('The highlighted sea cells must connect')
      }
      await press(apply)
    }
    await expect(page.locator(killer ? '.sudoku-feedback' : '.nurikabe-feedback')).toContainText('Solved in')
    expect(await page.evaluate(k => localStorage.getItem(k), key + id)).toBeNull()
    expect(await page.evaluate(k => localStorage.getItem(k), legacy)).toBe(oldSave)
    expect(await snapshot()).toEqual(before)
    expect(blocked).toEqual([])
  })
}

for (const [index, { id, steps, firstSea }] of challenges.entries()) {
  test(`${id} completes through the unranked picker with no answer or results requests`, async ({ page, hasTouch }) => {
    test.setTimeout(90_000)
    const blocked: string[] = []
    await page.route(/\/solutions\/|\/rest\/v1\/|\.supabase\.co\//, route => {
      blocked.push(route.request().url())
      return route.abort()
    })
    await page.goto('/#/how-to-play#nurikabe')
    const press = (button: Locator) => hasTouch ? button.tap() : button.click()
    const apply = page.getByRole('button', { name: 'Apply move' })
    const picker = page.getByRole('combobox', { name: 'Choose a board' })
    const key = 'daily-puzzles.nurikabe-preview.v1.'
    const legacy = key + 'nurikabe-preview-v1-50014'
    await press(page.getByRole('link', { name: 'Try the Nurikabe preview' }))
    await expect(picker).toHaveValue('1')
    await picker.selectOption('nurikabe-preview-v1-50014')
    await press(hintButton(page))
    await press(apply)
    const previousSave = await observePreviousBoardSave(cell(page, 0), legacy)
    await picker.selectOption({ label: `Challenge ${index + 1} · 9×9` })
    await expect(page).toHaveURL(`/#/preview/nurikabe?board=${id}`)
    const oldSave = await previousSave()
    await expect(page.locator('.puzzle-detail')).toContainText('Unranked preview · 9×9')
    await expect(page.locator('.nurikabe-board [data-cell]')).toHaveCount(81)
    await expect(page.locator('.nurikabe-board')).toHaveCSS('touch-action', 'none')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    for (let step = 0; step < steps; step++) {
      await press(hintButton(page))
      await expect(hintPanel(page).locator('li').first()).not.toBeEmpty()
      await expect(hintPanel(page).locator('.hint-supporting')).toHaveCount(0)
      await press(apply)
      if (step === 0) {
        await page.reload()
        await expect(picker).toHaveValue(id)
        await expect(page.locator('.game-status')).toContainText('Hints used: 1')
        await expect(cell(page, firstSea)).toHaveAttribute('data-mark', '1')
        await press(page.getByRole('button', { name: 'Check progress' }))
        await expect(page.getByText('Your sea and land marks agree with the verified unique solution.')).toBeVisible()
      }
    }
    await expect(page.locator('.nurikabe-feedback')).toContainText('Choose another board')
    expect(await page.evaluate(k => localStorage.getItem(k), key + id)).toBeNull()
    expect(await page.evaluate(k => localStorage.getItem(k), legacy)).toBe(oldSave)
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k =>
      k === 'daily-puzzles:stats' || k.startsWith('daily-puzzles:leaderboard:') || k.startsWith('daily-puzzles.nurikabe.v1.')))).toEqual([])
    expect(blocked).toEqual([])
  })
}
