// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readStoredStats, STATS_STORAGE_KEY } from '../lib/stats'
import { TentsPreviewPage } from './TentsPreviewPage'

const publication = vi.hoisted(() => ({ offerSolve: vi.fn() }))
vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: publication.offerSolve, status: 'disabled' }) }))

const IDs = ['tents-preview-10', 'tents-preview-11', 'tents-preview-12'] as const
let container: HTMLDivElement, root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.stubGlobal('scrollTo', vi.fn())
  localStorage.clear()
  publication.offerSolve.mockClear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const click = async (selector: string) => {
  const button = container.querySelector<HTMLButtonElement>(selector)
  expect(button, selector).toBeDefined()
  expect(button!.disabled).toBe(false)
  await act(async () => button!.click())
}
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)!
const renderAt = async (board: string) => {
  await act(async () => root.render(<MemoryRouter initialEntries={[`/preview/tents?board=${board}`]}><TentsPreviewPage /></MemoryRouter>))
}

it('solves all three qualified previews from empty with public Hint and Apply only', async () => {
  const fetchSpy = vi.fn(() => { throw Error('Unexpected request') })
  vi.stubGlobal('fetch', fetchSpy)
  for (const [index, id] of IDs.entries()) {
    await renderAt(id)
    const picker = container.querySelector('select')!
    expect(picker.value).toBe(id)
    expect([...picker.options].slice(0, 9).map(option => option.value)).toEqual(Array.from({ length: 9 }, (_, i) => `${i + 1}`))
    expect(container.querySelector('.puzzle-detail')?.textContent).toContain(`Unranked qualified preview ${index + 1} of 3`)
    expect(container.querySelector('.puzzle-detail')?.textContent).toContain(`Board ${index + 10} of 12 · 10×10`)
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(100)
    for (let step = 0; step < 82; step++) {
      await click('[aria-label="Get an explained hint"]')
      const panel = container.querySelector('.hint-panel')
      expect(panel, `${id} step ${step}`).not.toBeNull()
      expect(panel!.querySelector('li')?.textContent).toBeTruthy()
      const target = container.querySelector<HTMLElement>('[data-hint="target"]')!
      const title = panel!.querySelector('h2')?.textContent
      expect(['Place a tent', 'Mark grass']).toContain(title)
      await click('.apply-hint')
      expect(target.getAttribute('aria-label')).toContain(title === 'Place a tent' ? 'Tent' : 'Grass')
      if (step === 0) {
        await click('[aria-label="Check progress"]')
        expect(container.textContent).toContain('Your tents and grass are correct so far.')
        await click('[aria-label="Undo last move"]')
        expect(target.getAttribute('aria-label')).not.toContain(title === 'Place a tent' ? 'Tent' : 'Grass')
        await click('[aria-label="Redo last move"]')
        expect(target.getAttribute('aria-label')).toContain(title === 'Place a tent' ? 'Tent' : 'Grass')
      }
    }
    expect(container.querySelector('.trio-feedback')?.textContent).toContain('Solved')
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Get an explained hint"]')?.disabled).toBe(true)
    expect(localStorage.getItem(`daily-puzzles.tents-preview.v1.${id}`)).toBeNull()
    expect(localStorage.getItem(`daily-puzzles.tents.v1.${id}`)).toBeNull()
    expect(readStoredStats()).toEqual([])
    await act(async () => root.unmount())
    root = createRoot(container)
  }
  expect(publication.offerSolve).not.toHaveBeenCalled()
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull()
})

it('keeps separate preview saves across boards, reload and undo without daily progress', async () => {
  await renderAt('tents-preview-10')
  await act(async () => cell(0).focus())
  await act(async () => { cell(0).dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })) })
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  const key10 = 'daily-puzzles.tents-preview.v1.tents-preview-10'
  expect(localStorage.getItem(key10)).not.toBeNull()
  const picker = container.querySelector('select')!
  picker.value = 'tents-preview-11'
  await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(container.querySelector('.puzzle-detail')?.textContent).toContain('Unranked qualified preview 2 of 3')
  expect(cell(0).getAttribute('aria-label')).toContain('Empty')
  expect(localStorage.getItem(key10)).not.toBeNull()
  expect(localStorage.getItem('daily-puzzles.tents-preview.v1.tents-preview-11')).toBeNull()
  container.querySelector<HTMLSelectElement>('select')!.value = 'tents-preview-10'
  await act(async () => { container.querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  await act(async () => root.unmount())
  root = createRoot(container)
  await renderAt('tents-preview-10')
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Undo last move"]')?.disabled).toBe(true)
  await act(async () => cell(99).focus())
  await act(async () => { cell(99).dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })) })
  expect(cell(99).getAttribute('aria-label')).toContain('Tent')
  await click('[aria-label="Undo last move"]')
  expect(cell(99).getAttribute('aria-label')).toContain('Empty')
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  await act(async () => root.unmount())
  root = createRoot(container)
  await renderAt('tents-preview-10')
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  expect(cell(99).getAttribute('aria-label')).toContain('Empty')
  expect(Object.keys(localStorage).filter(key => key.startsWith('daily-puzzles.tents.v1.'))).toEqual([])
  expect(readStoredStats()).toEqual([])
  expect(publication.offerSolve).not.toHaveBeenCalled()
})
