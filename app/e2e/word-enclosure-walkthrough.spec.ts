import { expect, test, type Page } from '@playwright/test'
import { appStorageKeys } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Word Paths and Horse Enclosure first-run walkthrough e2e.
 *
 * Mirrors the Queens/Star Battle walkthrough suite: first-run entry, step
 * navigation, rehearsals using the real selection and wall rules, keyboard
 * and focus behaviour, rules-page replay, responsive overflow, themes,
 * selector isolation from the live boards, and proof that the tutorials write
 * no game state, hints or scores and fetch nothing external.
 *
 * Word Paths rehearsals trace through the real `traceCell` rule (pointer
 * taps, Space, drag) and submit through the real `submitWord` rule (Submit,
 * Enter, drag release). Horse Enclosure rehearsals toggle walls through the
 * real `toggleWall` rule, and every reachable tint, score and breakdown comes
 * from the real `evaluate` engine.
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into each family is exactly what a new player sees.
 */

const WORDS_PUZZLE = PUZZLES.words // live board: 6×6
const ENCLOSURE_PUZZLE = '2026-10-12-enclosure' // live board: 8×8
const ONBOARDING_KEY = 'daily-puzzles:onboarding'
const WORDS_PROGRESS_KEY = `daily-puzzles.word-progress.${WORDS_PUZZLE}.v3`
const ENCLOSURE_PROGRESS_KEY = `daily-puzzles.enclosure-progress.${ENCLOSURE_PUZZLE}`

function dialog(page: Page) {
  return page.locator('.onboarding-panel')
}

function wordsWalkthrough(page: Page) {
  return page.locator('.word-paths-walkthrough')
}

function enclosureWalkthrough(page: Page) {
  return page.locator('.enclosure-walkthrough')
}

async function openWordsPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${WORDS_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.word-board [data-cell]').first()).toBeVisible()
}

async function openEnclosurePuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${ENCLOSURE_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.enclosure-board [data-cell]').first()).toBeVisible()
}

/** Abort and record any request that leaves the local server. */
function blockExternalRequests(page: Page): string[] {
  const external: string[] = []
  void page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue()
    }
    external.push(url)
    return route.abort()
  })
  return external
}

async function noHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
}

/**
 * Assert the tutorial persisted nothing but the onboarding acknowledgement.
 * The stage's own lifecycle may save a zero-play record when a page is merely
 * opened, so the family's progress key may exist — but it must carry no hints
 * and no solve, and no stats or other keys may appear.
 */
async function expectNoGameStateWrites(page: Page, progressKey: string): Promise<void> {
  const keys = await appStorageKeys(page)
  const allowed = new Set([ONBOARDING_KEY, progressKey])
  expect(keys.filter((k) => !allowed.has(k))).toEqual([])
  const raw = await page.evaluate((k) => localStorage.getItem(k), progressKey)
  if (raw !== null) {
    const saved = JSON.parse(raw) as { hints?: number }
    expect(saved.hints ?? 0).toBe(0)
  }
}

