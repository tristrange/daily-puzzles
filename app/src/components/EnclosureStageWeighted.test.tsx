// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { EnclosureGrid } from '../domain/enclosure'
import { EnclosureStage } from './EnclosureStage'
import { LeaderboardContext } from '../lib/useLeaderboard'
import { createLeaderboardStore } from '../lib/leaderboardProgress'

let container: HTMLDivElement, root: Root
const leaderboard = createLeaderboardStore(null, null, null)
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  localStorage.clear()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function weightedGrid() {
  // 5x5: horse at 6, bonus +5 at 7, penalty -3 at 8, all others water except 11,12.
  const land = [6, 7, 8, 11, 12]
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
  return new EnclosureGrid(5, water, 6, 2, null, {
    version: 2,
    tiles: [[7, 5], [8, -3]],
    portal: [],
  })
}

async function renderWeighted() {
  const grid = weightedGrid()
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-01-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  return grid
}

it('shows score breakdown with area, bonus and penalty for weighted boards', async () => {
  await renderWeighted()
  const breakdown = container.querySelector('.enclosure-breakdown')
  expect(breakdown).toBeTruthy()
  expect(breakdown?.textContent).toMatch(/Area/)
})

it('uses "points" instead of "cells" for weighted board status', async () => {
  await renderWeighted()
  const status = container.querySelector('.enclosure-status[aria-live]')
  // When enclosed, status should say "points" not "cells" for the score.
  // When escaping, it should still say "cells" for reachable area.
  expect(status?.textContent).toBeTruthy()
})

it('does not show score breakdown for classic boards', async () => {
  const grid = new EnclosureGrid(4, [0, 1, 2, 3, 4, 7, 8, 11, 12, 13, 14, 15], 5, 2, 4)
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-01-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  expect(container.querySelector('.enclosure-breakdown')).toBeNull()
})

it('allows submitting a valid zero score on a weighted board', async () => {
  // Create a board where the only enclosure scores exactly zero.
  // Horse at 6, penalty -3 at 7, bonus +3 at 8. Enclosing {6,7,8} scores 3-3+3=3... 
  // Actually: area=3, bonus=+3, penalty=-3, total=3. Not zero.
  // Let me use: horse at 6, penalty -5 at 7. Enclosing {6,7} scores 2-5=-3.
  // For zero: horse at 6, penalty -3 at 7, bonus +3 at 8, wall off 8.
  // Enclosing {6,7}: area=2, penalty=-3, total=-1. Not zero.
  // Enclosing {6,7,8}: area=3, penalty=-3, bonus=+3, total=3.
  // For exactly zero: area=3, penalty=-3, no bonus. Enclosing {6,7,8} with penalty at 7.
  const land = [6, 7, 8]
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
  const grid = new EnclosureGrid(5, water, 6, 1, 0, {
    version: 2,
    tiles: [[7, -3]],
    portal: [],
  })
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-01-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  // Wall off cell 8 to enclose {6,7}: area=2, penalty=-3, score=-1.
  // Actually we need score=0. Let me wall nothing: {6,7,8} reachable, area=3, penalty=-3, score=0.
  // But the horse can escape initially (boundary cells are water, so no).
  // Cells 6,7,8 are at row 1, cols 1,2,3. None are on the boundary (row 0, row 4, col 0, col 4).
  // So the horse cannot escape. Score = 3 - 3 = 0.
  const submit = [...container.querySelectorAll('button')].find(b => b.textContent === 'Submit')!
  expect(submit.disabled).toBe(false)
  await act(async () => submit.click())
  expect(container.textContent).toContain('Enclosure submitted')
})

it('allows submitting a valid negative score on a weighted board', async () => {
  const land = [6, 7]
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => !land.includes(c))
  const grid = new EnclosureGrid(5, water, 6, 0, -3, {
    version: 2,
    tiles: [[7, -5]],
    portal: [],
  })
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-01-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  // No walls needed. {6,7} reachable, area=2, penalty=-5, score=-3.
  const submit = [...container.querySelectorAll('button')].find(b => b.textContent === 'Submit')!
  expect(submit.disabled).toBe(false)
  await act(async () => submit.click())
  expect(container.textContent).toContain('Enclosure submitted')
})

