// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { ONBOARDING_CONTENT } from '../domain/onboardingContent'
import { OnboardingOverlay } from './OnboardingOverlay'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(type: PuzzleType, onDismiss = vi.fn(), returnTo = '/archive/2026-10-27') {
  await act(async () => {
    root.render(<MemoryRouter><OnboardingOverlay puzzleType={type} returnTo={returnTo} fromToday={false} onDismiss={onDismiss} /></MemoryRouter>)
  })
  return onDismiss
}

const dialog = () => container.querySelector<HTMLElement>('.onboarding-panel')

it.each(PUZZLE_TYPES)('renders a labelled modal introduction for %s with rules and controls', async (type) => {
  await render(type)
  const panel = dialog()
  expect(panel).not.toBeNull()
  expect(panel!.getAttribute('role')).toBe('dialog')
  expect(panel!.getAttribute('aria-modal')).toBe('true')
  const labelledBy = panel!.getAttribute('aria-labelledby')
  expect(panel!.querySelector(`#${labelledBy}`)?.textContent).toContain(PUZZLE_TYPE_LABEL[type])
  if (type === 'galaxies') {
    // Galaxies renders the interactive walkthrough instead of static lists.
    expect(panel!.querySelector('.galaxy-walkthrough')).not.toBeNull()
    expect(panel!.querySelector('.onboarding-start')?.textContent).toContain('Skip walkthrough')
    return
  }
  const lists = panel!.querySelectorAll('.onboarding-list')
  expect(lists.length).toBe(2)
  for (const list of lists) expect(list.querySelectorAll('li').length).toBeGreaterThanOrEqual(2)
  expect(panel!.querySelector('.onboarding-start')?.textContent).toContain('Start playing')
  // The decorative example is present and hidden from assistive technology.
  expect(panel!.querySelector('.onboarding-example-grid')?.getAttribute('aria-hidden')).toBe('true')
})

it('moves focus to the start action on open and restores it on close', async () => {
  const before = document.createElement('button')
  document.body.append(before)
  before.focus()
  expect(document.activeElement).toBe(before)
  await render('queens')
  const start = container.querySelector<HTMLButtonElement>('.onboarding-start')!
  expect(document.activeElement).toBe(start)
  await act(async () => root.unmount())
  expect(document.activeElement).toBe(before)
  before.remove()
  // Remount for the afterEach unmount.
  root = createRoot(container)
})

it('dismisses with the primary action and with Escape', async () => {
  const onDismiss = await render('queens')
  await act(async () => { container.querySelector<HTMLButtonElement>('.onboarding-start')!.click() })
  expect(onDismiss).toHaveBeenCalledTimes(1)

  const second = await render('trio', vi.fn())
  await act(async () => {
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(second).toHaveBeenCalledTimes(1)
})

it('keeps Tab inside the dialog', async () => {
  await render('queens')
  const panel = dialog()!
  const focusable = [...panel.querySelectorAll<HTMLElement>('button, a[href]')]
  const last = focusable[focusable.length - 1]!
  last.focus()
  expect(document.activeElement).toBe(last)
  await act(async () => {
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  })
  expect(document.activeElement).toBe(focusable[0])
})

it('offers the guided lesson only where a course exists, and always links the full rules', async () => {
  await render('queens')
  const lesson = container.querySelector<HTMLAnchorElement>('a[href="/learn/queens"]')
  expect(lesson).not.toBeNull()
  expect(lesson!.getAttribute('aria-label')).toContain('guided Queens lesson')
  expect(container.querySelector('a[href="/how-to-play#queens"]')).not.toBeNull()
})

it('passes the canonical archive path of the loaded puzzle as the lesson return target', async () => {
  // /star-battle is not a valid return path for LessonLayout; the overlay must
  // hand it the puzzle's own /archive/<id> URL instead.
  const seen: { current: unknown } = { current: null }
  function Probe() {
    const location = useLocation()
    useEffect(() => { seen.current = location.state }, [location])
    return null
  }
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/star-battle']}>
        <Routes>
          <Route path="/star-battle" element={<OnboardingOverlay puzzleType="star-battle" returnTo="/archive/2026-10-27-star" fromToday={false} onDismiss={() => {}} />} />
          <Route path="/learn/star-battle" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await act(async () => { container.querySelector<HTMLAnchorElement>('a[href="/learn/star-battle"]')!.click() })
  expect(seen.current).toEqual({ returnTo: '/archive/2026-10-27-star', fromToday: false })
})

it.each(['word-paths', 'enclosure', 'galaxies'] as const)('offers no guided lesson for %s, but keeps the full rules link', async (type) => {
  await render(type)
  expect(container.querySelector('a[href^="/learn/"]')).toBeNull()
  expect(container.querySelector(`a[href="/how-to-play#${type}"]`)).not.toBeNull()
})

it.each(PUZZLE_TYPES.filter((t) => t !== 'galaxies'))('labels the %s example as a solved or a partial board', async (type) => {
  await render(type)
  const tag = container.querySelector('.onboarding-example-tag')
  const complete = ONBOARDING_CONTENT[type].example!.complete
  expect(tag?.textContent).toBe(complete ? 'Solved board' : 'Partial board')
  expect(tag!.classList.contains('complete')).toBe(complete)
})

it.each(['train-tracks', 'tents'] as const)('draws the clue gutter beside the %s example', async (type) => {
  await render(type)
  const size = ONBOARDING_CONTENT[type].example!.size
  // Corner plus one clue per column and per row.
  expect(container.querySelectorAll('.onboarding-clue').length).toBe(2 * size + 1)
  const clues = [...container.querySelectorAll('.onboarding-clue')].map((node) => node.textContent)
  expect(clues).toContain(String(ONBOARDING_CONTENT[type].example!.rowClues![0]))
  expect(clues).toContain(String(ONBOARDING_CONTENT[type].example!.colClues![0]))
})

it('draws the 3×3 box borders on the Sudoku family examples', async () => {
  await render('sudoku')
  // Two internal vertical and two internal horizontal box lines per row/column.
  expect(container.querySelectorAll('.onboarding-example-cell.box-right').length).toBe(18)
  expect(container.querySelectorAll('.onboarding-example-cell.box-bottom').length).toBe(18)
})

it('draws killer-sudoku cages as dashed outlines with their sums', async () => {
  await render('killer-sudoku')
  const cages = ONBOARDING_CONTENT['killer-sudoku'].example!.cages!
  expect(container.querySelectorAll('.killer-cage').length).toBe(cages.reduce((sum, cage) => sum + cage.cells.length, 0))
  expect(container.querySelectorAll('.killer-sum').length).toBe(cages.length)
  expect(container.querySelector('.killer-sum')?.textContent).toBe(String(cages[0]!.sum))
})

it('draws the word lengths to fill on the word-paths example', async () => {
  await render('word-paths')
  const lengths = ONBOARDING_CONTENT['word-paths'].example!.wordLengths!
  const chips = [...container.querySelectorAll('.onboarding-length')].map((node) => node.textContent)
  expect(chips).toEqual(lengths.map((length) => `${length} letters`))
})
