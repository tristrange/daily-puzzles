import { expect, test } from '@playwright/test'
import { PUZZLES } from './fixtures/puzzles'
import { cell, hintButton, hintPanel, openPlayablePuzzle, resetBoard } from './helpers'

const families = {
  queens: '.marks-board .board', star: '.marks-board .board', tracks: '.tracks',
  sudoku: '.sudoku-board', killer: '.sudoku-board', trio: '.trio-board',
  tents: '.tents-board-shell', nurikabe: '.nurikabe-board', words: '.word-board',
  enclosure: '.enclosure-board',
}
const previews = {
  sudoku: 'sudoku', killer: 'killer-sudoku', trio: 'trio', tents: 'tents',
  nurikabe: 'nurikabe', words: 'word-paths', enclosure: 'enclosure',
}
const daily = { ...PUZZLES, enclosure: '2026-10-12-enclosure' }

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
      await expect(page.locator('.killer-combinations-toggle')).toHaveCount(family === 'killer' ? 1 : 0)
      const actions = page.locator('.puzzle-actions')
      await expect(actions.locator('.puzzle-rules')).toHaveAttribute('href', /how-to-play#/)
      await expect(actions.locator('.puzzle-link-copy')).toHaveCount(preview ? 0 : 1)
      const learn = preview ? family === 'killer' : !['words', 'enclosure'].includes(family)
      await expect(actions.locator('.puzzle-learn')).toHaveCount(Number(learn))
      if (learn) await expect(actions.locator('.puzzle-learn')).toHaveAttribute('href', /#\/learn\//)
      for (const theme of ['Light', 'Dark']) {
        await page.getByRole('button', { name: theme, exact: true }).click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
        for (const width of [320, 375, 390, 430, 1280]) {
          await page.setViewportSize({ width, height: width === 320 ? 568 : 812 })
          const layout = await page.evaluate(selector => {
            const rect = (query: string) => document.querySelector(query)!.getBoundingClientRect()
            const board = rect(selector)
            const bar = rect('.game-toolbar')
            const buttons = Array.from(document.querySelectorAll('.game-toolbar button'), b => b.getBoundingClientRect())
            return {
              aligned: Math.abs(board.left - bar.left) < 1 && Math.abs(board.right - bar.right) < 1,
              ordered: buttons.every((b, i) => b.width >= 44 && b.height >= 44 && b.left >= bar.left &&
                b.right <= bar.right && (!i || (b.left >= buttons[i-1]!.right && b.top === buttons[0]!.top))),
              below: rect('.puzzle-actions').top >= Math.max(board.bottom,
                ...Array.from(document.querySelectorAll('.sudoku-keypad, .word-selection'), n => n.getBoundingClientRect().bottom)),
              overflow: document.documentElement.scrollWidth - innerWidth,
            }
          }, families[family])
          expect(layout, `${route} ${theme} ${width}`).toEqual({ aligned: true, ordered: true, below: true, overflow: 0 })
        }
      }
      const toggle = page.locator('.game-tools [aria-pressed]')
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
