import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { DAILY_ID, PROGRESS_KEY, drawWalls, isolateDaily, openDaily, solutionWalls } from './galaxyDaily'
import { currentRow, holdAttempts, holdRotation } from './galaxyTransactions'

test.beforeEach(async ({ context, baseURL }) => isolateDaily(context, baseURL!))

for (const action of ['edit', 'pagehide']) {
  test(`published ${action} survives navigation with a held transaction`, async ({ page, context }) => {
    await page.addInitScript(() => {
      document.hasFocus = () => true
      const now = performance.now.bind(performance)
      window.addEventListener('pagehide', () => {
        performance.now = () => now() + 30000
        localStorage.setItem('proof-pagehide', 'yes')
      }, true)
    })
    await openDaily(page)
    await drawWalls(page, ['0:1'])
    await expect.poll(async () => (await currentRow(page)).progress?.walls).toEqual(['0:1'])
    const reader = await context.newPage()
    await reader.goto('./favicon.svg')
    const release = await holdAttempts(reader)
    try {
      if (action === 'edit') await drawWalls(page, ['4:5'])
      await page.goto('./favicon.svg')
      expect(await reader.evaluate(() => localStorage.getItem('proof-pagehide'))).toBe('yes')
      await page.close()
    } finally {
      expect(await release.evaluate(resume => resume())).toBe(true)
    }
    await openDaily(reader)
    const expected = action === 'edit' ? ['0:1', '4:5'] : ['0:1']
    await expect(reader.locator('.galaxy-edge.drawn')).toHaveCount(expected.length)
    const row = await currentRow(reader)
    expect(row.progress?.walls).toEqual(expected)
    expect(row.progress?.elapsedMs).toBeGreaterThanOrEqual(30000)
  })
}

async function seed(page: Page, walls: string[]) {
  const { board } = await (await page.request.get(`./puzzles/${DAILY_ID}.json`)).json()
  const legacy = { version: 1, board: JSON.stringify([board.size, board.centres]), walls: [...walls].sort(),
    elapsedMs: 48000, attemptElapsedMs: 2000, hints: 2, notes: { cells: [[0, 1]], edges: [] } }
  await page.goto('./favicon.svg')
  await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify(legacy)), { key: PROGRESS_KEY, legacy })
  return legacy
}

async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name, exact: true }).click()
  return JSON.parse(await readFile(await (await pending).path(), 'utf8'))
}

test('migration, Today, first-run and Stats use the current board and preserve preferences offline', async ({ context, page, browserName }) => {
  await page.clock.setFixedTime(new Date('2026-09-26T12:00:00Z'))
  const legacy = await seed(page, ['0:1'])
  await page.evaluate(() => localStorage.setItem('daily-puzzles:theme', 'dark'))
  await page.goto('#/archive/' + DAILY_ID)
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(1)
  await expect(page.locator('.onboarding-panel')).toHaveCount(0)
  await drawWalls(page, ['4:5'])
  const first = await currentRow(page)
  expect(first.progress?.walls).toEqual(['0:1', '4:5'])
  await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify({ ...legacy, walls: ['2:3'] })), { key: PROGRESS_KEY, legacy })
  await page.reload()
  const copy = await download(page, 'Download older copy')
  expect(JSON.parse(copy.keys[PROGRESS_KEY]).walls).toEqual(['2:3'])
  await page.getByRole('button', { name: 'Keep current board' }).click()
  await expect(page.getByText('An older version saved', { exact: false })).toHaveCount(0)
  await page.goto('#/')
  await expect(page.getByRole('link', { name: /Resume Galaxies at/ })).toBeVisible()
  await page.goto('#/stats')
  const file = await download(page, 'Export backup')
  expect(JSON.parse(file.keys[PROGRESS_KEY])).toMatchObject({ walls: ['0:1', '4:5'], hints: 2, notes: legacy.notes })
  expect(file.keys['daily-puzzles:theme']).toBe('dark')
  expect(Object.keys(file.keys).some(key => /claimed|galaxy-local/.test(key))).toBe(false)
  if (browserName === 'chromium') await context.setOffline(true)
  try {
    await page.locator('input[type=file]').setInputFiles({
      name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)),
    })
    await expect(page.getByText(/Backup imported/)).toBeVisible()
    const imported = await currentRow(page)
    expect(imported.generation).not.toBe(first.generation)
    expect(imported.progress?.walls).toEqual(['2:3'])
    expect(await page.evaluate(() => localStorage.getItem('daily-puzzles:theme'))).toBe('dark')
    await page.goto('#/archive/' + DAILY_ID)
    await expect(page.locator('[data-galaxy-edge="2:3"]')).toHaveAttribute('aria-pressed', 'true')
  } finally { await context.setOffline(false) }
})

