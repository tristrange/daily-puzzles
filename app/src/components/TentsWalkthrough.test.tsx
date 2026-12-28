// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TENTS_WALKTHROUGH_STEPS } from '../domain/tentsWalkthrough'
import { TentsWalkthrough } from './TentsWalkthrough'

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

async function render(props?: Partial<Parameters<typeof TentsWalkthrough>[0]>) {
  await act(async () => {
    root.render(<TentsWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.tents-walkthrough-board .walkthrough-board')
const tents = () => container.querySelectorAll('.tents-walkthrough-board .tents-tent')
const trees = () => container.querySelectorAll('.tents-walkthrough-board .tents-tree')
const grass = () => container.querySelectorAll('.tents-walkthrough-board .tents-grass')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with only the trees on the board', async () => {
  await render()
  expect(title()!.textContent).toBe(TENTS_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${TENTS_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(TENTS_WALKTHROUGH_STEPS[0]!.body)
  expect(trees()).toHaveLength(6)
  expect(tents()).toHaveLength(0)
  expect(grass()).toHaveLength(0)
})

it('renders the board with production tents CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelector('.tents-walkthrough-board')!.classList.contains('tents-board-shell')).toBe(true)
  expect(container.querySelectorAll('.tents-walkthrough-board .tents-cell')).toHaveLength(25)
  expect(container.querySelectorAll('.tents-walkthrough-board .tents-clue')).toHaveLength(10)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.tents-walkthrough-board [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.tents-walkthrough-board [data-wt-cell]')).toHaveLength(25)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < TENTS_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(TENTS_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${TENTS_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: six tents, six trees, solved emphasis, tools reference.
  expect(tents()).toHaveLength(6)
  expect(trees()).toHaveLength(6)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
  expect(container.querySelector('.walkthrough-tools')!.textContent).toContain('Grass')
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

it('lets the learner rehearse the tent tap on step 3, revealing the no-touch ring', async () => {
  await render()
  await goToStep(2)
  const step = TENTS_WALKTHROUGH_STEPS[2]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!

  // The prompt is shown and the target is a real button; hidden cells show
  // the previous step's values until tapped.
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.tents-symbol')).toBeNull()
  }

  await act(async () => { (target as HTMLButtonElement).click() })

  // Success message, the tent and its grass ring revealed, focus on the heading.
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.tents-tent')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    if (hidden === rehearse.cell) continue
    expect(cell(hidden)!.querySelector('.tents-grass')).not.toBeNull()
  }
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the proven pairing tap on step 5', async () => {
  await render()
  await goToStep(4)
  const step = TENTS_WALKTHROUGH_STEPS[4]!
  expect(step.pairing).toEqual({ tent: 19, tree: 24 })
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(19)!.querySelector('.tents-tent')).not.toBeNull()
  expect(cell(14)!.querySelector('.tents-grass')).not.toBeNull()
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(2)
  const step = TENTS_WALKTHROUGH_STEPS[2]!
  const rehearse = step.rehearse!
  await act(async () => { (cell(rehearse.cell) as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()

  await act(async () => { backButton()!.click() })
  await act(async () => { backButton()!.click() })
  await goToStep(2)
  expect(container.querySelector('.walkthrough-rehearse-success')).toBeNull()
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  expect(cell(rehearse.cell)!.tagName).toBe('BUTTON')
})

it('calls onDone when the final button is clicked', async () => {
  const onDone = vi.fn()
  await render({ onDone, doneLabel: 'Start playing' })
  await goToStep(TENTS_WALKTHROUGH_STEPS.length - 1)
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
  expect(board()!.getAttribute('aria-label')).toContain('Practice Tents board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(2)
  const step = TENTS_WALKTHROUGH_STEPS[2]!
  await act(async () => { (cell(step.rehearse!.cell) as HTMLButtonElement).click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
