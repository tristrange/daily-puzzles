// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import previews from '@shared/conformance/word-paths/v4/previews.json'
import { puzzleTypeOf } from '../domain/dates'
import { WordGrid, spellPath } from '../domain/wordPaths'
import { walkWordProof } from '../domain/wordProof'
import { experimentalWordBoards } from '../domain/wordPreview'
import { WordPathsPreviewPage } from './WordPathsPreviewPage'

const offerSolve = vi.hoisted(() => vi.fn())
vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve }) }))
// Neither feasibility search nor the legacy reveal may supply an explained hint.
vi.mock('../domain/wordHints', () => ({}))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn())
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(previews)('plays $id from empty with only public explanations and isolated progress', async board => {
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  const container = document.createElement('div')
  const root = createRoot(container)
  const click = async (selector: string) => {
    await act(async () => container.querySelector<HTMLButtonElement>(selector)!.click())
  }
  const { id, width, height, letters, wordLengths } = board
  expect(puzzleTypeOf(id)).toBeNull()
  expect(previews.map(b => b.id)).toEqual(Object.keys(experimentalWordBoards))
  const grid = new WordGrid(width, height, letters, wordLengths, 4)
  const proof = walkWordProof(grid)
  expect(proof.kind).toBe('solved')
  const url = '/preview/word-paths?board=' + id
  const mount = async (key: number) => {
    await act(async () => root.render(<MemoryRouter key={key} initialEntries={[url]}><WordPathsPreviewPage /></MemoryRouter>))
  }
  const saveKey = `daily-puzzles.word-progress.preview.${id}.v4`
  try {
    await mount(1)
    expect(container.querySelector('select')?.value).toBe(id)
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Unranked')
    for (const [i, step] of proof.steps.entries()) {
      await click('[aria-label="Get a word hint"]')
      expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe(String(step.target))
      expect([...container.querySelectorAll('.hint-panel li')].map(li => li.textContent)).toEqual(step.reasons)
      await click('.apply-hint')
      expect(container.querySelector('output')?.textContent).toBe(spellPath(grid, step.path))
      await click('[aria-label="Submit word"]')
      if (i === 1) {
        await mount(2)
        expect(container.querySelectorAll('.word-slot-remove')).toHaveLength(2)
        expect(container.querySelector('.game-status')?.textContent).toContain('Hints used: 2')
        await click('.word-slot-remove')
        expect(container.querySelectorAll('.word-slot-remove')).toHaveLength(1)
        await click('[aria-label="Undo last move"]')
        expect(container.querySelectorAll('.word-slot-remove')).toHaveLength(2)
      }
    }
    expect(container.querySelectorAll('.word-cell.accepted')).toHaveLength(36)
    await click('.share-buttons button')
    const share = container.querySelector<HTMLTextAreaElement>('.share-text')!.value
    expect(share).toContain('Unranked')
    expect(share).toContain('#' + url)
  } finally {
    await act(async () => root.unmount())
  }
  expect(new Set(writes.mock.calls.map(([key]) => key))).toEqual(new Set([saveKey]))
  expect(localStorage.getItem(saveKey)).toBeNull()
  expect(offerSolve).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('accepts a fast touch release and keeps independent traces when switching boards', async () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  const cell = (i: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`)!
  const select = async (value: string) => {
    const picker = container.querySelector('select')!
    picker.value = value
    await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })) })
  }
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/preview/word-paths?board=11']}><WordPathsPreviewPage /></MemoryRouter>))
    expect(container.querySelector('select')?.value).toBe('1')
    await select('v4-pairs')
    const grid = container.querySelector<HTMLElement>('.word-board')!
    grid.setPointerCapture = vi.fn()
    grid.hasPointerCapture = () => false
    document.elementFromPoint = (_, y) => cell(y > 100 ? 35 : 5)
    for (const [type, clientY] of [['pointerdown', 275], ['pointerup', 25]] as const) {
      const event = new PointerEvent(type, { bubbles: true, clientY, isPrimary: true, pointerType: 'touch' })
      await act(async () => { grid.dispatchEvent(event) })
    }
    expect(container.querySelector('.word-slot-remove')?.textContent).toContain('TWELVE')
    await select('v4-sixes')
    expect(container.querySelector('.word-slot-remove')).toBeNull()
    await act(async () => cell(2).click())
    await select('v4-pairs')
    expect(container.querySelector('.word-slot-remove')?.textContent).toContain('TWELVE')
    await select('v4-sixes')
    expect(container.querySelector('output')?.textContent).toBe('V')
  } finally {
    await act(async () => root.unmount())
  }
})
