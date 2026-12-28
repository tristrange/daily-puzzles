// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/sudoku-previews.json'
import killerRaw from '../data/killer-sudoku-previews.json'
import playtest from '../domain/fixtures/sudoku-hard-playtest.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import killerProof from '../../../docs/measurements/killer-sudoku-preview.json'
import type { Puzzle } from '../domain/puzzle'
import { readStoredStats } from '../lib/stats'
import { LeaderboardContext } from '../lib/useLeaderboard'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { MemoryRouter } from 'react-router-dom'
import { parseSudokuBoards, SUDOKU_ROWS } from '../domain/sudoku'
import { parseKillerPreviews } from '../domain/killerSudoku'
import { readSudokuProgress, storeSudokuProgress } from '../lib/sudokuProgress'
import { SudokuStage } from './SudokuStage'

const board = parseSudokuBoards(raw)[0]!, index = board.givens.indexOf(0)
let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const cell = (i: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`)!
async function click(name: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(el => el.textContent?.trim() === name || el.getAttribute('aria-label') === name)!
  expect(button, name).toBeDefined(); await act(async () => button.click())
}
async function mount() { await act(async () => root.render(<SudokuStage board={board} />)) }
async function pointer(type: string, i: number, pointerType = 'mouse', pointerId = 1, options: MouseEventInit = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: i, ...options })
  Object.defineProperties(event, { pointerId: { value: pointerId }, pointerType: { value: pointerType } })
  await act(async () => cell(i).dispatchEvent(event))
}
function pointerEnvironment() {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  HTMLElement.prototype.setPointerCapture = vi.fn()
  HTMLElement.prototype.hasPointerCapture = () => true
  HTMLElement.prototype.releasePointerCapture = vi.fn()
}

async function tap(i: number, pointerType = 'mouse') {
  await pointer('pointerdown', i, pointerType)
  await pointer('pointerup', i, pointerType)
}

it.each(['mouse', 'touch'])('places a single note with two %s taps and keeps the whole move undoable', async pointerType => {
  const notes = Array<number>(81).fill(0)
  notes[0] = 32; notes[2] = 96 // 6 in the target; 6 and 7 in a peer
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  if (pointerType === 'touch') await click('Notes')
  await tap(0, pointerType)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await tap(0, pointerType)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(6)
  expect(readSudokuProgress(board)?.game.notes.slice(0, 3)).toEqual([0, 0, 64])
  expect(container.querySelector('[aria-pressed="true"]')?.textContent).toBe(pointerType === 'touch' ? 'Notes' : undefined)
  await click('Undo')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  expect(readSudokuProgress(board)?.game.notes.slice(0, 3)).toEqual([32, 0, 96])
  await click('Redo')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(6)
  expect(readSudokuProgress(board)?.game.notes[2]).toBe(64)
})

it('uses the Killer Sudoku entry rules when confirming a single note', async () => {
  const killer = parseKillerPreviews(killerRaw)[0]!, notes = Array<number>(81).fill(0)
  notes[6] = 32; notes[14] = 96 // same cage, but different row, column and box
  storeSudokuProgress(killer, { cells: [...killer.givens], notes }, { elapsedMs: 0 }, 0)
  await act(async () => root.render(<SudokuStage board={killer} />)); pointerEnvironment()
  await tap(6, 'touch'); await tap(6, 'touch')
  expect(readSudokuProgress(killer)?.game.cells[6]).toBe(6)
  expect(readSudokuProgress(killer)?.game.notes[14]).toBe(64)
  await click('Undo')
  expect(readSudokuProgress(killer)?.game.cells[6]).toBe(0)
  expect(readSudokuProgress(killer)?.game.notes[14]).toBe(96)
})

it('does not turn zero notes, multiple notes, or a given into a value', async () => {
  const notes = Array<number>(81).fill(0); notes[2] = 96
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  for (const i of [0, 2, 1]) { await tap(i); await tap(i) }
  expect(readSudokuProgress(board)?.game.cells.slice(0, 3)).toEqual([0, 1, 0])
  expect(readSudokuProgress(board)?.game.notes[2]).toBe(96)
  expect([...container.querySelectorAll('button')].find(button => button.textContent === 'Undo')?.disabled).toBe(true)
})

it('does not confuse a drag, cancelled touch, different cell, or slow taps with a double tap', async () => {
  const notes = Array<number>(81).fill(0); notes[0] = 32
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  await mount(); pointerEnvironment()
  await tap(0, 'touch'); await tap(2, 'touch'); await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await pointer('pointerdown', 0, 'touch'); await pointer('pointermove', 2, 'touch'); await pointer('pointerup', 2, 'touch')
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await pointer('pointerdown', 0, 'touch'); await pointer('pointercancel', 0, 'touch'); await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  now += 1000
  await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
})

it('keeps Shift selections and keyboard-style clicks from confirming notes', async () => {
  const notes = Array<number>(81).fill(0); notes[0] = 32
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  await tap(2)
  for (let i = 0; i < 2; i++) {
    await pointer('pointerdown', 0, 'mouse', 1, { shiftKey: true })
    await pointer('pointerup', 0, 'mouse', 1, { shiftKey: true })
  }
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await act(async () => { cell(0).click(); cell(0).click() })
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
})

it('requires the same single note on both taps', async () => {
  const notes = Array<number>(81).fill(0); notes[0] = 32
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  await tap(0); await click('Notes'); await click('Enter 7'); await click('Enter 6')
  await tap(0)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await tap(0)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(7)
})

it('forgets the first tap when another control is used', async () => {
  const notes = Array<number>(81).fill(0); notes[0] = 32
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment(); await tap(0, 'touch')
  const notesButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Notes')!
  await act(async () => {
    notesButton.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    notesButton.click()
  })
  await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
})

it('does not confirm after a long press or movement within a cell', async () => {
  const notes = Array<number>(81).fill(0); notes[0] = 32
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  await mount(); pointerEnvironment()
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => cell(0) })
  await tap(0, 'touch')
  await pointer('pointerdown', 0, 'touch')
  await pointer('pointermove', 0, 'touch', 1, { clientX: 20 })
  await pointer('pointerup', 0, 'touch')
  await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await pointer('pointerdown', 0, 'touch'); now += 600; await pointer('pointerup', 0, 'touch')
  await tap(0, 'touch')
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
})

it('finishes the puzzle when the confirmed note is the last value', async () => {
  const cells = [...proof.samples[0]!.solution], notes = Array<number>(81).fill(0)
  notes[index] = 1 << (cells[index]! - 1); cells[index] = 0
  storeSudokuProgress(board, { cells, notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  await tap(index, 'touch'); await tap(index, 'touch')
  expect(container.textContent).toContain('Solved in')
  expect(readSudokuProgress(board)).toBeNull()
})

it.each(['mouse', 'touch'])('drag-selects with %s and edits group notes as one saved move', async pointerType => {
  const cells = [...board.givens], notes = Array<number>(81).fill(0)
  cells[4] = 6; notes[0] = 256
  storeSudokuProgress(board, { cells, notes }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  await pointer('pointerdown', 0, pointerType)
  if (pointerType === 'touch') await pointer('lostpointercapture', 0, pointerType) // implicit cell capture transfers to the grid
  for (const i of [1, 2, 3, 4, 2]) await pointer('pointermove', i, pointerType)
  await pointer('pointerup', 2, pointerType)
  await act(async () => cell(2).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(5)
  expect(container.querySelector('[role="grid"]')?.getAttribute('aria-multiselectable')).toBe('true')
  expect(readSudokuProgress(board)?.game.notes[2]).toBe(0) // selection itself never edits
  await click('Enter 9')
  expect(readSudokuProgress(board)?.game.notes.slice(0, 5)).toEqual([256, 0, 256, 0, 0])
  expect(readSudokuProgress(board)?.game.cells.slice(0, 5)).toEqual([0, 1, 0, 3, 6])
  expect([...container.querySelectorAll('button')].find(b => b.textContent === 'Notes')?.getAttribute('aria-pressed')).toBe('false')
  await click('Undo'); expect(readSudokuProgress(board)?.game.notes.slice(0, 5)).toEqual([256, 0, 0, 0, 0])
  await click('Redo'); await click('Enter 9')
  expect(readSudokuProgress(board)?.game.notes.slice(0, 5)).toEqual([0, 0, 0, 0, 0])
  await click('Undo'); await click('Erase')
  expect(readSudokuProgress(board)?.game.cells[4]).toBe(6)
  expect(readSudokuProgress(board)?.game.notes[0]).toBe(0)
  await act(async () => cell(2).click()); await click('Enter 5')
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1)
  expect(readSudokuProgress(board)?.game.cells[2]).toBe(5)
})

it('extends selection with Shift-arrow and Shift-click, including when the focus is a given', async () => {
  await mount(); await act(async () => cell(0).focus())
  await act(async () => cell(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })))
  await act(async () => cell(2).dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true })))
  await act(async () => cell(1).dispatchEvent(new KeyboardEvent('keydown', { key: '9', bubbles: true })))
  expect(readSudokuProgress(board)?.game.notes.slice(0, 3)).toEqual([256, 0, 256])
  expect(readSudokuProgress(board)?.game.cells.slice(0, 3)).toEqual([0, 1, 0])
  await act(async () => cell(2).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1)
})

it('ends a cancelled drag before later pointer movement can extend the selection', async () => {
  await mount(); pointerEnvironment()
  await pointer('pointerdown', 0); await pointer('pointermove', 2)
  await pointer('pointercancel', 2); await pointer('pointermove', 3)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  await pointer('pointerdown', 4); await pointer('pointermove', 5, 'mouse', 2)
  await act(async () => container.querySelector('[role="grid"]')!.dispatchEvent(Object.assign(new Event('lostpointercapture', { bubbles: true }), { pointerId: 1 })))
  await pointer('pointermove', 6)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1)
  expect(readSudokuProgress(board)).toBeNull()
})

// Pixel width of one cell in the synthetic coordinate space used by the
// fast-drag tests. Must exceed TAP_SLOP (12) so the pointerup movement guard
// recognises a genuine drag rather than a stationary tap.
const CELL_PX = 50
function fastDragEnvironment() {
  pointerEnvironment()
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(Math.round(x / CELL_PX)) })
}
async function fastPointer(type: string, i: number, pointerType = 'mouse', pointerId = 1) {
  await pointer(type, i, pointerType, pointerId, { clientX: i * CELL_PX, clientY: 0 })
}

it.each(['mouse', 'touch'])('selects the release cell on a fast two-cell %s drag with no intervening move', async pointerType => {
  await mount(); fastDragEnvironment()
  // pointerdown on cell 0, then pointerup on cell 1 with no pointermove reaching cell 1.
  // Fast touch gestures coalesce pointermove events, so the release cell must be
  // processed during pointerup.
  await fastPointer('pointerdown', 0, pointerType)
  await fastPointer('pointerup', 1, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(1).getAttribute('aria-selected')).toBe('true')
})

it.each(['mouse', 'touch'])('selects the release cell on a fast three-cell %s drag with no intervening moves', async pointerType => {
  await mount(); fastDragEnvironment()
  await fastPointer('pointerdown', 0, pointerType)
  await fastPointer('pointermove', 1, pointerType)
  await fastPointer('pointerup', 2, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(3)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(1).getAttribute('aria-selected')).toBe('true')
  expect(cell(2).getAttribute('aria-selected')).toBe('true')
})

it.each(['mouse', 'touch'])('does not deselect when the release cell was already visited during a %s drag', async pointerType => {
  await mount(); fastDragEnvironment()
  await fastPointer('pointerdown', 0, pointerType)
  await fastPointer('pointermove', 1, pointerType)
  await fastPointer('pointermove', 0, pointerType)
  await fastPointer('pointerup', 0, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(1).getAttribute('aria-selected')).toBe('true')
})

it.each(['mouse', 'touch'])('does not select a cell when the %s pointer is released outside the board', async pointerType => {
  await mount(); fastDragEnvironment()
  await fastPointer('pointerdown', 0, pointerType)
  // Release outside the grid: elementFromPoint returns a non-cell element.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => document.body })
  await fastPointer('pointerup', 0, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
})

it.each(['mouse', 'touch'])('keeps both cells selected when a focus event follows pointer release on %s', async pointerType => {
  await mount(); fastDragEnvironment()
  await fastPointer('pointerdown', 0, pointerType)
  await fastPointer('pointerup', 1, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
  // Simulate a late focus event on a different cell (touch browsers may move
  // focus after pointerup). React listens to focusin, which bubbles.
  // This must not collapse the multi-cell selection.
  await act(async () => cell(2).dispatchEvent(new FocusEvent('focusin', { bubbles: true })))
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2)
})

it.each(['mouse', 'touch'])('does not visit a different cell on a stationary %s tap when layout shifts', async pointerType => {
  await mount(); fastDragEnvironment()
  // pointerdown and pointerup at the same coordinates (a stationary tap).
  // Even if elementFromPoint would return a different cell at release time
  // (simulating a layout shift), the movement guard must prevent visiting it.
  await fastPointer('pointerdown', 0, pointerType)
  // Simulate layout shift: the cell under the same coordinates is now cell 1.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => cell(1) })
  await fastPointer('pointerup', 0, pointerType)
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1)
  expect(cell(0).getAttribute('aria-selected')).toBe('true')
  expect(cell(1).getAttribute('aria-selected')).toBe('false')
})

it('selects without editing, enters notes/values, clears notes and restores full history', async () => {
  await mount()
  await act(async () => cell(index).click())
  expect(readSudokuProgress(board)).toBeNull()
  await click('Notes'); await click('Enter 9')
  expect(readSudokuProgress(board)?.game.notes[index]).toBe(256)
  await click('Clear notes'); expect(readSudokuProgress(board)?.game.notes[index]).toBe(0)
  await click('Undo'); expect(readSudokuProgress(board)?.game.notes[index]).toBe(256)
  await click('Redo'); expect(readSudokuProgress(board)?.game.notes[index]).toBe(0)
  await click('Notes'); await click('Enter 4')
  expect(readSudokuProgress(board)?.game.cells[index]).toBe(4)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await click('Reset'); expect(readSudokuProgress(board)?.game.cells[index]).toBe(4)
  confirm.mockReturnValue(true)
  await click('Reset'); expect(readSudokuProgress(board)?.game.cells[index]).toBe(0)
  await click('Undo'); expect(readSudokuProgress(board)?.game.cells[index]).toBe(4)
  await click('Undo'); await click('Enter 5')
  expect([...container.querySelectorAll('button')].find(b => b.textContent === 'Redo')?.disabled).toBe(true)
  await act(async () => cell(board.givens.findIndex(Boolean)).click())
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Enter 1"]')?.disabled).toBe(true)
})

it('reports a visible conflict from Hint with named evidence, uncharged, and no solution reveal', async () => {
  await mount()
  // Enter a digit that duplicates a given in the same row: a visible conflict.
  const row = Math.floor(index / 9)
  const givenInRow = board.givens.findIndex((value, i) => value !== 0 && Math.floor(i / 9) === row && i !== index)
  const dupValue = board.givens[givenInRow]!
  await click(`Enter ${dupValue}`); await click('Get an explained hint')
  // The contradiction panel names the row and digit, with no charge and no
  // "Show the mistake" solution reveal.
  expect(container.textContent).toContain('Check your entries')
  expect(container.textContent).toContain(`Row ${row + 1}`)
  expect(container.textContent).toContain(String(dupValue))
  expect(container.textContent).not.toContain('Show the mistake')
  expect(container.textContent).not.toContain('Apply move')
  expect(readSudokuProgress(board)?.hints).toBe(0)
  // Both conflicting cells are highlighted as evidence.
  expect(cell(index).dataset['hint']).toBe('support')
  expect(cell(givenInRow).dataset['hint']).toBe('support')
  // Dismiss returns focus to the Hint button.
  await click('Dismiss hint')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Get an explained hint')
  expect(readSudokuProgress(board)?.hints).toBe(0)
})

it('dismisses a stale contradiction when the board changes, and stays dismissed', async () => {
  await mount()
  const row = Math.floor(index / 9)
  const givenInRow = board.givens.findIndex((value, i) => value !== 0 && Math.floor(i / 9) === row && i !== index)
  const dupValue = board.givens[givenInRow]!
  await click(`Enter ${dupValue}`); await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')).not.toBeNull()
  // Any board edit clears the contradiction: it is stale once the entries change.
  await click('Undo')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(readSudokuProgress(board)?.hints).toBe(0)
  // Requesting a hint on the clean board gives a pure deduction, not the
  // stale contradiction.
  await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')?.textContent).not.toContain('Check your entries')
  expect(readSudokuProgress(board)?.hints).toBe(1)
})

it('shows derived contradiction evidence with failing cell, player entry, and deduction chain, surviving reload (PR #295)', async () => {
  // Enter 5 at R1C1 (cell 0 = index): locally compatible but the deduction
  // path eliminates every candidate from R1C7.
  expect(proof.samples[0]!.solution[0]).not.toBe(5)
  await mount()
  await click('Enter 5'); await click('Get an explained hint')
  // The panel names the failing cell and the player entry.
  const panel = container.querySelector('.hint-panel')!
  expect(panel).not.toBeNull()
  expect(panel.textContent).toContain('R1C7')
  expect(panel.textContent).toContain('no candidates')
  expect(panel.textContent).toContain('R1C1')
  expect(panel.textContent).toContain('Clear')
  expect(panel.textContent).not.toContain('Undo')
  expect(panel.textContent).not.toContain('Show the mistake')
  expect(readSudokuProgress(board)?.hints).toBe(0)
  // Supporting deductions are in a collapsible details element.
  const details = panel.querySelector<HTMLDetailsElement>('details.hint-supporting')
  expect(details).not.toBeNull()
  expect(details!.open).toBe(false)
  // The failing cell and the player entry are highlighted.
  expect(cell(6).dataset['hint']).toBe('support')
  expect(cell(0).dataset['hint']).toBe('support')
  // Simulate reload: unmount, remount from saved progress. Undo history is
  // gone, but the evidence must still be actionable.
  await act(async () => root.unmount())
  root = createRoot(container)
  await mount()
  await click('Get an explained hint')
  const panel2 = container.querySelector('.hint-panel')!
  expect(panel2.textContent).toContain('R1C7')
  expect(panel2.textContent).toContain('R1C1')
  expect(panel2.textContent).toContain('Clear')
  expect(panel2.textContent).not.toContain('Undo')
  expect(readSudokuProgress(board)?.hints).toBe(0)
})

it.each([
  { name: 'Sudoku', puzzle: board, solution: proof.samples[0]!.solution },
  { name: 'Killer Sudoku', puzzle: parseKillerPreviews(killerRaw)[0]!, solution: killerProof.samples[0]!.solution },
])('$name checks progress without revealing a hint or changing notes', async ({ puzzle: currentBoard, solution }) => {
  const editable = currentBoard.givens.findIndex(value => value === 0)
  const noteCell = currentBoard.givens.findIndex((value, i) => value === 0 && i !== editable)
  const notes = Array<number>(81).fill(0); notes[noteCell] = 511
  storeSudokuProgress(currentBoard, { cells: [...currentBoard.givens], notes }, { elapsedMs: 0 }, 0)
  await act(async () => root.render(<SudokuStage board={currentBoard} />))
  const checkStatus = container.querySelector('.game-check-result [role="status"]')
  expect(checkStatus?.textContent).toBe('')
  await click('Check progress')
  expect(container.querySelector('.game-check-result [role="status"]')).toBe(checkStatus)
  expect(container.textContent).toContain('Add a number before checking')
  await click(`Enter ${solution[editable]}`); await click('Check progress')
  expect(container.textContent).toContain('Your entered numbers are correct so far')
  expect(container.textContent).toContain('Notes are not checked')
  expect(readSudokuProgress(currentBoard)?.hints).toBe(0)
  const before = readSudokuProgress(currentBoard)!.game
  await click('Check progress')
  expect(readSudokuProgress(currentBoard)!.game).toEqual(before)
  await click(`Enter ${solution[editable]! % 9 + 1}`)
  expect(container.textContent).not.toContain('Your entered numbers are correct so far')
  await click('Check progress')
  expect(container.textContent).toContain('At least one entered number is incorrect')
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(readSudokuProgress(currentBoard)?.hints).toBe(0)
  await click('Undo'); await click('Check progress')
  expect(container.textContent).toContain('Your entered numbers are correct so far')
  expect(readSudokuProgress(currentBoard)?.game).toEqual(before)
})

it.each([
  { name: 'Sudoku', puzzle: board, wrong: 5 },
  { name: 'Killer Sudoku', puzzle: parseKillerPreviews(killerRaw)[0]!, wrong: 7 },
])('$name only counts a hint when a checked mistake is revealed', async ({ name, puzzle: currentBoard, wrong }) => {
  await act(async () => root.render(<SudokuStage board={currentBoard} />))
  await click(`Enter ${wrong}`); await click('Check progress')
  expect(container.textContent).toContain('At least one entered number is incorrect')
  if (name === 'Sudoku') expect(container.querySelector('[data-conflict="true"]')).toBeNull()
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(readSudokuProgress(currentBoard)?.hints).toBe(0)
  await click('Show the mistake')
  expect(cell(currentBoard.givens.indexOf(0)).dataset['hint']).toBe('target')
  expect(readSudokuProgress(currentBoard)?.hints).toBe(1)
  await click('Dismiss hint')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Check progress')
  expect(readSudokuProgress(currentBoard)?.game.cells[currentBoard.givens.indexOf(0)]).toBe(wrong)
})

it.each([
  { ...board, id: 'ambiguous-check', givens: Array<number>(81).fill(0) },
  { ...parseKillerPreviews(killerRaw)[0]!, id: 'ambiguous-killer-check', givens: Array<number>(81).fill(0), cages: SUDOKU_ROWS.map(cells => ({ cells, sum: 45 })) },
])('does not claim progress is correct when $id lacks a verified unique solution', async ambiguous => {
  await act(async () => root.render(<SudokuStage board={ambiguous} />))
  await click('Enter 1'); await click('Check progress')
  expect(container.textContent).toContain('could not verify this puzzle')
  expect(container.textContent).not.toContain('correct so far')
  expect(readSudokuProgress(ambiguous)?.hints).toBe(0)
})

it('opens a visible hint without scrolling the page', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 100, top: 100, left: 0, right: 300, bottom: 400, width: 300, height: 300, toJSON: () => ({}),
  })
  await mount(); await click('Get an explained hint')
  expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled()
})

it('reveals a hint that opens off-screen', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 900, top: 900, left: 0, right: 300, bottom: 1200, width: 300, height: 300, toJSON: () => ({}),
  })
  await mount(); await click('Get an explained hint')
  expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
})

it('dismisses a hint from its focused board target and returns focus to Hint', async () => {
  await mount(); await click('Get an explained hint')
  await act(async () => container.querySelector<HTMLButtonElement>('.hint-location')!.click())
  const target = container.querySelector<HTMLButtonElement>('[data-hint="target"]')!
  expect(document.activeElement).toBe(target)
  await act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Get an explained hint')
})

it('resumes notes/time and completes through keyboard input without daily stats', async () => {
  await mount(); await click('Notes'); await click('Enter 9')
  await act(async () => root.unmount()); root = createRoot(container); await mount()
  expect(cell(index).getAttribute('aria-label')).toContain('notes 9')
  for (const [i, value] of proof.samples[0]!.solution.entries()) if (!board.givens[i]) {
    await act(async () => { cell(i).focus(); cell(i).dispatchEvent(new KeyboardEvent('keydown', { key: String(value), bubbles: true })) })
  }
  expect(container.textContent).toContain('Solved in')
  expect(readSudokuProgress(board)).toBeNull()
  expect(localStorage.getItem('daily-puzzles:stats')).toBeNull()
})


it('cleans peer notes in the same saved, undoable move as number entry', async () => {
  const notes = Array<number>(81).fill(0); notes[2] = 96 // 6, 7, same row as first cell
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount(); await click('Enter 6')
  expect(readSudokuProgress(board)?.game.notes[2]).toBe(64)
  await click('Undo'); expect(readSudokuProgress(board)?.game.notes[2]).toBe(96)
  expect(readSudokuProgress(board)?.game.cells[0]).toBe(0)
  await click('Redo'); expect(readSudokuProgress(board)?.game.notes[2]).toBe(64)
})

it('highlights matching digits and their rows/columns, and clears them on an empty selection', async () => {
  await mount()
  await act(async () => cell(1).click()) // given 1, also at R2C6 and R4C1
  expect(cell(1).dataset['selected']).toBe('true')
  expect(cell(14).dataset['match']).toBe('true')
  expect(cell(27).dataset['match']).toBe('true')
  expect(cell(36).dataset['digitLine']).toBe('true') // column 1 of another 1
  expect(cell(36).dataset['context']).toBe('false') // not selected cell's peers
  expect(cell(29).dataset['match']).toBe('false') // another filled digit
  await act(async () => cell(0).click())
  expect(container.querySelector('[data-match="true"]')).toBeNull()
  expect(container.querySelector('[data-digit-line="true"]')).toBeNull()
})

it('collapses supporting deductions without hiding the conclusion or Apply action', async () => {
  const hard = parseSudokuBoards(raw)[2]!
  storeSudokuProgress(hard, { cells: playtest.cells.flat(), notes: playtest.notes.flat().map(text => [...text].reduce((mask, digit) => mask | (1 << (Number(digit) - 1)), 0)) }, { elapsedMs: 0 }, 0)
  await act(async () => root.render(<SudokuStage board={hard} />)); await click('Get an explained hint')
  const details = container.querySelector<HTMLDetailsElement>('.hint-panel details')!
  expect(details).not.toBeNull()
  expect(details.open).toBe(false)
  expect(container.querySelector('.hint-panel > ol')?.children).toHaveLength(1)
  expect(container.querySelector('.hint-effect')?.textContent).toContain('1, 2, 3, 4, 7')
  await act(async () => { details.open = true })
  expect(details.textContent).toContain('R2C2: 4, 5')
  expect(readSudokuProgress(hard)?.hints).toBe(1)
  await click('Apply move'); expect(readSudokuProgress(hard)?.game.notes[59]).toBe(79)
})

it('dims a digit at nine placements, excluding notes, and restores it after edits or history', async () => {
  const digit = 6, cells = [...board.givens], notes = Array<number>(81).fill(0)
  for (const [i, value] of proof.samples[0]!.solution.entries()) if (value === digit && i !== index) cells[i] = digit
  notes[index] = 1 << (digit - 1)
  storeSudokuProgress(board, { cells, notes }, { elapsedMs: 0 }, 0)
  await mount()
  const picker = () => container.querySelector<HTMLButtonElement>('[aria-label="Enter 6"]')!
  expect(picker().dataset['allPlaced']).toBe('false')
  await click('Enter 6')
  expect(picker().dataset['allPlaced']).toBe('true')
  expect(picker().getAttribute('aria-description')).toBe('9 of 9 placed')
  expect(picker().disabled).toBe(false)
  await click('Undo'); expect(picker().dataset['allPlaced']).toBe('false')
  await click('Redo'); expect(picker().dataset['allPlaced']).toBe('true')
  await click('Erase'); expect(picker().dataset['allPlaced']).toBe('false')
  await click('Undo')
  await act(async () => root.unmount()); root = createRoot(container); await mount()
  expect(picker().dataset['allPlaced']).toBe('true')
  await act(async () => cell(2).click()); await click('Enter 6')
  expect(picker().getAttribute('aria-description')).toBe('10 of 9 placed')
  expect(picker().disabled).toBe(false)
})

it('records a daily first solve, shares the exact level and preserves preview progress and replay result', async () => {
  const daily = { ...board, id: '2026-10-21-sudoku-easy' }
  const puzzle = { id: daily.id, puzzleType: 'sudoku', seed: 123, generatorVersion: 1, board: daily, difficulty: null } as unknown as Puzzle
  const cells = [...proof.samples[0]!.solution]; cells[index] = 0
  const game = { cells, notes: Array<number>(81).fill(0) }
  storeSudokuProgress(board, game, { elapsedMs: 9000 }, 1)
  storeSudokuProgress(daily, game, { elapsedMs: 12000 }, 2, true)
  const previewSave = localStorage.getItem(`daily-puzzles.sudoku-preview.v1.${board.id}`)
  const offerSolve = vi.fn()
  const leaderboard = { ...createLeaderboardStore(null, null, null), offerSolve }
  const renderDaily = () => root.render(<MemoryRouter><LeaderboardContext.Provider value={leaderboard}><SudokuStage board={daily} puzzle={puzzle} /></LeaderboardContext.Provider></MemoryRouter>)
  await act(async () => renderDaily())
  await click('Check progress')
  expect(container.textContent).toContain('Your entered numbers are correct so far')
  expect(readSudokuProgress(daily, true)?.hints).toBe(2)
  await click(`Enter ${proof.samples[0]!.solution[index]}`)
  expect(container.textContent).toContain('Solved — nice!')
  expect(readSudokuProgress(daily, true)).toBeNull()
  expect(localStorage.getItem(`daily-puzzles.sudoku-preview.v1.${board.id}`)).toBe(previewSave)
  const first = readStoredStats()[0]!
  expect(first).toMatchObject({ id: daily.id, puzzleType: 'sudoku', size: 9, hints: 2 })
  expect(first.elapsedMs).toBeGreaterThanOrEqual(12000)
  expect(offerSolve).toHaveBeenCalledExactlyOnceWith(first)
  await click('Copy result')
  expect(container.querySelector<HTMLTextAreaElement>('.share-text')?.value).toContain('Sudoku Easy 9×9')
  expect(container.querySelector<HTMLTextAreaElement>('.share-text')?.value).toContain(`/#/archive/${daily.id}`)
  await click('Copy with solution')
  expect(container.querySelector<HTMLTextAreaElement>('.share-text')?.value).toContain(proof.samples[0]!.solution.slice(0, 9).join(' '))
  await act(async () => root.unmount()); root = createRoot(container)
  storeSudokuProgress(daily, game, { elapsedMs: 1000 }, 0, true)
  await act(async () => renderDaily())
  await click(`Enter ${proof.samples[0]!.solution[index]}`)
  expect(container.textContent).toContain('your first solve')
  expect(readStoredStats()).toEqual([first])
  expect(offerSolve).toHaveBeenCalledTimes(1)
  await click('Copy result')
  expect(container.querySelector<HTMLTextAreaElement>('.share-text')?.value).toContain('2 hints')
})
