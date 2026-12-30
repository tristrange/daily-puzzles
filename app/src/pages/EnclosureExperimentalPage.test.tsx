// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import playtest from '../../../conformance/enclosure-cases/v5-playtest.json'
import { EnclosureGrid, evaluate } from '../domain/enclosure'
import legacy from '../domain/enclosureExperimentalPreviews.json'
import current from '../domain/enclosureV4Previews.json'
import { parseEnclosureSolution } from '../lib/enclosureSolution'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { STATS_STORAGE_KEY } from '../lib/stats'
import { LeaderboardContext } from '../lib/useLeaderboard'
import { EnclosureExperimentalPage } from './EnclosureExperimentalPage'

const path = '#/preview/enclosure-experimental'
const leaderboard = createLeaderboardStore(null, null, null)
let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn())
  vi.spyOn(leaderboard, 'offerSolve')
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

async function open(query: string) {
  window.history.replaceState(null, '', path + query)
  await act(async () => root.render(<HashRouter>
    <LeaderboardContext.Provider value={leaderboard}><EnclosureExperimentalPage /></LeaderboardContext.Provider>
  </HashRouter>))
}
const tap = async (selector: string) => {
  const button = container.querySelector<HTMLButtonElement>(selector)!
  await act(async () => button.click())
}
const wall = (cell: number) => tap(`[data-cell="${cell}"]`)
const save = '[aria-label="Save best score"]'
const selected = () => container.querySelector('select')!

it('keeps the existing recipe defaults and reserves distinct V5 links and storage IDs', async () => {
  expect(playtest.boards.map(b => [b.key, b.solution.id, b.optimalScore])).toEqual([
    ['switchback-v1', '2000-05-01-enclosure', 54],
    ['marsh-v1', '2000-05-02-enclosure', 68],
    ['narrows-v1', '2000-05-03-enclosure', 84],
    ['fork-v1', '2000-05-04-enclosure', 118],
  ])
  await open('')
  expect(container.querySelector('h1')?.textContent).toBe('Horse Enclosure v4')
  expect(selected().options).toHaveLength(current.length)
  expect(selected().value).toBe('0')
  await act(async () => root.unmount())
  root = createRoot(container)
  await open('?recipe=3')
  expect(container.querySelector('h1')?.textContent).toBe('Horse Enclosure v3')
  expect(selected().options).toHaveLength(legacy.length)
  expect(selected().value).toBe('0')
})

it.each(playtest.boards)('plays and saves $key locally with its embedded optimum', async board => {
  const { key, size, water, horse, wallBudget, optimalScore, mechanics, solution } = board
  const grid = new EnclosureGrid(size, water, horse, wallBudget, optimalScore, mechanics)
  expect(parseEnclosureSolution(solution, solution.id, grid)).toEqual(solution)
  expect(evaluate(grid, []).escaped).toBe(true)
  const result = evaluate(grid, solution.walls)
  expect(result.reachable).toHaveLength(optimalScore - 10)
  expect(result.reachable).toEqual(expect.arrayContaining(mechanics.portal))
  for (const endpoint of mechanics.portal) expect(grid.wallAllowed(endpoint)).toBe(false)

  const query = `?recipe=5&board=${key}`
  await open(query)
  expect(selected().value).toBe(key)
  expect(container.textContent).toContain('Experimental · Unranked')
  expect(container.querySelectorAll('[data-terrain="water"]')).toHaveLength(water.length)
  expect(container.querySelectorAll('[data-tile="bonus"]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-tile="penalty"]')).toHaveLength(2)
  expect(container.querySelector('.leaderboard-panel, [aria-label="Submit enclosure"]')).toBeNull()
  expect(container.querySelector<HTMLButtonElement>(save)?.disabled).toBe(true)
  await tap('[data-portal="a"]')
  expect(container.querySelector('[data-portal="b"]')?.getAttribute('data-portal-linked')).toBe('true')
  expect(container.querySelector('[data-wall="true"]')).toBeNull()
  for (const cell of solution.walls) await wall(cell)
  expect(container.textContent).toContain(`Enclosed! Score: ${optimalScore} points`)
  expect(container.textContent).toContain('Bonus +10')
  await tap(save)
  await tap('[aria-label="Show optimal solution"]')
  expect(container.querySelector('[data-readonly="true"]')).not.toBeNull()
  await tap('[aria-label="Hide optimal solution"]')

  const other = playtest.boards.find(b => b.key !== key)!
  async function choose(value: string) {
    selected().value = value
    await act(async () => { selected().dispatchEvent(new Event('change', { bubbles: true })) })
    expect(location.hash).toBe(`${path}?recipe=5&board=${value}`)
  }
  await choose(other.key)
  expect(container.querySelector('[data-wall="true"]')).toBeNull()
  expect(container.textContent).toContain('Best score: —')
  await choose(key)
  expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(solution.walls.length)
  expect(container.textContent).toContain(`Best score: ${optimalScore}`)
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull()
  expect(Object.keys(localStorage).sort()).toEqual([solution.id, other.solution.id]
    .map(id => `daily-puzzles.enclosure-progress.${id}`).sort())
  expect(leaderboard.offerSolve).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('counts both signs when a different cut admits a bee and allows a local improvement', async () => {
  await open('?recipe=5')
  expect(selected().value).toBe('switchback-v1')
  for (const cell of playtest.boards[0]!.solution.walls) await wall(cell === 118 ? 119 : cell)
  expect(container.textContent).toContain('Area 45Bonus +10Penalty -5')
  await tap(save)
  expect(container.textContent).toContain('Best score: 50')
  await wall(119)
  await wall(118)
  await tap(save)
  expect(container.textContent).toContain('Best score: 54')
  expect(leaderboard.offerSolve).not.toHaveBeenCalled()
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull()
})

it('never silently substitutes another version for a stale direct link', async () => {
  await open('?recipe=5&board=fork-v2')
  expect(container.textContent).toContain('Unknown playtest board')
  expect(container.querySelector('[role="grid"]')).toBeNull()
  expect(localStorage.length).toBe(0)
})