test('an unsaved local edit can be downloaded and discarded explicitly', async ({ page }) => {
  await openDaily(page)
  await drawWalls(page, ['0:1'])
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('galaxy-local/command/') && JSON.parse(value).edit) throw Error('Quota')
      original.call(this, key, value)
    }
  })
  await drawWalls(page, ['4:5'])
  await expect(page.getByRole('alert')).toContainText('can’t be saved')
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(2)
  expect((await currentRow(page)).progress?.walls).toEqual(['0:1'])
  const file = await download(page, 'Download my moves')
  expect(JSON.parse(file.keys[PROGRESS_KEY]).walls).toEqual(['0:1', '4:5'])
  await page.getByRole('button', { name: 'Discard local changes and reload' }).click()
  await expect(page.locator('.galaxy-edge.drawn')).toHaveCount(1)
})

test('database denial preserves v1 and offers recovery without starting a competing writer', async ({ page }) => {
  const original = await seed(page, ['0:1'])
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get() { throw Error('Blocked') } }))
  await page.goto('#/archive/' + DAILY_ID)
  await expect(page.getByRole('button', { name: 'Reload saved board', includeHidden: true })).toBeVisible()
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), PROGRESS_KEY)).toEqual(original)
  await expect(page.locator('.galaxies-game')).toHaveCount(0)
})

for (const kind of ['locks', 'history', 'rotation']) {
  test(`published solve handles denied ${kind} and retries only the failed step`, async ({ page }) => {
    const walls = await solutionWalls(page)
    await seed(page, walls.slice(0, -1))
    await openDaily(page)
    await page.evaluate(kind => {
      if (kind === 'locks') Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'daily-puzzles:stats') {
          if (kind === 'history') {
            Storage.prototype.setItem = set
            throw Error('History refused')
          }
          set.call(this, 'history-writes', String(Number(localStorage.getItem('history-writes')) + 1))
        }
        set.call(this, key, value)
      }
      if (kind === 'rotation') {
        const put = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function (value) {
          const request = put.call(this, value)
          if (value.progress === null) {
            IDBObjectStore.prototype.put = put
            request.onsuccess = () => this.transaction.abort()
          }
          return request
        }
      }
    }, kind)
    await drawWalls(page, walls.slice(-1))
    const history = () => page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
    if (kind === 'rotation') {
      await expect(page.getByRole('button', { name: 'Retry cleanup' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Retry saving solve' })).toHaveCount(0)
      expect(await history()).not.toBeNull()
      await page.getByRole('button', { name: 'Retry cleanup' }).click()
      await expect(page.getByRole('button', { name: 'Retry cleanup' })).toHaveCount(0)
      expect(await page.evaluate(() => localStorage.getItem('history-writes'))).toBe('1')
    } else {
      await expect(page.getByRole('button', { name: 'Retry saving solve' })).toBeVisible()
      expect(await history()).toBeNull()
      await expect(page.locator('.passport-celebration')).toHaveCount(0)
      expect((await currentRow(page)).progress?.walls).toEqual(walls.slice(0, -1).sort())
      if (kind === 'locks') await page.evaluate(() => Reflect.deleteProperty(navigator, 'locks'))
      await page.getByRole('button', { name: 'Retry saving solve' }).click()
    }
    await expect(page.locator('.passport-celebration')).toContainText('Galaxies stamp earned!')
    expect(JSON.parse((await history())!)).toHaveLength(1)
    expect((await currentRow(page)).progress).toBeNull()
  })
}

test('focus after an untouched clock flush still permits the first move', async ({ page }) => {
  await openDaily(page)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect.poll(async () => (await currentRow(page)).progress?.walls).toEqual([])
  const untouched = await currentRow(page)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const focused = await currentRow(page)
  expect(focused.generation).toBe(untouched.generation)
  expect(focused.progress?.revision).toBe(untouched.progress?.revision)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await drawWalls(page, ['0:1'])
  const edited = await currentRow(page)
  expect(edited.generation).toBe(untouched.generation)
  expect(edited.progress?.revision).not.toBe(untouched.progress?.revision)
  expect(edited.progress?.walls).toEqual(['0:1'])
})

test('late solve Retry preserves a fresh replay and exposes the stale board for download', async ({ context, page }) => {
  const walls = await solutionWalls(page)
  await seed(page, walls.slice(0, -1))
  await openDaily(page)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'daily-puzzles:stats') throw Error('Rejected')
      set.call(this, key, value)
    }
  })
  await drawWalls(page, walls.slice(-1))
  const retry = page.getByRole('button', { name: 'Retry saving solve' })
  await expect(retry).toBeVisible()
  const winner = await context.newPage()
  await openDaily(winner)
  await drawWalls(winner, walls.slice(-1))
  await expect(winner.locator('.passport-celebration')).toContainText('Galaxies stamp earned!')
  await winner.reload()
  await expect(winner.locator('.galaxy-board')).toBeVisible()
  await drawWalls(winner, ['4:5'])
  const before = await currentRow(winner)
  await retry.click()
  await expect(page.getByRole('alert')).toContainText('ended or been replaced')
  await expect(retry).toHaveCount(0)
  const copy = await download(page, 'Download my moves')
  expect(JSON.parse(copy.keys[PROGRESS_KEY]).walls).toEqual(walls.slice(0, -1).sort())
  const after = await currentRow(page)
  expect(after.generation).toBe(before.generation)
  expect(after.progress?.walls).toEqual(['4:5'])
  expect(after.progress?.hints).toBe(0)
})

