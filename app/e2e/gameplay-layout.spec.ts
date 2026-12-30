import { expect, test, type Page } from '@playwright/test'
import { PUZZLES } from './fixtures/puzzles'
import { cell, checkButton, hintButton, hintPanel, openPlayablePuzzle, resetBoard } from './helpers'

const families = {
  queens: '.marks-board .board',
  // Star Battle wraps the board in a quota frame holding the live row/column
  // counters; the frame is the column element that aligns with the toolbar.
  star: '.marks-board .quota-frame', tracks: '.tracks',
  sudoku: '.sudoku-board', killer: '.sudoku-board', trio: '.trio-board',
  tents: '.tents-board-shell', nurikabe: '.nurikabe-board', words: '.word-board',
  enclosure: '.enclosure-board',
}
const previews = {
  sudoku: 'sudoku', killer: 'killer-sudoku', trio: 'trio', tents: 'tents',
  nurikabe: 'nurikabe', words: 'word-paths', enclosure: 'enclosure',
}
const daily = { ...PUZZLES, enclosure: '2026-10-12-enclosure' }

/**
 * Layout invariants from docs/app.md#gameplay-layout-and-controls: the board
 * and toolbar share one column, toolbar buttons stay on one line in order at
 * 44 CSS pixels minimum, game-tools buttons keep that minimum inside the same
 * column, help stays below play and the page never scrolls sideways.
 */
async function measureLayout(page: Page, boardSelector: string) {
  return page.evaluate(selector => {
    const rect = (query: string) => document.querySelector(query)!.getBoundingClientRect()
    const board = rect(selector)
    const bar = rect('.game-toolbar')
    const buttons = Array.from(document.querySelectorAll('.game-toolbar button'), b => b.getBoundingClientRect())
    const tools = Array.from(document.querySelectorAll('.game-tools button'), b => b.getBoundingClientRect())
    // When the Sudoku keypad panel sits beside the board (desktop/tablet), its
    // top edge must match the board's top edge. On phones the panel is
    // display:contents (zero rect) or stacked below the board; both skip.
    const controls = document.querySelector('.sudoku-controls')?.getBoundingClientRect()
    const keypadAligned = !controls || (controls.width === 0 && controls.height === 0) ||
      controls.left < board.right || Math.abs(controls.top - board.top) < 1
    // Hint panels must sit directly below the keypad inside the controls
    // column, never in a third grid column beside it. On phones
    // .sudoku-controls is display:contents (zero rect) and the hint is a fixed
    // bottom sheet; both skip.
    const keypad = document.querySelector('.sudoku-keypad')?.getBoundingClientRect()
    const sidePanels = Array.from(
      document.querySelectorAll('.sudoku-side .hint-panel'),
    ).filter(el => getComputedStyle(el).position !== 'fixed')
    const sideBelowKeypad = !keypad || !controls ||
      (controls.width === 0 && controls.height === 0) ||
      sidePanels.every(el => {
        const r = el.getBoundingClientRect()
        if (r.width === 0 && r.height === 0) return true
        return r.top >= keypad.bottom - 1 &&
          r.left >= controls.left - 1 && r.right <= controls.right + 1
      })
    return {
      aligned: Math.abs(board.left - bar.left) < 1 && Math.abs(board.right - bar.right) < 1,
      ordered: buttons.every((b, i) => b.width >= 44 && b.height >= 44 && b.left >= bar.left &&
        b.right <= bar.right && (!i || (b.left >= buttons[i-1]!.right && b.top === buttons[0]!.top))),
      toolsSized: tools.every(b => b.width >= 44 && b.height >= 44 &&
        b.left >= bar.left - 1 && b.right <= bar.right + 1),
      below: rect('.puzzle-actions').top >= Math.max(board.bottom,
        ...Array.from(document.querySelectorAll('.sudoku-keypad, .word-selection'), n => n.getBoundingClientRect().bottom)),
      keypadAligned,
      sideBelowKeypad,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }
  }, boardSelector)
}

function expectLayout(layout: Awaited<ReturnType<typeof measureLayout>>, label: string) {
  expect(layout, label).toEqual({ aligned: true, ordered: true, toolsSized: true, below: true, keypadAligned: true, sideBelowKeypad: true, overflow: 0 })
}

