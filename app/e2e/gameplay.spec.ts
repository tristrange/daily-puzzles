import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import {
  appStorageKeys,
  cell,
  checkButton,
  dismissOnboarding,
  hintButton,
  hintPanel,
  openPlayablePuzzle,
  placeMark,
  placePiece,
  playTimer,
  redoButton,
  resetBoard,
  solvedBanner,
  undoButton,
} from './helpers'
import { cellSolutionOf, PUZZLES, wordSolutionOf } from './fixtures/puzzles'

/**
 * Core gameplay regression across representative interaction architectures:
 * marks (Queens), number entry (Sudoku), path tracing (Word Paths),
 * drag/path pieces (Train Tracks) and brush placement (Trio) — plus the
 * cross-cutting behaviors: undo/redo/reset, hints, reload persistence,
 * first-solve stats and replay isolation, the play timer, family switching
 * and preview isolation.
 *
 * Solutions come from `fixtures/solutions.json`, computed by the engine's
 * exact solvers and pinned against the app's solvers in CI.
 */

test.describe('marks game (Queens)', () => {
  test('playing the known solution completes the puzzle and records a first solve', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    for (const piece of cellSolutionOf(PUZZLES.queens)) {
      await placePiece(page, piece)
    }
    await expect(solvedBanner(page)).toBeVisible()
    await expect(solvedBanner(page)).toContainText('Solved')

    // The solve record is written asynchronously after the banner appears.
    await expect
      .poll(async () => (await appStorageKeys(page)).includes('daily-puzzles:stats'), { timeout: 8000 })
      .toBe(true)
    const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
    expect(stats).toContain(PUZZLES.queens)
  })

  test('undo, redo and reset behave on the board', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    const target = cell(page, 0)

    await placeMark(page, 0)
    await expect(target).toHaveAttribute('aria-label', /marked/)

    await undoButton(page).click()
    await expect(target).toHaveAttribute('aria-label', /empty/)

    await redoButton(page).click()
    await expect(target).toHaveAttribute('aria-label', /marked/)

    // The cycle continues from mark: one more click places the piece.
    await target.click()
    await expect(target).toHaveAttribute('aria-label', /queen/)
    await undoButton(page).click()
    await expect(target).toHaveAttribute('aria-label', /marked/)

    await resetBoard(page)
    await expect(target).toHaveAttribute('aria-label', /empty/)
  })

  test('hint opens an explained panel and dismiss restores focus to the hint button', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
    await hintPanel(page).locator('button[aria-label="Dismiss hint"]').click()
    await expect(hintPanel(page)).toBeHidden()
    await expect(hintButton(page)).toBeFocused()
  })

  test('mid-game progress survives a reload', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    await placeMark(page, 5)
    await expect(cell(page, 5)).toHaveAttribute('aria-label', /marked/)

    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await expect(cell(page, 5)).toHaveAttribute('aria-label', /marked/)
  })

  test('a completed puzzle reloads as solved and keeps the first solve (replay isolation)', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    for (const piece of cellSolutionOf(PUZZLES.queens)) {
      await placePiece(page, piece)
    }
    await expect(solvedBanner(page)).toBeVisible()
    // Wait until the solve record is persisted (a solved game clears its
    // in-progress snapshot), so the reload observes the completed state
    // rather than racing the write.
    await expect
      .poll(async () => {
        const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
        return stats !== null && stats.includes(PUZZLES.queens)
      }, { timeout: 8000 })
      .toBe(true)

    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    // A solved puzzle's in-progress snapshot is cleared, so a reload starts a
    // fresh board; the solve record itself survives.
    await expect(cell(page, 0)).toHaveAttribute('aria-label', /empty/)

    // Replaying the solution acknowledges the first solve instead of
    // recording a second one.
    for (const piece of cellSolutionOf(PUZZLES.queens)) {
      await placePiece(page, piece)
    }
    await expect(solvedBanner(page)).toBeVisible()
    await expect(solvedBanner(page)).toContainText('Solved again')

    const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
    const records = JSON.parse(stats ?? '[]') as Array<{ id?: string }>
    expect(records.filter((r) => r.id === PUZZLES.queens)).toHaveLength(1)
  })
})

