// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/sudoku-previews.json'
import killerRaw from '../data/killer-sudoku-previews.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import { parseSudokuBoards } from '../domain/sudoku'
import { parseKillerPreviews } from '../domain/killerSudoku'
import { readSudokuProgress, storeSudokuProgress } from '../lib/sudokuProgress'
import { readSudokuPreferences, SUDOKU_PREFERENCES_KEY } from '../lib/sudokuPreferences'
import { SudokuStage } from './SudokuStage'

const board = parseSudokuBoards(raw)[0]!, index = board.givens.indexOf(0)
const killer = parseKillerPreviews(killerRaw)[0]!
let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const cell = (i: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`)!
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')]
  .find(el => el.textContent?.trim() === name || el.getAttribute('aria-label') === name)!
async function click(name: string) {
  const target = button(name)
  expect(target, name).toBeDefined(); await act(async () => target.click())
}
async function mount(target = board) { await act(async () => root.render(<SudokuStage board={target} />)) }
async function remount(target = board) { await act(async () => root.unmount()); root = createRoot(container); await mount(target) }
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
/** Two empty, editable cells that are not peers of each other. */
const emptyCells = () => {
  const cells: number[] = []
  for (let i = 0; i < 81 && cells.length < 2; i++) if (board.givens[i] === 0 && !cells.some(other => Math.floor(other / 9) === Math.floor(i / 9) || other % 9 === i % 9)) cells.push(i)
  return cells as [number, number]
}

it('defaults to cell-first: entry labels, no armed digit, no stored preference', async () => {
  await mount()
  expect(button('Digit first').getAttribute('aria-pressed')).toBe('false')
  expect(button('Enter 1').getAttribute('aria-pressed')).toBeNull()
  expect(localStorage.getItem(SUDOKU_PREFERENCES_KEY)).toBeNull()
  expect(readSudokuPreferences().digitFirst).toBe(false)
  // Cell-first entry still works exactly as before.
  await act(async () => cell(index).click())
  await click('Enter 5')
  expect(readSudokuProgress(board)?.game.cells[index]).toBe(5)
})

it('opting in persists across reloads and re-labels the keypad as digit selectors', async () => {
  await mount()
  await click('Digit first')
  expect(button('Digit first').getAttribute('aria-pressed')).toBe('true')
  expect(readSudokuPreferences().digitFirst).toBe(true)
  expect(JSON.parse(localStorage.getItem(SUDOKU_PREFERENCES_KEY)!)).toEqual({ version: 1, digitFirst: true })
  expect(button('Select digit 1').getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[aria-label="Enter 1"]')).toBeNull()
  await remount()
  expect(button('Digit first').getAttribute('aria-pressed')).toBe('true')
  expect(button('Select digit 1')).toBeDefined()
  // Opting back out restores cell-first labels and clears the preference.
  await click('Digit first')
  expect(button('Enter 1')).toBeDefined()
  expect(readSudokuPreferences().digitFirst).toBe(false)
})

it('arms a digit, places it in tapped cells one undoable move each, and highlights matches', async () => {
  await mount(); pointerEnvironment()
  await click('Digit first')
  const [first, second] = emptyCells()
  await click('Select digit 5')
  expect(button('Select digit 5').getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('.sudoku-mode')?.textContent).toContain('Digit 5 armed')
  await tap(first)
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(5)
  expect(cell(first).dataset['match']).toBe('true')
  expect(cell(second).dataset['match']).toBe('false')
  await tap(second)
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(5)
  // Each tap is its own history entry: one undo reverts only the second tap.
  await click('Undo')
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(0)
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(5)
  await click('Undo')
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(0)
  await click('Redo'); await click('Redo')
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(5)
  // Tapping the armed digit again disarms it; matches clear.
  await click('Select digit 5')
  expect(button('Select digit 5').getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-match="true"]')).toBeNull()
})

it('erases a cell holding the armed digit on tap, and never overwrites a different entry', async () => {
  await mount(); pointerEnvironment()
  await click('Digit first')
  const [first, second] = emptyCells()
  await click('Select digit 5')
  await tap(first)
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(5)
  await tap(first) // toggle off
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(0)
  // A cell holding a different digit is left alone, with an explanation.
  await tap(second)
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(5)
  await click('Select digit 7')
  await tap(second)
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(5)
  expect(container.querySelector('.sudoku-feedback')?.textContent).toContain('already holds 5')
  // The Erase key keeps its cell-first meaning in digit-first mode too.
  await click('Erase')
  expect(readSudokuProgress(board)?.game.cells[second]).toBe(0)
})

it('leaves givens untouched when a digit is armed', async () => {
  await mount(); pointerEnvironment()
  await click('Digit first')
  const given = board.givens.findIndex(value => value !== 0)
  await click('Select digit 9')
  await tap(given)
  expect(cell(given).getAttribute('aria-label')).toContain(`${board.givens[given]}, given`)
  expect(readSudokuProgress(board)).toBeNull() // no edit, no write
  expect(button('Undo').disabled).toBe(true)
})

it('toggles notes instead of values while Notes is on', async () => {
  await mount(); pointerEnvironment()
  await click('Digit first'); await click('Notes'); await click('Select digit 4')
  const [first] = emptyCells()
  await tap(first)
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(0)
  expect(readSudokuProgress(board)?.game.notes[first]).toBe(1 << 3)
  await tap(first)
  expect(readSudokuProgress(board)?.game.notes[first]).toBe(0)
})

it('supports the keyboard: digits arm, Enter places in the focused cell, Escape disarms', async () => {
  await mount()
  await click('Digit first')
  const [first] = emptyCells()
  await act(async () => { cell(first).focus() })
  await act(async () => cell(first).dispatchEvent(new KeyboardEvent('keydown', { key: '6', bubbles: true })))
  expect(button('Select digit 6').getAttribute('aria-pressed')).toBe('true')
  expect(readSudokuProgress(board)).toBeNull() // arming never enters or writes
  // Enter on the focused cell activates it like a tap (click detail 0).
  await act(async () => cell(first).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })))
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(6)
  await act(async () => cell(first).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(button('Select digit 6').getAttribute('aria-pressed')).toBe('false')
  await act(async () => cell(first).dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
  expect(readSudokuProgress(board)?.game.cells[first]).toBe(0)
})

it('fills candidates into empty unnoted cells as one undoable move and preserves manual notes', async () => {
  const notes = Array<number>(81).fill(0)
  const notedCell = board.givens.findIndex((value, i) => value === 0 && i !== index)
  notes[notedCell] = (1 << 0) | (1 << 1) // a hand-picked 1,2 note
  storeSudokuProgress(board, { cells: [...board.givens], notes }, { elapsedMs: 0 }, 0)
  await mount()
  await click('Fill candidates')
  const filled = readSudokuProgress(board)!.game
  expect(filled.notes[notedCell]).toBe(3) // manual note preserved verbatim
  expect(filled.notes[index]).not.toBe(0)
  for (let i = 0; i < 81; i++) if (board.givens[i] !== 0) expect(filled.notes[i]).toBe(0)
  expect(container.querySelector('.sudoku-feedback')?.textContent).toContain('existing notes were kept')
  // One undo restores the whole previous board, redo reapplies the fill.
  await click('Undo')
  expect(readSudokuProgress(board)!.game.notes.every((mask, i) => mask === notes[i])).toBe(true)
  await click('Redo')
  expect(readSudokuProgress(board)!.game.notes[index]).toBe(filled.notes[index])
  // The fill survives a reload.
  await remount()
  expect(readSudokuProgress(board)!.game.notes[index]).toBe(filled.notes[index])
})

it('treats a repeated fill as a no-op: no message history, no extra undo step, no new write', async () => {
  await mount()
  await click('Fill candidates')
  const afterFirst = readSudokuProgress(board)!.game
  const stored = localStorage.getItem(`daily-puzzles.sudoku-preview.v1.${board.id}`)
  await click('Fill candidates')
  expect(container.querySelector('.sudoku-feedback')?.textContent).toContain('Nothing to fill')
  expect(readSudokuProgress(board)!.game).toEqual(afterFirst)
  expect(localStorage.getItem(`daily-puzzles.sudoku-preview.v1.${board.id}`)).toBe(stored)
  // One undo still reverts the original fill, so the no-op recorded no history.
  await click('Undo')
  expect(readSudokuProgress(board)!.game.notes.every(mask => mask === 0)).toBe(true)
})

it('applies Killer cage constraints through the shared stage wiring', async () => {
  await mount(killer); pointerEnvironment()
  await click('Digit first'); await click('Select digit 3')
  await tap(6) // cell 6 shares a cage with cell 14 but no row, column or box
  expect(readSudokuProgress(killer)?.game.cells[6]).toBe(3)
  await click('Fill candidates')
  const filled = readSudokuProgress(killer)!.game
  expect(filled.notes[14]).not.toBe(0)
  expect(filled.notes[14]! & (1 << 2)).toBe(0) // cage no-repeat, not a peer rule
  await click('Undo')
  expect(readSudokuProgress(killer)!.game.notes[14]).toBe(0)
  expect(readSudokuProgress(killer)!.game.cells[6]).toBe(3) // the placement is a separate move
})

it('locks every new control once the game is solved', async () => {
  const cells = [...proof.samples[0]!.solution]
  cells[index] = 0
  storeSudokuProgress(board, { cells, notes: Array<number>(81).fill(0) }, { elapsedMs: 0 }, 0)
  await mount(); pointerEnvironment()
  await click('Digit first')
  await click(`Select digit ${proof.samples[0]!.solution[index]}`)
  await tap(index)
  expect(container.textContent).toContain('Solved in')
  expect(button('Digit first').disabled).toBe(true)
  expect(button('Fill candidates').disabled).toBe(true)
  expect(button(`Select digit ${proof.samples[0]!.solution[index]}`).disabled).toBe(true)
  expect(readSudokuProgress(board)).toBeNull()
})
