// @vitest-environment jsdom
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/tents-previews.json'
import proof from '@shared/docs/measurements/tents-preview.json'
import { createTentsGame, parseTentsBoard } from '../domain/tents'
import { readTentsProgress, storeTentsProgress } from '../lib/tentsProgress'
import { readStoredStats, STATS_STORAGE_KEY } from '../lib/stats'
import { TentsGrid } from '../domain/tents'
import type { Puzzle } from '../domain/puzzle'
import { copyText } from '../lib/share'
import { TentsStage } from './TentsStage'

const publication = vi.hoisted(() => ({ offerSolve: vi.fn() }))
vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: publication.offerSolve, status: 'disabled' }) }))
vi.mock('../lib/share', async (original) => ({ ...await original<typeof import('../lib/share')>(),
  copyText: vi.fn(async () => true), puzzleShareLink: (id: string) => `https://example.test/#/archive/${id}` }))

const board = parseTentsBoard(raw[0])
let container: HTMLDivElement, root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  localStorage.clear(); vi.clearAllMocks()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks() })
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)!
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label)!
async function click(label: string) { await act(async () => button(label).click()) }
async function key(index: number, value: string) {
  await act(async () => cell(index).focus())
  await act(async () => cell(index).dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })))
}
function pointerDriver(pointerId = 1) {
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  return async (type: string, index: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: index, button: 0 })
    Object.defineProperty(event, 'pointerId', { value: pointerId })
    await act(async () => grid.dispatchEvent(event))
  }
}

it.each([0, 6])('plays preview %s with keyboard, saved Undo/Redo and confirmed Reset', async index => {
  const board = parseTentsBoard(raw[index])
  await act(async () => root.render(<TentsStage board={board} />))
  await key(board.trees[0]!, '1')
  expect(button('Undo').disabled).toBe(true)
  await key(0, '2')
  expect(readTentsProgress(board)?.game[0]).toBe(2)
  await click('Undo'); expect(readTentsProgress(board)?.game[0]).toBe(0)
  await click('Redo'); expect(readTentsProgress(board)?.game[0]).toBe(2)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await click('Reset'); expect(readTentsProgress(board)?.game[0]).toBe(2)
  confirm.mockReturnValue(true)
  await click('Reset'); expect(readTentsProgress(board)?.game[0]).toBe(0)
  await click('Undo'); expect(readTentsProgress(board)?.game[0]).toBe(2)
  await act(async () => root.unmount())
  root = createRoot(container)
  await act(async () => root.render(<TentsStage board={board} />))
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  expect(button('Undo').disabled).toBe(true)
})

it('selects the eraser by its icon and clears a mark as an undoable move', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await key(0, '2')
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  const eraser = container.querySelector<HTMLInputElement>('input[aria-label="Eraser"]')!
  const icon = eraser.parentElement!.querySelector('svg')!
  expect(icon.getAttribute('aria-hidden')).toBe('true')
  await act(async () => icon.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(eraser.checked).toBe(true)
  await act(async () => cell(0).click())
  expect(readTentsProgress(board)?.game[0]).toBe(0)
  await click('Undo')
  expect(readTentsProgress(board)?.game[0]).toBe(2)
})

it('explains and highlights a hint, applying it as one saved undoable move', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await click('Hint')
  const target = container.querySelector<HTMLButtonElement>('[data-hint="target"]')!
  const index = Number(target.dataset['cell'])
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
  expect(container.querySelector('.hint-panel')?.textContent).toContain('tree')
  await click('Apply move')
  expect(readTentsProgress(board)?.game[index]).toBe(2)
  expect(readTentsProgress(board)?.hints).toBe(1)
  await click('Undo'); expect(readTentsProgress(board)?.game[index]).toBe(0)
  expect(readTentsProgress(board)?.hints).toBe(1)
  await click('Redo'); expect(readTentsProgress(board)?.game[index]).toBe(2)
})