for (const family of Object.keys(families) as (keyof typeof families)[]) {
  test(`${family} gameplay layout and available actions`, async ({ page }) => {
    await openPlayablePuzzle(page, daily[family])
    const routes = ['daily']
    if (family in previews) routes.push(previews[family as keyof typeof previews])
    for (const route of routes) {
      const preview = route !== 'daily'
      if (preview) await page.goto(`/#/preview/${route}`)
      const toolbar = page.locator('.game-toolbar')
      await expect(toolbar).toBeVisible()
      const buttons = toolbar.getByRole('button')
      const expected = ['Undo', 'Redo', 'Reset']
      if (family !== 'enclosure') expected.push('Hint')
      if (!['enclosure', 'words'].includes(family)) expected.push('Check')
      await expect(buttons).toHaveText(expected)
      await expect(toolbar.locator('.game-status > small')).toHaveCount(family === 'enclosure' ? 0 : 1)
      // Killer has one cage inspector tile and no separate Combos button/panel.
      await expect(page.locator('.killer-combinations-toggle, .killer-combinations-panel')).toHaveCount(0)
      await expect(page.locator('.killer-cage-inspector')).toHaveCount(family === 'killer' ? 1 : 0)
      const actions = page.locator('.puzzle-actions')
      await expect(actions.locator('.puzzle-rules')).toHaveAttribute('href', /how-to-play#/)
      await expect(actions.locator('.puzzle-link-copy')).toHaveCount(preview ? 0 : 1)
      // Every family now has a Learn course, so daily puzzles all show the link.
      const learn = preview ? family === 'killer' : true
      await expect(actions.locator('.puzzle-learn')).toHaveCount(Number(learn))
      if (learn) await expect(actions.locator('.puzzle-learn')).toHaveAttribute('href', /#\/learn\//)
      for (const theme of ['Light', 'Dark']) {
        await page.getByRole('button', { name: theme, exact: true }).click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
        for (const width of [320, 375, 390, 430, 768, 1024, 1280]) {
          await page.setViewportSize({ width, height: width === 320 ? 568 : width === 768 ? 1024 : width === 1024 ? 768 : 812 })
          expectLayout(await measureLayout(page, families[family]), `${route} ${theme} ${width}`)
        }
      }
      // Name the exact toggle instead of relying on DOM order: Sudoku and
      // Killer Sudoku carry two pressed toggles (Notes and Digit first),
      // Trio has Notes, and the marks games expose Auto-mark by its class
      // because its accessible name changes with state.
      const toggle = ['sudoku', 'killer', 'trio'].includes(family)
        ? page.locator('.game-tools').getByRole('button', { name: 'Notes', exact: true })
        : page.locator('.game-tools .auto-mark')
      if (['queens', 'star', 'sudoku', 'killer', 'trio'].includes(family)) {
        const before = await toggle.getAttribute('aria-pressed')
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-pressed', String(before !== 'true'))
      }
      const picker = page.locator('.tool-picker')
      if (['tracks', 'trio', 'tents', 'nurikabe'].includes(family)) {
        await picker.locator('label').nth(1).click()
        await expect(picker.locator('input').nth(1)).toBeChecked()
      }
    }
  })
}

test('published puzzle help and sharing remain usable after onboarding', async ({ page }) => {
  await openPlayablePuzzle(page, daily.queens)
  await page.locator('.puzzle-link-copy').click()
  await expect(page.locator('.puzzle-link-share [role=status]')).toHaveText(/copied|ready to copy/i)
  const popup = page.waitForEvent('popup')
  await page.locator('.puzzle-rules').click()
  const rules = await popup
  await expect(rules).toHaveURL(/how-to-play#queens/)
  await rules.close()
  await page.locator('.puzzle-learn').click()
  await expect(page).toHaveURL(/learn\/queens/)
})

test('narrow status retains hints and both clocks after reset', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openPlayablePuzzle(page, daily.queens)
  await hintButton(page).click()
  await hintPanel(page).getByRole('button', { name: 'Dismiss hint' }).click()
  await cell(page, 0).click()
  await resetBoard(page)
  const status = page.locator('.game-status')
  await expect(status).toContainText('Hints used: 1')
  await expect(status.getByRole('timer')).toHaveCount(2)
  expect(await status.evaluate(node => node.getBoundingClientRect().bottom <=
    document.querySelector('.game-buttons')!.getBoundingClientRect().top)).toBe(true)
  await page.reload()
  await expect(status).toContainText('Hints used: 1')
  await expect(status.getByRole('timer')).toHaveCount(2)
})

test('active gameplay states keep controls visible, labelled and aligned', async ({ page }) => {
  // Reduced motion removes the background transition, so the computed-style
  // reads below measure the settled state rather than an animation frame.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openPlayablePuzzle(page, daily.trio)

  const undo = page.getByRole('button', { name: 'Undo last move' })
  const redo = page.getByRole('button', { name: 'Redo last move' })
  const notes = page.locator('.game-tools').getByRole('button', { name: 'Notes', exact: true })

  // An open hint panel keeps the layout intact.
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  expectLayout(await measureLayout(page, '.trio-board'), 'hint open')
  await hintPanel(page).getByRole('button', { name: 'Dismiss hint' }).click()
  await expect(hintPanel(page)).toBeHidden()

  // Undo and Redo enable after a move and walk the history back and forth.
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await page.locator('.trio-picker input[aria-label="Sun"]').check({ force: true })
  await cell(page, 0).click()
  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()
  await undo.click()
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(undo).toBeEnabled()

  // Notes shows a visible pressed state, not only an aria-pressed attribute.
  // The mouse is parked away from the button so hover styles cannot mask it.
  const backgroundOf = () => notes.evaluate(el => getComputedStyle(el).backgroundColor)
  await page.mouse.move(0, 0)
  const unpressed = await backgroundOf()
  await notes.click()
  await expect(notes).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(0, 0)
  expect(await backgroundOf()).not.toBe(unpressed)
  await notes.click()
  await expect(notes).toHaveAttribute('aria-pressed', 'false')

  // A visible Check result keeps the layout intact.
  await checkButton(page).click()
  const result = page.locator('.game-check-result')
  await expect(result).not.toHaveClass(/sr-only/)
  await expect(result).toContainText(/correct|incorrect/i)
  expectLayout(await measureLayout(page, '.trio-board'), 'check result visible')

  // Reset shows both clocks and keeps the layout intact across themes and widths.
  await resetBoard(page)
  await expect(page.locator('.game-status').getByRole('timer')).toHaveCount(2)
  for (const theme of ['Light', 'Dark']) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    for (const width of [320, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : width === 768 ? 1024 : width === 1024 ? 768 : 812 })
      expectLayout(await measureLayout(page, '.trio-board'), `after reset ${theme} ${width}`)
    }
  }
})

