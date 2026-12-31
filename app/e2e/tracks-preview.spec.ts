import { expect, test, type Locator } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('Train Tracks challenges keep edits local and solve by explained moves', async ({ page, hasTouch }, testInfo) => {
  test.setTimeout(180_000)
  const unexpected: string[] = []
  page.on('pageerror', error => unexpected.push(error.message))
  page.on('console', message => {
    if (message.text().startsWith('Unexpected daily write')) unexpected.push(message.text())
  })
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && /:stats|track-progress|leaderboard|score/.test(key)) {
        console.error(`Unexpected daily write to ${key}`)
      }
      write.call(this, key, value)
    }
  })
  await page.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (['fetch', 'xhr'].includes(request.resourceType()) || request.method() !== 'GET' || /solutions|submit_result|\/rpc\//i.test(url.pathname)
      || url.origin !== new URL(testInfo.project.use.baseURL!).origin) {
      unexpected.push(request.url())
      return route.abort()
    }
    return route.continue()
  })
  const press = (item: Locator) => hasTouch ? item.tap() : item.click()
  const button = (name: string | RegExp) => page.getByRole('button', { name })
  const cell = (i: number) => page.locator(`[data-cell="${i}"]`)
  const undo = button('Undo last move'), redo = button('Redo last move')
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto('/#/how-to-play#train-tracks')
  await press(page.getByRole('link', { name: 'Try the Train Tracks challenges' }))
  await expect(page.getByText('Unranked challenge 1 of 3 · 8×8')).toBeInViewport()
  await expect(page.getByRole('gridcell')).toHaveCount(64)
  await fits()
  if (process.env['TRACKS_CAPTURE']) await page.screenshot({ path: testInfo.outputPath('preview.png'), fullPage: true })

  await press(page.locator('.track-picker label[title="Draw route"]'))
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1)
  await press(cell(2))
  await expect(cell(2)).toHaveAccessibleName(/direction not decided/)
  await press(button(/^Column 3, 1 of 1/))
  await expect(cell(10)).toHaveAccessibleName(/marked out/)
  await press(undo)
  await expect(cell(10)).toHaveAccessibleName(/empty/)
  await press(redo)
  await expect(cell(10)).toHaveAccessibleName(/marked out/)
  await press(undo)
  await press(undo)
  await cell(0).dragTo(cell(1))
  await expect(cell(0)).toHaveAccessibleName(/horizontal track/)
  await expect(cell(1)).toHaveAccessibleName(/horizontal track/)
  await press(undo)
  await expect(cell(0)).toHaveAccessibleName(/empty/)
  await expect(cell(1)).toHaveAccessibleName(/empty/)
  await press(cell(56))
  await press(button(/^Row 8, 2 of 2/))
  await expect(cell(57)).toHaveAccessibleName(/marked out/)
  await press(undo)
  await press(undo)

  const picker = page.getByLabel('Choose a board')
  expect((await picker.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const hint = button('Get an explained hint'), apply = button('Apply move')
  for (const [index, count] of [84, 93, 91].entries()) {
    const id = `tracks-preview-v1-${index + 1}`
    await picker.selectOption(id)
    await expect(picker).toHaveValue(id)
    await expect(hint).toBeEnabled()
    for (let move = 1; move <= count; move++) {
      await press(hint)
      await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
      await expect(page.locator('.hint-panel > ol > li')).toHaveText(/\S/)
      if (move === 1 || move === 30) await fits()
      if (index === 0 && move === 15) {
        await expect(page.locator('.hint-panel > ol')).toContainText('exceeding the count')
        await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
      }
      await press(apply)
      if (move === 1) {
        await press(button('Check progress'))
        await expect(page.getByText('Your tracks and marks are correct so far.')).toBeVisible()
        await press(undo)
        await press(redo)
        if (index === 0) {
          await picker.selectOption('tracks-preview-v1-2')
          await expect(cell(3)).toHaveAccessibleName(/empty/)
          await picker.selectOption(id)
          await page.reload()
          await expect(cell(3)).toHaveAccessibleName(/direction not decided/)
          await expect(undo).toBeDisabled()
          await expect(page.locator('.game-status small')).toHaveText(/1$/)
        }
      }
    }
    await expect(hint).toBeDisabled()
    await expect(page.locator('.tracks-game .hint-text')).toContainText('Solved in')
    await expect(page.getByRole('button', { name: /share|submit/i })).toHaveCount(0)
    const keys = await page.evaluate(() => Object.keys(localStorage))
    expect(keys).not.toContain(`daily-puzzles.tracks-preview.v1.${id}`)
    expect(keys.filter(key => /:stats|track-progress|leaderboard|score/.test(key))).toEqual([])
    await fits()
  }
  expect(unexpected).toEqual([])
})
