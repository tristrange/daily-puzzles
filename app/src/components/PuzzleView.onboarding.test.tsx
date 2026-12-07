// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import queens from '../../public/puzzles/2026-10-27.json'
import tracksSmall from '../../public/puzzles/2026-10-27-tracks-small.json'
import tracksLarge from '../../public/puzzles/2026-10-27-tracks-large.json'
import { isMarksPuzzle, parsePuzzle, type Puzzle } from '../domain/puzzle'
import { createGame } from '../domain/game'
import { loadPuzzle } from '../lib/puzzles'
import { markIntroduced, ONBOARDING_STORAGE_KEY, readOnboardingRecord } from '../lib/onboarding'
import { storeMarksProgress } from '../lib/marksProgress'
import { STATS_STORAGE_KEY } from '../lib/stats'
import { PuzzlePage } from '../pages/PuzzlePage'
import { Shell } from './Shell'
import { PuzzleView } from './PuzzleView'

vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: vi.fn(), status: 'disabled' }) }))
vi.mock('../lib/puzzles', async original => ({
  ...await original<typeof import('../lib/puzzles')>(),
  loadPuzzle: vi.fn(),
}))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.clear()
  sessionStorage.clear()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Mount a fresh PuzzleView for a puzzle, as a new visit would. */
async function visit(raw: unknown): Promise<Puzzle> {
  const puzzle = parsePuzzle(raw)
  vi.mocked(loadPuzzle).mockResolvedValue(puzzle)
  await act(async () => {
    root.render(<MemoryRouter><PuzzleView key={puzzle.id} id={puzzle.id} /></MemoryRouter>)
    await vi.dynamicImportSettled()
  })
  return puzzle
}

async function remount(raw: unknown): Promise<Puzzle> {
  await act(async () => root.unmount())
  container.remove()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  return visit(raw)
}

const dialog = () => container.querySelector<HTMLElement>('.onboarding-panel')
const startButton = () => container.querySelector<HTMLButtonElement>('.onboarding-start')
const heading = () => container.querySelector<HTMLElement>('.puzzle-heading')
const stage = () => container.querySelector<HTMLElement>('article.puzzle > div:not(.puzzle-heading):not(.onboarding-backdrop)')

async function dismiss() {
  await act(async () => { startButton()!.click() })
}

it('shows the introduction on a first visit, and only marks the family when dismissed', async () => {
  await visit(queens)
  expect(dialog()).not.toBeNull()
  expect(dialog()!.getAttribute('aria-modal')).toBe('true')
  // Loading and rendering the page alone must not mark the family: prefetching
  // a board is not being introduced to it.
  expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull()
  expect(document.activeElement).toBe(startButton())

  await dismiss()
  expect(dialog()).toBeNull()
  expect(readOnboardingRecord().introduced['queens']).toBeTypeOf('number')
  // Manual rules access stays available during play.
  expect(container.querySelector('a.puzzle-rules')).not.toBeNull()
})

it('makes the page behind the introduction inert while it is visible, and restores it on dismiss', async () => {
  await visit(queens)
  expect(heading()!.hasAttribute('inert')).toBe(true)
  expect(stage()!.hasAttribute('inert')).toBe(true)
  // The dialog itself is not inert.
  expect(dialog()!.hasAttribute('inert')).toBe(false)

  await dismiss()
  expect(heading()!.hasAttribute('inert')).toBe(false)
  expect(stage()!.hasAttribute('inert')).toBe(false)
})

