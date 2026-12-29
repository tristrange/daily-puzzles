// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NURIKABE_WALKTHROUGH_STEPS } from '../domain/nurikabeWalkthrough'
import { NurikabeWalkthrough } from './NurikabeWalkthrough'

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

async function render(props?: Partial<Parameters<typeof NurikabeWalkthrough>[0]>) {
  await act(async () => {
    root.render(<NurikabeWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.nurikabe-walkthrough-board.walkthrough-board')
const seaCells = () => container.querySelectorAll('.nurikabe-walkthrough-board .nurikabe-cell[data-mark="1"]')
const clueCells = () => container.querySelectorAll('.nurikabe-walkthrough-board .nurikabe-cell[data-clue]')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with only the clue cells marked as land', async () => {
  await render()
  expect(title()!.textContent).toBe(NURIKABE_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${NURIKABE_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(NURIKABE_WALKTHROUGH_STEPS[0]!.body)
  // Three clue cells shown as fixed land.
  expect(clueCells()).toHaveLength(3)
  expect(seaCells()).toHaveLength(0)
})

it('renders the board with production nurikabe CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelector('.nurikabe-walkthrough-board.nurikabe-board')).not.toBeNull()
  expect(container.querySelectorAll('.nurikabe-walkthrough-board .nurikabe-cell')).toHaveLength(16)
  expect(container.querySelectorAll('.nurikabe-walkthrough-board .nurikabe-row')).toHaveLength(4)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.nurikabe-walkthrough-board [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.nurikabe-walkthrough-board [data-wt-cell]')).toHaveLength(16)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < NURIKABE_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(NURIKABE_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${NURIKABE_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: 11 sea cells, 5 land cells (3 clues + 2 dotted), solved emphasis.
  expect(seaCells()).toHaveLength(11)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
  expect(container.querySelector('.walkthrough-tools')!.textContent).toContain('Sea')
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

it('lets the learner rehearse the sea tap on the completed-island step', async () => {
  await render()
  await goToStep(1)
  const step = NURIKABE_WALKTHROUGH_STEPS[1]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!

  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)
  // Hidden cells show the previous step's values until tapped.
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.getAttribute('data-mark')).toBe('0')
  }

  await act(async () => { (target as HTMLButtonElement).click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.getAttribute('data-mark')).toBe('1')
  }
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the land tap on the island-expansion step', async () => {
  await render()
  await goToStep(3)
  const step = NURIKABE_WALKTHROUGH_STEPS[3]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.getAttribute('data-mark')).toBe('2')
  expect(cell(rehearse.cell)!.querySelector('.nurikabe-land-dot')).not.toBeNull()
})

it('lets the learner rehearse the land tap on the sea-square step', async () => {
  await render()
  await goToStep(6)
  const step = NURIKABE_WALKTHROUGH_STEPS[6]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.getAttribute('data-mark')).toBe('2')
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(1)
  const step = NURIKABE_WALKTHROUGH_STEPS[1]!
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
  await goToStep(NURIKABE_WALKTHROUGH_STEPS.length - 1)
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
  expect(board()!.getAttribute('aria-label')).toContain('Practice Nurikabe board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(1)
  const step = NURIKABE_WALKTHROUGH_STEPS[1]!
  await act(async () => { (cell(step.rehearse!.cell) as HTMLButtonElement).click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
