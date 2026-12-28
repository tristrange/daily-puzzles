// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import pilot from '@shared/docs/measurements/trio-pilot.json'
import raw from '../data/trio-previews.json'
import { createTrioGame, isTrioValue, TrioGrid, type TrioGame, type TrioValue } from '../domain/trio'
import { readTrioProgress, storeTrioProgress } from '../lib/trioProgress'
import { TrioStage } from './TrioStage'

vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: vi.fn() }) }))
const board = new TrioGrid('2026-11-04-trio', raw[0]!.givens, raw[0]!.relations)
const solution = pilot.samples[0]!.solution.map(value => { if (!isTrioValue(value)) throw Error('Invalid fixture'); return value })
const open = board.givens.flatMap((value, cell) => value === 0 ? [cell] : [])
let container: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  localStorage.clear(); container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)!
async function click(name: string) { expect(button(name), name).toBeDefined(); await act(async () => button(name).click()) }
async function mount(game: TrioGame) {
  storeTrioProgress(board, game, { elapsedMs: 0 }, true, 0)
  const puzzle = { id: board.id, puzzleType: 'trio' as const, seed: 1, generatorVersion: 1, board, difficulty: null }
  await act(async () => root.render(<MemoryRouter><TrioStage board={board} puzzle={puzzle} /></MemoryRouter>))
}

it('shows the specific rule violation instead of a generic contradiction message', async () => {
  // Place four suns in row 1 — a direct count violation.
  const game = createTrioGame(board), cells = [...game.cells]
  const row0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(cell => board.givens[cell] === 0)
  for (const cell of row0.slice(0, 4)) cells[cell] = 1
  await mount({ ...game, cells })
  await click('Get an explained hint')
  const feedback = container.querySelector('.trio-feedback')?.textContent ?? ''
  expect(feedback).toContain('Row 1')
  expect(feedback).toContain('suns')
  expect(feedback).toContain('exactly three')
  expect(feedback).not.toContain('Your placed symbols lead to a contradiction')
})

it('does not charge a hint for a contradiction', async () => {
  const game = createTrioGame(board), cells = [...game.cells]
  const row0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(cell => board.givens[cell] === 0)
  for (const cell of row0.slice(0, 4)) cells[cell] = 1
  await mount({ ...game, cells })
  await click('Get an explained hint')
  expect(readTrioProgress(board, true)?.hints).toBe(0)
})

it('highlights the evidence cells on the board', async () => {
  const game = createTrioGame(board), cells = [...game.cells]
  const row0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(cell => board.givens[cell] === 0)
  const placed = row0.slice(0, 4)
  for (const cell of placed) cells[cell] = 1
  await mount({ ...game, cells })
  await click('Get an explained hint')
  for (const cell of placed) {
    expect(container.querySelector(`[data-cell="${cell}"]`)?.getAttribute('data-conflict')).toBe('true')
  }
})

it('clears conflict evidence when the player edits the board', async () => {
  const game = createTrioGame(board), cells = [...game.cells]
  const row0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(cell => board.givens[cell] === 0)
  for (const cell of row0.slice(0, 4)) cells[cell] = 1
  await mount({ ...game, cells })
  await click('Get an explained hint')
  expect(container.querySelector('.trio-feedback')?.textContent).toContain('Row 1')
  // Edit a cell — this calls begin() which calls clearReview().
  const target = open.find(cell => cells[cell] === 0)!
  const cellEl = container.querySelector<HTMLButtonElement>(`[data-cell="${target}"]`)!
  await act(async () => { cellEl.click() })
  const feedback = container.querySelector('.trio-feedback')?.textContent ?? ''
  expect(feedback).not.toContain('exactly three')
})

it('shows specific evidence for a derived contradiction with no direct conflict', async () => {
  // A wrong entry with no immediate trioConflicts — the deduction chain fails.
  const game = createTrioGame(board), cells = [...game.cells]
  const wrong = open.flatMap(cell => ([1, 2, 3] as const).flatMap(value => {
    const trial = cells.map((original, i): TrioValue => i === cell ? value : original)
    return value !== solution[cell] ? [{ cell, value, trial }] : []
  }))[0]!
  await mount({ ...game, cells: wrong.trial })
  await click('Get an explained hint')
  const feedback = container.querySelector('.trio-feedback')?.textContent ?? ''
  // Either a specific evidence message or the generic fallback — but never silent.
  expect(feedback.length).toBeGreaterThan(0)
  expect(feedback).not.toContain('Your placed symbols lead to a contradiction')
  expect(readTrioProgress(board, true)?.hints).toBe(0)
})

it('hint count increments only for shown hints, not contradictions', async () => {
  // A contradiction is uncharged.
  const game = createTrioGame(board), cells = [...game.cells]
  const row0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(cell => board.givens[cell] === 0)
  for (const cell of row0.slice(0, 4)) cells[cell] = 1
  await mount({ ...game, cells })
  await click('Get an explained hint')
  expect(readTrioProgress(board, true)?.hints).toBe(0)
})
