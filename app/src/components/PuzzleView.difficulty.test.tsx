// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import queens from '../../public/puzzles/2026-10-27.json'
import star from '../../public/puzzles/2026-10-27-star.json'
import { parsePuzzle } from '../domain/puzzle'
import { loadPuzzle } from '../lib/puzzles'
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

async function render(raw: unknown) {
  const puzzle = parsePuzzle(raw)
  vi.mocked(loadPuzzle).mockResolvedValue(puzzle)
  await act(async () => {
    root.render(<MemoryRouter><PuzzleView id={puzzle.id} /></MemoryRouter>)
    await vi.dynamicImportSettled()
  })
  return puzzle
}

function meta(): string {
  return container.querySelector('.puzzle-meta')?.textContent ?? ''
}

it('hides the Queens difficulty band on the puzzle page even when the file records one', async () => {
  // 2026-10-27.json carries band 2 ("Medium"); the heading still shows date and size.
  const puzzle = await render(queens)
  expect(puzzle.difficulty).toBe(2)
  expect(meta()).toContain('8×8')
  expect(meta()).not.toContain('Medium')
  expect(container.querySelector('.puzzle-meta')?.textContent).not.toMatch(/Easy|Medium|Hard|Expert|Nightmare/)
})

it('keeps the difficulty label for a non-Queens family that records a band', async () => {
  await render({ ...star, difficulty: 5 })
  expect(meta()).toContain('Nightmare')
})
