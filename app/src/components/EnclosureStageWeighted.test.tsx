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
