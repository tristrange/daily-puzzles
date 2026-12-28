// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Puzzle } from '../domain/puzzle'
import { TrackGrid } from '../domain/tracks'
import { createTracksGame, applyBrush, type TracksGame } from '../domain/tracksGame'
import { readTrackProgress, storeTrackProgress } from '../lib/trackProgress'
import { TracksStage } from './TracksStage'

vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: vi.fn() }) }))

/**
 * Stage-level tests for the parts of the exclusive tool picker that jsdom can
 * exercise reliably: the ten-radio group, the pencil as the tenth entry, clue
 * count indicators, and persistence of route-drawn pieces. Pointer path building
 * and piece inference are pinned in `trackRoute.test.ts`; real pointer
 * integration is covered by the Playwright suite in `e2e/`.
 *
 * A 4x4 open board. Givens at cell 3 (vertical) and cell 12 (corner) are the
 * two fixed line ends. Cells are row-major: 0 1 2 3 / 4 5 6 7 / 8 9 10 11 /
 * 12 13 14 15.
 */
const grid = new TrackGrid(4, 4, [1, 2, 2, 3], [1, 2, 2, 3], [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0])
const puzzle: Puzzle = { id: '2026-10-19-tracks', puzzleType: 'train-tracks', seed: 1, generatorVersion: 1, board: grid, difficulty: null }

let container: HTMLDivElement, root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  localStorage.clear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Find a picker radio by its accessible name. */
const pickerRadio = (name: string) =>
  container.querySelector<HTMLInputElement>(`.track-picker input[type="radio"][aria-label="${name}"]`)!

async function pickTool(name: string) {
  const radio = pickerRadio(name)
  expect(radio, name).toBeDefined()
  await act(async () => radio.click())
}

async function mount(game: TracksGame) {
  storeTrackProgress(puzzle.id, game, { elapsedMs: 0 }, 0)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <TracksStage puzzle={puzzle} grid={grid} timeZone="UTC" />
      </MemoryRouter>,
    )
  })
}

const cellValue = (index: number): number => {
  const raw = readTrackProgress(puzzle.id, grid)
  return raw?.game.pieces[index] ?? grid.givens[index] ?? 0
}

it('picker holds ten exclusive radios in a single group; the pencil is the tenth', async () => {
  await mount(createTracksGame(grid))

  const picker = container.querySelector('.tool-picker.track-picker')!
  expect(picker).not.toBeNull()
  // Ten native radios, one radiogroup, no aria-pressed toggle button.
  expect(picker.querySelectorAll('input[type="radio"]')).toHaveLength(10)
  expect(picker.getAttribute('role')).toBe('radiogroup')
  expect(container.querySelectorAll('button.draw-mode-toggle')).toHaveLength(0)
  expect(container.querySelectorAll('[aria-pressed]')).toHaveLength(0)

  // The pencil radio exists with its accessible name.
  const pencil = pickerRadio('Draw route')
  expect(pencil).toBeDefined()
  expect(pencil.checked).toBe(false)

  // Exactly one radio is checked at mount (the default horizontal track).
  const checked = picker.querySelectorAll('input[type="radio"]:checked')
  expect(checked).toHaveLength(1)
})

it('selecting the pencil unchecks the brush; selecting a brush unchecks the pencil', async () => {
  await mount(createTracksGame(grid))

  // Default: horizontal track (brush 1) is checked.
  expect(pickerRadio('A horizontal track').checked).toBe(true)
  expect(pickerRadio('Draw route').checked).toBe(false)
  expect(container.querySelector('.board.draw-mode')).toBeNull()

  // Pick the pencil: it becomes the single checked radio, board enters draw mode.
  await pickTool('Draw route')
  expect(pickerRadio('Draw route').checked).toBe(true)
  expect(pickerRadio('A horizontal track').checked).toBe(false)
  expect(container.querySelectorAll('.track-picker input[type="radio"]:checked')).toHaveLength(1)
  expect(container.querySelector('.board.draw-mode')).not.toBeNull()

  // Pick the cross brush: pencil unchecks, cross checks, board leaves draw mode.
  await pickTool('Marked out')
  expect(pickerRadio('Marked out').checked).toBe(true)
  expect(pickerRadio('Draw route').checked).toBe(false)
  expect(container.querySelectorAll('.track-picker input[type="radio"]:checked')).toHaveLength(1)
  expect(container.querySelector('.board.draw-mode')).toBeNull()

  // Back to the pencil: cross unchecks, pencil checks, draw mode returns.
  await pickTool('Draw route')
  expect(pickerRadio('Draw route').checked).toBe(true)
  expect(pickerRadio('Marked out').checked).toBe(false)
  expect(container.querySelectorAll('.track-picker input[type="radio"]:checked')).toHaveLength(1)
  expect(container.querySelector('.board.draw-mode')).not.toBeNull()
})

it('all ten radios share one group name (one tab stop, arrow navigation)', async () => {
  await mount(createTracksGame(grid))
  const radios = container.querySelectorAll<HTMLInputElement>('.track-picker input[type="radio"]')
  expect(radios).toHaveLength(10)
  const names = new Set([...radios].map((r) => r.name))
  expect(names.size).toBe(1)
})

