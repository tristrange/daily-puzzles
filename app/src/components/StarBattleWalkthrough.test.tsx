// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { STAR_BATTLE_WALKTHROUGH_STEPS } from '../domain/starBattleWalkthrough'
import { StarBattleWalkthrough } from './StarBattleWalkthrough'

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

async function render(props?: Partial<Parameters<typeof StarBattleWalkthrough>[0]>) {
  await act(async () => {
    root.render(<StarBattleWalkthrough {...props} />)
  })
}

const title = () => container.querySelector<HTMLElement>('.walkthrough-title')
const progress = () => container.querySelector<HTMLElement>('.walkthrough-progress')
const body = () => container.querySelector<HTMLElement>('.walkthrough-body')
const board = () => container.querySelector<HTMLElement>('.star-battle-walkthrough .walkthrough-board')
const scrollFrame = () => container.querySelector<HTMLElement>('.marks-walkthrough-scroll')
const stars = () => container.querySelectorAll('.star-battle-walkthrough .marker:not(.mark)')
const crosses = () => container.querySelectorAll('.star-battle-walkthrough .marker.mark')
const quotaCounters = () => container.querySelectorAll('.star-battle-walkthrough .quota-counter')
const capacityBadges = () => container.querySelectorAll('.star-battle-walkthrough .capacity')
const cell = (index: number) => container.querySelector<HTMLElement>(`[data-wt-cell="${index}"]`)
const backButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back')
const nextButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Next')

async function goToStep(index: number) {
  for (let i = 0; i < index; i++) await act(async () => { nextButton()!.click() })
}

it('renders the first step with an empty board and quota markers', async () => {
  await render()
  expect(title()!.textContent).toBe(STAR_BATTLE_WALKTHROUGH_STEPS[0]!.title)
  expect(progress()!.textContent).toBe(`Step 1 of ${STAR_BATTLE_WALKTHROUGH_STEPS.length}`)
  expect(body()!.textContent).toBe(STAR_BATTLE_WALKTHROUGH_STEPS[0]!.body)
  expect(stars()).toHaveLength(0)
  expect(crosses()).toHaveLength(0)
  // Star Battle shows live-style quota markers: edge counters + region badges.
  expect(quotaCounters().length).toBeGreaterThan(0)
  expect(capacityBadges().length).toBeGreaterThan(0)
})

it('renders inside a scrollable frame with fixed-size cells', async () => {
  await render()
  expect(scrollFrame()).not.toBeNull()
  expect(scrollFrame()!.getAttribute('role')).toBe('region')
  expect(container.querySelector('.marks-walkthrough-fixed')).not.toBeNull()
})

it('renders the board with production marks CSS classes and isolated selectors', async () => {
  await render()
  expect(board()).not.toBeNull()
  expect(container.querySelectorAll('.star-battle-walkthrough .cell')).toHaveLength(64)
  expect(container.querySelectorAll('.star-battle-walkthrough [data-cell]')).toHaveLength(0)
  expect(container.querySelectorAll('.star-battle-walkthrough [data-wt-cell]')).toHaveLength(64)
})

it('renders support cells with a distinct visual treatment from highlight cells', async () => {
  await render()
  await act(async () => { nextButton()!.click() })
  const step = STAR_BATTLE_WALKTHROUGH_STEPS[1]!
  for (const c of step.supportCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-support')).toBe(true)
  }
  for (const c of step.highlightCells ?? []) {
    expect(cell(c)!.classList.contains('walkthrough-highlight')).toBe(true)
  }
})

it('navigates forward through all steps to the solved board', async () => {
  await render()
  for (let i = 1; i < STAR_BATTLE_WALKTHROUGH_STEPS.length; i++) {
    await act(async () => { nextButton()!.click() })
    expect(title()!.textContent).toBe(STAR_BATTLE_WALKTHROUGH_STEPS[i]!.title)
    expect(progress()!.textContent).toBe(`Step ${i + 1} of ${STAR_BATTLE_WALKTHROUGH_STEPS.length}`)
  }
  // Final step: sixteen stars, solved emphasis, tools reference.
  expect(stars()).toHaveLength(16)
  expect(board()!.classList.contains('walkthrough-solved')).toBe(true)
  expect(container.querySelector('.walkthrough-tools')).not.toBeNull()
  expect(container.querySelector('.walkthrough-tools')!.textContent).toContain('Quota counters')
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

it('lets the learner rehearse the cross tap on step 2 (one tap from empty)', async () => {
  await render()
  await goToStep(1)
  const step = STAR_BATTLE_WALKTHROUGH_STEPS[1]!
  expect(step.rehearse).toBeDefined()
  const rehearse = step.rehearse!

  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')
  expect(target.classList.contains('walkthrough-rehearse')).toBe(true)
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.marker')).toBeNull()
  }

  // One tap: empty → cross. Rehearsal completes immediately.
  await act(async () => { (target as HTMLButtonElement).click() })

  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.marker.mark')).not.toBeNull()
  }
  expect(document.activeElement).toBe(title())
})

it('lets the learner rehearse the star tap on step 3 with the real two-tap cycle', async () => {
  await render()
  await goToStep(2)
  const step = STAR_BATTLE_WALKTHROUGH_STEPS[2]!
  const rehearse = step.rehearse!
  const target = cell(rehearse.cell)!
  expect(target.tagName).toBe('BUTTON')

  // Hidden until the rehearsal completes.
  for (const hidden of rehearse.hiddenCells) {
    expect(cell(hidden)!.querySelector('.marker')).toBeNull()
  }

  // First tap: empty → cross (intermediate). Rehearsal NOT complete.
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).toBeNull()
  expect(container.querySelector('.walkthrough-rehearse-prompt')).not.toBeNull()
  // The target now shows a cross (the intermediate cycle state).
  expect(cell(rehearse.cell)!.querySelector('.marker.mark')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.marker:not(.mark)')).toBeNull()
  // Hidden cells stay hidden — no-touch crosses are not revealed yet.
  for (const hidden of rehearse.hiddenCells) {
    if (hidden === rehearse.cell) continue
    expect(cell(hidden)!.querySelector('.marker')).toBeNull()
  }

  // Second tap: cross → star. Rehearsal completes, hidden cells revealed.
  await act(async () => { (target as HTMLButtonElement).click() })
  expect(container.querySelector('.walkthrough-rehearse-success')).not.toBeNull()
  expect(cell(rehearse.cell)!.querySelector('.marker:not(.mark)')).not.toBeNull()
  for (const hidden of rehearse.hiddenCells) {
    if (hidden === rehearse.cell) continue
    expect(cell(hidden)!.querySelector('.marker.mark')).not.toBeNull()
  }
  expect(document.activeElement).toBe(title())
})

it('resets a rehearsal when navigating back before its step', async () => {
  await render()
  await goToStep(1)
  const step = STAR_BATTLE_WALKTHROUGH_STEPS[1]!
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
  await goToStep(STAR_BATTLE_WALKTHROUGH_STEPS.length - 1)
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
  expect(board()!.getAttribute('aria-label')).toContain('Practice Star Battle board')
  expect(backButton()!.getAttribute('aria-label')).toBe('Previous step')
  expect(nextButton()!.getAttribute('aria-label')).toBe('Next step')
})

it('writes nothing to localStorage while being used', async () => {
  await render()
  await goToStep(1)
  const step = STAR_BATTLE_WALKTHROUGH_STEPS[1]!
  await act(async () => { (cell(step.rehearse!.cell) as HTMLButtonElement).click() })
  while (nextButton()) await act(async () => { nextButton()!.click() })
  expect(localStorage.length).toBe(0)
})
