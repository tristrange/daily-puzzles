import { expect, test, type Page } from '@playwright/test'

/**
 * Focused browser checks for the three beginner Trio technique families at
 * narrow and desktop widths. Scenario cells come from the frozen certified
 * fixtures: each guided exercise demonstrates one direct named-rule step with
 * visible evidence; practice clues outline evidence without marking or naming
 * the answer; false exclusions are rejected; sound deductions outside the
 * requested scope are acknowledged without completing; correct answers
 * complete and persist across reloads.
 */

const KEY = 'daily-puzzles:trio-lessons:v1'

const FAMILIES = [
  {
    family: 'line-quotas', title: "Fill each line's quota", phrase: 'the line quota',
    guided: { id: 'trio-line-quotas', cell: 26, goal: 1, name: 'row 3, column 9' },
    practice: { id: 'trio-line-quotas-2', cell: 54, goal: 1, falseSymbol: 3, outsideCell: 0, outsideSymbol: 1 },
  },
  {
    family: 'no-three-runs', title: 'Break up identical runs', phrase: 'the no-three rule',
    guided: { id: 'trio-no-three-runs', cell: 63, goal: 3, name: 'row 8, column 1' },
    practice: { id: 'trio-no-three-runs-2', cell: 41, goal: 2, falseSymbol: 1, outsideCell: 12, outsideSymbol: 1 },
  },
  {
    family: 'link-clues', title: 'Read the link clues', phrase: 'the link clue',
    guided: { id: 'trio-link-clues', cell: 39, goal: 2, name: 'row 5, column 4' },
    practice: { id: 'trio-link-clues-2', cell: 60, goal: 3, falseSymbol: 2, outsideCell: 0, outsideSymbol: 1 },
  },
] as const

const VIEWPORTS = [
  { name: 'narrow', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 900 },
] as const

async function press(page: Page, cellIndex: number, symbol: number) {
  await page.locator(`[data-cell="${cellIndex}"]`).focus()
  await page.keyboard.press(String(symbol))
}

async function savedIds(page: Page) {
  return page.evaluate(key => localStorage.getItem(key), KEY)
}

for (const scenario of FAMILIES) {
  for (const viewport of VIEWPORTS) {
    test(`${scenario.family} beginner lessons at ${viewport.name}: direct guided step, evidence-only clue, false, outside, correct + saved reload`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })

      // the course card stage reads Beginner
      await page.goto('/#/learn/trio')
      const card = page.locator('.lesson-cards > li').filter({ has: page.getByRole('heading', { name: scenario.title }) })
      await expect(card.locator('.eyebrow')).toContainText('Beginner')

      // guided: one direct named-rule step, target and evidence visible, cue names both
      await page.goto(`/#/learn/trio/${scenario.guided.id}`)
      await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
      await expect(page.locator('[data-hint="target"]')).toHaveAttribute('data-cell', String(scenario.guided.cell))
      await expect(page.locator('[data-hint="support"]')).not.toHaveCount(0)
      const guidedCue = page.locator('.lesson-cue')
      await expect(guidedCue).toContainText(scenario.phrase)
      await expect(guidedCue).toContainText(scenario.guided.name)
      await press(page, scenario.guided.cell, scenario.guided.goal)
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
      expect(await savedIds(page)).toBe(`["${scenario.guided.id}"]`)
      await page.reload()
      await expect(page.locator('.lesson-heading .eyebrow')).toContainText('· Completed')
      const savedAfterGuided = await savedIds(page)
      expect(savedAfterGuided).toBe(`["${scenario.guided.id}"]`)

      // practice: no pattern until a clue is requested
      await page.goto(`/#/learn/trio/${scenario.practice.id}`)
      await expect(page.locator('[data-hint]')).toHaveCount(0)
      await expect(page.locator('.lesson-cue')).toHaveCount(0)
      await page.getByRole('button', { name: 'Show a clue' }).click()
      // the clue outlines evidence only: no target mark, no target name
      await expect(page.locator('[data-hint="target"]')).toHaveCount(0)
      await expect(page.locator('[data-hint="support"]')).not.toHaveCount(0)
      const practiceCue = page.locator('.lesson-cue')
      await expect(practiceCue).toContainText(scenario.phrase)
      await expect(practiceCue).not.toContainText('column')
      const answerHint = await page.locator(`[data-cell="${scenario.practice.cell}"]`).evaluate(el => el.getAttribute('data-hint'))
      expect(answerHint).toBeNull()

      // false exclusion: crossing out the proven symbol is rejected, nothing new saved
      await press(page, scenario.practice.cell, scenario.practice.falseSymbol)
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('Not quite')
      expect(await savedIds(page)).toBe(savedAfterGuided)

      // a sound deduction outside the requested scope is acknowledged, not completed
      await page.reload()
      await press(page, scenario.practice.outsideCell, scenario.practice.outsideSymbol)
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('outside this exercise')
      await expect(page.locator('.lesson-feedback')).not.toContainText('Not quite')
      expect(await savedIds(page)).toBe(savedAfterGuided)

      // the scoped answer completes and persists across reloads
      await page.reload()
      await press(page, scenario.practice.cell, scenario.practice.goal)
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
      expect(await savedIds(page)).toBe(JSON.stringify([scenario.guided.id, scenario.practice.id]))
      await page.reload()
      await expect(page.locator('.lesson-heading .eyebrow')).toContainText('· Completed')
      expect(await savedIds(page)).toBe(JSON.stringify([scenario.guided.id, scenario.practice.id]))
    })
  }
}
