import { expect, test } from '@playwright/test'
import { drawWalls, isolateDaily, openDaily } from './galaxyDaily'
import { currentRow } from './galaxyTransactions'

test.beforeEach(async ({ context, baseURL }) => isolateDaily(context, baseURL!))

test('back navigation revalidates a restored document before a stale edit can replace current progress', async ({ context, page }) => {
  await page.addInitScript(() => {
    window.addEventListener('pageshow', event => { document.documentElement.dataset['restored'] = String(event.persisted) })
  })
  await openDaily(page)
  await drawWalls(page, ['0:1'])
  await currentRow(page)
  await page.goto('./favicon.svg')
  const other = await context.newPage()
  await openDaily(other)
  await drawWalls(other, ['4:5'])
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.locator('html')).toHaveAttribute('data-restored', 'true')
  await expect(page.getByRole('alert')).toContainText('Another tab changed')
  expect((await currentRow(page)).progress?.walls).toEqual(['0:1', '4:5'])
})