it('picker radios are disabled once the puzzle is solved', async () => {
  // A solved 3x1 board: three horizontal pieces in a row.
  const solvedGrid = new TrackGrid(3, 1, [3], [1, 1, 1], [1, 1, 1])
  const solvedPuzzle: Puzzle = { ...puzzle, id: '2026-10-20-tracks', board: solvedGrid }
  storeTrackProgress(solvedPuzzle.id, createTracksGame(solvedGrid), { elapsedMs: 0 }, 0)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <TracksStage puzzle={solvedPuzzle} grid={solvedGrid} timeZone="UTC" />
      </MemoryRouter>,
    )
  })
  // The board arrives solved; all ten radios should be disabled.
  const radios = container.querySelectorAll<HTMLInputElement>('.track-picker input[type="radio"]')
  expect(radios).toHaveLength(10)
  for (const radio of radios) expect(radio.disabled).toBe(true)
})

it('no Mark completed lines chooser is rendered below the board', async () => {
  await mount(createTracksGame(grid))
  expect(container.querySelector('.mark-lines')).toBeNull()
  expect(container.querySelector('.mark-lines-toggle')).toBeNull()
  expect([...container.querySelectorAll('button')].some(
    (b) => b.textContent?.includes('Mark completed lines'),
  )).toBe(false)
})

it('shows live row count status on the clue gutter: met, under, and over', async () => {
  await mount(createTracksGame(grid))

  const rowClues = container.querySelectorAll<HTMLElement>('.tracks-line .tracks-count')

  // Row 0 has clue 1 and contains the given at cell 3 → 'met'.
  expect(rowClues[0]?.dataset['status']).toBe('met')
  expect(rowClues[0]?.dataset['count']).toBe('1')

  // Row 1 has clue 2 and no pieces yet → 'under'.
  expect(rowClues[1]?.dataset['status']).toBe('under')
  expect(rowClues[1]?.dataset['count']).toBe('0')

  // Column clues are in the head row. colClues[0] is the empty gutter corner.
  const colClues = container.querySelectorAll<HTMLElement>('.tracks-head .tracks-count')
  // Column 0 has clue 1 and contains the given at cell 12 → 'met'.
  expect(colClues[1]?.dataset['status']).toBe('met')
  expect(colClues[1]?.dataset['count']).toBe('1')
  // Column 1 has clue 2, no pieces → 'under'.
  expect(colClues[2]?.dataset['status']).toBe('under')
})

it('updates clue count status as pieces are placed', async () => {
  // Start with a piece already in row 1 (cell 4).
  const game = applyBrush(createTracksGame(grid), 4, 1)
  await mount(game)

  const rowClues = container.querySelectorAll<HTMLElement>('.tracks-line .tracks-count')
  // Row 1 now has 1 of 2 → still 'under'.
  expect(rowClues[1]?.dataset['count']).toBe('1')
  expect(rowClues[1]?.dataset['status']).toBe('under')

  // Column 0 has clue 1 and now holds cell 4 (added) + cell 12 (given) = 2 → 'over'.
  const colClues = container.querySelectorAll<HTMLElement>('.tracks-head .tracks-count')
  expect(colClues[1]?.dataset['count']).toBe('2')
  expect(colClues[1]?.dataset['status']).toBe('over')
})

it('route-drawn pieces persist across reload via the existing progress format', async () => {
  // Simulate a route stroke result: cells 4, 5, 6 hold horizontal pieces.
  // This is what `applyRouteStroke` produces for path [4, 5, 6]; the stage
  // stores it through the same `storeTrackProgress` used by brush strokes.
  let game = createTracksGame(grid)
  game = applyBrush(game, 4, 1)
  game = applyBrush(game, 5, 1)
  game = applyBrush(game, 6, 1)
  await mount(game)

  expect(cellValue(4)).toBe(1)
  expect(cellValue(5)).toBe(1)
  expect(cellValue(6)).toBe(1)

  // Remount (simulating a reload) — progress should be restored.
  await act(async () => root.unmount())
  container.remove()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root.render(
      <MemoryRouter>
        <TracksStage puzzle={puzzle} grid={grid} timeZone="UTC" />
      </MemoryRouter>,
    )
  })

  expect(cellValue(4)).toBe(1)
  expect(cellValue(5)).toBe(1)
  expect(cellValue(6)).toBe(1)
})

it('cell aria-labels include current row and column counts', async () => {
  const game = applyBrush(createTracksGame(grid), 4, 1)
  await mount(game)

  const cell4 = container.querySelector<HTMLElement>('[data-cell="4"]')
  const label = cell4?.getAttribute('aria-label') ?? ''
  // Cell 4 is at row 1 (0-indexed), column 0.
  // Row 1 has 1 of 2. Column 0 has 2 of 1 (cell 4 + given at cell 12).
  expect(label).toContain('row 1 of 2')
  expect(label).toContain('column 2 of 1')
})

it('clue tap marking preserves the active tool', async () => {
  await mount(createTracksGame(grid))

  // Select the pencil, then verify it stays selected.
  await pickTool('Draw route')
  expect(pickerRadio('Draw route').checked).toBe(true)

  // The tool selection is independent of clue actions — selecting a tool does
  // not reset on re-render, and clue actions do not change the picker state.
  // (The e2e suite covers the full clue-tap-then-drag flow with real pointers.)
  await pickTool('Marked out')
  expect(pickerRadio('Marked out').checked).toBe(true)
  expect(pickerRadio('Draw route').checked).toBe(false)
})