test.describe('number-entry game (Sudoku)', () => {
  test('keypad entry fills the grid and completes the known solution', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const puzzle = JSON.parse(
      readFileSync(`public/puzzles/${PUZZLES.sudoku}.json`, 'utf8'),
    ) as { board: { givens: number[] } }
    const solution = cellSolutionOf(PUZZLES.sudoku)

    for (let index = 0; index < 81; index += 1) {
      if (puzzle.board.givens[index] !== 0) continue
      await cell(page, index).click()
      await page.locator(`button[aria-label="Enter ${solution[index]}"]`).click()
    }
    await expect(solvedBanner(page)).toBeVisible()
  })

  test('check reports a wrong entry without solving', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const puzzle = JSON.parse(
      readFileSync(`public/puzzles/${PUZZLES.sudoku}.json`, 'utf8'),
    ) as { board: { givens: number[] } }
    const solution = cellSolutionOf(PUZZLES.sudoku)
    const empty = puzzle.board.givens.findIndex((g) => g === 0)
    const correct = solution[empty]!
    const wrong = correct === 1 ? 2 : 1
    await cell(page, empty).click()
    await page.locator(`button[aria-label="Enter ${wrong}"]`).click()
    await expect(cell(page, empty)).toHaveAttribute('aria-label', new RegExp(`\\b${wrong}\\b`))
    await checkButton(page).click()
    // Sudoku's check reports the mistake inline, without revealing which cell.
    await expect(page.locator('.game-check-result', { hasText: /incorrect/i })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show the mistake' })).toBeVisible()
  })
})

test.describe('path-tracing game (Word Paths)', () => {
  test('tracing the solution words completes the puzzle', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    for (const [word, path] of wordSolutionOf(PUZZLES.words)) {
      for (const letterCell of path) {
        await cell(page, letterCell).click()
      }
      await page.locator('button[aria-label="Submit word"]').click()
      // Each accepted word shows in the "Words to find" list.
      await expect(page.locator('.word-slots', { hasText: word })).toBeVisible()
    }
    await expect(solvedBanner(page)).toBeVisible()
  })
})

test.describe('drag/path game (Train Tracks)', () => {
  test('clicking a cell places a track piece and undo/redo walk the history', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const target = cell(page, 0)
    const before = await target.getAttribute('aria-label')
    await target.click()
    const after = await target.getAttribute('aria-label')
    expect(after).not.toBe(before)

    await undoButton(page).click()
    await expect(target).toHaveAttribute('aria-label', before ?? '')
    await redoButton(page).click()
    await expect(target).toHaveAttribute('aria-label', after ?? '')
  })

  test('hint button opens an explained hint panel', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
  })

  test('pencil radio switches the board to route-drawing', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const pencil = page.getByRole('radio', { name: 'Draw route' })
    await expect(pencil).not.toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(0)

    // The radio input is visually hidden; click its label.
    await page.locator('.track-picker label[title="Draw route"]').click()
    await expect(pencil).toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(1)

    // Selecting a brush unselects the pencil.
    await page.locator('.track-picker label[title="A horizontal track"]').click()
    await expect(pencil).not.toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(0)
  })

  test('pencil drag lays a route by dragging through adjacent cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.locator('.track-picker label[title="Draw route"]').click()

    // Find two adjacent non-given cells in the same row.
    const pair = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.sqrt(cells.length)
      const free = cells
        .map((c) => ({ index: Number(c.dataset.cell), given: c.classList.contains('given') }))
        .filter((c) => !c.given)
      for (const c of free) {
        const right = c.index % size < size - 1 ? c.index + 1 : -1
        if (right >= 0 && free.some((f) => f.index === right)) {
          return { from: c.index, to: right }
        }
      }
      return null
    })
    expect(pair).not.toBeNull()

    // Drag from one cell to the adjacent one using real pointer events.
    const from = cell(page, pair!.from)
    const to = cell(page, pair!.to)
    const fromBox = await from.boundingBox()
    const toBox = await to.boundingBox()
    expect(fromBox).not.toBeNull()
    expect(toBox).not.toBeNull()

    await page.mouse.move(fromBox!.x + fromBox!.width / 2, fromBox!.y + fromBox!.height / 2)
    await page.mouse.down()
    await page.mouse.move(toBox!.x + toBox!.width / 2, toBox!.y + toBox!.height / 2, { steps: 5 })
    await page.mouse.up()

    // Both cells should now hold track pieces (the aria-label changes from "empty").
    await expect(from).not.toHaveAttribute('aria-label', /empty/)
    await expect(to).not.toHaveAttribute('aria-label', /empty/)

    // One stroke = one undo: a single undo clears both cells.
    await undoButton(page).click()
    await expect(from).toHaveAttribute('aria-label', /empty/)
    await expect(to).toHaveAttribute('aria-label', /empty/)
  })

  test('clue counts show live met/under status', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // Every row and column clue carries a data-status attribute.
    const statuses = await page.locator('.tracks-count[data-status]').evaluateAll(
      (els) => els.map((el) => el.getAttribute('data-status')),
    )
    expect(statuses.length).toBeGreaterThan(0)
    for (const status of statuses) {
      expect(['under', 'met', 'over']).toContain(status)
    }
  })
})