it('shows a line arrangement before applying one saved, undoable tent', async () => {
  const board = parseTentsBoard({ id: 'tents-preview-1', size: 8, trees: [8, 9, 10],
    rowClues: [2, 0, 1, 0, 0, 0, 0, 0], colClues: [1, 1, 1, 0, 0, 0, 0, 0] })
  const open = [0, 1, 2, 16, 17, 18]
  const game = createTentsGame(board).map((_, cell) => board.trees.includes(cell) || open.includes(cell) ? 0 : 2)
  storeTentsProgress(board, game, { elapsedMs: 5000 }, 2)
  await act(async () => root.render(<TentsStage board={board} />))
  await click('Hint')
  expect(container.querySelector('.hint-panel')?.textContent).toContain('Possible tent columns: 1, 3')
  expect(container.querySelectorAll('.hint-panel ol li')).toHaveLength(3)
  expect(cell(0).dataset['hint']).toBe('target')
  expect(cell(2).dataset['hint']).toBe('support')
  expect(cell(0).getAttribute('aria-label')).toContain('Empty')
  expect(readTentsProgress(board)?.hints).toBe(3)
  await click('Apply move'); expect(readTentsProgress(board)?.game[0]).toBe(1)
  await click('Undo'); expect(readTentsProgress(board)?.game[0]).toBe(0)
  await click('Redo'); expect(readTentsProgress(board)?.game[0]).toBe(1)
  expect(readTentsProgress(board)?.hints).toBe(3)
})

it('treats a drag as one move and restores cancelled strokes', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Grass"]')!.click())
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  const pointer = async (type: string, index: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: index, button: 0 })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    await act(async () => grid.dispatchEvent(event))
  }
  await pointer('pointerdown', 0); await pointer('pointermove', 8)
  expect(cell(8).getAttribute('aria-label')).toContain('Grass')
  await pointer('pointercancel', 8)
  expect(readTentsProgress(board)?.game[0]).toBe(0)
  expect(readTentsProgress(board)?.game[8]).toBe(0)
  expect(button('Undo').disabled).toBe(true)
  await pointer('pointerdown', 0); await pointer('pointermove', 8); await pointer('pointerup', 8)
  expect(readTentsProgress(board)?.game[0]).toBe(2)
  expect(readTentsProgress(board)?.game[8]).toBe(2)
  await click('Undo')
  expect(readTentsProgress(board)?.game[0]).toBe(0)
  expect(readTentsProgress(board)?.game[8]).toBe(0)
  expect(button('Undo').disabled).toBe(true)
})

it('resumes the committed board after leaving during a drag', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await key(0, '2')
  const committed = readTentsProgress(board)?.game
  expect(committed?.[0]).toBe(2)

  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Grass"]')!.click())
  const pointer = pointerDriver()
  await pointer('pointerdown', 8)
  await pointer('pointermove', 0)
  expect(cell(8).getAttribute('aria-label')).toContain('Grass')

  await act(async () => window.dispatchEvent(new Event('pagehide')))
  expect(readTentsProgress(board)?.game).toEqual(committed)
  await act(async () => root.unmount())
  root = createRoot(container)
  await act(async () => root.render(<TentsStage board={board} />))
  expect(cell(0).getAttribute('aria-label')).toContain('Grass')
  expect(cell(8).getAttribute('aria-label')).not.toContain('Grass')
})

it.each([0, 6])('completes preview %s without adding daily stats', async index => {
  const board = parseTentsBoard(raw[index])
  const solution = proof.samples[index]!.solution, last = solution.at(-1)!
  const game = createTentsGame(board).map((_, cell) => cell !== last && solution.includes(cell) ? 1 as const : 0 as const)
  localStorage.setItem(STATS_STORAGE_KEY, '[]')
  storeTentsProgress(board, game, { elapsedMs: 5000 }, 2)
  await act(async () => root.render(<TentsStage board={board} />))
  expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(board.size ** 2)
  await key(last, 'End')
  expect(document.activeElement).toBe(cell(board.size ** 2 - 1))
  await key(last, '1')
  expect(container.querySelector('.trio-feedback[role="status"]')?.textContent).toContain('Solved')
  expect(button('Hint').disabled).toBe(true)
  expect(button('Undo').disabled).toBe(true)
  expect(readTentsProgress(board)).toBeNull()
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBe('[]')
})

