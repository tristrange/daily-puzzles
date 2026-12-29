// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { revealGalaxyProofHighlights } from './galaxyHintFocus'

function box(top: number, bottom: number, left = 20, right = 60): DOMRect {
  return {
    x: left, y: top, top, bottom, left, right,
    width: right - left, height: bottom - top,
    toJSON: () => ({}),
  } as DOMRect
}

let scope: HTMLDivElement
let panel: HTMLElement
let target: HTMLElement

beforeEach(() => {
  vi.stubGlobal('innerWidth', 320)
  vi.stubGlobal('innerHeight', 480)
  scope = document.createElement('div')
  scope.className = 'galaxies-game'
  panel = document.createElement('section')
  panel.style.position = 'fixed'
  panel.getBoundingClientRect = () => box(272, 480, 12, 308)
  target = document.createElement('div')
  target.dataset['galaxyHintCell'] = '0'
  target.dataset['hint'] = 'support'
  scope.append(target, panel)
  document.body.append(scope)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('scrolls explicitly highlighted evidence into the space above a fixed sheet', () => {
  let targetTop = 400
  target.getBoundingClientRect = () => box(targetTop, targetTop + 40)
  const scrollBy = vi.fn((options?: ScrollToOptions) => {
    targetTop -= options?.top ?? 0
  })
  vi.stubGlobal('scrollBy', scrollBy)
  panel.scrollTop = 37

  expect(revealGalaxyProofHighlights(panel)).toBe('visible')
  expect(scrollBy).toHaveBeenCalledWith({ top: 284, behavior: 'auto' })
  expect(targetTop).toBe(116)
  expect(panel.scrollTop).toBe(37)
})

it('keeps highlighted evidence below a sticky site header', () => {
  const header = document.createElement('header')
  header.className = 'site-header'
  header.getBoundingClientRect = () => box(0, 100, 0, 320)
  document.body.prepend(header)
  let targetTop = 400
  target.getBoundingClientRect = () => box(targetTop, targetTop + 40)
  const scrollBy = vi.fn((options?: ScrollToOptions) => {
    targetTop -= options?.top ?? 0
  })
  vi.stubGlobal('scrollBy', scrollBy)

  expect(revealGalaxyProofHighlights(panel)).toBe('visible')
  expect(scrollBy).toHaveBeenCalledWith({ top: 234, behavior: 'auto' })
  expect(targetTop).toBe(166)
})

it('offers board view without scrolling when the evidence cannot fit above the sheet', () => {
  target.getBoundingClientRect = () => box(100, 400)
  const scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)

  expect(revealGalaxyProofHighlights(panel)).toBe('needs-board-view')
  expect(scrollBy).not.toHaveBeenCalled()
})

it('offers board view when browser scroll clamping leaves evidence covered', () => {
  target.getBoundingClientRect = () => box(400, 440)
  const scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)

  expect(revealGalaxyProofHighlights(panel)).toBe('needs-board-view')
  expect(scrollBy).toHaveBeenCalledOnce()
})

it('uses the full viewport for a desktop side rail and ignores an empty selection', () => {
  vi.stubGlobal('innerWidth', 1280)
  vi.stubGlobal('innerHeight', 800)
  panel.style.position = 'absolute'
  panel.getBoundingClientRect = () => box(0, 544, 896, 1280)
  let targetTop = 700
  target.getBoundingClientRect = () => box(targetTop, targetTop + 40)
  const scrollBy = vi.fn((options?: ScrollToOptions) => {
    targetTop -= options?.top ?? 0
  })
  vi.stubGlobal('scrollBy', scrollBy)

  expect(revealGalaxyProofHighlights(panel)).toBe('visible')
  expect(targetTop).toBe(380)
  target.remove()
  expect(revealGalaxyProofHighlights(panel)).toBe('visible')
  expect(scrollBy).toHaveBeenCalledOnce()
})
