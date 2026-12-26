import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5187'
const out = process.argv[3] ?? '/tmp/weighted-enclosure'
await mkdir(out, { recursive: true })
const load = async name => JSON.parse(await readFile(new URL(`../src/domain/enclosureV4${name}.json`, import.meta.url), 'utf8'))
const previews = await load('Previews')
const solutions = await load('Solutions')
const index = previews.findIndex(p => p.size === 16 && p.mechanics.portal.length && p.mechanics.tiles.length)
assert(index >= 0)
const { walls } = solutions[index]
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    for (const [width, height] of [[320, 568], [375, 667], [812, 375], [768, 1024], [1024, 768], [1280, 900]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, colorScheme: width === 768 ? 'dark' : 'light' })
      page.setDefaultTimeout(9000)
      page.on('pageerror', e => console.error(e.message))
      await page.goto(base + '/#/preview/enclosure-experimental')
      await page.getByRole('combobox').selectOption(String(index))
      const grid = page.getByRole('grid')
      await page.locator('[data-portal="b"]').waitFor()
      const box = await grid.boundingBox()
      assert(Math.abs(box.width - box.height) < 2)
      const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await fits()
      const target = cell => page.locator(`[data-cell="${cell}"]`)
      await page.screenshot({path: `${out}/${engine.name()}-${width}-start.png`,fullPage:true})
      await page.locator('[data-portal="a"]').tap()
      assert.equal(await page.locator('[data-wall="true"]').count(), 0)
      await page.getByRole('button', { name: 'Zoom', exact: true }).tap()
      await fits()
      assert((await target(walls[0]).boundingBox()).width >= 44)
      await target(walls[0]).tap()
      assert.equal(await target(walls[0]).getAttribute('data-wall'), 'true')
      await page.getByRole('button', { name: 'Fit board' }).tap()
      for (const cell of walls.slice(1)) await target(cell).tap()
      await page.getByRole('button', { name: 'Submit enclosure' }).tap()
      await page.getByRole('button', { name: 'Show optimal solution' }).tap()
      await page.locator('[data-readonly="true"]').first().waitFor()
      await page.getByRole('button', { name: 'Hide optimal solution' }).tap()
      await fits()
      assert(await page.getByRole('gridcell').evaluateAll(cells => cells.every(cell => {
        const { width, height } = cell.getBoundingClientRect()
        return Math.abs(width - height) < 2
      })))
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({path: `${out}/${engine.name()}-${width}.png`,fullPage:true})
      console.log(engine.name(), width, height, box.width)
      await page.close()
    }
  } finally { await browser.close() }
}
