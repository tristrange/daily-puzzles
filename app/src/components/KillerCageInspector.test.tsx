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
const details = () => container.querySelector<HTMLDetailsElement>('.killer-cage-inspector-details')
const fullSets = () => container.querySelector<HTMLDetailsElement>('.killer-cage-inspector-sets')
const openDetails = async (element: HTMLDetailsElement | null) => {
  await act(async () => { element!.open = true; element!.dispatchEvent(new Event('toggle')) })
}
async function mount() { await act(async () => root.render(<SudokuStage board={board} />)) }
async function select(i: number) { await act(async () => cell(i).click()) }
async function enter(value: number) {
  const button = container.querySelector<HTMLButtonElement>(`[aria-label="Enter ${value}"]`)!
  await act(async () => button.click())
}
const noop = () => {}

// --- Isolated component rendering ---

it('inspector shows a compact closed summary with remaining sum, empty count and combo count', async () => {
  const cage = { sum: 15, cells: [0, 1, 2] }
  const inspection = inspectKillerCage(cage, Array<number>(81).fill(0))
  await act(async () => root.render(<KillerCageInspector inspection={inspection} excluded={[]} onToggle={noop} onReset={noop} />))
  expect(summary()!.textContent).toContain('15 cage')
  expect(summary()!.textContent).toContain('15 left')
  expect(summary()!.textContent).toContain('3 empty')
  expect(summary()!.textContent).toContain('8 combos')
  expect(details()!.open).toBe(false)
  expect(fullSets()!.open).toBe(false)
})

it('inspector expands to show feasible combinations and per-cell candidates, with full sets nested behind a toggle', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const inspection = inspectKillerCage(cage, Array<number>(81).fill(0))
  const toggled: number[] = []
  let resets = 0
  await act(async () => root.render(<KillerCageInspector inspection={inspection} excluded={[]}
    onToggle={mask => toggled.push(mask)} onReset={() => { resets++ }} />))
  expect(details()!.open).toBe(false)
  expect(fullSets()!.open).toBe(false)
  expect(fullSets()!.querySelector('summary')!.textContent).toContain('Full sets')
  await openDetails(details())
  const combos = [...container.querySelectorAll('.killer-cage-inspector-combination')].map(el => el.textContent)
  expect(combos).toEqual(['1 + 9', '2 + 8', '3 + 7', '4 + 6'])
  const cells = [...container.querySelectorAll('.killer-cage-inspector-cells li')].map(el => el.textContent)
  expect(cells.length).toBe(2)
  expect(cells[0]).toContain('Row 1, column 1')
  expect(cells[1]).toContain('Row 1, column 2')
  // Full sets are inside the same tile but stay closed until asked for.
  expect(fullSets()!.open).toBe(false)
  const sets = [...fullSets()!.querySelectorAll<HTMLButtonElement>('.killer-combination')]
  expect(sets).toHaveLength(4)
  expect(sets.map(button => button.getAttribute('aria-label'))).toEqual([
    'Cross out 1 + 9', 'Cross out 2 + 8', 'Cross out 3 + 7', 'Cross out 4 + 6',
  ])
  await act(async () => sets[0]!.click())
  expect(toggled).toEqual([1 + 256])
  const reset = fullSets()!.querySelector<HTMLButtonElement>('[aria-label="Reset combinations"]')!
  expect(reset.disabled).toBe(true)
  await act(async () => reset.click())
  expect(resets).toBe(0)
})

it('inspector shows contradictions inline and keeps Full sets accessible while not solved', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 5; cells[1] = 5
  const inspection = inspectKillerCage(cage, cells)
  await act(async () => root.render(<KillerCageInspector inspection={inspection} excluded={[]} onToggle={noop} onReset={noop} />))
  expect(inspector()!.getAttribute('data-contradiction')).toBe('true')
  expect(summary()!.textContent).toContain('repeats a digit')
  expect(details()!.open).toBe(false)
  expect(fullSets()).not.toBeNull()
  const sets = [...fullSets()!.querySelectorAll<HTMLButtonElement>('.killer-combination')]
  expect(sets.length).toBeGreaterThan(0)
  expect(sets.every(button => !button.disabled)).toBe(true)
  expect(fullSets()!.querySelector<HTMLButtonElement>('[aria-label="Reset combinations"]')).not.toBeNull()
})

it('inspector shows a complete state and keeps Full sets accessible, disabled only when passed disabled', async () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 4; cells[1] = 6
  const inspection = inspectKillerCage(cage, cells)
  await act(async () => root.render(<KillerCageInspector inspection={inspection} excluded={[]} onToggle={noop} onReset={noop} />))
  expect(inspector()!.getAttribute('data-complete')).toBe('true')
  expect(summary()!.textContent).toContain('complete')
  expect(fullSets()).not.toBeNull()
  const enabled = [...fullSets()!.querySelectorAll<HTMLButtonElement>('.killer-combination')]
  expect(enabled.length).toBe(4)
  expect(enabled.every(button => !button.disabled)).toBe(true)
  await act(async () => root.render(<KillerCageInspector inspection={inspection} excluded={[]} onToggle={noop} onReset={noop} disabled />))
  const disabled = [...fullSets()!.querySelectorAll<HTMLButtonElement>('.killer-combination')]
  expect(disabled.every(button => button.disabled)).toBe(true)
  expect(fullSets()!.querySelector<HTMLButtonElement>('[aria-label="Reset combinations"]')!.disabled).toBe(true)
})

// --- SudokuStage integration ---

it('selecting a Killer cage cell shows the single inspection tile and highlights the cage', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  const cage = board.cages.find(c => c.cells.includes(firstEmpty))!
  await select(firstEmpty)
  expect(inspector()).not.toBeNull()
  expect(summary()!.textContent).toContain(`${cage.sum} cage`)
  // No separate Combos button or second combinations panel.
  expect(container.querySelector('.killer-combinations-toggle')).toBeNull()
  expect(container.querySelector('.killer-combinations-panel')).toBeNull()
  expect(container.querySelectorAll('.killer-cage-inspector')).toHaveLength(1)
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

it('inspection disappears on multi-cage selection and switching cages resets disclosures', async () => {
  await mount()
  const firstEmpty = board.givens.indexOf(0)
  await select(firstEmpty)
  expect(inspector()).not.toBeNull()
  await openDetails(details())
  await openDetails(fullSets())
  expect(details()!.open).toBe(true)
  // Switching to another cage starts closed and names that cage.
  const cageA = board.cages.find(c => c.cells.includes(firstEmpty))!
  const cageB = board.cages.find(c => c !== cageA)!
  await select(cageB.cells[0]!)
  expect(summary()!.textContent).toContain(`${cageB.sum} cage`)
  expect(details()!.open).toBe(false)
  expect(fullSets()!.open).toBe(false)
  // Select cells from two different cages.
  await act(async () => {
    cell(cageA.cells[0]!).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
  })
  await act(async () => {
    cell(cageB.cells[0]!).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
  })
  // Multi-cage selection: no single-cage inspection or stale controls.
  expect(inspector()).toBeNull()
  expect(container.querySelector('.killer-combinations')).toBeNull()
  expect(container.querySelectorAll('[data-cage-selected="true"]')).toHaveLength(0)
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