test.describe('word paths first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openWordsPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(wordsWalkthrough(page)).toBeVisible()

    await expect(page.locator('.word-paths-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Meet the board')
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(0)
    await expect(page.locator('.word-paths-walkthrough .word-slots li')).toHaveCount(3)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    // The Word Paths Learn course is live, so the guided lesson link appears.
    await expect(panel.getByRole('link', { name: /guided/i })).toHaveAttribute('href', '#/learn/word-paths')
    await expect(panel.getByRole('link', { name: /Read the full Word Paths rules/ })).toBeVisible()

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.word-board [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation: practice cells never carry the live data-cell attribute.
    await expect(page.locator('.word-paths-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.word-paths-walkthrough [data-wt-cell]')).toHaveCount(16)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openWordsPuzzle(page)
    const titles = [
      'Meet the board',
      'A possible mistake',
      'Trace adjoining letters',
      'Submit the word',
      'Another bottleneck',
      'One word left',
      'Solved!',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.word-paths-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 7`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    // The final snapshot shows the full certified cover.
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(15)
    await expect(page.locator('.word-paths-walkthrough .word-slots .filled')).toHaveCount(3)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('shows the certified mistake what-if with the stranded letter and engine proof', async ({ page }) => {
    await openWordsPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('A possible mistake')
    // BACK accepted in the what-if; the U at cell 8 is ringed as stranded.
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(4)
    await expect(page.locator('.word-paths-walkthrough [data-wt-cell="8"]')).toHaveClass(/walkthrough-stranded/)
    const proof = page.locator('.word-paths-walkthrough .walkthrough-proof')
    await expect(proof).toContainText('row 3, column 1 (U)')
    await expect(proof).toContainText('BACK')
  })

  test('rehearses tracing BUSH with real taps on step 3', async ({ page }) => {
    await openWordsPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Trace adjoining letters')

    // A non-adjoining tap does nothing (real traceCell rule): tap T (cell 3),
    // then a far cell — the selection stays at one letter.
    await page.locator('.word-paths-walkthrough [data-wt-cell="3"]').click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(1)
    await page.locator('.word-paths-walkthrough [data-wt-cell="12"]').click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(1)

    await wordsWalkthrough(page).getByRole('button', { name: 'Clear selection' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(0)

    // Trace BUSH: B(9) U(8) S(12) H(13).
    for (const cell of [9, 8, 12, 13]) {
      await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(4)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    // Focus moved to the step heading before the buttons unmounted.
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('rehearses submitting BUSH on step 4 and filling the slot', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Submit the word')
    // The step opens with BUSH pre-traced and nothing accepted.
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(4)
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(0)
    await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(4)
    await expect(page.locator('.word-paths-walkthrough .word-slots .filled')).toHaveCount(1)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-success')).toBeVisible()
  })

  test('rejects a non-word submission with the real engine message', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await wordsWalkthrough(page).getByRole('button', { name: 'Clear selection' }).click()
    for (const cell of [0, 1, 2, 3]) {
      await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-feedback')).toContainText('not in this game’s English word list')
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(0)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()
  })

  test('rehearses CHEST and JACKET through to solved', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Another bottleneck')
    for (const cell of [4, 0, 1, 2, 3]) {
      await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(9)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('One word left')
    for (const cell of [14, 10, 11, 7, 6, 5]) {
      await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(15)
    await expect(page.locator('.word-paths-walkthrough .word-slots .filled')).toHaveCount(3)
  })

  test('resets and re-opens the rehearsal after Next and Back on every interactive step', async ({ page }) => {
    await openWordsPuzzle(page)
    const next = page.getByRole('button', { name: 'Next step' })
    const back = page.getByRole('button', { name: 'Previous step' })
    const progress = page.locator('.word-paths-walkthrough .walkthrough-progress')
    const title = page.locator('.word-paths-walkthrough .walkthrough-title')
    const selected = page.locator('.word-paths-walkthrough .word-cell.selected')
    const accepted = page.locator('.word-paths-walkthrough .word-cell.accepted')
    const filled = page.locator('.word-paths-walkthrough .word-slots .filled')
    const prompt = page.locator('.word-paths-walkthrough .walkthrough-rehearse-prompt')
    const success = page.locator('.word-paths-walkthrough .walkthrough-rehearse-success')
    const cellButtons = page.locator('.word-paths-walkthrough button.word-cell')

    const goToStep = async (index: number) => {
      for (let guard = 0; guard < 10; guard++) {
        const current = Number((await progress.textContent())!.match(/Step (\d+)/)![1]) - 1
        if (current === index) return
        await next.click()
      }
      throw new Error(`could not reach step ${index}`)
    }
    const tapCells = async (cells: readonly number[]) => {
      for (const cell of cells) await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    const cases = [
      { index: 2, title: 'Trace adjoining letters', cells: [9, 8, 12, 13], submit: false, preTrace: false, preSelected: 0, preAccepted: 0, preFilled: 0 },
      { index: 3, title: 'Submit the word', cells: [9, 8, 12, 13], submit: true, preTrace: true, preSelected: 4, preAccepted: 0, preFilled: 0 },
      { index: 4, title: 'Another bottleneck', cells: [4, 0, 1, 2, 3], submit: true, preTrace: false, preSelected: 0, preAccepted: 4, preFilled: 1 },
      { index: 5, title: 'One word left', cells: [14, 10, 11, 7, 6, 5], submit: true, preTrace: false, preSelected: 0, preAccepted: 9, preFilled: 2 },
    ] as const
    const rehearse = async (entry: (typeof cases)[number]) => {
      if (!entry.preTrace) await tapCells(entry.cells)
      if (entry.submit) await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    }
    const expectPreRehearsal = async (entry: (typeof cases)[number]) => {
      await expect(selected).toHaveCount(entry.preSelected)
      await expect(accepted).toHaveCount(entry.preAccepted)
      await expect(filled).toHaveCount(entry.preFilled)
      await expect(prompt).toBeVisible()
      await expect(success).toHaveCount(0)
      await expect(cellButtons).toHaveCount(16)
      for (const cell of entry.cells) {
        await expect(page.locator(`.word-paths-walkthrough button[data-wt-cell="${cell}"]`)).toBeVisible()
      }
    }

    for (const entry of cases) {
      await goToStep(entry.index)
      await expect(title).toContainText(entry.title)
      await expectPreRehearsal(entry)

      await rehearse(entry)
      await expect(success).toBeVisible()
      await expect(prompt).toHaveCount(0)

      await next.click()
      await expect(progress).toContainText(`Step ${entry.index + 2} of`)
      await back.click()
      await expect(title).toContainText(entry.title)

      // Back resets the board to its initial state and re-opens the rehearsal.
      await expectPreRehearsal(entry)

      await rehearse(entry)
      await expect(success).toBeVisible()
      await expect(prompt).toHaveCount(0)

      // Next advances to the following step's initial state.
      await next.click()
      await expect(progress).toContainText(`Step ${entry.index + 2} of`)
    }
    await expect(title).toContainText('Solved!')
    await expect(accepted).toHaveCount(15)
    await expect(filled).toHaveCount(3)
  })

  test('rehearses a drag through CHEST with release-to-submit, the live gesture', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Another bottleneck')
    // Press on C (cell 4), drag through H E S T (0, 1, 2, 3) and release:
    // the live board submits on drag release, and so does the walkthrough.
    const center = async (cell: number) => {
      const box = await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).boundingBox()
      return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
    }
    const start = await center(4)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    for (const cell of [0, 1, 2, 3]) {
      const point = await center(cell)
      await page.mouse.move(point.x, point.y, { steps: 4 })
    }
    await page.mouse.up()
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(9)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-success')).toBeVisible()
  })

  test('fast drag with dropped moves interpolates the straight gap and submits CHEST', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Another bottleneck')
    // Dispatch PointerEvents through the browser's event system (the same path
    // real touch input takes) to deterministically reproduce a fast gesture
    // whose pointermoves were coalesced away — the same technique the live
    // board's touch-drag suite uses. pointerdown on C (4), one processed move
    // to H (0) — the turn is observed — then pointerup on T (3): the moves to
    // E, S and T never arrive, so the straight row gap must be interpolated.
    await page.evaluate(() => {
      const walkthrough = document.querySelector('.word-paths-walkthrough')!
      const board = walkthrough.querySelector('.walkthrough-board')!
      const cellEl = (index: number) => walkthrough.querySelector(`[data-wt-cell="${index}"]`)!
      const center = (index: number) => {
        const rect = cellEl(index).getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const fire = (type: string, target: Element, x: number, y: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      const a = center(4), b = center(0), c = center(3)
      fire('pointerdown', cellEl(4), a.x, a.y)
      fire('pointermove', board, b.x, b.y)
      // No pointermoves to cells 1, 2, 3 — only pointerup arrives on cell 3.
      fire('pointerup', board, c.x, c.y)
    })
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(9)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-success')).toBeVisible()
  })

  test('fast drag with an unobserved diagonal release invents no bend and cancels', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-title')).toContainText('Another bottleneck')
    // C (4, row 2 column 1) to E (1, row 1 column 2) is diagonal: the possible
    // L-routes (via H at 0 or via T at 5) are unobserved, so no bend is
    // invented and the mismatched release cancels, exactly like the live board.
    await page.evaluate(() => {
      const walkthrough = document.querySelector('.word-paths-walkthrough')!
      const board = walkthrough.querySelector('.walkthrough-board')!
      const cellEl = (index: number) => walkthrough.querySelector(`[data-wt-cell="${index}"]`)!
      const center = (index: number) => {
        const rect = cellEl(index).getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const fire = (type: string, target: Element, x: number, y: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      const a = center(4), b = center(1)
      fire('pointerdown', cellEl(4), a.x, a.y)
      fire('pointerup', board, b.x, b.y)
    })
    // Only the snapshot's BUSH stays accepted; the rehearsal prompt remains.
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(4)
    await expect(page.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(0)
    await expect(page.locator('.word-paths-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()
  })

  test('supports keyboard tracing: arrows move, Space selects, Enter submits', async ({ page }) => {
    await openWordsPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    const panel = dialog(page)
    // Focus the first practice cell, arrow down to cell 4, then trace CHEST.
    await panel.locator('.word-paths-walkthrough [data-wt-cell="0"]').focus()
    await page.keyboard.press('ArrowDown')
    await expect(panel.locator('.word-paths-walkthrough [data-wt-cell="4"]')).toBeFocused()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Space')
    await expect(panel.locator('.word-paths-walkthrough .word-cell.selected')).toHaveCount(5)
    await page.keyboard.press('Enter')
    await expect(panel.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(9)
    await expect(panel.locator('.word-paths-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(panel.locator('.word-paths-walkthrough .walkthrough-title')).toBeFocused()
    // Escape still dismisses from the heading.
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openWordsPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['word-paths']).toBe('number')

    // The live board starts exactly as published: no selection, no accepted words.
    await expect(page.locator('.word-board .word-cell.selected')).toHaveCount(0)
    await expect(page.locator('.word-board .word-cell.accepted')).toHaveCount(0)
    await expectNoGameStateWrites(page, WORDS_PROGRESS_KEY)
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openWordsPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    for (const cell of [9, 8, 12, 13]) {
      await page.locator(`.word-paths-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await page.getByRole('button', { name: 'Next step' }).click()
    await wordsWalkthrough(page).getByRole('button', { name: 'Submit word' }).click()
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, WORDS_PROGRESS_KEY)
    await expect(page.locator('.word-board .word-cell.selected')).toHaveCount(0)
    await expect(page.locator('.word-board .word-cell.accepted')).toHaveCount(0)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#word-paths')
    await expect(page.locator('#word-paths')).toBeVisible()
    const details = page.locator('#word-paths-walkthrough')
    await details.locator('summary').click()
    await expect(wordsWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(15)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.word-paths-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.word-paths-walkthrough .word-cell.accepted')).toHaveCount(0)
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openWordsPuzzle(page)
      await expect(wordsWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 6; i++) {
        await page.getByRole('button', { name: 'Next step' }).click()
        expect(await noHorizontalOverflow(page)).toBe(true)
      }
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`renders in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await openWordsPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(wordsWalkthrough(page)).toBeVisible()
    })
  }
})

test.describe('horse enclosure first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openEnclosurePuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(enclosureWalkthrough(page)).toBeVisible()

    await expect(page.locator('.enclosure-walkthrough .walkthrough-progress')).toContainText('Step 1 of 10')
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Meet the board')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(0)
    // No walls: the real engine reports the escape.
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('The horse can escape')

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    // The Horse Enclosure Learn course is live, so the guided lesson link appears.
    await expect(panel.getByRole('link', { name: /guided/i })).toHaveAttribute('href', '#/learn/enclosure')
    await expect(panel.getByRole('link', { name: /Read the full Horse Enclosure rules/ })).toBeVisible()

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.enclosure-board [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    await expect(page.locator('.enclosure-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell]')).toHaveCount(16)
  })

  test('navigates forward through all steps to the final enclosed board', async ({ page }) => {
    await openEnclosurePuzzle(page)
    const titles = [
      'Meet the board',
      'The horse escapes without walls',
      'Place walls to shrink the meadow',
      'Complete the enclosure',
      'The objective: enclose, then score higher',
      'Special boards: cherries, bees and portals',
      'The portal opens an escape route',
      'Wall the exit',
      'Cover the bee to score higher',
      'Enclosed — and scoring higher',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.enclosure-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 10`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    // The final snapshot is the certified weighted plan: enclosed, score 9.
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 9')
    await expect(page.locator('.enclosure-walkthrough .walkthrough-board')).toHaveAttribute('data-enclosed', 'true')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(2)
    await expect(page.locator('.enclosure-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('shows the certified escape route on the classic escape step', async ({ page }) => {
    await openEnclosurePuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('The horse escapes without walls')
    // Witness [5, 1]: numbered badges with the exit mark on cell 1.
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="5"]')).toHaveAttribute('data-escape-step', '0')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="1"]')).toHaveAttribute('data-escape-step', '1')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="1"]')).toHaveAttribute('data-escape-exit', 'true')
    await expect(page.locator('.enclosure-walkthrough .enclosure-escape-mark')).not.toHaveCount(0)
  })

  test('rehearses placing the first walls with live engine feedback', async ({ page }) => {
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Place walls to shrink the meadow')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-reachable="true"]')).toHaveCount(14)

    for (const cell of [1, 2, 4]) {
      await page.locator(`.enclosure-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(3)
    // The real engine recomputes: the meadow shrinks to 9 but still escapes.
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-reachable="true"]')).toHaveCount(9)
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('The horse can escape')
    await expect(page.locator('.enclosure-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('rehearses completing the classic enclosure for score 4', async ({ page }) => {
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Complete the enclosure')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(3)
    for (const cell of [11, 13, 14]) {
      await page.locator(`.enclosure-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 4')
    await expect(page.locator('.enclosure-walkthrough .walkthrough-board')).toHaveAttribute('data-enclosed', 'true')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-reachable="true"]')).toHaveCount(4)
  })

  test('stages the weighted mechanics with tiles, portal and breakdown', async ({ page }) => {
    await openEnclosurePuzzle(page)
    // Classic steps render no tiles, portals or breakdown.
    await expect(page.locator('.enclosure-walkthrough .enclosure-tile-mark')).toHaveCount(0)
    await expect(page.locator('.enclosure-walkthrough .enclosure-breakdown')).toHaveCount(0)
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Special boards')
    await expect(page.locator('.enclosure-walkthrough .enclosure-tile-mark')).not.toHaveCount(0)
    await expect(page.locator('.enclosure-walkthrough .enclosure-portal-mark')).toHaveCount(2)
    await expect(page.locator('.enclosure-walkthrough .enclosure-breakdown')).toBeVisible()
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="7"]')).toHaveAttribute('data-tile', 'bonus')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="11"]')).toHaveAttribute('data-tile', 'penalty')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="6"]')).toHaveAttribute('data-portal', 'a')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="18"]')).toHaveAttribute('data-portal', 'b')
    // The practice board switched to the 5×5 weighted fixture.
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell]')).toHaveCount(25)
  })

  test('shows the portal escape route with the crossing marked', async ({ page }) => {
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('The portal opens an escape route')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="6"]')).toHaveAttribute('data-escape-portal', 'true')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="18"]')).toHaveAttribute('data-escape-portal', 'true')
    await expect(page.locator('.enclosure-walkthrough [data-wt-cell="19"]')).toHaveAttribute('data-escape-exit', 'true')
  })

  test('rehearses walling the exit for score 7 with the live breakdown', async ({ page }) => {
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Wall the exit')
    await page.locator('.enclosure-walkthrough [data-wt-cell="19"]').click()
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 7')
    const breakdown = page.locator('.enclosure-walkthrough .enclosure-breakdown')
    await expect(breakdown).toContainText('Area 5')
    await expect(breakdown).toContainText('Bonus +5')
    await expect(breakdown).toContainText('Penalty -3')
  })

  test('rehearses covering the bee for the optimal score 9 from the keyboard', async ({ page }) => {
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toContainText('Cover the bee')
    // The step opens with the exit wall already placed.
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(1)
    const target = page.locator('.enclosure-walkthrough [data-wt-cell="11"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(2)
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 9')
    const breakdown = page.locator('.enclosure-walkthrough .enclosure-breakdown')
    await expect(breakdown).toContainText('Area 4')
    await expect(breakdown).toContainText('Bonus +5')
    await expect(breakdown).not.toContainText('Penalty')
    await expect(page.locator('.enclosure-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('resets and re-opens the rehearsal after Next and Back on every wall step', async ({ page }) => {
    await openEnclosurePuzzle(page)
    const next = page.getByRole('button', { name: 'Next step' })
    const back = page.getByRole('button', { name: 'Previous step' })
    const progress = page.locator('.enclosure-walkthrough .walkthrough-progress')
    const title = page.locator('.enclosure-walkthrough .walkthrough-title')
    const walls = page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')
    const targetButtons = page.locator('.enclosure-walkthrough button.enclosure-cell')
    const board = page.locator('.enclosure-walkthrough .walkthrough-board')
    const prompt = page.locator('.enclosure-walkthrough .walkthrough-rehearse-prompt')
    const success = page.locator('.enclosure-walkthrough .walkthrough-rehearse-success')

    const goToStep = async (index: number) => {
      for (let guard = 0; guard < 12; guard++) {
        const current = Number((await progress.textContent())!.match(/Step (\d+)/)![1]) - 1
        if (current === index) return
        await next.click()
      }
      throw new Error(`could not reach step ${index}`)
    }
    const tapCells = async (cells: readonly number[]) => {
      for (const cell of cells) await page.locator(`.enclosure-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    const cases = [
      { index: 2, title: 'Place walls to shrink the meadow', cells: [1, 2, 4], initialWalls: 0 },
      { index: 3, title: 'Complete the enclosure', cells: [11, 13, 14], initialWalls: 3 },
      { index: 7, title: 'Wall the exit', cells: [19], initialWalls: 0 },
      { index: 8, title: 'Cover the bee to score higher', cells: [11], initialWalls: 1 },
    ] as const
    const expectPreRehearsal = async (entry: (typeof cases)[number]) => {
      await expect(walls).toHaveCount(entry.initialWalls)
      await expect(prompt).toBeVisible()
      await expect(success).toHaveCount(0)
      await expect(targetButtons).toHaveCount(entry.cells.length)
      await expect(board).toHaveAttribute('data-readonly', 'false')
      for (const cell of entry.cells) {
        await expect(page.locator(`.enclosure-walkthrough button[data-wt-cell="${cell}"]`)).toBeVisible()
      }
    }

    for (const entry of cases) {
      await goToStep(entry.index)
      await expect(title).toContainText(entry.title)
      await expectPreRehearsal(entry)

      await tapCells(entry.cells)
      await expect(walls).toHaveCount(entry.initialWalls + entry.cells.length)
      await expect(success).toBeVisible()
      await expect(prompt).toHaveCount(0)

      await next.click()
      await expect(progress).toContainText(`Step ${entry.index + 2} of`)
      await back.click()
      await expect(title).toContainText(entry.title)

      // Back resets the board to its initial state and re-opens the rehearsal.
      await expectPreRehearsal(entry)

      await tapCells(entry.cells)
      await expect(walls).toHaveCount(entry.initialWalls + entry.cells.length)
      await expect(success).toBeVisible()
      await expect(prompt).toHaveCount(0)

      // Next advances to the following step's initial state.
      await next.click()
      await expect(progress).toContainText(`Step ${entry.index + 2} of`)
    }
    await expect(title).toContainText('Enclosed — and scoring higher')
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 9')
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openEnclosurePuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['enclosure']).toBe('number')

    await expect(page.locator('.enclosure-board .enclosure-cell[data-wall="true"]')).toHaveCount(0)
    await expectNoGameStateWrites(page, ENCLOSURE_PROGRESS_KEY)
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openEnclosurePuzzle(page)
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    for (const cell of [1, 2, 4]) {
      await page.locator(`.enclosure-walkthrough [data-wt-cell="${cell}"]`).click()
    }
    for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, ENCLOSURE_PROGRESS_KEY)
    await expect(page.locator('.enclosure-board .enclosure-cell[data-wall="true"]')).toHaveCount(0)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#enclosure')
    await expect(page.locator('#enclosure')).toBeVisible()
    const details = page.locator('#enclosure-walkthrough')
    await details.locator('summary').click()
    await expect(enclosureWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 9; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.enclosure-walkthrough .enclosure-status[aria-live]')).toContainText('Enclosed! Score: 9')
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.enclosure-walkthrough .walkthrough-progress')).toContainText('Step 1 of 10')
    await expect(page.locator('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')).toHaveCount(0)
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openEnclosurePuzzle(page)
      await expect(enclosureWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 9; i++) {
        await page.getByRole('button', { name: 'Next step' }).click()
        expect(await noHorizontalOverflow(page)).toBe(true)
      }
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`renders in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await openEnclosurePuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(enclosureWalkthrough(page)).toBeVisible()
    })
  }
})

// Touch-target geometry at 320×568: every rehearsal target keeps the 44px
// guideline on a narrow phone, in both the first-run dialog and the rules
// page replay. Word Paths marks its taught path cells .walkthrough-target;
// Horse Enclosure marks its wall targets .walkthrough-rehearse.
const REHEARSAL_TARGET_COUNTS: Record<string, Record<number, number>> = {
  'word-paths': { 3: 4, 4: 4, 5: 5, 6: 6 },
  enclosure: { 3: 3, 4: 3, 8: 1, 9: 1 },
}

for (const family of ['word-paths', 'enclosure'] as const) {
  for (const replay of [false, true]) {
    test(`${family}: 44px rehearsal targets at 320×568 (${replay ? 'rules replay' : 'first run'})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 })
      if (replay) {
        await page.goto(`/#/how-to-play#${family}`)
        await page.locator(`#${family}-walkthrough summary`).click()
      } else if (family === 'word-paths') {
        await openWordsPuzzle(page)
      } else {
        await openEnclosurePuzzle(page)
      }
      const walkthrough = family === 'word-paths' ? wordsWalkthrough(page) : enclosureWalkthrough(page)
      const stepCount = family === 'word-paths' ? 7 : 10
      for (let step = 1; step <= stepCount; step++) {
        const targets = walkthrough.locator('.walkthrough-rehearse, .walkthrough-target')
        await expect(targets).toHaveCount(REHEARSAL_TARGET_COUNTS[family]![step] ?? 0)
        for (const target of await targets.all()) {
          const box = await target.boundingBox()
          expect(box).not.toBeNull()
          expect(box!.width).toBeGreaterThanOrEqual(44)
          expect(box!.height).toBeGreaterThanOrEqual(44)
        }
        if (step < stepCount) await page.getByRole('button', { name: 'Next step' }).click()
      }
      expect(await walkthrough.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    })
  }
}