test('closing published play during rotation lets Stats recover the confirmed solve before replay', async ({ context, page }) => {
  const walls = await solutionWalls(page)
  await seed(page, walls.slice(0, -1))
  await openDaily(page)
  const before = await currentRow(page)
  await holdRotation(page)
  await drawWalls(page, walls.slice(-1))
  await expect(page).toHaveTitle('rotation held')
  await page.close()
  const fresh = await context.newPage()
  await fresh.goto('./favicon.svg')
  const rolledBack = await currentRow(fresh)
  expect(rolledBack.generation).toBe(before.generation)
  expect(rolledBack.progress?.revision).toBe(before.progress?.revision)
  expect(rolledBack.progress?.walls).toEqual(walls.slice(0, -1).sort())
  await fresh.goto('#/stats')
  const backup = await download(fresh, 'Export backup')
  expect(backup.keys[PROGRESS_KEY]).toBeUndefined()
  expect(JSON.parse(backup.keys['daily-puzzles:stats'])).toHaveLength(1)
  const ended = await currentRow(fresh)
  expect(ended.generation).not.toBe(before.generation)
  expect(ended.progress).toBeNull()
  await openDaily(fresh)
  await expect(fresh.locator('.galaxy-edge.drawn')).toHaveCount(0)
  await drawWalls(fresh, ['0:1'])
  const replay = await currentRow(fresh)
  expect(replay.generation).toBe(ended.generation)
  expect(replay.progress?.hints).toBe(0)
  expect(replay.progress?.walls).toEqual(['0:1'])
})

test('a valid backup can recover a board even when the local legacy copy is unreadable', async ({ page }) => {
  const legacy = await seed(page, ['0:1'])
  await page.evaluate(key => localStorage.setItem(key, '{'), PROGRESS_KEY)
  await page.goto('#/stats')
  const file = { version: 1, app: 'daily-puzzles', exportedAt: 0, keys: { [PROGRESS_KEY]: JSON.stringify(legacy) } }
  await page.locator('input[type=file]').setInputFiles({
    name: 'recovery.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
  })
  await expect(page.getByText(/Backup imported/)).toBeVisible()
  expect((await currentRow(page)).progress).toMatchObject(legacy)
  expect(await page.evaluate(key => localStorage.getItem(key), PROGRESS_KEY)).toBe('{')
})
