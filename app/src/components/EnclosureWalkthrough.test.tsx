// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  ENCLOSURE_WALKTHROUGH_PLANS,
  ENCLOSURE_WALKTHROUGH_STEPS,
} from '../domain/enclosureWalkthrough'
import { EnclosureWalkthrough } from './EnclosureWalkthrough'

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

async function render(props?: Partial<Parameters<typeof EnclosureWalkthrough>[0]>) {
  await act(async () => {
    root.render(<EnclosureWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const board = () => container.querySelector<HTMLElement>('.enclosure-walkthrough .walkthrough-board')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const walledCells = () => container.querySelectorAll('.enclosure-walkthrough .enclosure-cell[data-wall="true"]')
const reachableCells = () => container.querySelectorAll('.enclosure-walkthrough .enclosure-cell[data-reachable="true"]')
const status = () => container.querySelector<HTMLElement>('.enclosure-walkthrough .enclosure-status[aria-live]')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const cellButton = (index: number) => container.querySelector<HTMLButtonElement>(`button[data-wt-cell="${index}"]`)
const rehearseSuccess = () => container.querySelector('.enclosure-walkthrough .walkthrough-rehearse-success')
const rehearsePrompt = () => container.querySelector('.enclosure-walkthrough .walkthrough-rehearse-prompt')

async function next() {
  await act(async () => { nextButton()!.click() })
}

async function back() {
  await act(async () => { backButton()!.click() })
}

async function goToStep(index: number) {
  for (let guard = 0; guard < 20; guard++) {
    const current = Number(progress()!.textContent!.match(/Step (\d+)/)![1]) - 1
    if (current === index) return
    await act(async () => { nextButton()!.click() })
  }
  throw new Error(`could not reach step ${index}`)
}

async function tapCell(index: number) {
  await act(async () => { cell(index)!.click() })
}

it('renders the first step with the horse, water and an empty wall set', async () => {
  await render()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${ENCLOSURE_WALKTHROUGH_STEPS.length}`)
  expect(walledCells()).toHaveLength(0)
  expect(cell(5)!.getAttribute('data-terrain')).toBe('horse')
  expect(cell(7)!.getAttribute('data-terrain')).toBe('water')
  expect(cell(8)!.getAttribute('data-terrain')).toBe('water')
  // No walls: the real engine says the horse escapes.
  expect(status()!.textContent).toContain('The horse can escape')
  expect(board()!.getAttribute('data-enclosed')).toBe('false')
})

it('renders the board with production enclosure classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelectorAll('.enclosure-walkthrough .enclosure-cell')).toHaveLength(16)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.enclosure-walkthrough [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.enclosure-walkthrough [data-wt-cell]')).toHaveLength(16)
  // The horse artwork renders with the live class.
  expect(container.querySelector('.enclosure-walkthrough .enclosure-horse')).not.toBeNull()
})

it('navigates forward through all steps to the final enclosed board', async () => {
  await render()
  for (let i = 1; i < ENCLOSURE_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${ENCLOSURE_WALKTHROUGH_STEPS.length}`)
  }
  // The final snapshot is the certified weighted plan: enclosed, score 9.
  expect(status()!.textContent).toContain('Enclosed! Score: 9')
  expect(board()!.getAttribute('data-enclosed')).toBe('true')
  expect(walledCells()).toHaveLength(2)
  expect(container.querySelector('.enclosure-walkthrough .walkthrough-tools')).not.toBeNull()
})

it('shows the certified escape route on the escape steps', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  // Classic escape step: witness [5, 1] with numbered badges and the exit mark.
  expect(cell(5)!.getAttribute('data-escape-step')).toBe('0')
  expect(cell(1)!.getAttribute('data-escape-step')).toBe('1')
  expect(cell(1)!.getAttribute('data-escape-exit')).toBe('true')
  expect(container.querySelector('.enclosure-walkthrough .enclosure-escape-mark')).not.toBeNull()
})

it('rehearses placing the first walls with the real toggle rule', async () => {
  await render()
  await goToStep(2)
  const step = ENCLOSURE_WALKTHROUGH_STEPS[2]!
  expect(step.rehearse).toBeDefined()
  // The step opens without the rehearsal walls.
  expect(walledCells()).toHaveLength(0)
  expect(reachableCells()).toHaveLength(14)
  for (const c of step.rehearse!.cells) expect(cell(c)!.classList.contains('walkthrough-rehearse')).toBe(true)

  // Place the three taught walls one at a time; the engine recomputes live.
  await tapCell(1)
  expect(walledCells()).toHaveLength(1)
  expect(cell(1)!.getAttribute('data-wall')).toBe('true')
  await tapCell(2)
  await tapCell(4)
  // Completing the rehearsal freezes the step onto its snapshot.
  expect(walledCells()).toHaveLength(3)
  expect(reachableCells()).toHaveLength(9)
  expect(status()!.textContent).toContain('The horse can escape')
  expect(container.querySelector('.enclosure-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
  expect(document.activeElement).toBe(title())

  // Toggling a placed wall removes it (the real tap cycle) — revisit the step
  // fresh by navigating back and forward past it.
  await act(async () => { nextButton()!.click() })
  await act(async () => {
    [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')!.click()
  })
  await act(async () => {
    [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')!.click()
  })
  // Navigating back before the rehearsed step re-opens it.
  expect(walledCells()).toHaveLength(0)
  await tapCell(1)
  await tapCell(1)
  expect(walledCells()).toHaveLength(0)
})

it('rehearses completing the classic enclosure for score 4', async () => {
  await render()
  await goToStep(3)
  // The step opens with the first three walls already placed.
  expect(walledCells()).toHaveLength(3)
  for (const c of [11, 13, 14]) await tapCell(c)
  expect(walledCells()).toHaveLength(6)
  expect(status()!.textContent).toContain('Enclosed! Score: 4')
  expect(board()!.getAttribute('data-enclosed')).toBe('true')
  expect(reachableCells()).toHaveLength(4)
  expect(container.querySelector('.enclosure-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
})

it('stages the weighted mechanics only on weighted steps', async () => {
  await render()
  // Classic steps render no tiles, portals or breakdown.
  expect(container.querySelector('.enclosure-walkthrough .enclosure-tile-mark')).toBeNull()
  expect(container.querySelector('.enclosure-walkthrough .enclosure-portal-mark')).toBeNull()
  expect(container.querySelector('.enclosure-walkthrough .enclosure-breakdown')).toBeNull()
  await goToStep(5)
  // The weighted stage renders the cherry, bee, portal endpoints and breakdown.
  expect(container.querySelector('.enclosure-walkthrough .enclosure-tile-mark')).not.toBeNull()
  expect(container.querySelectorAll('.enclosure-walkthrough .enclosure-portal-mark')).toHaveLength(2)
  expect(container.querySelector('.enclosure-walkthrough .enclosure-breakdown')).not.toBeNull()
  expect(cell(7)!.getAttribute('data-tile')).toBe('bonus')
  expect(cell(11)!.getAttribute('data-tile')).toBe('penalty')
  expect(cell(6)!.getAttribute('data-portal')).toBe('a')
  expect(cell(18)!.getAttribute('data-portal')).toBe('b')
})

it('shows the portal escape route with the portal crossing marked', async () => {
  await render()
  await goToStep(6)
  // Witness [12, 7, 6, 18, 19]: the portal hop 6→18 is marked on both ends.
  expect(cell(6)!.getAttribute('data-escape-portal')).toBe('true')
  expect(cell(18)!.getAttribute('data-escape-portal')).toBe('true')
  expect(cell(19)!.getAttribute('data-escape-exit')).toBe('true')
  expect(status()!.textContent).toContain('The horse can escape')
})

it('rehearses walling the exit for score 7 with the live breakdown', async () => {
  await render()
  await goToStep(7)
  expect(walledCells()).toHaveLength(0)
  await tapCell(19)
  expect(walledCells()).toHaveLength(1)
  expect(status()!.textContent).toContain('Enclosed! Score: 7')
  const breakdown = container.querySelector('.enclosure-walkthrough .enclosure-breakdown')!
  expect(breakdown.textContent).toContain('Area 5')
  expect(breakdown.textContent).toContain('Bonus +5')
  expect(breakdown.textContent).toContain('Penalty -3')
})

it('rehearses covering the bee for the optimal score 9', async () => {
  await render()
  await goToStep(8)
  // The step opens with the exit wall already placed.
  expect(walledCells()).toHaveLength(1)
  await tapCell(11)
  expect(walledCells()).toHaveLength(2)
  expect(status()!.textContent).toContain('Enclosed! Score: 9')
  const breakdown = container.querySelector('.enclosure-walkthrough .enclosure-breakdown')!
  expect(breakdown.textContent).toContain('Area 4')
  expect(breakdown.textContent).toContain('Bonus +5')
  expect(breakdown.textContent).not.toContain('Penalty')
  // The walled bee tile hides its mark, like the live board.
  expect(cell(11)!.getAttribute('data-wall')).toBe('true')
  expect(container.querySelector('.enclosure-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
})

it('writes no game state while being used', async () => {
  await render()
  await goToStep(2)
  for (const c of ENCLOSURE_WALKTHROUGH_PLANS.classicFirstWalls) await tapCell(c)
  await goToStep(8)
  await tapCell(11)
  expect(localStorage.length).toBe(0)
})

it('hides navigation when showNavigation is false', async () => {
  await render({ showNavigation: false })
  expect(container.querySelector('.enclosure-walkthrough .walkthrough-nav')).toBeNull()
})

it('calls onDone from the final step button', async () => {
  const onDone = vi.fn()
  await render({ onDone })
  await goToStep(ENCLOSURE_WALKTHROUGH_STEPS.length - 1)
  const done = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Start playing')
  await act(async () => { done!.click() })
  expect(onDone).toHaveBeenCalledTimes(1)
})

// --- Back/Next resets the destination rehearsal (PR #316 review) ---
//
// Navigation always reopens the destination at `enclosureWalkthroughInitial`,
// so its rehearsal completion must be cleared too; otherwise the board resets
// to the pre-rehearsal state while staying read-only with no way to redo it.

const ENCLOSURE_REHEARSAL_CASES = [
  { index: 2, cells: [1, 2, 4], initialWalls: [] as readonly number[] },
  { index: 3, cells: [11, 13, 14], initialWalls: [1, 2, 4] },
  { index: 7, cells: [19], initialWalls: [] as readonly number[] },
  { index: 8, cells: [11], initialWalls: [19] },
]

for (const entry of ENCLOSURE_REHEARSAL_CASES) {
  it(`resets and re-opens the rehearsal after Next and Back on "${ENCLOSURE_WALKTHROUGH_STEPS[entry.index]!.title}"`, async () => {
    await render()
    await goToStep(entry.index)
    expect(walledCells()).toHaveLength(entry.initialWalls.length)
    expect(rehearsePrompt()).not.toBeNull()
    expect(rehearseSuccess()).toBeNull()
    expect(container.querySelectorAll('.enclosure-walkthrough button.enclosure-cell')).toHaveLength(entry.cells.length)

    for (const c of entry.cells) await tapCell(c)
    expect(rehearseSuccess()).not.toBeNull()
    expect(rehearsePrompt()).toBeNull()

    await next()
    expect(progress()!.textContent).toContain(`Step ${entry.index + 2} of`)
    await back()
    expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[entry.index]!.title)

    // The board is back at its pre-rehearsal initial state...
    expect(walledCells()).toHaveLength(entry.initialWalls.length)
    expect(rehearseSuccess()).toBeNull()
    expect(rehearsePrompt()).not.toBeNull()
    // ...and its target cells are live buttons again, not read-only spans.
    expect(container.querySelectorAll('.enclosure-walkthrough button.enclosure-cell')).toHaveLength(entry.cells.length)
    for (const c of entry.cells) expect(cellButton(c)).not.toBeNull()

    // The learner can rehearse the same step again.
    for (const c of entry.cells) await tapCell(c)
    expect(walledCells()).toHaveLength(entry.initialWalls.length + entry.cells.length)
    expect(rehearseSuccess()).not.toBeNull()
    expect(rehearsePrompt()).toBeNull()

    // Next still advances to the following step's initial state.
    await next()
    const following = ENCLOSURE_WALKTHROUGH_STEPS[entry.index + 1]!
    expect(title()!.textContent).toBe(following.title)
    if (following.rehearse) {
      expect(rehearsePrompt()).not.toBeNull()
      expect(rehearseSuccess()).toBeNull()
      expect(walledCells()).toHaveLength([...following.walls].filter((c) => !following.rehearse!.cells.includes(c)).length)
    } else {
      expect(status()!.textContent).toContain(entry.index + 1 === 9 ? 'Enclosed! Score: 9' : 'Enclosed! Score: 4')
    }
  })
}

it('keeps earlier completed steps coherent when navigating back past them', async () => {
  await render()
  await goToStep(2)
  for (const c of ENCLOSURE_REHEARSAL_CASES[0]!.cells) await tapCell(c)
  await next()
  for (const c of ENCLOSURE_REHEARSAL_CASES[1]!.cells) await tapCell(c)
  expect(rehearseSuccess()).not.toBeNull()
  await next()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[4]!.title)
  expect(walledCells()).toHaveLength(6)

  await back()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[3]!.title)
  expect(walledCells()).toHaveLength(3)
  expect(rehearsePrompt()).not.toBeNull()
  await back()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[2]!.title)
  expect(walledCells()).toHaveLength(0)
  expect(rehearsePrompt()).not.toBeNull()

  // Stepping forward lands on each step's initial, re-open rehearsal.
  await next()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[3]!.title)
  expect(walledCells()).toHaveLength(3)
  expect(rehearsePrompt()).not.toBeNull()
  await next()
  expect(title()!.textContent).toBe(ENCLOSURE_WALKTHROUGH_STEPS[4]!.title)
  expect(walledCells()).toHaveLength(6)
  expect(rehearsePrompt()).toBeNull()
})
