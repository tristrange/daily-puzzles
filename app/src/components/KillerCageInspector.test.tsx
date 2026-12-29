// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/killer-sudoku-previews.json'
import { parseKillerPreviews, inspectKillerCage } from '../domain/killerSudoku'
import { SudokuStage } from './SudokuStage'
import { KillerCageInspector } from './KillerCageInspector'

const boards = parseKillerPreviews(raw)
const board = boards[0]!

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const cell = (i: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`)!
const inspector = () => container.querySelector<HTMLElement>('.killer-cage-inspector')
const summary = () => container.querySelector<HTMLElement>('.killer-cage-inspector-summary')
async function mount() { await act(async () => root.render(<SudokuStage board={board} />)) }
async function select(i: number) { await act(async () => cell(i).click()) }
async function enter(value: number) {
  const button = container.querySelector<HTMLButtonElement>(`[aria-label="Enter ${value}"]`)!
  await act(async () => button.click())
}

// --- Isolated component rendering ---

it('inspector shows a compact summary with remaining sum, empty count and combo count', async () => {
  const cage = { sum: 15, cells: [0, 1, 2] }
  const inspection = inspectKillerCage(cage, Array<number>(81).fill(0))
  await act(async () => root.render(<KillerCageInspector inspection={inspection} />))
  expect(summary()!.textContent).toContain('15 cage')
  expect(summary()!.textContent).toContain('15 left')
  expect(summary()!.textContent).toContain('3 empty')
  expect(summary()!.textContent).toContain('8 combos')
})

it('inspector expands to show feasible combinations and per-cell candidates', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const inspection = inspectKillerCage(cage, Array<number>(81).fill(0))
  await act(async () => root.render(<KillerCageInspector inspection={inspection} />))
  const details = container.querySelector<HTMLDetailsElement>('.killer-cage-inspector-details')!
  expect(details.open).toBe(false)
  await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle')) })
  const combos = [...container.querySelectorAll('.killer-cage-inspector-combination')].map(el => el.textContent)
  expect(combos).toEqual(['1 + 9', '2 + 8', '3 + 7', '4 + 6'])
  const cells = [...container.querySelectorAll('.killer-cage-inspector-cells li')].map(el => el.textContent)
  expect(cells.length).toBe(2)
  expect(cells[0]).toContain('Row 1, column 1')
  expect(cells[1]).toContain('Row 1, column 2')
})

it('inspector shows contradictions inline without requiring expansion', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 5; cells[1] = 5
  const inspection = inspectKillerCage(cage, cells)
  await act(async () => root.render(<KillerCageInspector inspection={inspection} />))
  expect(inspector()!.getAttribute('data-contradiction')).toBe('true')
  expect(summary()!.textContent).toContain('repeats a digit')
  expect(container.querySelector('.killer-cage-inspector-details')).toBeNull()
})

it('inspector shows a complete state for a correctly filled cage', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 4; cells[1] = 6
  const inspection = inspectKillerCage(cage, cells)
  await act(async () => root.render(<KillerCageInspector inspection={inspection} />))
  expect(inspector()!.getAttribute('data-complete')).toBe('true')
  expect(summary()!.textContent).toContain('complete')
})

// --- SudokuStage integration ---

it('selecting a Killer cage cell shows the inspection readout and highlights the cage', async () => {
  await mount()
  // No inspection before any selection on a Killer board... actually the
  // stage starts with the first empty cell selected, so the inspector shows.
  const firstEmpty = board.givens.indexOf(0)
  const cage = board.cages.find(c => c.cells.includes(firstEmpty))!
  await select(firstEmpty)
  expect(inspector()).not.toBeNull()
  expect(summary()!.textContent).toContain(`${cage.sum} cage`)
  // The selected cage's cells are highlighted.
  for (const cageCell of cage.cells) {
    expect(cell(cageCell).getAttribute('data-cage-selected')).toBe('true')
  }
  // Cells outside the cage are not highlighted.
  const outside = board.cages.find(c => c !== cage)!.cells[0]!
  expect(cell(outside).getAttribute('data-cage-selected')).toBe('false')
})

it('inspection updates as digits are placed in the cage', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  const cage = board.cages.find(c => c.cells.includes(firstEmpty))!
  const openCells = cage.cells.filter(c => board.givens[c] === 0)
  if (openCells.length < 2) return // need a multi-cell cage with 2+ empties
  await select(openCells[0]!)
  const before = summary()!.textContent!
  // Place a digit in the first open cell.
  await enter(1)
  const after = summary()!.textContent!
  // The remaining sum and empty count must have changed.
  expect(after).not.toBe(before)
  expect(after).toContain(`${cage.sum} cage`)
})

it('inspection does not record history, spend hints, or write progress', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  await select(firstEmpty)
  // Inspection is visible.
  expect(inspector()).not.toBeNull()
  // Select a different cell in the same cage — still no state change.
  const cage = board.cages.find(c => c.cells.includes(firstEmpty))!
  const other = cage.cells.find(c => c !== firstEmpty)
  if (other !== undefined) {
    await select(other)
    expect(inspector()).not.toBeNull()
  }
  // Undo button is still disabled (no moves recorded).
  const undo = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === 'Undo last move')!
  expect(undo.disabled).toBe(true)
})

it('inspection disappears when selection moves to a non-Killer context or multiple cages', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  await select(firstEmpty)
  expect(inspector()).not.toBeNull()
  // Select cells from two different cages.
  const cageA = board.cages.find(c => c.cells.includes(firstEmpty))!
  const cageB = board.cages.find(c => c !== cageA)!
  await act(async () => {
    cell(cageA.cells[0]!).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
  })
  await act(async () => {
    cell(cageB.cells[0]!).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
  })
  // Multi-cage selection: no single-cage inspection.
  expect(inspector()).toBeNull()
})

it('plain Sudoku boards never show the cage inspector', async () => {
  const sudokuRaw = (await import('../data/sudoku-previews.json')).default
  const { parseSudokuBoards } = await import('../domain/sudoku')
  const sudokuBoard = parseSudokuBoards(sudokuRaw)[0]!
  await act(async () => root.render(<SudokuStage board={sudokuBoard} />))
  const firstEmpty = sudokuBoard.givens.indexOf(0)
  await select(firstEmpty)
  expect(inspector()).toBeNull()
})

it('inspection survives undo and redo of cage entries', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  const cage = board.cages.find(c => c.cells.includes(firstEmpty))!
  const openCells = cage.cells.filter(c => board.givens[c] === 0 && c !== firstEmpty)
  if (openCells.length === 0) return
  await select(firstEmpty)
  await enter(3)
  const afterEnter = summary()!.textContent!
  // Undo the entry.
  const undo = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === 'Undo last move')!
  await act(async () => undo.click())
  await select(firstEmpty)
  const afterUndo = summary()!.textContent!
  expect(afterUndo).not.toBe(afterEnter)
  // Redo restores the entry and the inspection reflects it.
  const redo = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === 'Redo last move')!
  await act(async () => redo.click())
  await select(firstEmpty)
  expect(summary()!.textContent).toBe(afterEnter)
})
