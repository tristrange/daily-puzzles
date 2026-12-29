// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  WORD_PATHS_WALKTHROUGH_SOLUTION,
  WORD_PATHS_WALKTHROUGH_STEPS,
} from '../domain/wordPathsWalkthrough'
import { WordPathsWalkthrough } from './WordPathsWalkthrough'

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

async function render(props?: Partial<Parameters<typeof WordPathsWalkthrough>[0]>) {
  await act(async () => {
    root.render(<WordPathsWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const board = () => container.querySelector<HTMLElement>('.word-paths-walkthrough .walkthrough-board')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const selected = () => container.querySelectorAll('.word-paths-walkthrough .word-cell.selected')
const accepted = () => container.querySelectorAll('.word-paths-walkthrough .word-cell.accepted')
const filledSlots = () => container.querySelectorAll('.word-paths-walkthrough .word-slots .filled')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label') === label)

async function goToStep(index: number) {
  for (let guard = 0; guard < 20; guard++) {
    const current = Number(progress()!.textContent!.match(/Step (\d+)/)![1]) - 1
    if (current === index) return
    await act(async () => { nextButton()!.click() })
  }
  throw new Error(`could not reach step ${index}`)
}

/** Click a practice cell the way a keyboard/AT click reaches the board
 * (detail 0) — pointer drags are covered by the e2e suite. */
async function tapCell(index: number) {
  await act(async () => { cell(index)!.click() })
}

/** Trace a path by tapping its cells in order. */
async function tracePath(path: readonly number[]) {
  for (const cell of path) await tapCell(cell)
}

it('renders the first step with an empty board and the length slots', async () => {
  await render()
  expect(title()!.textContent).toBe(WORD_PATHS_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${WORD_PATHS_WALKTHROUGH_STEPS.length}`)
  expect(selected()).toHaveLength(0)
  expect(accepted()).toHaveLength(0)
  expect(filledSlots()).toHaveLength(0)
  expect(container.querySelectorAll('.word-paths-walkthrough .word-slots li')).toHaveLength(3)
})

it('renders the board with production word CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelectorAll('.word-paths-walkthrough .word-cell')).toHaveLength(16)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.word-paths-walkthrough [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.word-paths-walkthrough [data-wt-cell]')).toHaveLength(16)
  // The blocked cell renders with the live blocked class.
  expect(cell(15)!.classList.contains('blocked')).toBe(true)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < WORD_PATHS_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(WORD_PATHS_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${WORD_PATHS_WALKTHROUGH_STEPS.length}`)
  }
  // The final snapshot shows the full certified cover.
  expect(accepted()).toHaveLength(15)
  expect(filledSlots()).toHaveLength(3)
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-tools')).not.toBeNull()
})

it('shows the mistake what-if with the stranded letter and the engine proof', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  const step = WORD_PATHS_WALKTHROUGH_STEPS[1]!
  expect(title()!.textContent).toBe(step.title)
  // BACK accepted: four cells carry the accepted fill for the 4-letter slot.
  expect(accepted()).toHaveLength(4)
  expect(filledSlots()).toHaveLength(1)
  expect(cell(8)!.classList.contains('walkthrough-stranded')).toBe(true)
  const proof = container.querySelector('.word-paths-walkthrough .walkthrough-proof')
  expect(proof).not.toBeNull()
  expect(proof!.textContent).toContain('row 3, column 1 (U)')
})

it('rehearses tracing BUSH with real selection rules on step 3', async () => {
  await render()
  await goToStep(2)
  const step = WORD_PATHS_WALKTHROUGH_STEPS[2]!
  expect(step.rehearse?.kind).toBe('trace')
  // The board opens with an empty selection; targets carry the guide outline.
  expect(selected()).toHaveLength(0)
  for (const c of step.rehearse!.path) expect(cell(c)!.classList.contains('walkthrough-target')).toBe(true)

  // A non-adjoining tap does nothing (real traceCell rule): tap T at cell 3
  // first — nothing is selected yet, so any first letter is allowed; then a
  // non-adjoining second tap is ignored.
  await tapCell(3)
  expect(selected()).toHaveLength(1)
  await tapCell(15) // blocked cell: ignored
  expect(selected()).toHaveLength(1)
  await tapCell(0) // not adjoining cell 3? 3 and 0 are not orthogonal neighbours
  expect(selected()).toHaveLength(1)

  // Clear, then trace the taught path in order.
  await act(async () => { button('Clear selection')!.click() })
  expect(selected()).toHaveLength(0)
  await tracePath(WORD_PATHS_WALKTHROUGH_SOLUTION.bush)
  expect(selected()).toHaveLength(4)
  // Completing the trace freezes the step onto its snapshot and confirms.
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-prompt')).toBeNull()
  // Focus moved to the step heading before the buttons unmounted.
  expect(document.activeElement).toBe(title())
})

it('rehearses submitting BUSH on step 4 with the pre-traced selection', async () => {
  await render()
  await goToStep(3)
  const step = WORD_PATHS_WALKTHROUGH_STEPS[3]!
  expect(step.rehearse?.kind).toBe('submit')
  // The step opens with BUSH already traced (continuing step 3) and no words accepted.
  expect(selected()).toHaveLength(4)
  expect(accepted()).toHaveLength(0)
  await act(async () => { button('Submit word')!.click() })
  expect(accepted()).toHaveLength(4)
  expect(filledSlots()).toHaveLength(1)
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
  // The accepted cells carry the live data-length fill hook.
  expect(cell(9)!.getAttribute('data-length')).toBe('4')
})

it('rejects a non-word submission with the real engine message', async () => {
  await render()
  await goToStep(3)
  // Replace the pre-traced BUSH with a 4-letter non-word trace: H-E-S-T.
  await act(async () => { button('Clear selection')!.click() })
  await tracePath([0, 1, 2, 3])
  await act(async () => { button('Submit word')!.click() })
  const feedback = container.querySelector('.word-paths-walkthrough .word-feedback')
  expect(feedback!.textContent).toContain('not in this game’s English word list')
  expect(accepted()).toHaveLength(0)
  // The rehearsal is not complete; the prompt is still shown.
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-prompt')).not.toBeNull()
})

it('rehearses CHEST and JACKET on the later steps through tap and Submit', async () => {
  await render()
  await goToStep(4)
  await tracePath(WORD_PATHS_WALKTHROUGH_SOLUTION.chest)
  await act(async () => { button('Submit word')!.click() })
  expect(accepted()).toHaveLength(9)
  expect(filledSlots()).toHaveLength(2)
  await act(async () => { nextButton()!.click() })
  await tracePath(WORD_PATHS_WALKTHROUGH_SOLUTION.jacket)
  await act(async () => { button('Submit word')!.click() })
  expect(accepted()).toHaveLength(15)
  expect(filledSlots()).toHaveLength(3)
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
})

it('supports keyboard tracing: arrows move, Space selects, Enter submits', async () => {
  await render()
  await goToStep(4)
  const boardEl = board()!
  // Focus the first cell, then arrow to cell 4 (row 2, column 1) and trace CHEST.
  await act(async () => { cell(0)!.focus() })
  const key = (key: string) => act(async () => {
    boardEl.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
  // Move focus from cell 0 down to cell 4.
  await key('ArrowDown')
  expect(document.activeElement).toBe(cell(4))
  // Trace C(4) H(0) E(1) S(2) T(3) with Space, moving with arrows.
  await key(' ')
  await key('ArrowUp')
  await key(' ')
  await key('ArrowRight')
  await key(' ')
  await key('ArrowRight')
  await key(' ')
  await key('ArrowRight')
  await key(' ')
  expect(selected()).toHaveLength(5)
  await key('Enter')
  expect(accepted()).toHaveLength(9)
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-rehearse-success')).not.toBeNull()
})

it('removes an accepted word by tapping its slot during a rehearsal', async () => {
  await render()
  // Arrive at step 5 (index 4) without rehearsing it: the step opens with
  // BUSH accepted (from the snapshot) and an active CHEST rehearsal, so the
  // filled 4-letter slot is a real remove button.
  await goToStep(4)
  expect(filledSlots()).toHaveLength(1)
  const removeButton = button('Remove BUSH, 4 letters')
  expect(removeButton).toBeDefined()
  await act(async () => { removeButton!.click() })
  expect(filledSlots()).toHaveLength(0)
  expect(accepted()).toHaveLength(0)
  const feedback = container.querySelector('.word-paths-walkthrough .word-feedback')
  expect(feedback!.textContent).toContain('Removed BUSH')
})

it('writes no game state while being used', async () => {
  await render()
  await goToStep(2)
  await tracePath(WORD_PATHS_WALKTHROUGH_SOLUTION.bush)
  await act(async () => { nextButton()!.click() })
  await act(async () => { button('Submit word')!.click() })
  expect(localStorage.length).toBe(0)
})

it('hides navigation when showNavigation is false', async () => {
  await render({ showNavigation: false })
  expect(container.querySelector('.word-paths-walkthrough .walkthrough-nav')).toBeNull()
})

it('calls onDone from the final step button', async () => {
  const onDone = vi.fn()
  await render({ onDone })
  await goToStep(WORD_PATHS_WALKTHROUGH_STEPS.length - 1)
  const done = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Start playing')
  await act(async () => { done!.click() })
  expect(onDone).toHaveBeenCalledTimes(1)
})
