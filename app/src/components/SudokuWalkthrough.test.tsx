// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SUDOKU_WALKTHROUGH_STEPS } from '../domain/sudokuWalkthrough'
import { SudokuWalkthrough } from './SudokuWalkthrough'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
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

async function render(props?: Partial<Parameters<typeof SudokuWalkthrough>[0]>) {
  await act(async () => {
    root.render(<SudokuWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.sudoku-walkthrough .walkthrough-board')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')
const keypadButton = (digit: number) =>
  [...container.querySelectorAll<HTMLButtonElement>('.sudoku-walkthrough-keypad button')].find(
    (b) => b.textContent === String(digit),
  )

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with the givens', async () => {
  await render()
  expect(title()!.textContent).toBe(SUDOKU_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${SUDOKU_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(SUDOKU_WALKTHROUGH_STEPS[0]!.body)
  // 36 givens are shown as .sudoku-value spans.
  expect(container.querySelectorAll('.sudoku-walkthrough .sudoku-value')).toHaveLength(36)
})

it('renders the board with production sudoku CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelectorAll('.sudoku-walkthrough .sudoku-cell')).toHaveLength(81)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.sudoku-walkthrough [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.sudoku-walkthrough [data-wt-cell]')).toHaveLength(81)
  // Box borders are drawn.
  expect(container.querySelectorAll('.sudoku-walkthrough [data-box-right="true"]')).toHaveLength(18)
  expect(container.querySelectorAll('.sudoku-walkthrough [data-box-bottom="true"]')).toHaveLength(18)
})

it('renders inside a scrollable frame for the 9×9 board', async () => {
  await render()
  const scroll = container.querySelector<HTMLElement>('.sudoku-walkthrough-scroll')
  expect(scroll).not.toBeNull()
  expect(scroll!.getAttribute('role')).toBe('region')
  expect(scroll!.tabIndex).toBe(0)
})

it('renders support cells with a distinct visual treatment from highlight cells', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  const step = SUDOKU_WALKTHROUGH_STEPS[1]!
  for (const c of step.supportCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-support')).toBe(true)
  }
  for (const c of step.highlightCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-highlight')).toBe(true)
  }
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < SUDOKU_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(SUDOKU_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${SUDOKU_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: all 81 cells filled, solved emphasis, tools reference.
  expect(container.querySelectorAll('.sudoku-walkthrough .sudoku-value')).toHaveLength(81)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
})

it('navigates backward, with Back disabled on the first step', async () => {
  await render()
  expect(backButton()!.disabled).toBe(true)
  await goToStep(2)
  await act(async () => { backButton()!.click() })
  expect(progress()!.textContent).toContain('Step 2')
  await act(async () => { backButton()!.click() })
  expect(progress()!.textContent).toContain('Step 1')
  expect(backButton()!.disabled).toBe(true)
})

it('moves focus to the step heading when navigating', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the naked-single placement via cell + keypad', async () => {
  await render()
  await goToStep(1)
  const step = SUDOKU_WALKTHROUGH_STEPS[1]!
  const rehearse = step.rehearse!

  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  expect(container.querySelector('.sudoku-walkthrough-keypad')).not.toBeNull()

  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)

  // Hidden until tapped: no digit yet.
  expect(target.querySelector('.sudoku-value')).toBeNull()

  // Keypad digits are disabled until the cell is selected.
  expect(keypadButton(rehearse.digit)!.disabled).toBe(true)

  // Step 1: select the cell.
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(target.classList.contains('walkthrough-selected')).toBe(true)
  expect(keypadButton(rehearse.digit)!.disabled).toBe(false)

  // Step 2: tap the digit on the keypad.
  await act(async () => { keypadButton(rehearse.digit)!.click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.sudoku-value')!.textContent).toBe(String(rehearse.digit))
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the hidden-single placement', async () => {
  await render()
  await goToStep(5)
  const step = SUDOKU_WALKTHROUGH_STEPS[5]!
  const rehearse = step.rehearse!

  // Only R4C8 is hidden; the prior step's placements (R2C2, R2C4, R6C2)
  // stay visible so the prose can truthfully say row 2 and column 2 are complete.
  expect(rehearse.hiddenCells).toEqual([34])
  expect(cell(10)!.querySelector('.sudoku-value')!.textContent).toBe('8')
  expect(cell(12)!.querySelector('.sudoku-value')!.textContent).toBe('1')
  expect(cell(46)!.querySelector('.sudoku-value')!.textContent).toBe('5')

  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(rehearse.digit)!.click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.sudoku-value')!.textContent).toBe(String(rehearse.digit))
})

it('lets the learner rehearse the notes pencil mark with Notes on', async () => {
  await render()
  await goToStep(6)
  const step = SUDOKU_WALKTHROUGH_STEPS[6]!
  const rehearse = step.rehearse!
  expect(rehearse.kind).toBe('note')

  // The Notes toggle is shown for a notes rehearsal.
  const notesToggle = [...container.querySelectorAll<HTMLButtonElement>('.sudoku-walkthrough-keypad button')].find(
    (b) => b.textContent === 'Notes',
  )
  expect(notesToggle).toBeDefined()

  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })

  // Keypad is disabled until Notes is on.
  expect(keypadButton(rehearse.digit)!.disabled).toBe(true)

  await act(async () => { notesToggle!.click() })
  expect(keypadButton(rehearse.digit)!.disabled).toBe(false)

  await act(async () => { keypadButton(rehearse.digit)!.click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  // The pencil mark is shown in the notes grid.
  expect(cell(rehearse.cell)!.querySelector('.sudoku-notes')).not.toBeNull()
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(1)
  const step = SUDOKU_WALKTHROUGH_STEPS[1]!
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(rehearse.digit)!.click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()

  await act(async () => { backButton()!.click() })
  await goToStep(1)
  expect(container.querySelector('.walkthrough-rehearse-success')).toBeNull()
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  expect(cell(rehearse.cell)!.tagName).toBe('BUTTON')
})

it('calls onDone when the final button is clicked', async () => {
  const onDone = vi.fn()
  await render({ onDone, doneLabel: 'Start playing' })
  await goToStep(SUDOKU_WALKTHROUGH_STEPS.length - 1)
  const doneBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Start playing')
  expect(doneBtn).toBeDefined()
  await act(async () => { doneBtn!.click() })
  expect(onDone).toHaveBeenCalledTimes(1)
})

it('can hide navigation for embedded use', async () => {
  await render({ showNavigation: false })
  expect(backButton()).toBeUndefined()
  expect(nextButton()).toBeUndefined()
  expect(board()).not.toBeNull()
  expect(title()).not.toBeNull()
})

it('has accessible labels on the board and navigation', async () => {
  await render()
  expect(board()!.getAttribute('role')).toBe('group')
  expect(board()!.getAttribute('aria-label')).toContain('Practice Sudoku board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('has truthful screen-reader labels on rehearsal target cells', async () => {
  await render()
  await goToStep(1)
  const step = SUDOKU_WALKTHROUGH_STEPS[1]!
  const target = cell(step.rehearse!.cell)!
  const label = target.getAttribute('aria-label')!
  // The label names the true coordinates and the cell state.
  expect(label).toContain('Row 2, column 8')
  expect(label).toContain('Empty')
  expect(label).toContain('Tap to select')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(1)
  const step = SUDOKU_WALKTHROUGH_STEPS[1]!
  const target = cell(step.rehearse!.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(step.rehearse!.digit)!.click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
