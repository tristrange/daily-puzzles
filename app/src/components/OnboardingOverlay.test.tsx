// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { ONBOARDING_CONTENT } from '../domain/onboardingContent'
import { WORD_PATHS_WALKTHROUGH_GRID } from '../domain/wordPathsWalkthrough'
import { PUZZLE_LESSON_PATHS } from '../lib/lessonPaths'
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

const WALKTHROUGH_FAMILIES = {
  galaxies: '.galaxy-walkthrough',
  'train-tracks': '.tracks-walkthrough',
  tents: '.tents-walkthrough',
  queens: '.queens-walkthrough',
  'star-battle': '.star-battle-walkthrough',
  sudoku: '.sudoku-walkthrough',
  'killer-sudoku': '.killer-sudoku-walkthrough',
  trio: '.trio-walkthrough',
  nurikabe: '.nurikabe-walkthrough',
  'word-paths': '.word-paths-walkthrough',
  enclosure: '.enclosure-walkthrough',
} as const

it.each(PUZZLE_TYPES)('renders a labelled modal introduction for %s with rules and controls', async (type) => {
  await render(type)
  const panel = dialog()
  expect(panel).not.toBeNull()
  expect(panel!.getAttribute('role')).toBe('dialog')
  expect(panel!.getAttribute('aria-modal')).toBe('true')
  const labelledBy = panel!.getAttribute('aria-labelledby')
  expect(panel!.querySelector(`#${labelledBy}`)?.textContent).toContain(PUZZLE_TYPE_LABEL[type])
  if (type in WALKTHROUGH_FAMILIES) {
    // Walkthrough families render the interactive walkthrough instead of static lists.
    expect(panel!.querySelector(WALKTHROUGH_FAMILIES[type as keyof typeof WALKTHROUGH_FAMILIES])).not.toBeNull()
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
  await render('sudoku')
  const panel = dialog()!
  // Match the overlay's own focusable selector, including tabindex containers
  // like the walkthrough scroll frame.
  const focusable = [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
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

it('offers the guided Word Paths lesson now that its course exists', async () => {
  await render('word-paths')
  const lesson = container.querySelector<HTMLAnchorElement>('a[href="/learn/word-paths"]')
  expect(lesson).not.toBeNull()
  expect(lesson!.getAttribute('aria-label')).toContain('guided Word Paths lesson')
  expect(container.querySelector('a[href="/how-to-play#word-paths"]')).not.toBeNull()
})

it('offers the guided Horse Enclosure lesson now that its course exists', async () => {
  await render('enclosure')
  const lesson = container.querySelector<HTMLAnchorElement>('a[href="/learn/enclosure"]')
  expect(lesson).not.toBeNull()
  expect(lesson!.getAttribute('aria-label')).toContain('guided Horse Enclosure lesson')
  expect(container.querySelector('a[href="/how-to-play#enclosure"]')).not.toBeNull()
})

it.each(PUZZLE_TYPES)('offers the guided lesson for %s now that every family has a course, and keeps the full rules link', async (type) => {
  await render(type)
  const path = PUZZLE_LESSON_PATHS[type]
  expect(path).not.toBeNull()
  expect(container.querySelector(`a[href="${path}"]`)).not.toBeNull()
  expect(container.querySelector(`a[href="/how-to-play#${type}"]`)).not.toBeNull()
})

it('offers the guided lesson for galaxies alongside the full rules link', async () => {
  await render('galaxies')
  expect(container.querySelector('a[href="/learn/galaxies"]')).not.toBeNull()
  expect(container.querySelector('a[href="/how-to-play#galaxies"]')).not.toBeNull()
})

it.each(PUZZLE_TYPES.filter((t) => !(t in WALKTHROUGH_FAMILIES)))('labels the %s example as a solved or a partial board', async (type) => {
  await render(type)
  const tag = container.querySelector('.onboarding-example-tag')
  const complete = ONBOARDING_CONTENT[type].example!.complete
  expect(tag?.textContent).toBe(complete ? 'Solved board' : 'Partial board')
  expect(tag!.classList.contains('complete')).toBe(complete)
})

it.each(['train-tracks', 'tents'] as const)('draws the clue gutter beside the %s practice board', async (type) => {
  await render(type)
  // Both practice boards are 5×5.
  const size = 5
  if (type === 'train-tracks') {
    // Corner plus one clue per column and per row of the 5×5 practice board.
    expect(container.querySelectorAll('.tracks-walkthrough-board .tracks-count').length).toBe(2 * size + 1)
  } else {
    // One clue per column and per row of the 5×5 practice board.
    expect(container.querySelectorAll('.tents-walkthrough-board .tents-clue').length).toBe(2 * size)
  }
})

it.each(['train-tracks', 'tents', 'queens', 'star-battle', 'sudoku', 'killer-sudoku', 'trio', 'nurikabe'] as const)('keeps the guided lesson link for the %s walkthrough', async (type) => {
  await render(type)
  const lesson = container.querySelector<HTMLAnchorElement>(`a[href="/learn/${type}"]`)
  expect(lesson).not.toBeNull()
  expect(lesson!.getAttribute('aria-label')).toContain('guided')
  expect(container.querySelector(`a[href="/how-to-play#${type}"]`)).not.toBeNull()
})

it('renders the word-paths walkthrough with its length slots instead of the static example', async () => {
  await render('word-paths')
  // The first-run experience is the interactive walkthrough; its practice
  // board lists the same kind of length slots the live board shows.
  expect(container.querySelector('.word-paths-walkthrough')).not.toBeNull()
  expect(container.querySelector('.onboarding-example-grid')).toBeNull()
  const slots = container.querySelectorAll('.word-paths-walkthrough .word-slots li')
  expect(slots).toHaveLength(WORD_PATHS_WALKTHROUGH_GRID.wordLengths.length)
})

it('renders the enclosure walkthrough instead of the static examples', async () => {
  await render('enclosure')
  expect(container.querySelector('.enclosure-walkthrough')).not.toBeNull()
  expect(container.querySelector('.onboarding-example-grid')).toBeNull()
  expect(container.querySelector('.onboarding-extra-example')).toBeNull()
  // The walkthrough board reuses the live enclosure visual language.
  expect(container.querySelector('.enclosure-walkthrough .enclosure-board')).not.toBeNull()
  expect(container.querySelector('.enclosure-walkthrough .enclosure-horse')).not.toBeNull()
})
