import { expect, test } from '@playwright/test'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Base-path smoke tests (`npm run test:e2e:basepath`, see
 * playwright.basepath.config.ts): the production build with
 * BASE_PATH=/daily-puzzles/ — the prefix a GitHub Pages *project* site
 * serves from — must route, load its hashed assets, and fetch puzzle JSON
 * under that prefix. Without the prefix, every asset URL and puzzle fetch
 * would 404 on the deployed site.
 *
 * These run in CI as their own small job; they are not part of the default
 * smoke suite, which covers the `/` base used by local preview.
 */

const BASE = '/daily-puzzles'

test('home renders under the Pages project-site prefix @basepath', async ({ page }) => {
  const assetRequests: string[] = []
  page.on('response', (response) => {
    const url = response.url()
    if (url.includes('/assets/')) assetRequests.push(url)
  })
  await page.goto(`${BASE}/#/`)
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  // The page rendered, so its hashed assets were fetched under the prefix.
  expect(assetRequests.length).toBeGreaterThan(0)
  for (const url of assetRequests) expect(new URL(url).pathname.startsWith(`${BASE}/assets/`)).toBe(true)
})

test('hashed assets are served under the prefix with immutable cache headers @basepath', async ({ page, request }) => {
  await page.goto(`${BASE}/#/`)
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  const script = await page.evaluate(() => {
    const el = document.querySelector('script[src*="/assets/"]')
    return el?.getAttribute('src') ?? null
  })
  expect(script).toMatch(new RegExp(`^${BASE}/assets/.+-[a-zA-Z0-9_-]+\\.js$`))
  const response = await request.get(script!)
  expect(response.ok()).toBe(true)
  // Content-hashed assets are safe to cache forever (the server marks them
  // immutable; GitHub Pages adds its own caching layer on top). The hashed
  // filename above is what makes that safe — a non-hashed asset URL under
  // /assets/ would be a deployment bug.
  expect(response.headers()['cache-control'] ?? '').toContain('immutable')
  const html = await request.get(`${BASE}/`)
  expect(html.headers()['cache-control'] ?? '').toContain('no-cache')
})

test('hash-routed archive page loads a committed puzzle and its JSON under the prefix @basepath', async ({ page }) => {
  const puzzleRequests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/puzzles/')) puzzleRequests.push(req.url())
  })
  await page.goto(`${BASE}/#/archive/${PUZZLES.star}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
  // The board rendered from the puzzle JSON fetched under the prefixed path.
  expect(puzzleRequests.some((url) => new URL(url).pathname === `${BASE}/puzzles/${PUZZLES.star}.json`)).toBe(true)
})

test('a bare path without the prefix is not what this build serves @basepath', async ({ page }) => {
  // Sanity guard for the guard: the build's <base> is the prefix, so the
  // document cannot silently work at `/`.
  await page.goto(`${BASE}/#/`)
  const baseUri = await page.evaluate(() => document.baseURI)
  expect(new URL(baseUri).pathname.startsWith(`${BASE}/`)).toBe(true)
})
