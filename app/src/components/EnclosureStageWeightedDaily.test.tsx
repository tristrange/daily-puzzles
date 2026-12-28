// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { EnclosureGrid, enclosureFingerprint, evaluate } from '../domain/enclosure'
import type { Puzzle } from '../domain/puzzle'
import { EnclosureStage } from './EnclosureStage'
import { LeaderboardContext } from '../lib/useLeaderboard'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { parseStats, STATS_STORAGE_KEY } from '../lib/stats'

// Daily-path saves for weighted boards: a first submission at a negative score
// records the signed first result, and a later improvement raises the best
// while the first result stays ranked.
//
// 5x5: horse at 6, -5 penalty tile at 7, everything else water, budget 1.
// No walls: reachable {6, 7}, score 2 - 5 = -3. Walling 7: reachable {6}, score 1.
const land = [6, 7]
const water = Array.from({ length: 25 }, (_, cell) => cell).filter(cell => !land.includes(cell))
const mechanics = { version: 2, tiles: [[7, -5]], portal: [] }
const grid = new EnclosureGrid(5, water, 6, 1, 1, mechanics)
const board = enclosureFingerprint(grid)
const id = '2026-12-01-enclosure'
const puzzle: Puzzle = { id, puzzleType: 'enclosure', seed: 42, generatorVersion: 4, board: grid, difficulty: null }
const progressKey = `daily-puzzles.enclosure-progress.${id}`

let container: HTMLDivElement, root: Root
const leaderboard = createLeaderboardStore(null, null, null)
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  localStorage.clear()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function render() {
  await act(async () => root.render(
    <MemoryRouter>
      <LeaderboardContext.Provider value={leaderboard}>
        <EnclosureStage grid={grid} puzzle={puzzle} />
      </LeaderboardContext.Provider>
    </MemoryRouter>,
  ))
}

function submitButton(label: string) {
  const button = [...container.querySelectorAll('button')].find(candidate => candidate.textContent === label)
  if (!button) throw new Error(`missing ${label} button`)
  return button as HTMLButtonElement
}

async function storedRecord() {
  await vi.waitFor(() => {
    const records = parseStats(localStorage.getItem(STATS_STORAGE_KEY))
    expect(records).toHaveLength(1)
    expect(records[0]?.enclosureBest).toBeDefined()
  })
  return parseStats(localStorage.getItem(STATS_STORAGE_KEY))[0]!
}

it('records a negative first submission as the signed first and best result', async () => {
  expect(evaluate(grid, [])).toEqual({ escaped: false, reachable: [6, 7], score: -3 })
  await render()
  const submit = submitButton('Submit')
  expect(submit.disabled).toBe(false)
  await act(async () => submit.click())
  const record = await storedRecord()
  expect(record.enclosureFirst?.score).toBe(-3)
  expect(record.enclosureBest?.score).toBe(-3)
  expect(record.enclosureFirst?.board).toBe(board)
  expect(container.textContent).toContain('Ranked: first -3.')
})

it('improves the best above a signed first while the first result stays ranked', async () => {
  const first = { score: -3, walls: [], board, achievedAt: 1000 }
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify([{ id, puzzleType: 'enclosure', size: 5, elapsedMs: 60000, hints: 0, solvedAt: 1000,
    enclosureFirst: first, enclosureBest: first }]))
  localStorage.setItem(progressKey, JSON.stringify({ version: 1, board, walls: [7], elapsedMs: 1000 }))
  await render()
  expect(evaluate(grid, [7]).score).toBe(1)
  const save = submitButton('Save best')
  expect(save.disabled).toBe(false)
  await act(async () => save.click())
  const record = await storedRecord()
  expect(record.enclosureFirst?.score).toBe(-3)
  expect(record.enclosureBest?.score).toBe(1)
  // The comparison shows both the ranked first result and the improved best.
  expect(container.textContent).toContain('Ranked: first -3 · Best: 1.')
})

it('blocks a submission that does not beat the signed best', async () => {
  const first = { score: -3, walls: [], board, achievedAt: 1000 }
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify([{ id, puzzleType: 'enclosure', size: 5, elapsedMs: 60000, hints: 0, solvedAt: 1000,
    enclosureFirst: first, enclosureBest: first }]))
  // No saved progress: the board starts empty and scores -3, ties the best.
  await render()
  expect(submitButton('Save best').disabled).toBe(true)
})
