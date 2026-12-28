// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TRACKS_WALKTHROUGH_STEPS } from '../domain/tracksWalkthrough'
import { TracksWalkthrough } from './TracksWalkthrough'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  // jsdom lacks pointer capture; stub the methods the drag rehearsal uses.
  Element.prototype.setPointerCapture = vi.fn()
  Element.prototype.releasePointerCapture = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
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

async function render(props?: Partial<Parameters<typeof TracksWalkthrough>[0]>) {
  await act(async () => {
    root.render(<TracksWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.tracks-walkthrough-board .walkthrough-board')
const pieces = () => container.querySelectorAll('.tracks-walkthrough-board .track-piece')
const maybes = () => container.querySelectorAll('.tracks-walkthrough-board .marker.maybe')
const crosses = () => container.querySelectorAll('.tracks-walkthrough-board .marker.mark')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

/** Dispatch a pointer event with the properties the drag rehearsal reads. */
function pointer(target: Element, type: string, init: { button?: number; pointerId?: number } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { button: 0, pointerId: 1, clientX: 0, clientY: 0, ...init })
  target.dispatchEvent(event)
}

it('renders the first step with only the given ends on the board', async () => {
  await render()
  expect(title()!.textContent).toBe(TRACKS_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${TRACKS_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(TRACKS_WALKTHROUGH_STEPS[0]!.body)
  // Two given pieces, no player marks.
  expect(pieces()).toHaveLength(2)
  expect(maybes()).toHaveLength(0)
  expect(crosses()).toHaveLength(0)
})

it('renders the board with production tracks CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelector('.tracks-walkthrough-board')!.classList.contains('tracks')).toBe(true)
  expect(container.querySelectorAll('.tracks-walkthrough-board .cell').length).toBe(25)
  expect(container.querySelectorAll('.tracks-walkthrough-board .tracks-count').length).toBe(11)
  // Practice cells never carry the live board's data-cell attribute.
  expect(container.querySelectorAll('.tracks-walkthrough-board [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.tracks-walkthrough-board [data-wt-cell]')).toHaveLength(25)
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < TRACKS_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(TRACKS_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${TRACKS_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: the whole route (8 pieces) with the solved emphasis.
  expect(pieces()).toHaveLength(8)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelectorAll('.walkthrough-route')).toHaveLength(8)
  // The tools reference is shown on the final step.
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
  expect(container.querySelector('.walkthrough-tools')!.textContent).toContain('Pencil drag')
})

it('navigates backward, with Back disabled on the first step', async () => {
  await render()
  expect(backButton()!.disabled).toBe(true)
  await goToStep(2)
  expect(progress()!.textContent).toContain('Step 3')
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

it('lets the learner rehearse the pencil tap on step 3', async () => {
  await render()
  await goToStep(2)
  const step = TRACKS_WALKTHROUGH_STEPS[2]!
  if (step.rehearse?.kind !== 'tap') throw new Error('expected a tap rehearsal')

  // The prompt is shown and the target cell is a real button, hidden until tapped.
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  const target = cell(step.rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)
  // Hidden: the cell still shows the previous step's empty value.
  expect(target.querySelector('.marker.maybe')).toBeNull()

  await act(async () => { (target as HTMLButtonElement).click() })

  // Success message, the ? mark revealed, and focus moved to the heading.
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(step.rehearse.cell)!.querySelector('.marker.maybe')).not.toBeNull()
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the route drag on step 5 with the real stroke logic', async () => {
  await render()
  await goToStep(4)
  const step = TRACKS_WALKTHROUGH_STEPS[4]!
  if (step.rehearse?.kind !== 'drag') throw new Error('expected a drag rehearsal')
  const path = step.rehearse.path

  // Hidden cells show the previous step's ? marks until the drag completes.
  expect(cell(path[0]!)!.querySelector('.marker.maybe')).not.toBeNull()
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()

  // Mock hit-testing: the pointer is over `under`.
  let under = path[0]!
  const hitTest = vi.fn(() => cell(under))
  Object.defineProperty(document, 'elementFromPoint', { value: hitTest, configurable: true })

  const boardEl = board()!
  await act(async () => { pointer(cell(path[0]!)!, 'pointerdown') })
  for (const next of path.slice(1)) {
    under = next
    await act(async () => { pointer(boardEl, 'pointermove') })
  }
  await act(async () => { pointer(boardEl, 'pointerup') })

  // The drag committed: success message, real pieces on the path, focus on the heading.
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(path[0]!)!.querySelector('.track-piece')).not.toBeNull()
  expect(maybes()).toHaveLength(0)
  expect(document.activeElement).toBe(title())
})

it('does not complete the drag rehearsal on a partial path', async () => {
  await render()
  await goToStep(4)
  const step = TRACKS_WALKTHROUGH_STEPS[4]!
  if (step.rehearse?.kind !== 'drag') throw new Error('expected a drag rehearsal')
  const path = step.rehearse.path

  let under = path[0]!
  Object.defineProperty(document, 'elementFromPoint', { value: () => cell(under), configurable: true })
  const boardEl = board()!
  await act(async () => { pointer(cell(path[0]!)!, 'pointerdown') })
  under = path[1]!
  await act(async () => { pointer(boardEl, 'pointermove') })
  await act(async () => { pointer(boardEl, 'pointerup') })

  // No success; the preview is cleared and the ? marks are back.
  expect(container.querySelector('.walkthrough-rehearse-success')).toBeNull()
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  expect(cell(path[0]!)!.querySelector('.marker.maybe')).not.toBeNull()
})

it('ignores drags that leave the taught path', async () => {
  await render()
  await goToStep(4)
  const step = TRACKS_WALKTHROUGH_STEPS[4]!
  if (step.rehearse?.kind !== 'drag') throw new Error('expected a drag rehearsal')
  const path = step.rehearse.path

  let under = path[0]!
  Object.defineProperty(document, 'elementFromPoint', { value: () => cell(under), configurable: true })
  const boardEl = board()!
  await act(async () => { pointer(cell(path[0]!)!, 'pointerdown') })
  // Cell 7 is adjacent to cell 6 but not on the taught path.
  under = 7
  await act(async () => { pointer(boardEl, 'pointermove') })
  under = path[1]!
  await act(async () => { pointer(boardEl, 'pointermove') })
  for (const next of path.slice(2)) {
    under = next
    await act(async () => { pointer(boardEl, 'pointermove') })
  }
  await act(async () => { pointer(boardEl, 'pointerup') })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(2)
  const step = TRACKS_WALKTHROUGH_STEPS[2]!
  const rehearse = step.rehearse
  if (rehearse?.kind !== 'tap') throw new Error('expected a tap rehearsal')
  await act(async () => { (cell(rehearse.cell) as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()

  // Back to step 1, then forward to step 3 again: the rehearsal is reset.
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
  await goToStep(TRACKS_WALKTHROUGH_STEPS.length - 1)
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
  expect(board()!.getAttribute('aria-label')).toContain('Practice Train Tracks board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(2)
  const rehearse = TRACKS_WALKTHROUGH_STEPS[2]!.rehearse
  if (rehearse?.kind === 'tap') {
    await act(async () => { (cell(rehearse.cell) as HTMLButtonElement).click() })
  }
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