test.describe('brush game (Trio)', () => {
  test('selecting a brush and clicking a cell places its symbol', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.trio)
    const brush = page.locator('input[aria-label="Circle"]')
    const names = await page.locator('.trio-picker input').evaluateAll(
      (inputs) => inputs.map((i) => i.getAttribute('aria-label')),
    )
    const symbolName = names.find((n) => n && n !== 'Eraser')
    expect(symbolName).toBeTruthy()
    await page.locator(`.trio-picker input[aria-label="${symbolName}"]`).check({ force: true })
    await brush.count()
    const target = cell(page, 0)
    const before = await target.getAttribute('aria-label')
    await target.click()
    expect(await target.getAttribute('aria-label')).not.toBe(before)
  })
})

test.describe('cross-cutting behavior', () => {
  test('switching between game families renders each board independently', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    await expect(page.locator('[data-cell]')).toHaveCount(49)

    // Leave through the in-app back link, then open other families directly.
    await page.getByRole('link', { name: /All puzzles/ }).click()
    await expect(page).toHaveURL(/#\/archive/)
    await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible()

    await page.goto(`/#/archive/${PUZZLES.trio}`)
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)
    await expect(page.locator('[data-cell]')).toHaveCount(81)

    await page.goto(`/#/archive/${PUZZLES.sudoku}`)
    await expect(page.locator('article.puzzle')).toBeVisible()
    await expect(page.locator('[data-cell]')).toHaveCount(81)
  })

  test('preview pages do not write player progress', async ({ page }) => {
    await page.goto('/#/preview/trio')
    await expect(page.locator('[data-cell]').first()).toBeVisible()
    await cell(page, 0).click()
    const keys = await appStorageKeys(page)
    expect(keys.filter((k) => k.includes('progress') || k.includes('stats'))).toEqual([])
  })

  test('the play timer advances while visible and pauses while hidden', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    const timer = playTimer(page)
    await expect(timer).toBeVisible()

    // Emulate a hidden tab: the clock charges only visible, focused time.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    // Let any in-flight tick land, then compare two reads taken while hidden.
    await page.waitForTimeout(400)
    const hiddenReading = await timer.textContent()
    await page.waitForTimeout(1500)
    expect(await timer.textContent()).toBe(hiddenReading)

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      Object.defineProperty(document, 'hidden', { value: false, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect
      .poll(async () => timer.textContent(), { timeout: 8000 })
      .not.toBe(hiddenReading)
  })
})