it('finishes daily Tents, shares the first result, and keeps preview progress and replay stats separate', async () => {
  const preview = parseTentsBoard(raw[6])
  const board = new TentsGrid('2026-10-20-tents', preview.size, preview.trees, preview.rowClues, preview.colClues)
  const puzzle: Puzzle = { id: board.id, puzzleType: 'tents', seed: 123, generatorVersion: 1, board, difficulty: null }
  const solution = proof.samples[6]!.solution, last = solution.at(-1)!
  const game = createTentsGame(board).map((_, cell) => cell !== last && solution.includes(cell) ? 1 as const : 0 as const)
  storeTentsProgress(preview, game, { elapsedMs: 9000 }, 1)
  const previewSave = localStorage.getItem(`daily-puzzles.tents-preview.v1.${preview.id}`)
  storeTentsProgress(board, game, { elapsedMs: 5000 }, 2, true)
  expect(readTentsProgress(board)).toBeNull()
  await act(async () => root.render(<MemoryRouter><TentsStage board={board} puzzle={puzzle} /></MemoryRouter>))
  expect(cell(solution[0]!).getAttribute('aria-label')).toContain('Tent')
  await key(last, '1')
  expect(container.querySelector('.solved-banner')?.textContent).toContain('Solved — nice!')
  expect(readTentsProgress(board, true)).toBeNull()
  expect(localStorage.getItem(`daily-puzzles.tents-preview.v1.${preview.id}`)).toBe(previewSave)
  const first = readStoredStats()[0]!
  expect(first).toMatchObject({ id: puzzle.id, puzzleType: 'tents', size: 10, hints: 2 })
  expect(publication.offerSolve).toHaveBeenCalledExactlyOnceWith(first)
  await click('Copy result')
  const result = vi.mocked(copyText).mock.lastCall![0]
  expect(result).toContain('Tents 10×10')
  expect(result).toContain('2 hints')
  expect(result).toContain(`/#/archive/${puzzle.id}`)
  expect(result).not.toContain('⛺')
  await click('Copy with solution')
  expect(vi.mocked(copyText).mock.lastCall![0]).toContain('⛺')
  expect(vi.mocked(copyText).mock.lastCall![0]).toContain('🌳')
  await act(async () => root.unmount())
  root = createRoot(container)
  storeTentsProgress(board, game, { elapsedMs: 9000 }, 7, true)
  await act(async () => root.render(<MemoryRouter><TentsStage board={board} puzzle={puzzle} /></MemoryRouter>))
  await key(last, '1')
  expect(container.querySelector('.solved-banner')?.textContent).toContain('your first solve')
  expect(readStoredStats()).toEqual([first])
  expect(publication.offerSolve).toHaveBeenCalledTimes(1)
  await click('Copy result')
  expect(vi.mocked(copyText).mock.lastCall![0]).toBe(result)
})

it('keeps a resumable board and retries the daily solve when stats storage fails', async () => {
  const preview = parseTentsBoard(raw[6])
  const board = new TentsGrid('2026-10-21-tents', preview.size, preview.trees, preview.rowClues, preview.colClues)
  const puzzle: Puzzle = { id: board.id, puzzleType: 'tents', seed: 123, generatorVersion: 1, board, difficulty: null }
  const solution = proof.samples[6]!.solution, last = solution.at(-1)!
  const game = createTentsGame(board).map((_, cell) => cell !== last && solution.includes(cell) ? 1 as const : 0 as const)
  storeTentsProgress(board, game, { elapsedMs: 5000 }, 2, true)
  await act(async () => root.render(<MemoryRouter><TentsStage board={board} puzzle={puzzle} timeZone="UTC" /></MemoryRouter>))
  const setItem = Storage.prototype.setItem
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === STATS_STORAGE_KEY) throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    setItem.call(this, key, value)
  })
  await key(last, '1')
  expect(container.querySelector('.solved-banner')?.textContent).toContain('Solved — nice!')
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not save your solve')
  expect(readStoredStats()).toEqual([])
  expect(publication.offerSolve).not.toHaveBeenCalled()
  // The pre-solve board is stored back, so the attempt survives the failed write.
  expect(readTentsProgress(board, true)?.game).toEqual(game)
  expect(button('Retry saving solve')).toBeDefined()
  write.mockRestore()
  await click('Retry saving solve')
  const first = readStoredStats()[0]!
  expect(first).toMatchObject({ id: puzzle.id, puzzleType: 'tents', size: board.size, hints: 2 })
  expect(publication.offerSolve).toHaveBeenCalledExactlyOnceWith(first)
  expect(readTentsProgress(board, true)).toBeNull()
  expect(button('Retry saving solve')).toBeUndefined()
})

