// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { STATS_STORAGE_KEY } from '../lib/stats'
import { KillerSudokuPreviewPage } from './KillerSudokuPreviewPage'
import { NurikabePreviewPage } from './NurikabePreviewPage'

// Fail if the public Hint flow consults the Check solver, even locally.
vi.mock('../domain/nurikabeSolve', () => ({
  solveNurikabe: () => { throw Error('Unexpected exact search') },
}))

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

it.each([
  ['killer-preview-v1-50014', 79],
  ['killer-preview-v1-50025', 76],
  ['killer-preview-v1-50027', 77],
  ['nurikabe-preview-v1-50014', 41],
  ['nurikabe-preview-v1-50026', 42],
  ['nurikabe-preview-v1-50035', 42],
  ['nurikabe-preview-v2-1', 73],
  ['nurikabe-preview-v2-2', 73],
  ['nurikabe-preview-v2-3', 71],
] as const)('solves %s through public Hint and Apply without Check or daily results', async (id, count) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('scrollTo', vi.fn())
  const fetch = vi.fn(() => { throw Error('Unexpected request') })
  vi.stubGlobal('fetch', fetch)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const killer = id.startsWith('killer')
  const Page = killer ? KillerSudokuPreviewPage : NurikabePreviewPage
  const key = `daily-puzzles.${killer ? 'sudoku' : 'nurikabe'}-preview.v1.${id}`
  const click = async (selector: string) => {
    const button = container.querySelector<HTMLButtonElement>(selector)!
    expect(button.disabled).toBe(false)
    await act(async () => button.click())
  }
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[`/?board=${id}`]}><Page /></MemoryRouter>))
    const picker = container.querySelector('select')!
    expect(picker.value).toBe(id)
    expect([...picker.options].slice(0, 3).map(o => o.value)).toEqual(['1', '2', '3'])
    const choose = async (value: string) => {
      picker.value = value
      await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    expect(container.querySelector('.puzzle-detail')?.textContent).toContain('Unranked preview')
    for (let i = 0; i < count; i++) {
      await click('[aria-label="Get an explained hint"]')
      const target = container.querySelector('[data-hint="target"]')!
      const title = container.querySelector('.hint-panel h2')?.textContent
      expect(title).toMatch(killer ? /^Place [1-9]$/ : /^(Shade sea|Mark land)$/)
      expect(container.querySelector('.hint-panel li')?.textContent).toBeTruthy()
      if (!killer) expect(container.querySelector('.hint-supporting')).toBeNull()
      await click('.apply-hint')
      expect(target.getAttribute('aria-label')).toContain(killer ? `, ${title!.at(-1)},` : title === 'Shade sea' ? 'Sea' : 'Land')
      if (i === 0) {
        const label = target.getAttribute('aria-label')
        const index = target.getAttribute('data-cell')
        await click('[aria-label="Undo last move"]')
        expect(target.getAttribute('aria-label')).toContain(killer ? 'Empty' : 'Unmarked')
        await click('[aria-label="Redo last move"]')
        await choose('1')
        expect(container.querySelector('.puzzle-detail')?.textContent).toContain('Preview · Board 1')
        expect(localStorage.getItem(key)).not.toBeNull()
        await choose(id)
        expect(container.querySelector(`[data-cell="${index}"]`)?.getAttribute('aria-label')).toBe(label)
        expect(container.querySelector('.game-status')?.textContent).toContain('Hints used: 1')
        expect(container.querySelector('[aria-label="Undo last move"]')?.hasAttribute('disabled')).toBe(true)
      }
    }
    expect(localStorage.getItem(key)).toBeNull()
    expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Choose another board to keep playing.')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