test('killer cage inspector keeps controls sized and overflow-free', async ({ page }) => {
  await openPlayablePuzzle(page, daily.killer)
  const inspector = page.locator('.killer-cage-inspector')
  await expect(inspector).toBeVisible()
  const summary = inspector.locator('.killer-cage-inspector-summary')
  const fullSets = inspector.locator('.killer-cage-inspector-sets')
  await expect(fullSets).not.toHaveAttribute('open', '')
  await summary.click()
  await expect(inspector.locator('.killer-cage-inspector-details')).toHaveAttribute('open', '')
  await fullSets.locator('summary').click()
  await expect(fullSets).toHaveAttribute('open', '')
  const combinations = fullSets.locator('.killer-combination')
  await expect(combinations.first()).toBeVisible()

  // Crossing out a combination shows a visible pressed state.
  const first = combinations.first()
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(first).toHaveCSS('text-decoration-line', 'line-through')

  for (const width of [320, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : width === 768 ? 1024 : width === 1024 ? 768 : 812 })
    expectLayout(await measureLayout(page, '.sudoku-board'), `cage inspector open ${width}`)
    const sized = await inspector.locator('summary, button').evaluateAll(controls =>
      controls.every(control => {
        const rect = control.getBoundingClientRect()
        return rect.width >= 44 && rect.height >= 44
      }))
    expect(sized, `inspector controls ${width}`).toBe(true)
  }
})

