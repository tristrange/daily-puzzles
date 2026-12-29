import { expect, test, type Page } from '@playwright/test'

/**
 * Beginner Sudoku placement lessons (naked singles, hidden singles) use the
 * production SudokuBoard with a digit-placement interaction instead of the
 * candidate-toggling used by elimination lessons.
 *
 * Fixture facts are certified in src/domain/sudokuBeginnerLessons.test.ts and
 * engine/tests/test_sudoku_beginner_lessons.py:
 * - naked-singles: target cell 0 (R1C1), answer 1; peers show the other 8 digits.
 * - naked-singles-2: target cell 44 (R5C9), answer 2.
 * - hidden-singles-2: target cell 70 (R8C8), answer 8 in Column 8, notes 1,2,6,8.
 */

const STORAGE_KEY = 'daily-puzzles:sudoku-lessons:v1'
const ALL_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

const GUIDED_NAKED = { id: 'naked-singles', cell: 0, digit: 1 }
const PRACTICE_NAKED = {
  id: 'naked-singles-2',
  cell: 44,
  digit: 2,
  supportCount: 20,
  cue: 'One cell has only one possible digit. Check the outlined cell\'s row, column and box to find which digit is missing.',
} as const
const PRACTICE_HIDDEN = {
  id: 'hidden-singles-2',
  cell: 70,
  digit: 8,
  supportCount: 8,
  cue: 'One digit in the outlined cell\'s row, column or box has only one possible position. Which digit must go there?',
} as const

const feedback = (page: Page) => page.locator('.lesson-feedback')
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)
const target = (page: Page) => page.locator('[data-hint="target"]')

/** Independent public geometry: the 20 peers of a cell (row, column and box). */
function peersOf(cell: number): Set<number> {
  const row = Math.floor(cell / 9)
  const column = cell % 9
  const top = Math.floor(row / 3) * 3
  const left = Math.floor(column / 3) * 3
  const peers = new Set<number>()
  for (let i = 0; i < 9; i++) {
    peers.add(row * 9 + i)
    peers.add(i * 9 + column)
  }
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) peers.add((top + r) * 9 + left + c)
  }
  peers.delete(cell)
  return peers
}

/** Independent public geometry: the 9 cells of a column. */
function columnCells(cell: number): number[] {
  const column = cell % 9
  return Array.from({ length: 9 }, (_, row) => row * 9 + column)
}

/** Visible board state read from the rendered production board (not app state). */
async function visibleCell(page: Page, cell: number) {
  return page.locator(`[data-cell="${cell}"]`).evaluate(element => ({
    value: element.querySelector('.sudoku-value')?.textContent?.trim() ?? '',
    notes: [...element.querySelectorAll('.sudoku-notes-row span')]
      .map(span => span.textContent?.trim() ?? '')
      .filter(Boolean),
    label: element.getAttribute('aria-label') ?? '',
  }))
}

async function expectNineDigitButtons(page: Page) {
  const buttons = page.locator('.lesson-candidates button')
  await expect(buttons).toHaveCount(9)
  for (const digit of ALL_DIGITS) {
    const button = page.getByRole('button', { name: `Place ${digit}`, exact: true })
    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute('aria-pressed', /true|false/)
  }
}

for (const [width, height] of [[320, 740], [390, 844], [1024, 768], [1280, 900]] as const) {
  for (const [id, title] of [['naked-singles', 'Naked singles'], ['hidden-singles', 'Hidden singles']] as const) {
    test(`${title} placement lesson lays out at ${width}px${width === 1024 ? ' @smoke' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(`/#/learn/sudoku/${id}`)
      await expect(page.locator('h1')).toHaveText(title)
      // The production board renders all 81 cells and outlines one target.
      await expect(page.locator('[role="gridcell"]')).toHaveCount(81)
      await expect(target(page)).toHaveCount(1)
      // The digit pad offers all nine digits like the production number picker.
      await expectNineDigitButtons(page)
      // Board and task do not overflow horizontally.
      const overflow = await page.evaluate(() => {
        const workspace = document.querySelector('.lesson-workspace')!
        return workspace.scrollWidth > workspace.clientWidth + 1
      })
      expect(overflow).toBe(false)
      await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Show explanation' })).toBeVisible()
    })
  }
}


