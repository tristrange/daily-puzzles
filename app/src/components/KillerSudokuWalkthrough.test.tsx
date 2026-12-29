// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { KILLER_WALKTHROUGH_STEPS } from '../domain/killerWalkthrough'
import { KillerSudokuWalkthrough } from './KillerSudokuWalkthrough'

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

async function render(props?: Partial<Parameters<typeof KillerSudokuWalkthrough>[0]>) {
  await act(async () => {
    root.render(<KillerSudokuWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const board = () => container.querySelector<HTMLElement>('.killer-sudoku-walkthrough .walkthrough-board')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')
const keypadButton = (digit: number) =>
  [...container.querySelectorAll<HTMLButtonElement>('.sudoku-walkthrough-keypad button')].find(
    (b) => b.textContent === String(digit),
  )

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with givens and cage outlines', async () => {
  await render()
  expect(title()!.textContent).toBe(KILLER_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${KILLER_WALKTHROUGH_STEPS.length}`)
  // 3 givens are shown.
  expect(container.querySelectorAll('.killer-sudoku-walkthrough .sudoku-value')).toHaveLength(3)
  // Every cage cell has a dashed outline; every cage has a sum label.
  expect(container.querySelectorAll('.killer-sudoku-walkthrough .killer-cage').length).toBe(81)
  expect(container.querySelectorAll('.killer-sudoku-walkthrough .killer-sum').length).toBe(31)
})

it('renders the board with production sudoku CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelectorAll('.killer-sudoku-walkthrough .sudoku-cell')).toHaveLength(81)
  expect(container.querySelectorAll('.killer-sudoku-walkthrough [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.killer-sudoku-walkthrough [data-wt-cell]')).toHaveLength(81)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < KILLER_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(KILLER_WALKTHROUGH_STEPS[i]!.title)
  }
  expect(container.querySelectorAll('.killer-sudoku-walkthrough .sudoku-value')).toHaveLength(81)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
})

it('lets the learner rehearse the one-cell cage placement via cell + keypad', async () => {
  await render()
  await goToStep(1)
  const step = KILLER_WALKTHROUGH_STEPS[1]!
  const rehearse = step.rehearse!

  expect(container.querySelector('.sudoku-walkthrough-keypad')).not.toBeNull()
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')

  // All hidden cells stay hidden until the rehearsal completes.
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.sudoku-value')).toBeNull()
  }

  await act(async () => { (target as HTMLButtonElement).click() })
  expect(keypadButton(rehearse.digit)!.disabled).toBe(false)
  await act(async () => { keypadButton(rehearse.digit)!.click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.sudoku-value')).not.toBeNull()
  }
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the cage-combinations placement', async () => {
  await render()
  await goToStep(2)
  const step = KILLER_WALKTHROUGH_STEPS[2]!
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(rehearse.digit)!.click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.sudoku-value')!.textContent).toBe(String(rehearse.digit))
})

it('lets the learner rehearse the remaining-sum placement', async () => {
  await render()
  await goToStep(3)
  const step = KILLER_WALKTHROUGH_STEPS[3]!
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(rehearse.digit)!.click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
})

it('lets the learner rehearse the no-repeats placement', async () => {
  await render()
  await goToStep(4)
  const step = KILLER_WALKTHROUGH_STEPS[4]!
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(rehearse.digit)!.click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
})

it('renders support cells with a distinct visual treatment', async () => {
  await render()
  await goToStep(2)
  const step = KILLER_WALKTHROUGH_STEPS[2]!
  for (const c of step.supportCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-support')).toBe(true)
  }
  for (const c of step.highlightCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-highlight')).toBe(true)
  }
})

it('has accessible labels naming the cage total on rehearsal targets', async () => {
  await render()
  await goToStep(1)
  const step = KILLER_WALKTHROUGH_STEPS[1]!
  const target = cell(step.rehearse!.cell)!
  const label = target.getAttribute('aria-label')!
  expect(label).toContain('Row 1, column 5')
  expect(label).toContain('cage total 7')
})

it('calls onDone when the final button is clicked', async () => {
  const onDone = vi.fn()
  await render({ onDone, doneLabel: 'Start playing' })
  await goToStep(KILLER_WALKTHROUGH_STEPS.length - 1)
  const doneBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Start playing')
  await act(async () => { doneBtn!.click() })
  expect(onDone).toHaveBeenCalledTimes(1)
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(1)
  const step = KILLER_WALKTHROUGH_STEPS[1]!
  const target = cell(step.rehearse!.cell)!
  await act(async () => { (target as HTMLButtonElement).click() })
  await act(async () => { keypadButton(step.rehearse!.digit)!.click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
