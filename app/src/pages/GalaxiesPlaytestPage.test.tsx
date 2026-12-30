// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { LeaderboardContext } from '../lib/useLeaderboard'
import { STATS_STORAGE_KEY } from '../lib/stats'

const leaderboard = createLeaderboardStore(null, null, null)
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
const key = 'preview.galaxies-preview-v1-01'
const daily = 'daily-puzzles.galaxies.v1.2026-09-26-galaxies'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(() => { throw Error('Unexpected request') }))
  vi.spyOn(leaderboard, 'offerSolve')
  document.body.append(host)
  root = createRoot(host)
  localStorage.setItem(daily, 'existing attempt')
  localStorage.setItem(STATS_STORAGE_KEY, '[]')
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

async function mount(query = '') {
  window.history.replaceState(null, '', '#/preview/galaxies/experimental' + query)
  await act(async () => root.render(
    <LeaderboardContext.Provider value={leaderboard}>
      <App />
    </LeaderboardContext.Provider>,
  ))
  await act(async () => { await vi.dynamicImportSettled() })
}

const find = (selector: string) => host.querySelector<HTMLElement>(selector)!
const click = async (selector: string) => { await act(async () => { find(selector).click() }) }
const drawn = () => host.querySelectorAll('.galaxy-edge.drawn').length
const hint = '[aria-label="Get an explained hint"]'
async function choose(value: string) {
  const picker = host.querySelector('select')!
  await act(async () => {
    picker.value = value
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('previews symmetry over a lesson and pins it on selection with one active tool', async () => {
  await mount()
  await click(hint)
  const circle = find('.galaxy-centre')
  const guide = '.galaxy-symmetry-guide'
  const pointer = async (type: string) => {
    await act(async () => { circle.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' })) })
  }
  await pointer('pointerover')
  expect(find(guide)).toBeTruthy()
  expect(find('.galaxy-hint-panel')).toBeTruthy()
  await pointer('pointerout')
  expect(find(guide)).toBeNull()
  await click('.galaxy-centre')
  expect(find(guide)).toBeTruthy()
  expect(find('.galaxy-hint-panel')).toBeNull()
  const tools = { ownership: 'Ownership', cross: 'Cross out', erase: 'Erase notes', walls: 'Walls' }
  for (const [mode, label] of Object.entries(tools)) {
    await click(`.galaxy-mode-picker input[aria-label="${label}"]`)
    expect(find('.galaxy-board').dataset['mode']).toBe(mode)
    expect(host.querySelectorAll('.galaxy-mode-picker input:checked')).toHaveLength(1)
  }
})

it('keeps state per fixed board, preserves the hint count through Undo and checks locally', async () => {
  await mount('?board=unknown')
  expect(find('.galaxy-board')).toBeNull()
  await choose('galaxies-preview-v1-01')
  expect(location.hash).toBe('#/preview/galaxies/experimental?board=galaxies-preview-v1-01')
  expect(find('.galaxies-game')).toBeTruthy()
  await click(hint)
  expect(find('.galaxy-hint-summary').textContent).toMatch(/R\dC\d/)
  await click('.apply-hint')
  expect(drawn()).toBe(1)
  await click('[aria-label="Undo last move"]')
  expect(drawn()).toBe(0)
  await click('[aria-label="Redo last move"]')
  await click('[aria-label="Check progress"]')
  expect(find('.game-check-result').textContent).toContain('Correct so far')
  await click('input[aria-label="Ownership"]')
  await click('.galaxy-centre')
  await click('[data-galaxy-cell="0"]')
  await choose('galaxies-preview-v1-02')
  expect(drawn()).toBe(0)
  expect(find('.galaxy-cell-note')).toBeNull()
  expect(find('.game-status').textContent).toContain('Hints used: 0')
  await choose('galaxies-preview-v1-01')
  expect(drawn()).toBe(1)
  expect(find('.galaxy-cell-note')).toBeTruthy()
  expect(find('.game-status').textContent).toContain('Hints used: 1')
  expect(find('[aria-label="Undo last move"]').hasAttribute('disabled')).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  ['galaxies-preview-v1-01', 64],
  ['galaxies-preview-v1-02', 72],
  ['galaxies-preview-v1-03', 74],
] as const)('finishes %s through the teaching panel without daily writes', async (id, moves) => {
  await mount('?board=' + id)
  expect(host.querySelector('select')?.value).toBe(id)
  for (let count = 0; count < moves; count++) {
    await click(hint)
    expect(find('.galaxy-proof-group')).toBeTruthy()
    await click('.apply-hint')
    expect(drawn()).toBe(count + 1)
  }
  expect(find('.galaxies-feedback.solved').textContent).toContain(moves + ' hints')
  expect(find('.solved-panel')).toBeNull()
  expect(Object.keys(localStorage).sort()).toEqual([daily, STATS_STORAGE_KEY].sort())
  expect(localStorage.getItem(daily)).toBe('existing attempt')
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBe('[]')
  expect(leaderboard.offerSolve).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
}, 20_000)

it('keeps playing without replacing a newer preview save', async () => {
  await mount()
  localStorage.setItem(key, 'another tab')
  await click(hint)
  await click('.apply-hint')
  expect(drawn()).toBe(1)
  expect(find('[role="alert"]').textContent).toContain('couldn’t be saved')
  expect(localStorage.getItem(key)).toBe('another tab')
})
