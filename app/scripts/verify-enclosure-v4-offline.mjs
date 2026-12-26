// Use a fresh browser context with synthetic responses. Never change published files.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:4187'
const load = async name => JSON.parse(await readFile(new URL(`../src/domain/enclosureV4${name}.json`, import.meta.url), 'utf8'))
const previews = await load('Previews')
const index = previews.findIndex(p => p.mechanics.tiles.some(([, d]) => d > 0) && p.mechanics.portal.length)
assert(index >= 0)
const { size, horse, water, wallBudget, optimalScore, mechanics, seed } = previews[index]
const id = '2026-11-11-enclosure'
const puzzle = { id, type: 'enclosure', seed, generatorVersion: 4, board: { size, horse, water, wallBudget, optimalWeightedScore: optimalScore, mechanics } }
const solution = { ...(await load('Solutions'))[index], id }
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true })
    page.setDefaultTimeout(14000)
    page.on('pageerror', e => console.error(e.message))
    await page.addInitScript(({ puzzle, solution }) => {
      // Only the first online visit can use the synthetic server responses.
      if (sessionStorage.getItem('downloaded')) return
      const fetch = window.fetch.bind(window)
      window.fetch = async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname
        if (path.endsWith(`/puzzles/${puzzle.id}.json`)) return Response.json(puzzle)
        if (path.endsWith(`/solutions/enclosure/${puzzle.id}.json`)) return Response.json(solution)
        return fetch(input, init)
      }
    }, { puzzle, solution })
    await page.goto(`${base}/#/archive/${id}`)
    await page.locator('.onboarding-start').click()
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    const tap = async cell => page.locator(`[data-cell="${cell}"]`).tap()
    const adjacent = [horse - size, horse - 1, horse + 1, horse + size].filter(c => !water.includes(c))
    for (const cell of adjacent) await tap(cell)
    await page.getByRole('button', { name: 'Submit enclosure' }).click()
    await page.getByText('Optimal solution available offline.', { exact: true }).waitFor()
    await page.evaluate(() => sessionStorage.setItem('downloaded', '1'))
    await page.context().setOffline(true)
    await page.reload()
    await page.getByRole('button', { name: 'Show optimal solution' }).click()
    await page.getByRole('button', { name: 'Hide optimal solution' }).click()
    for (const cell of adjacent) await tap(cell)
    for (const cell of solution.walls) await tap(cell)
    await page.getByRole('button', { name: 'Save best score' }).click()
    await page.waitForFunction(score => JSON.parse(localStorage.getItem('daily-puzzles:stats'))[0].enclosureBest.score === score, optimalScore)
    await page.reload()
    await page.getByRole('grid').waitFor()
    const [stats] = await page.evaluate(() => JSON.parse(localStorage.getItem('daily-puzzles:stats')))
    assert.equal(stats.enclosureFirst.score, 1)
    assert.equal(stats.enclosureBest.score, optimalScore)
    assert.equal(await page.locator('[data-wall="true"]').count(), solution.walls.length)
    console.log(engine.name(), stats.enclosureFirst.score, stats.enclosureBest.score)
  } finally { await browser.close() }
}
