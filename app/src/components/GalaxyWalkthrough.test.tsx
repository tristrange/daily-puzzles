// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GALAXY_WALKTHROUGH_STEPS } from '../domain/galaxyWalkthrough'
import { GalaxyWalkthrough } from './GalaxyWalkthrough'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(props?: Partial<Parameters<typeof GalaxyWalkthrough>[0]>) {
  await act(async () => {
    root.render(<GalaxyWalkthrough {...props} />)
  })
}

const board = () => container.querySelector<HTMLElement>('.galaxy-walkthrough-board')
const title = () => container.querySelector<HTMLElement>('.galaxy-walkthrough-title')
const body = () => container.querySelector<HTMLElement>('.galaxy-walkthrough-body')
const progress = () => container.querySelector<HTMLElement>('.galaxy-walkthrough-progress')
const drawnWalls = () => container.querySelectorAll('.galaxy-edge.drawn')
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

it('renders the first step with an empty board', async () => {
  await render()
  expect(title()!.textContent).toBe(GALAXY_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${GALAXY_WALKTHROUGH_STEPS.length}`)
  expect(drawnWalls()).toHaveLength(0)
  expect(body()!.textContent).toBe(GALAXY_WALKTHROUGH_STEPS[0]!.body)
})

it('renders the board with production galaxy CSS classes', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(board()!.classList.contains('galaxy-board')).toBe(true)
  // Circles use the production .galaxy-centre class.
  expect(container.querySelectorAll('.galaxy-centre').length).toBe(3)
  // Edges use the production .galaxy-edge class.
  expect(container.querySelectorAll('.galaxy-edge').length).toBeGreaterThan(0)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < GALAXY_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(GALAXY_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${GALAXY_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: all 8 walls drawn and complete-region shading shown.
  expect(drawnWalls()).toHaveLength(8)
  expect(container.querySelectorAll('.galaxy-complete').length).toBe(16)
})

it('navigates backward', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  await act(async () => { nextButton()!.click() })
  expect(progress()!.textContent).toContain('Step 3')
  await act(async () => { backButton()!.click() })
  expect(progress()!.textContent).toContain('Step 2')
  await act(async () => { backButton()!.click() })
  expect(progress()!.textContent).toContain('Step 1')
  // Back is disabled on the first step.
  expect(backButton()!.disabled).toBe(true)
})

it('shows cumulative walls as steps advance', async () => {
  await render()
  // Step 1: no walls.
  expect(drawnWalls()).toHaveLength(0)
  // Step 2: still no walls (footprint explanation only).
  await act(async () => { nextButton()!.click() })
  expect(drawnWalls()).toHaveLength(0)
  // Step 3: 4 footprint walls (but one is the rehearse target, hidden until tapped).
  await act(async () => { nextButton()!.click() })
  // The rehearse edge is hidden until the learner taps it.
  const step3 = GALAXY_WALKTHROUGH_STEPS[2]!
  const expectedVisible = step3.walls.length - (step3.rehearse ? 1 : 0)
  expect(drawnWalls()).toHaveLength(expectedVisible)
})

it('lets the learner rehearse a wall placement', async () => {
  await render()
  // Navigate to the rehearse step (step 3, index 2).
  await act(async () => { nextButton()!.click() })
  await act(async () => { nextButton()!.click() })

  const rehearseStep = GALAXY_WALKTHROUGH_STEPS[2]!
  expect(rehearseStep.rehearse).toBeDefined()

  // The rehearse prompt is shown.
  expect(container.querySelector('.galaxy-walkthrough-rehearse-prompt')).not.toBeNull()

  // The rehearse edge is rendered as a button.
  const rehearseBtn = container.querySelector<HTMLButtonElement>(
    `[data-galaxy-edge="${rehearseStep.rehearse!.edge}"].walkthrough-rehearse`,
  )
  expect(rehearseBtn).not.toBeNull()
  expect(rehearseBtn!.tagName).toBe('BUTTON')

  // Tap it.
  await act(async () => { rehearseBtn!.click() })

  // Success message appears and the wall is now drawn.
  expect(container.querySelector('.galaxy-walkthrough-rehearse-success')).not.toBeNull()
  expect(
    container.querySelector(`[data-galaxy-edge="${rehearseStep.rehearse!.edge}"].drawn`),
  ).not.toBeNull()
})

it('shows the tools reference only on the final step', async () => {
  await render()
  expect(container.querySelector('.galaxy-walkthrough-tools')).toBeNull()

  // Navigate to the last step.
  for (let i = 1; i < GALAXY_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
  }
  expect(container.querySelector('.galaxy-walkthrough-tools')).not.toBeNull()
  const toolsText = container.querySelector('.galaxy-walkthrough-tools')!.textContent!
  expect(toolsText).toContain('Walls')
  expect(toolsText).toContain('Ownership')
  expect(toolsText).toContain('Cross out')
  expect(toolsText).toContain('Erase notes')
})

it('calls onDone when the final button is clicked', async () => {
  const onDone = vi.fn()
  await render({ onDone, doneLabel: 'Start playing' })

  for (let i = 1; i < GALAXY_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
  }

  const doneBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === 'Start playing',
  )
  expect(doneBtn).toBeDefined()
  await act(async () => { doneBtn!.click() })
  expect(onDone).toHaveBeenCalledTimes(1)
})

it('has accessible labels on the board and navigation', async () => {
  await render()
  const boardEl = board()!
  expect(boardEl.getAttribute('role')).toBe('group')
  expect(boardEl.getAttribute('aria-label')).toContain('Practice Galaxies board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('can hide navigation for embedded use', async () => {
  await render({ showNavigation: false })
  expect(backButton()).toBeUndefined()
  expect(nextButton()).toBeUndefined()
  // Board and content still render.
  expect(board()).not.toBeNull()
  expect(title()).not.toBeNull()
})

it('resets rehearsed walls when navigating back before the rehearse step', async () => {
  await render()
  // Go to step 3 (rehearse step).
  await act(async () => { nextButton()!.click() })
  await act(async () => { nextButton()!.click() })

  // Rehearse the wall.
  const rehearseStep = GALAXY_WALKTHROUGH_STEPS[2]!
  const rehearseBtn = container.querySelector<HTMLButtonElement>(
    `[data-galaxy-edge="${rehearseStep.rehearse!.edge}"].walkthrough-rehearse`,
  )
  await act(async () => { rehearseBtn!.click() })
  expect(
    container.querySelector(`[data-galaxy-edge="${rehearseStep.rehearse!.edge}"].drawn`),
  ).not.toBeNull()

  // Go back to step 1, then forward again to step 3.
  await act(async () => { backButton()!.click() })
  await act(async () => { backButton()!.click() })
  await act(async () => { nextButton()!.click() })
  await act(async () => { nextButton()!.click() })

  // The rehearsed wall should be reset — the rehearse button is back.
  expect(
    container.querySelector(`[data-galaxy-edge="${rehearseStep.rehearse!.edge}"].walkthrough-rehearse`),
  ).not.toBeNull()
})