it.each(['mouse', 'touch'])('highlights a %s drag without changing the board or undo history', async pointerType => {
  const game = createTentsGame(board).map((value, index) => index === 0 ? 2 : value)
  storeTentsProgress(board, game, { elapsedMs: 1000 }, 0)
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  const pointer = async (type: string, index: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: index, button: 0 })
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: pointerType } })
    await act(async () => grid.dispatchEvent(event))
  }
  await pointer('pointerdown', 0); await pointer('pointermove', 3); await pointer('pointermove', 8); await pointer('pointerup', 8)
  expect([0, 3, 8].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true'])
  expect(grid.getAttribute('aria-multiselectable')).toBe('true')
  expect(readTentsProgress(board)?.game).toEqual(game)
  expect(button('Undo').disabled).toBe(true)
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Tent"]')!.click())
  expect(cell(3).getAttribute('aria-selected')).toBe('true')
  await key(8, '1'); expect(readTentsProgress(board)?.game[8]).toBe(1)
  await click('Undo'); expect(readTentsProgress(board)?.game).toEqual(game)
  expect(cell(3).getAttribute('aria-selected')).toBe('true')
  await click('Clear highlights')
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(0)
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  await pointer('pointerdown', 0); await pointer('pointercancel', 0); await pointer('pointermove', 8)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(8).getAttribute('aria-selected')).toBe('false')
  expect(readTentsProgress(board)?.game).toEqual(game)
})

it('extends highlights with Shift-click and Shift-arrow without placing marks', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  await act(async () => cell(0).focus())
  await act(async () => cell(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })))
  const event = new MouseEvent('pointerdown', { bubbles: true, clientX: 3, button: 0, shiftKey: true })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  await act(async () => grid.dispatchEvent(event))
  const up = new MouseEvent('pointerup', { bubbles: true, clientX: 3, button: 0, shiftKey: true })
  Object.defineProperty(up, 'pointerId', { value: 1 })
  await act(async () => grid.dispatchEvent(up))
  expect([0, 1, 3].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true'])
  expect(readTentsProgress(board)?.game.every(mark => mark === 0) ?? true).toBe(true)
  expect(button('Undo').disabled).toBe(true)
})

it('adds separate highlight taps and removes one when tapped again', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = pointerDriver()
  await pointer('pointerdown', 0); await pointer('pointerup', 0)
  await pointer('pointerdown', 3); await pointer('pointerup', 3)
  expect([0, 3].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true'])
  await pointer('pointerdown', 0); await pointer('pointerup', 0)
  expect(cell(0).getAttribute('aria-selected')).toBe('false')
  expect(cell(3).getAttribute('aria-selected')).toBe('true')
  expect(readTentsProgress(board)?.game.every(mark => mark === 0) ?? true).toBe(true)
  expect(button('Undo').disabled).toBe(true)
})

