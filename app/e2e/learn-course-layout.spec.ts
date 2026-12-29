import { expect, test } from '@playwright/test'

const courses = ['queens', 'sudoku', 'killer-sudoku', 'star-battle', 'trio', 'nurikabe', 'tents', 'train-tracks', 'galaxies', 'word-paths', 'enclosure']

for (const [width, height] of [[320, 740], [390, 844], [768, 1024], [1024, 768], [1180, 820], [1280, 900]] as const) {
  test(`course cards and catalog links use available space at ${width}px${width === 1024 ? ' @smoke' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/#/learn')
    const catalog = page.locator('.learn-game-cards > li')
    await expect(catalog).toHaveCount(courses.length)
    await expect(catalog.locator('a.lesson-link')).toHaveCount(courses.length)
    await expect(catalog.locator('a.tool-button')).toHaveCount(0)
    await expect(catalog.first()).toHaveCSS('display', 'grid')
    await page.getByRole('link', { name: 'Learn Queens →' }).click()
    await expect(page).toHaveURL(/#\/learn\/queens$/)
    for (const course of courses) {
      await page.goto('/#/learn/' + course)
      const cards = page.locator('ol.lesson-cards > li')
      await expect(cards.first()).toBeVisible()
      const dimensions = await cards.evaluateAll(elements => elements.map(card => {
        const element = card as HTMLElement
        const title = element.querySelector('h2')!
        const links = element.querySelector('.lesson-exercise-links')!
        const box = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return {
          display: style.display, direction: style.flexDirection,
          titleStartsAtLeft: Math.abs(title.getBoundingClientRect().left - links.getBoundingClientRect().left) < 2,
          linksWide: links.getBoundingClientRect().width > box.width * .6,
          overflow: element.scrollWidth > element.clientWidth + 1,
        }
      }))
      for (const card of dimensions) {
        expect(card, course).toEqual({ display: 'flex', direction: 'column', titleStartsAtLeft: true, linksWide: true, overflow: false })
      }
    }
  })
}