test('keyboard inspection traverses a column without moving the placement target', async ({ page }) => {
  await page.goto(`/#/learn/sudoku/${PRACTICE_HIDDEN.id}`)
  const cell = (index: number) => page.locator(`[data-cell="${index}"]`)
  await expect(target(page)).toHaveAttribute('data-cell', '70')
  await target(page).focus()
  await page.keyboard.press('ArrowUp')
  await expect(cell(61)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(cell(52)).toBeFocused()
  await expect(cell(52)).toHaveAttribute('tabindex', '0')
  await expect(target(page)).toHaveAttribute('tabindex', '-1')
  await expect(target(page)).toHaveAttribute('aria-selected', 'true')
  await expect(cell(52)).toHaveAttribute('aria-selected', 'false')
  const before = await visibleCell(page, 52)
  await page.getByRole('button', { name: 'Place 8', exact: true }).click()
  await expect(target(page).locator('.sudoku-value')).toHaveText('8')
  expect(await visibleCell(page, 52)).toEqual(before)
  expect(await stored(page)).toBeNull()
})

for (const [width, height, name] of [[390, 844, 'phone'], [1280, 900, 'desktop']] as const) {
  test(`naked single placement: wrong digits rejected, correct digit completes and persists (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto(`/#/learn/sudoku/${GUIDED_NAKED.id}`)
    await expectNineDigitButtons(page)
    await expect(target(page)).toHaveCount(1)
    await expect(target(page)).toHaveAttribute('data-cell', String(GUIDED_NAKED.cell))
    // Initially empty; no preview digit is shown.
    expect(await visibleCell(page, GUIDED_NAKED.cell)).toMatchObject({ value: '', label: expect.stringContaining('Empty') })

    // The board is inspection-only: selecting another cell never moves the target.
    const other = page.locator('[data-cell="40"]')
    await other.click()
    await expect(target(page)).toHaveCount(1)
    await expect(target(page)).toHaveAttribute('data-cell', String(GUIDED_NAKED.cell))
    await expect(target(page)).toHaveAttribute('aria-selected', 'true')
    await expect(other).toHaveAttribute('aria-selected', 'false')
    await expect(page.locator('.lesson-board-guide')).toContainText('inspection only')

    // Every wrong digit previews in the outlined target cell, is rejected by
    // Check, never completes and never writes progress.
    for (const wrong of ALL_DIGITS.filter(digit => digit !== GUIDED_NAKED.digit)) {
      await page.getByRole('button', { name: `Place ${wrong}`, exact: true }).click()
      await expect(target(page).locator('.sudoku-value')).toHaveText(String(wrong))
      expect((await visibleCell(page, GUIDED_NAKED.cell)).label).toContain(`, ${wrong}`)
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(feedback(page)).toContainText('Not quite')
      await expect(feedback(page)).not.toContainText('Lesson complete')
      expect(await stored(page)).toBeNull()
    }

    // The correct digit previews, then completes and stays on the board.
    await page.getByRole('button', { name: `Place ${GUIDED_NAKED.digit}`, exact: true }).click()
    await expect(target(page).locator('.sudoku-value')).toHaveText(String(GUIDED_NAKED.digit))
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(feedback(page)).toContainText('Lesson complete')
    await expect(feedback(page)).toContainText(`must be ${GUIDED_NAKED.digit}`)
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED_NAKED.id])

    // Explanation names actual placed peers for all eight excluded digits, and
    // each named peer really holds that digit on the rendered public board.
    const explanation = page.locator('.lesson-explanation p')
    await expect(explanation).toContainText('Those eight digits are excluded')
    await expect(explanation).toContainText(`only ${GUIDED_NAKED.digit} remains`)
    const reason = (await explanation.textContent()) ?? ''
    const named = [...reason.matchAll(/(\d) at R(\d)C(\d+)/g)].map(match => ({
      digit: Number(match[1]),
      cell: (Number(match[2]) - 1) * 9 + Number(match[3]) - 1,
    }))
    expect(named).toHaveLength(8)
    expect(named.map(entry => entry.digit).sort()).toEqual(
      ALL_DIGITS.filter(digit => digit !== GUIDED_NAKED.digit).sort(),
    )
    for (const entry of named) {
      expect(peersOf(GUIDED_NAKED.cell).has(entry.cell)).toBe(true)
      expect(entry.cell).not.toBe(GUIDED_NAKED.cell)
      await expect(page.locator(`[data-cell="${entry.cell}"] .sudoku-value`)).toHaveText(String(entry.digit))
    }

    // Completion persists across reload and updates the course card.
    await page.reload()
    await expect(page.locator('.eyebrow')).toContainText('Completed')
    expect(JSON.parse((await stored(page))!)).toEqual([GUIDED_NAKED.id])
    await page.goto('/#/learn/sudoku')
    await expect(page.locator('p.status').filter({ hasText: '1 of 27 completed' })).toBeVisible()
    await expect(page.locator('.lesson-completed')).toHaveCount(1)
  })

  test(`hidden single reveal shows the placed digit without recording progress (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto(`/#/learn/sudoku/${PRACTICE_HIDDEN.id}`)
    await expectNineDigitButtons(page)
    await expect(target(page)).toHaveAttribute('data-cell', String(PRACTICE_HIDDEN.cell))

    // Visible public-state evidence: the target shows the answer plus other
    // notes, while no other cell in its unit shows the answer (placed or note).
    const targetState = await visibleCell(page, PRACTICE_HIDDEN.cell)
    expect(targetState.value).toBe('')
    expect(targetState.notes).toEqual(['1', '2', '6', '8'])
    const hiddenUnit = columnCells(PRACTICE_HIDDEN.cell)
    expect(hiddenUnit).toContain(PRACTICE_HIDDEN.cell)
    for (const cell of hiddenUnit) {
      if (cell === PRACTICE_HIDDEN.cell) continue
      const state = await visibleCell(page, cell)
      expect(state.value, `cell ${cell} placed digit`).not.toBe(String(PRACTICE_HIDDEN.digit))
      expect(state.notes, `cell ${cell} notes`).not.toContain(String(PRACTICE_HIDDEN.digit))
      expect(state.value !== '' || state.notes.length > 0, `cell ${cell} public evidence`).toBe(true)
    }

    // Reveal shows the correctly placed digit on the board but saves nothing.
    await page.getByRole('button', { name: 'Show explanation' }).click()
    await expect(feedback(page)).toContainText(`must be ${PRACTICE_HIDDEN.digit}`)
    await expect(target(page).locator('.sudoku-value')).toHaveText(String(PRACTICE_HIDDEN.digit))
    await expect(target(page).locator('.sudoku-notes')).toHaveCount(0)
    await expect(page.locator('.lesson-explanation p')).toContainText(
      `Column 8 can place ${PRACTICE_HIDDEN.digit} only at R8C8`,
    )
    await expect(page.locator('.lesson-explanation p')).toContainText('notes also show 1, 2, 6')
    expect(await stored(page)).toBeNull()

    // Retry restores the notes and still saves nothing; a wrong check still
    // cannot complete, while the correct digit can afterwards.
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(feedback(page)).toHaveText('')
    expect((await visibleCell(page, PRACTICE_HIDDEN.cell)).notes).toEqual(targetState.notes)
    expect(await stored(page)).toBeNull()
    await page.getByRole('button', { name: 'Place 1', exact: true }).click()
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(feedback(page)).toContainText('Not quite')
    expect(await stored(page)).toBeNull()
    await page.getByRole('button', { name: `Place ${PRACTICE_HIDDEN.digit}`, exact: true }).click()
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(feedback(page)).toContainText('Lesson complete')
    expect(JSON.parse((await stored(page))!)).toEqual([PRACTICE_HIDDEN.id])
  })

  test(`placement practice clues reveal no answer digit (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const practice of [PRACTICE_NAKED, PRACTICE_HIDDEN]) {
      await page.goto(`/#/learn/sudoku/${practice.id}`)
      await expect(page.locator('h1')).toBeVisible()
      await expect(page.locator('.eyebrow')).toContainText('Practice')
      // Practice starts with no cue, no pattern highlight and all nine digits.
      await expect(page.locator('.lesson-cue')).toHaveCount(0)
      await expect(page.locator('[data-hint="support"]')).toHaveCount(0)
      await expectNineDigitButtons(page)
      await expect(target(page)).toHaveAttribute('data-cell', String(practice.cell))
      expect((await visibleCell(page, practice.cell)).value).toBe('')

      await page.getByRole('button', { name: 'Show a clue' }).click()
      const cue = page.locator('.lesson-cue')
      await expect(cue).toHaveText(practice.cue)
      const cueText = (await cue.textContent()) ?? ''
      // The clue names neither the target cell nor any digit, and leaves the
      // answer unresolved with no explanation or saved completion.
      expect(cueText).not.toContain(`R${Math.floor(practice.cell / 9) + 1}C${practice.cell % 9 + 1}`)
      expect(cueText).not.toMatch(/\d/)
      expect(cueText).not.toMatch(new RegExp(`must be ${practice.digit}\\b`))
      expect(cueText).not.toMatch(new RegExp(`place ${practice.digit}\\b`))
      await expect(page.locator('[data-hint="support"]')).toHaveCount(practice.supportCount)
      await expect(page.locator('.lesson-explanation')).toHaveCount(0)
      await expect(feedback(page)).toHaveText('')
      expect(await stored(page)).toBeNull()
      // The target still shows no placed digit after the clue.
      expect((await visibleCell(page, practice.cell)).value).toBe('')
      await expectNineDigitButtons(page)
    }
  })
}

test('beginner techniques appear before locked candidates on the course page @smoke', async ({ page }) => {
  await page.goto('/#/learn/sudoku')
  const cards = page.locator('ol.lesson-cards > li')
  await expect(cards).toHaveCount(9)
  await expect(cards.nth(0).locator('h2')).toHaveText('Naked singles')
  await expect(cards.nth(1).locator('h2')).toHaveText('Hidden singles')
  await expect(cards.nth(2).locator('h2')).toHaveText('Locked candidates')
  await expect(page.locator('.lesson-exercise-links a')).toHaveCount(27)
  // Beginner techniques are labelled as such.
  await expect(cards.nth(0).locator('.eyebrow')).toContainText('Beginner techniques')
  await expect(cards.nth(2).locator('.eyebrow')).toContainText('Medium techniques')
})