it('adds a drag to existing highlights even when it starts on a highlighted cell', async () => {
  const game = createTentsGame(board).map((value, index) => index === 0 ? 2 : value)
  storeTentsProgress(board, game, { elapsedMs: 1000 }, 0)
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = pointerDriver()
  const tree = board.trees.find(cell => ![0, 3, 8, 9].includes(cell))!
  await pointer('pointerdown', tree); await pointer('pointerup', tree)
  await pointer('pointerdown', 0); await pointer('pointerup', 0)
  await pointer('pointerdown', 3); await pointer('pointerup', 3)
  await pointer('pointerdown', 0); await pointer('pointermove', 8); await pointer('pointermove', 9); await pointer('pointerup', 9)
  expect([tree, 0, 3, 8, 9].map(index => cell(index).getAttribute('aria-selected'))).toEqual(
    ['true', 'true', 'true', 'true', 'true'],
  )
  expect(readTentsProgress(board)?.game).toEqual(game)
  expect(button('Undo').disabled).toBe(true)
})

it('toggles highlights with Space and Enter without losing them when focus moves', async () => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = pointerDriver()
  await pointer('pointerdown', 0); await pointer('pointerup', 0)
  await pointer('pointerdown', 3); await pointer('pointerup', 3)
  await key(8, ' ')
  expect(cell(8).getAttribute('aria-selected')).toBe('true')
  await key(8, 'Enter')
  expect(cell(8).getAttribute('aria-selected')).toBe('false')
  await key(8, 'Enter')
  expect(cell(8).getAttribute('aria-selected')).toBe('true')
  await key(8, 'ArrowLeft')
  expect([0, 3, 8].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true'])
  await key(7, ' ')
  expect(cell(7).getAttribute('aria-selected')).toBe('true')
  await key(7, ' ')
  expect(cell(7).getAttribute('aria-selected')).toBe('false')
  expect([0, 3, 8].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true'])
  expect(readTentsProgress(board)?.game.every(mark => mark === 0) ?? true).toBe(true)
  expect(button('Undo').disabled).toBe(true)
})

// Pixel width of one cell in the synthetic coordinate space used by the
// fast-drag tests. Must exceed TAP_SLOP (12) so the pointerup movement guard
// recognises a genuine drag rather than a stationary tap.
const CELL_PX = 50
function fastDragPointer(pointerType: string) {
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(Math.round(x / CELL_PX)) })
  return async (type: string, index: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: index * CELL_PX, clientY: 0, button: 0 })
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: pointerType } })
    await act(async () => grid.dispatchEvent(event))
  }
}

it.each(['mouse', 'touch'])('highlights the release cell on a fast two-cell %s drag with no intervening move', async pointerType => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = fastDragPointer(pointerType)
  await pointer('pointerdown', 0)
  await pointer('pointerup', 1)
  expect([0, 1].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true'])
})

it.each(['mouse', 'touch'])('applies the mark to the release cell on a fast two-cell %s drag with no intervening move', async pointerType => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Grass"]')!.click())
  const pointer = fastDragPointer(pointerType)
  // Cells 0 and 1 are adjacent non-tree cells in the first preview board.
  await pointer('pointerdown', 0)
  await pointer('pointerup', 1)
  expect(readTentsProgress(board)?.game[0]).toBe(2)
  expect(readTentsProgress(board)?.game[1]).toBe(2)
})

it.each(['mouse', 'touch'])('highlights the release cell on a fast three-cell %s drag with one intervening move', async pointerType => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = fastDragPointer(pointerType)
  await pointer('pointerdown', 0)
  await pointer('pointermove', 1)
  await pointer('pointerup', 2)
  expect([0, 1, 2].map(index => cell(index).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true'])
})

it.each(['mouse', 'touch'])('does not highlight a different cell on a stationary %s tap when layout shifts', async pointerType => {
  await act(async () => root.render(<TentsStage board={board} />))
  await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Highlight"]')!.click())
  const pointer = fastDragPointer(pointerType)
  await pointer('pointerdown', 0)
  // Simulate layout shift: the "Clear highlights" button appears above the
  // board, moving a different cell under the unchanged pointer coordinates.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => cell(1) })
  await pointer('pointerup', 0)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(1).getAttribute('aria-selected')).toBe('false')
})
