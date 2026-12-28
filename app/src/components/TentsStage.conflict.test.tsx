// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/tents-previews.json'
import { createTentsGame, TentsGrid, type TentsGame, type TentsMark } from '../domain/tents'
import { readTentsProgress, storeTentsProgress } from '../lib/tentsProgress'
import { TentsStage } from './TentsStage'

vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: vi.fn() }) }))
const fixture = raw[6]!
const board = new TentsGrid('2026-11-04-tents', fixture.size, fixture.trees, fixture.rowClues, fixture.colClues)
let container: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  localStorage.clear(); container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)!
async function click(name: string) { expect(button(name), name).toBeDefined(); await act(async () => button(name).click()) }
async function mount(game: TentsGame) {
  storeTentsProgress(board, game, { elapsedMs: 0 }, 0, true)
  const puzzle = { id: board.id, puzzleType: 'tents' as const, seed: 1, generatorVersion: 1, board, difficulty: null }
  await act(async () => root.render(<MemoryRouter><TentsStage board={board} puzzle={puzzle} /></MemoryRouter>))
}

/** Two horizontally adjacent non-tree cells, used to create a touching-tent conflict. */
function touchingPair(): [number, number] {
  for (let a = 0; a < board.size ** 2; a++) {
    if (board.trees.includes(a)) continue
    const col = a % board.size
    if (col + 1 < board.size && !board.trees.includes(a + 1)) return [a, a + 1]
  }
  throw Error('No adjacent non-tree cells found')
}

function gameWithTouchingTents(): TentsGame {
  const [a, b] = touchingPair()
  return createTentsGame(board).map((_, i): TentsMark => i === a || i === b ? 1 : 0)
}

it('shows the specific rule violation instead of a generic contradiction message', async () => {
  await mount(gameWithTouchingTents())
  await click('Get an explained hint')
  const feedback = container.querySelector('.trio-feedback')?.textContent ?? ''
  expect(feedback).toContain('touch')
  expect(feedback).toContain('The tent at')
  expect(feedback).not.toContain('Your tents or grass lead to a contradiction')
})

it('does not charge a hint for a contradiction', async () => {
  await mount(gameWithTouchingTents())
  await click('Get an explained hint')
  expect(readTentsProgress(board, true)?.hints).toBe(0)
})

it('highlights the evidence cells on the board', async () => {
  const [a, b] = touchingPair()
  await mount(gameWithTouchingTents())
  await click('Get an explained hint')
  for (const cell of [a, b]) {
    expect(container.querySelector(`[data-cell="${cell}"]`)?.getAttribute('data-conflict')).toBe('true')
  }
})

it('clears the specific evidence message when the player edits the board', async () => {
  const [a, b] = touchingPair()
  await mount(gameWithTouchingTents())
  await click('Get an explained hint')
  expect(container.querySelector('.trio-feedback')?.textContent).toContain('The tent at')
  // Edit a different cell — clearReview() clears the specific evidence.
  // The always-on direct conflict message may still show (the tents still touch).
  const game = createTentsGame(board)
  const target = game.findIndex((_, i) => !board.trees.includes(i) && i !== a && i !== b)
  const cellEl = container.querySelector<HTMLButtonElement>(`[data-cell="${target}"]`)!
  await act(async () => { cellEl.click() })
  const feedback = container.querySelector('.trio-feedback')?.textContent ?? ''
  expect(feedback).not.toContain('The tent at')
})
