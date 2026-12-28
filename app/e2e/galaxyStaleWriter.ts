import { expect, type BrowserContext, type Page } from '@playwright/test'
import { PROGRESS_KEY, drawWalls, openDaily, solutionWalls } from './galaxyDaily'
import { resetBoard } from './helpers'

/**
 * Hold an old tab immediately before the native v1 write. The intercepted
 * synchronous request blocks only A's renderer. B remains free to commit.
 * Never use this barrier inside an IndexedDB transaction.
 */
export async function withPendingLegacyWrite(
  context: BrowserContext,
  kind: 'clock' | 'event',
  whileHeld: (solver: Page, finalWall: string) => Promise<void>,
) {
  const stale = await context.newPage()
  await openDaily(stale)
  if (kind === 'event') {
    await stale.getByRole('button', { name: 'Get an explained hint' }).click()
    await expect(stale.locator('.hint-panel')).toBeVisible()
  }
  await drawWalls(stale, ['0:1'])
  const solver = await context.newPage()
  await openDaily(solver)
  const walls = await solutionWalls(solver)
  await resetBoard(solver)
  await drawWalls(solver, walls.slice(0, -1))
  const partial = await solver.evaluate(key => JSON.parse(localStorage.getItem(key)!), PROGRESS_KEY)
  expect(partial.walls).toEqual(walls.slice(0, -1).sort())

  let release!: () => void
  const resume = new Promise<void>(resolve => { release = resolve })
  const held = stale.waitForRequest('**/hold-v1-write', { timeout: 5000 })
  await stale.route('**/hold-v1-write', async route => {
    await resume
    await route.fulfill({ status: 200, body: 'released' })
  })
  await stale.evaluate(({ key, kind }) => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key && (window.event?.type === 'storage') === (kind === 'event')) {
        Storage.prototype.setItem = original
        const request = new XMLHttpRequest()
        request.open('GET', './hold-v1-write', false)
        request.send()
        if (request.status !== 200) throw Error('Failed to release legacy write')
      }
      original.call(this, name, value)
    }
  }, { key: PROGRESS_KEY, kind })
  try {
    if (kind === 'event') {
      // Trigger real progressMerge repair with a lower counter, as on import.
      expect(partial.hints).toBe(1)
      await solver.evaluate(key => {
        const current = JSON.parse(localStorage.getItem(key)!)
        localStorage.setItem(key, JSON.stringify({ ...current, hints: 0 }))
      }, PROGRESS_KEY)
    }
    await held
    await whileHeld(solver, walls.at(-1)!)
  } finally {
    release()
  }
  // Wait for this renderer's blocked task to finish before checking readers.
  await stale.evaluate(() => true)
  return { stale, solver, partial }
}
