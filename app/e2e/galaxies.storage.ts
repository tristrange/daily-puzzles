import { expect, test, type Page } from '@playwright/test'
import { buildGalaxyFixture } from './buildGalaxyFixture'
import { PROGRESS_KEY, drawWalls, isolateDaily, openDaily } from './galaxyDaily'
import { withPendingLegacyWrite } from './galaxyStaleWriter'

let script: string
test.beforeAll(async () => { script = await buildGalaxyFixture() })
test.beforeEach(async ({ context, baseURL }) => isolateDaily(context, baseURL!))

// Use a separate reader for the portable backup and raw row assertions.
async function openReader(page: Page) {
  await page.route('**/storage-reader', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto('./storage-reader')
  await page.addScriptTag({ content: script })
  await page.evaluate(() => window.openGalaxy())
}

for (const kind of ['clock', 'event'] as const) {
  test(`an in-flight v1 ${kind} write cannot resurrect the current attempt or leak into backup`, async ({ context }) => {
    const current = await context.newPage()
    const { stale, partial } = await withPendingLegacyWrite(context, script, kind, async (solver, finalWall) => {
      await openReader(current)
      expect(await current.evaluate(() => window.galaxy.progress?.walls)).toHaveLength(36)
      const upgraded = await context.newPage()
      await openDaily(upgraded)
      await drawWalls(upgraded, [finalWall])
      await expect(upgraded.locator('.passport-celebration')).toContainText('Galaxies stamp earned!')
      expect((await current.evaluate(() => window.galaxy.read()))?.progress).toBeNull()
      // Simulate v1 cleanup. The blocked renderer has already read its payload.
      await solver.evaluate(key => localStorage.removeItem(key), PROGRESS_KEY)
      expect(await solver.evaluate(key => localStorage.getItem(key), PROGRESS_KEY)).toBeNull()
    })
    // Positive control: the v1 shadow really was resurrected.
    const shadow = await stale.evaluate(key => JSON.parse(localStorage.getItem(key)!), PROGRESS_KEY)
    expect(shadow.revision).toBe(partial.revision)
    expect(shadow.walls).toHaveLength(36)

    const fresh = await context.newPage()
    await openReader(fresh)
    expect(await fresh.evaluate(() => window.galaxy.progress)).toBeNull()
    const backup = () => fresh.evaluate(async () => JSON.parse(await window.galaxy.backup()).keys)
    const ended = await backup()
    expect(ended[PROGRESS_KEY]).toBeUndefined()
    expect(JSON.parse(ended['daily-puzzles:stats'])).toHaveLength(1)

    await fresh.evaluate(() => window.galaxy.edit('4:5').committed)
    const replay = await fresh.evaluate(() => window.galaxy.read())
    expect(replay?.progress).toMatchObject({ walls: ['4:5'], notes: { edges: ['5:6'] } })
    await stale.evaluate(() => window.oldEdit(['2:3'], 2))
    await stale.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    expect(await current.evaluate(() => window.galaxy.read())).toEqual(replay)
    expect(JSON.parse((await backup())[PROGRESS_KEY])).toEqual(replay?.progress)
  })
}
