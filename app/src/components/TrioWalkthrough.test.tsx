// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TRIO_WALKTHROUGH_STEPS } from '../domain/trioWalkthrough'
import { TrioWalkthrough } from './TrioWalkthrough'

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

async function render(props?: Partial<Parameters<typeof TrioWalkthrough>[0]>) {
  await act(async () => {
    root.render(<TrioWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.trio-walkthrough-scroll .walkthrough-board')
const symbols = () => container.querySelectorAll('.trio-walkthrough-scroll .trio-symbol')
const givenCells = () => container.querySelectorAll('.trio-walkthrough-scroll .trio-cell[data-given]')
const relations = () => container.querySelectorAll('.trio-walkthrough-scroll .trio-relation')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with only the givens on the board', async () => {
  await render()
  expect(title()!.textContent).toBe(TRIO_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${TRIO_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(TRIO_WALKTHROUGH_STEPS[0]!.body)
  // 27 givens shown as symbols.
  expect(givenCells()).toHaveLength(27)
  expect(symbols()).toHaveLength(27)
})

it('renders the board with production trio CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelector('.trio-walkthrough-scroll .trio-board')).not.toBeNull()
  expect(container.querySelectorAll('.trio-walkthrough-scroll .trio-cell')).toHaveLength(81)
  expect(container.querySelectorAll('.trio-walkthrough-scroll .trio-row')).toHaveLength(9)
  // Link clues are rendered between cells.
  expect(relations().length).toBeGreaterThanOrEqual(4)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.trio-walkthrough-scroll [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.trio-walkthrough-scroll [data-wt-cell]')).toHaveLength(81)
})

it('renders inside a scrollable frame for the 9×9 board', async () => {
  await render()
  const frame = container.querySelector('.trio-walkthrough-scroll')
  expect(frame).not.toBeNull()
  expect(frame!.getAttribute('role')).toBe('region')
  expect(frame!.getAttribute('tabindex')).toBe('0')
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < TRIO_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(TRIO_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${TRIO_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: all 81 cells filled, solved emphasis, tools reference.
  expect(symbols()).toHaveLength(81)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
  expect(container.querySelector('.walkthrough-tools')!.textContent).toContain('Symbol picker')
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

it('lets the learner rehearse the sun tap on the row-quota step', async () => {
  await render()
  await goToStep(1)
  const step = TRIO_WALKTHROUGH_STEPS[1]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!

  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)
  // Hidden cells show the previous step's values until tapped.
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.trio-symbol')).toBeNull()
  }

  await act(async () => { (target as HTMLButtonElement).click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.trio-symbol')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.trio-symbol')).not.toBeNull()
  }
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the star tap on the link-clue step', async () => {
  await render()
  await goToStep(4)
  const step = TRIO_WALKTHROUGH_STEPS[4]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.trio-symbol')).not.toBeNull()
  }
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(1)
  const step = TRIO_WALKTHROUGH_STEPS[1]!
  const rehearse = step.rehearse!
  await act(async () => { (cell(rehearse.cell) as HTMLButtonElement).click() })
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
  await goToStep(TRIO_WALKTHROUGH_STEPS.length - 1)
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
  expect(board()!.getAttribute('aria-label')).toContain('Practice Trio board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(1)
  const step = TRIO_WALKTHROUGH_STEPS[1]!
  await act(async () => { (cell(step.rehearse!.cell) as HTMLButtonElement).click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