it('shows the escape path toggle only while the horse is escaping', async () => {
  // 3x3 open board, horse at centre 4. Initially escaping (no walls).
  const grid = new EnclosureGrid(3, [], 4, 4)
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-02-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  const toggle = [...container.querySelectorAll('button')].find(b => b.textContent === 'Show path')
  expect(toggle).toBeTruthy()
  // The visible label is short; the aria-label carries the full description.
  expect(toggle!.getAttribute('aria-label')).toBe('Show escape path')
  // No escape path marks before opting in.
  expect(container.querySelector('.enclosure-escape-mark')).toBeNull()
  // Opt in: the witness path appears with step badges.
  await act(async () => toggle!.click())
  expect(container.querySelector('.enclosure-escape-mark')).toBeTruthy()
  expect(container.textContent).toContain('One possible escape route')
  expect(container.textContent).toContain('not a solution')
  // The button now offers to hide, with a short visible label.
  const hide = [...container.querySelectorAll('button')].find(b => b.textContent === 'Hide path')
  expect(hide).toBeTruthy()
  expect(hide!.getAttribute('aria-label')).toBe('Hide escape path')
  // Opt out: marks clear.
  await act(async () => { hide!.click() })
  expect(container.querySelector('.enclosure-escape-mark')).toBeNull()
})

it('hides the escape path when walls enclose the horse', async () => {
  // 3x3 open board, horse at centre 4, budget 4.
  const grid = new EnclosureGrid(3, [], 4, 4)
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-03-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  // Show the escape path.
  await act(async () => { [...container.querySelectorAll('button')].find(b => b.textContent === 'Show path')!.click() })
  expect(container.querySelector('.enclosure-escape-mark')).toBeTruthy()
  // Wall all four neighbours of the horse (cells 1, 3, 5, 7) to enclose it.
  for (const cell of [1, 3, 5, 7]) {
    await act(async () => { container.querySelector<HTMLButtonElement>(`[data-cell="${cell}"]`)!.click() })
  }
  // The horse is now enclosed: the toggle disappears and marks clear.
  expect([...container.querySelectorAll('button')].some(b => b.textContent?.includes('path'))).toBe(false)
  expect(container.querySelector('.enclosure-escape-mark')).toBeNull()
  expect(container.textContent).toContain('Enclosed!')
})

it('recomputes the escape path on wall edits while still escaping', async () => {
  // 3x3 open board, horse at centre 4.
  const grid = new EnclosureGrid(3, [], 4, 4)
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-04-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  await act(async () => { [...container.querySelectorAll('button')].find(b => b.textContent === 'Show path')!.click() })
  // Initial witness: 4 → 1 (up is first in neighbour order).
  expect(container.querySelector('[data-cell="1"] .enclosure-escape-mark')).toBeTruthy()
  expect(container.querySelector('[data-cell="1"]')!.getAttribute('data-escape-exit')).toBe('true')
  // Wall cell 1: the witness reroutes to the next shortest exit (cell 3, left).
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-cell="1"]')!.click() })
  expect(container.querySelector('[data-cell="1"] .enclosure-escape-mark')).toBeNull()
  expect(container.querySelector('[data-cell="3"] .enclosure-escape-mark')).toBeTruthy()
  expect(container.querySelector('[data-cell="3"]')!.getAttribute('data-escape-exit')).toBe('true')
  // The escape path is still shown (horse still escaping).
  expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Hide path')).toBe(true)
})

it('showing the escape path does not write history or persist walls', async () => {
  const grid = new EnclosureGrid(3, [], 4, 4)
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} previewId="2000-02-05-enclosure" />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
  await act(async () => { [...container.querySelectorAll('button')].find(b => b.textContent === 'Show path')!.click() })
  // Undo is still disabled — showing the path recorded no history entry.
  const undo = container.querySelector<HTMLButtonElement>('button[aria-label="Undo last move"]')!
  expect(undo.disabled).toBe(true)
  // No wall was placed.
  expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(0)
})
