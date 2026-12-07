// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { OnboardingOverlay } from './OnboardingOverlay'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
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

async function render(type: PuzzleType, onDismiss = vi.fn()) {
  await act(async () => {
    root.render(<MemoryRouter><OnboardingOverlay puzzleType={type} onDismiss={onDismiss} /></MemoryRouter>)
  })
  return onDismiss
}

const dialog = () => container.querySelector<HTMLElement>('.onboarding-panel')

it.each(PUZZLE_TYPES)('renders a labelled modal introduction for %s with rules and controls', async (type) => {
  await render(type)
  const panel = dialog()
  expect(panel).not.toBeNull()
  expect(panel!.getAttribute('role')).toBe('dialog')
  expect(panel!.getAttribute('aria-modal')).toBe('true')
  const labelledBy = panel!.getAttribute('aria-labelledby')
  expect(panel!.querySelector(`#${labelledBy}`)?.textContent).toContain(PUZZLE_TYPE_LABEL[type])
  const lists = panel!.querySelectorAll('.onboarding-list')
  expect(lists.length).toBe(2)
  for (const list of lists) expect(list.querySelectorAll('li').length).toBeGreaterThanOrEqual(2)
  expect(panel!.querySelector('.onboarding-start')?.textContent).toContain('Start playing')
  // The decorative example is present and hidden from assistive technology.
  expect(panel!.querySelector('.onboarding-example-grid')?.getAttribute('aria-hidden')).toBe('true')
})

it('moves focus to the start action on open and restores it on close', async () => {
  const before = document.createElement('button')
  document.body.append(before)
  before.focus()
  expect(document.activeElement).toBe(before)
  await render('queens')
  const start = container.querySelector<HTMLButtonElement>('.onboarding-start')!
  expect(document.activeElement).toBe(start)
  await act(async () => root.unmount())
  expect(document.activeElement).toBe(before)
  before.remove()
  // Remount for the afterEach unmount.
  root = createRoot(container)
})

it('dismisses with the primary action and with Escape', async () => {
  const onDismiss = await render('queens')
  await act(async () => { container.querySelector<HTMLButtonElement>('.onboarding-start')!.click() })
  expect(onDismiss).toHaveBeenCalledTimes(1)

  const second = await render('trio', vi.fn())
  await act(async () => {
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(second).toHaveBeenCalledTimes(1)
})

it('keeps Tab inside the dialog', async () => {
  await render('queens')
  const panel = dialog()!
  const focusable = [...panel.querySelectorAll<HTMLElement>('button, a[href]')]
  const last = focusable[focusable.length - 1]!
  last.focus()
  expect(document.activeElement).toBe(last)
  await act(async () => {
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  })
  expect(document.activeElement).toBe(focusable[0])
})

it('offers the guided lesson only where a course exists, and always links the full rules', async () => {
  await render('queens')
  const lesson = container.querySelector<HTMLAnchorElement>('a[href="/learn/queens"]')
  expect(lesson).not.toBeNull()
  expect(lesson!.getAttribute('aria-label')).toContain('guided Queens lesson')
  expect(container.querySelector('a[href="/how-to-play#queens"]')).not.toBeNull()

  await act(async () => root.unmount())
  root = createRoot(container)
  await render('word-paths')
  expect(container.querySelector('a[href^="/learn/"]')).toBeNull()
  expect(container.querySelector('a[href="/how-to-play#word-paths"]')).not.toBeNull()

  await act(async () => root.unmount())
  root = createRoot(container)
  await render('enclosure')
  expect(container.querySelector('a[href^="/learn/"]')).toBeNull()
})
