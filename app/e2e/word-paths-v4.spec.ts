import { expect, test, type Page } from '@playwright/test'
import sample from '../../conformance/word-paths/v4/2026-09-26-words.json' with { type: 'json' }
import stall from '../../conformance/word-paths/v4/stall.json' with { type: 'json' }
import { checkButton, hintButton, hintPanel, openPlayablePuzzle, undoButton } from './helpers'

// Never install the fixture in the archive or allow cached responses to bypass interception.
test.use({ serviceWorkers: 'block' })

async function openCandidate(page: Page, puzzle = sample) {
  const requests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/solutions/')) requests.push(request.url())
  })
  await page.route(`**/puzzles/${sample.id}.json*`, route => route.fulfill({ json: puzzle }))
  await openPlayablePuzzle(page, sample.id)
  await expect(checkButton(page)).toBeVisible()
  return requests
}

async function submitHint(page: Page, expected: string) {
  await hintButton(page).click()
  const panel = hintPanel(page)
  await expect(panel).toContainText('Explained hint')
  await panel.locator('.apply-hint').click()
  await expect(page.locator('.word-selection output')).toHaveText(expected)
  await page.getByRole('button', { name: 'Submit word' }).click()
}

test('Word Paths V4 counts, same-length removal, undo, reload and complete public walk', async ({ page }) => {
  const requests = await openCandidate(page)
  const fours = page.locator('.word-slots li:not(.filled)').filter({ hasText: '4 letters' })
  await expect(fours).toContainText('2 left')
  await submitHint(page, 'MAIL')
  await expect(fours).toContainText('1 left')
  await checkButton(page).click()
  await expect(page.locator('.word-feedback')).toContainText('allow a complete cover')
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await submitHint(page, 'VISIT')
  await expect(fours).toContainText('1 left')
  await submitHint(page, 'NICE')
  await expect(fours).toHaveCount(0)
  await page.reload()
  const nice = page.getByRole('button', { name: 'Remove NICE, 4 letters' })
  const mail = page.getByRole('button', { name: 'Remove MAIL, 4 letters' })
  await expect(mail).toBeVisible()
  await expect(page.locator('[data-cell="35"] small')).toHaveText('B')
  await expect(page.locator('[data-cell="3"] small')).toHaveText('C')
  await nice.click()
  await expect(mail).toBeVisible()
  await expect(nice).toHaveCount(0)
  await expect(fours).toContainText('1 left')
  await undoButton(page).click()
  await expect(nice).toBeVisible()
  await expect(fours).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const word of ['NEARBY', 'ARRIVE', 'SPOON', 'NATURE']) await submitHint(page, word)
  await expect(page.locator('.word-cell.accepted')).toHaveCount(36)
  await expect(page.locator('.word-selection output')).toHaveText('All letters used')
  expect(requests).toEqual([])
})

test('Word Paths V4 unique stall is free and does not offer a reveal', async ({ page }) => {
  const requests = await openCandidate(page, { ...sample, ...stall })
  await submitHint(page, 'SIGNAL')
  await hintButton(page).click()
  await expect(page.locator('.word-feedback')).toContainText('No explained hint')
  await expect(hintPanel(page)).toHaveCount(0)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  expect(requests).toEqual([])
})