it('makes every background control inert — global navigation, skip link, archive back link — while visible', async () => {
  vi.mocked(loadPuzzle).mockResolvedValue(parsePuzzle(queens))
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/archive/2026-10-27']}>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/archive/:id" element={<PuzzlePage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    await vi.dynamicImportSettled()
  })
  const background = () => [
    container.querySelector<HTMLElement>('.site-header'),
    container.querySelector<HTMLElement>('.skip-link'),
    container.querySelector<HTMLElement>('.offline-status'),
    container.querySelector<HTMLElement>('.back-link'),
    heading(),
    stage(),
  ]
  expect(dialog()).not.toBeNull()
  for (const element of background()) {
    expect(element, `${element?.className} is inert while onboarding`).not.toBeNull()
    expect(element!.hasAttribute('inert')).toBe(true)
  }
  // The dialog itself stays interactive.
  expect(dialog()!.hasAttribute('inert')).toBe(false)
  expect(document.activeElement).toBe(startButton())

  await dismiss()
  for (const element of background()) {
    expect(element!.hasAttribute('inert')).toBe(false)
  }
})

it('does not show again on a reload or a later puzzle of the same family', async () => {
  await visit(queens)
  await dismiss()
  await remount(queens)
  expect(dialog()).toBeNull()

  // A different date and a different board of the same family stay introduced.
  markIntroduced('queens', 1)
  await remount({ ...queens, id: '2026-10-20' })
  expect(dialog()).toBeNull()
})

it('shows once per family across variants: a Train Tracks size change is not a new game', async () => {
  await visit(tracksSmall)
  expect(dialog()).not.toBeNull()
  await dismiss()
  expect(readOnboardingRecord().introduced['train-tracks']).toBeTypeOf('number')

  await remount(tracksLarge)
  expect(dialog()).toBeNull()

  // A different family still gets its own introduction.
  await remount(queens)
  expect(dialog()).not.toBeNull()
})

it('does not show to an existing player with a recorded solve', async () => {
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify([
    { id: '2026-10-26', puzzleType: 'queens', size: 8, elapsedMs: 61000, hints: 0, solvedAt: 1761500000000 },
  ]))
  await visit(queens)
  expect(dialog()).toBeNull()
  expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull()
})

it('does not show when an unfinished attempt is already saved, and keeps that attempt', async () => {
  const puzzle = parsePuzzle(queens)
  if (!isMarksPuzzle(puzzle)) throw new Error('expected a marks puzzle')
  storeMarksProgress(puzzle.id, createGame(puzzle.board), { elapsedMs: 42_000 }, 0)
  await visit(queens)
  expect(dialog()).toBeNull()
  // The restored attempt's timer is intact, not reset by an introduction.
  expect(container.querySelector('.timer-value')?.textContent).toContain('0:42')
})

it('dismisses with Escape and persists the acknowledgement', async () => {
  await visit(queens)
  await act(async () => {
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(dialog()).toBeNull()
  expect(readOnboardingRecord().introduced['queens']).toBeTypeOf('number')
})

it('closes without crashing when storage rejects writes, and still shows when reads fail', async () => {
  const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
  await visit(queens)
  expect(dialog()).not.toBeNull()
  await dismiss()
  expect(dialog()).toBeNull()
  expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull()
  setSpy.mockRestore()

  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
  await remount(queens)
  expect(dialog()).not.toBeNull()
})

it('does not accumulate play time while the introduction is visible, and resumes on dismiss', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  try {
    await visit(queens)
    expect(dialog()).not.toBeNull()
    const timer = () => container.querySelector('.timer-value')?.textContent ?? ''
    expect(timer()).toBe('0:00')

    await act(async () => { vi.advanceTimersByTime(5000) })
    expect(timer()).toBe('0:00')

    await dismiss()
    // Dismissing re-arms the active baseline immediately, so every one of the
    // 3500ms of ticks after it is charged (a page refocus would lose the first).
    await act(async () => { vi.advanceTimersByTime(3500) })
    expect(timer()).toBe('0:03')
    const saved = JSON.parse(localStorage.getItem('daily-puzzles.marks-progress.2026-10-27') ?? 'null')
    expect(saved.elapsedMs).toBe(3500)
  } finally {
    vi.useRealTimers()
  }
})

it('works fully offline: the introduction reads only local storage', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
  vi.stubGlobal('caches', undefined)
  await visit(queens)
  expect(dialog()).not.toBeNull()
  await dismiss()
  expect(dialog()).toBeNull()
})
