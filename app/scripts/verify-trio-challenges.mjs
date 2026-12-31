/** Run against the local production build. No fixtures, seeded progress or answer oracle. */
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { devices, webkit } from 'playwright'
import { preview } from 'vite'

const output = process.argv[2]
if (output) await mkdir(output, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4198, strictPort: true } })
const base = server.resolvedUrls.local[0]
const browser = await webkit.launch()
try {
  for (const [width, height] of [[1280, 900], [390, 844], [320, 568]]) {
    const phone = width < 600
    const page = await browser.newPage({
      ...(phone ? devices['iPhone 13'] : devices['Desktop Safari']),
      viewport: { width, height }, serviceWorkers: 'block',
    })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== new URL(base).origin || request.method() !== 'GET' ||
        /solution|submit_result|\/rpc\//i.test(url.pathname) || ['xhr', 'fetch'].includes(request.resourceType())) {
        errors.push(url.pathname)
        return route.abort()
      }
      return route.continue()
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const press = async name => phone ? button(name).tap() : button(name).click()
    const saved = id => page.evaluate(key => {
      const value = JSON.parse(localStorage.getItem('daily-puzzles.trio-preview.v1.' + key))
      return value && [value.cells, value.notes, value.hints]
    }, id)
    const picker = page.getByLabel('Choose a board')
    const hint = 'Get an explained hint'
    await page.goto(base + '#/preview/trio?board=2')
    await button(hint).waitFor().catch(async error => {
      console.error(page.url(), errors, await page.locator('body').innerText())
      throw error
    })
    await press(hint)
    await press('Apply move')
    const legacy = await saved('trio-preview-2')
    assert.ok(legacy)
    for (const [index, moves] of [133, 133, 115].entries()) {
      const id = 'trio-challenge-v1-' + (index + 1)
      await picker.selectOption(id)
      await page.getByText(`Challenge ${index + 1} of 3 · Unranked · 9×9`).waitFor()
      assert.equal(await page.getByRole('gridcell').count(), 81)
      assert.ok(page.url().endsWith('?board=' + id))
      const fitted = () => page.evaluate(w => innerWidth === w && document.documentElement.scrollWidth <= w, width)
      assert.ok(await fitted())
      let pairHints = 0
      for (let move = 0; move < moves; move++) {
        // Use real pointer/touch controls for the opening and pair moves.
        // Fire the remaining button clicks directly to keep the nine walks short.
        if (move === 0) await press(hint)
        else await button(hint).dispatchEvent('click')
        const proof = await page.locator('.hint-panel').evaluate(panel => ({
          reasons: [...panel.querySelectorAll('li')].map(li => li.textContent),
          targets: document.querySelectorAll('[data-hint="target"]').length,
          support: document.querySelectorAll('[data-hint="support"]').length,
          fits: document.documentElement.scrollWidth <= innerWidth,
        }))
        assert.ok(proof.targets === 1 && proof.support && proof.fits && proof.reasons.length && proof.reasons.every(Boolean))
        const pair = proof.reasons.at(-1).includes('The = pair')
        if (pair && ++pairHints === 1) {
          const visible = await page.locator('.hint-panel').evaluate(panel => {
            const reason = panel.querySelector('li').getBoundingClientRect()
            const apply = panel.querySelector('.apply-hint').getBoundingClientRect()
            return reason.top + 22 <= Math.min(apply.top - 8, innerHeight)
          })
          assert.ok(visible, 'The first line of reasoning should be visible')
          if (output && index === 0) {
            await page.screenshot({ path: `${output}/challenge-${width}.png`, fullPage: true, scale: 'css' })
          }
          await page.getByRole('button', { name: /Show hint target/ }).click()
          const target = await page.locator('[data-hint="target"]').boundingBox()
          const panel = await page.locator('.hint-panel').boundingBox()
          assert.ok(target.y >= 0 && target.y + target.height <= (phone ? panel.y : height), 'Show target clears the hint panel')
        }
        if (pair || move === 0 || move === moves - 1) await press('Apply move')
        else await button('Apply move').dispatchEvent('click')
        if (pair && pairHints === 1) {
          const after = await saved(id)
          assert.equal(after[2], move + 1)
          await press('Undo last move')
          assert.notDeepEqual(await saved(id), after)
          await press('Redo last move')
          assert.deepEqual(await saved(id), after)
          await picker.selectOption('2')
          assert.deepEqual(await saved('trio-preview-2'), legacy)
          await picker.selectOption(id)
          await page.reload()
          await button(hint).waitFor()
          assert.deepEqual(await saved(id), after)
          assert.ok(await button('Undo last move').isDisabled())
          assert.match(await page.locator('.game-status').textContent(), new RegExp('Hints used: ' + (move + 1) + '$'))
        }
      }
      assert.ok(pairHints >= 4)
      await page.getByText(/Solved in .*Choose another board/).waitFor()
      assert.equal(await saved(id), null)
      assert.deepEqual(await saved('trio-preview-2'), legacy)
      assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key =>
        key === 'daily-puzzles:stats' || key.startsWith('daily-puzzles.trio.v1.'))), [])
      assert.deepEqual(errors, [])
      assert.ok(await fitted())
      console.log({ width, id, moves, pairHints })
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
