import { expect, test } from '@playwright/test'
import terrain from '../../conformance/enclosure-cases/v5-playtest.json' with { type: 'json' }
import words from '../../conformance/word-paths/v4/previews.json' with { type: 'json' }
import galaxies from '../src/data/galaxies-previews.json' with { type: 'json' }
import killer from '../src/data/killer-sudoku-harder-v1.json' with { type: 'json' }
import nurikabe from '../src/data/nurikabe-challenge-v2.json' with { type: 'json' }
import queens from '../src/data/queens-challenge-v1.json' with { type: 'json' }
import stars from '../src/data/star-battle-challenge-v1.json' with { type: 'json' }
import tents from '../src/data/tents-previews.json' with { type: 'json' }
import tracks from '../src/data/tracks-previews.json' with { type: 'json' }
import trio from '../src/data/trio-challenges.json' with { type: 'json' }

test.use({ hasTouch: true })

const library = '/daily-puzzles/#/preview/challenges'
const sets = [
  { name: 'Killer Sudoku', path: 'killer-sudoku', boards: killer.map(b => ({ id: b.id, size: Math.sqrt(b.givens.length) })) },
  { name: 'Galaxies', path: 'galaxies/experimental', boards: galaxies },
  { name: 'Word Paths', path: 'word-paths', boards: words.map(b => ({ id: b.id, size: b.width })) },
  { name: 'Horse Enclosure', path: 'enclosure/terrain', boards: terrain.boards.map(b => ({ id: b.key, size: b.size })) },
  { name: 'Tents', path: 'tents', boards: tents.filter(b => 'source' in b) },
  { name: 'Nurikabe', path: 'nurikabe', boards: nurikabe },
  { name: 'Star Battle', path: 'star-battle', boards: stars },
  { name: 'Train Tracks', path: 'train-tracks', boards: tracks.map(b => ({ id: b.id, size: b.width })) },
  { name: 'Queens', path: 'queens/challenges', boards: queens },
  { name: 'Trio', path: 'trio', boards: trio.map(b => ({ id: b.id, size: Math.sqrt(b.givens.length) })) },
]

test('the direct library opens each unranked set and Back returns to it @basepath', async ({ page }) => {
  const unexpected: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' || /\/(puzzles|solutions)\//.test(request.url())) unexpected.push(request.url())
  })
  await page.goto(library)
  const main = page.getByRole('main')
  const heading = main.getByRole('heading', { name: 'Challenge library' })
  await expect(heading).toBeVisible()
  await expect(main).toContainText('Experimental · Unranked')
  await expect(main).toContainText('don’t affect daily scores')
  expect(sets).toHaveLength(10)
  expect(sets.reduce((total, set) => total + set.boards.length, 0)).toBe(32)
  await expect(main.getByRole('link')).toHaveCount(sets.length)
  await expect(page.getByRole('navigation').getByRole('link', { name: /challenge/i })).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)

  for (const { name, path, boards } of sets) {
    const card = main.getByRole('link', { name: new RegExp(name) })
    const ids = boards.map(b => b.id)
    const sizes = [...new Set(boards.map(b => `${b.size}×${b.size}`))]
    await expect(card).toContainText(new RegExp(`${boards.length} (terrain )?boards`))
    await expect(card).toContainText(sizes.join(', '))
    await card.click()
    await expect(page).toHaveURL(`/daily-puzzles/#/preview/${path}?board=${ids[0]}`)
    await expect(main.getByRole('heading', { name, level: 1 })).toBeVisible()
    const picker = main.getByRole('combobox').filter({ has: page.locator(`option[value="${ids[0]}"]`) })
    await expect(picker).toHaveValue(ids[0]!)
    // Some games group challenges alongside older practice options.
    expect(await picker.evaluate((select: HTMLSelectElement) => {
      const group = select.selectedOptions[0]!.parentElement!
      return Array.from(group.querySelectorAll('option'), option => option.value)
    })).toEqual(ids)
    await page.goBack()
    await expect(page).toHaveURL(library)
    await expect(heading).toBeVisible()
  }
  expect(unexpected).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))).toBeNull()
})

test('library cards fit both themes and support keyboard and touch @basepath', async ({ page, browserName }) => {
  await page.goto(library)
  const cards = page.getByRole('main').getByRole('link')
  await expect(cards).toHaveCount(sets.length)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      expect(await cards.evaluateAll(links => links.every(link =>
        link.clientHeight >= 44 && link.clientWidth >= 44 && link.scrollWidth <= link.clientWidth,
      ))).toBe(true)
    }
  }
  await page.getByRole('main').focus()
  // macOS WebKit includes links in the tab order with Option+Tab.
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
  await expect(cards.first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Killer Sudoku', level: 1 })).toBeVisible()
  await page.goBack()
  await cards.last().tap()
  await expect(page.getByRole('heading', { name: 'Trio', level: 1 })).toBeInViewport()
})