test('sudoku keypad panel top aligns with board top when side by side', async ({ page }) => {
  // The keypad panel must align with the board's top edge (not the toolbar's)
  // on tablet and desktop, across daily and preview routes, and must stay
  // aligned when the toolbar height changes (hint open, check feedback, reset).
  const sideBySide = [
    { width: 768, height: 1024, label: 'iPad portrait' },
    { width: 1024, height: 768, label: 'iPad landscape' },
    { width: 1280, height: 800, label: 'desktop' },
  ]

  for (const route of ['daily', 'preview']) {
    for (const family of ['sudoku', 'killer'] as const) {
      const id = route === 'daily' ? daily[family] : null
      if (id) await openPlayablePuzzle(page, id)
      else await page.goto(`/#/preview/${family === 'killer' ? 'killer-sudoku' : 'sudoku'}`)
      await expect(page.locator('.sudoku-board')).toBeVisible()

      for (const vp of sideBySide) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        const label = `${family} ${route} ${vp.label}`

        // Baseline: keypad panel top matches board top.
        expectLayout(await measureLayout(page, '.sudoku-board'), `${label} baseline`)

        // Toolbar height grows when Check feedback appears; alignment holds.
        await cell(page, 0).click()
        await page.locator('.sudoku-keypad button').first().click()
        await checkButton(page).click()
        await expect(page.locator('.game-check-result')).not.toHaveClass(/sr-only/)
        expectLayout(await measureLayout(page, '.sudoku-board'), `${label} check feedback`)

        // Toolbar height changes again after Reset; alignment still holds.
        await resetBoard(page)
        expectLayout(await measureLayout(page, '.sudoku-board'), `${label} after reset`)

        // An open hint panel must not break the alignment.
        await hintButton(page).click()
        await expect(hintPanel(page)).toBeVisible()
        expectLayout(await measureLayout(page, '.sudoku-board'), `${label} hint open`)
        await hintPanel(page).getByRole('button', { name: 'Dismiss hint' }).click()
        await expect(hintPanel(page)).toBeHidden()

        // Killer: expanded cage inspector (including Full sets) must not break alignment.
        if (family === 'killer') {
          await cell(page, 0).click()
          const inspector = page.locator('.killer-cage-inspector')
          await expect(inspector).toBeVisible()
          const outer = inspector.locator('.killer-cage-inspector-details')
          if (!(await outer.evaluate((el: HTMLDetailsElement) => el.open))) await inspector.locator('.killer-cage-inspector-summary').click()
          const fullSets = inspector.locator('.killer-cage-inspector-sets')
          if (!(await fullSets.evaluate((el: HTMLDetailsElement) => el.open))) await fullSets.locator('summary').click()
          await expect(fullSets.locator('.killer-combination').first()).toBeVisible()
          expectLayout(await measureLayout(page, '.sudoku-board'), `${label} cage inspector open`)
          await fullSets.locator('summary').click()
          await inspector.locator('.killer-cage-inspector-summary').click()
          await expect(fullSets.locator('.killer-combination').first()).toBeHidden()
        }
      }

      // Narrow phone: keypad stacks below the board (mobile layout preserved).
      await page.setViewportSize({ width: 320, height: 568 })
      expectLayout(await measureLayout(page, '.sudoku-board'), `${family} ${route} phone`)
      const stacked = await page.evaluate(() => {
        const board = document.querySelector('.sudoku-board')!.getBoundingClientRect()
        const keypad = document.querySelector('.sudoku-keypad')!.getBoundingClientRect()
        return keypad.top >= board.bottom
      })
      expect(stacked, `${family} ${route} phone keypad below board`).toBe(true)
    }
  }
})

test('trio lesson notes toggle shows a visible pressed state @smoke', async ({ page }) => {
  // Regression guard for the shared gameplay UI refactor: the lesson Notes
  // toggle sits outside .game-tools, so its pressed style must not depend on
  // that container. Reduced motion removes the background transition so the
  // computed-style reads measure settled values, and the mouse is parked away
  // from the button so hover styles cannot mask the pressed state.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/#/learn/trio/trio-quota-no-three')
  const notes = page.getByRole('button', { name: 'Notes', exact: true })
  await expect(notes).toBeVisible()
  // Lessons start in Notes mode.
  await expect(notes).toHaveAttribute('aria-pressed', 'true')
  const backgroundOf = () => notes.evaluate(el => getComputedStyle(el).backgroundColor)
  await page.mouse.move(0, 0)
  const pressed = await backgroundOf()
  await notes.click()
  await expect(notes).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(0, 0)
  expect(await backgroundOf()).not.toBe(pressed)
  const box = await notes.boundingBox()
  expect(box!.width).toBeGreaterThanOrEqual(44)
  expect(box!.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
