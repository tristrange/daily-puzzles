// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editableEdges, galaxySolutionWalls, galaxySymmetryBounds, GalaxyGrid, reflectedEdge } from '../domain/galaxies'
import type { Puzzle } from '../domain/puzzle'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { readGalaxyProgress, storeGalaxyProgress } from '../lib/galaxyProgress'
import { copyText } from '../lib/share'
import { readStoredStats, STATS_STORAGE_KEY } from '../lib/stats'
import { LeaderboardContext } from '../lib/useLeaderboard'
import GalaxyStage from './GalaxyStage'

vi.mock('../lib/share', async original => ({
  ...await original<typeof import('../lib/share')>(),
  copyText: vi.fn(async () => true),
}))

const id = '2026-09-26-galaxies'
const centres = [[11, 1], [6, 3], [10, 3], [2, 6], [13, 6], [7, 10], [5, 11], [11, 11], [1, 12]] as const
const board = new GalaxyGrid(id, 7, centres)
const solution = [3, 1, 1, 1, 2, 0, 4, 3, 3, 1, 1, 2, 2, 4, 3, 3, 1, 1, 1, 2, 4, 3, 3, 5, 5, 5, 5, 4, 3, 3, 5, 5, 7, 7, 4, 8, 3, 6, 5, 5, 7, 4, 8, 5, 5, 5, 5, 7, 7]
const rawSolution = { id, generatorVersion: 1, board: { size: 7, centres }, solution }
const solutionWalls = galaxySolutionWalls(board, solution)
const puzzle: Puzzle = { id, puzzleType: 'galaxies', seed: 2238731686, generatorVersion: 1, board, difficulty: null }
const leaderboard = createLeaderboardStore(null, null, null)
const spyOnOffer = () => vi.spyOn(leaderboard, 'offerSolve')
let offered: ReturnType<typeof spyOnOffer>

let container: HTMLDivElement
let root: Root
let now = 1000

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  offered = spyOnOffer()
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put: async () => {} }) })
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

function serveSolution() {
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url).endsWith(`/solutions/galaxies/${id}.json`)
      ? new Response(JSON.stringify(rawSolution), { status: 200 })
      : new Response('missing', { status: 404 }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

function serveMissingSolution() {
  const fetcher = vi.fn(async () => new Response('missing', { status: 404 }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

async function mount(props: { puzzle?: Puzzle } = { puzzle }) {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <LeaderboardContext.Provider value={leaderboard}>
          <GalaxyStage board={board} {...props} />
        </LeaderboardContext.Provider>
      </MemoryRouter>,
    )
  })
}

const edge = (edgeId: string) => container.querySelector<HTMLButtonElement>(`[data-galaxy-edge="${edgeId}"]`)!
const centre = (index: number) => container.querySelectorAll<HTMLButtonElement>('.galaxy-centre')[index]!
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(b =>
  b.getAttribute('aria-label') === name || b.textContent?.trim() === name)!
const drawn = () => container.querySelectorAll('.galaxy-edge.drawn').length
const symmetryGuide = () => container.querySelector<HTMLElement>('.galaxy-symmetry-guide')

async function click(target: HTMLElement | string) {
  const element = typeof target === 'string' ? button(target) : target
  expect(element, typeof target === 'string' ? target : target.outerHTML.slice(0, 80)).toBeDefined()
  await act(async () => { element.click() })
}

async function pointer(target: Element, type: string, pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 0, clientY: 0 })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  await act(async () => { target.dispatchEvent(event) })
}

it('mirrors draw and erase as one undoable stroke and saves sorted walls', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Mirroring around the selected circle')
  const edges = editableEdges(board)
  const original = edges.find(e => e.id === '0:1')!
  const mirror = reflectedEdge(edges, original, board.centres[1]!)!
  expect(mirror.id).toBe('18:19')

  await click(edge('0:1'))
  expect(drawn()).toBe(2)
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(edge('18:19').getAttribute('aria-pressed')).toBe('true')
  expect(readGalaxyProgress(board)?.walls).toEqual(['0:1', '18:19'])

  await click('Undo last move')
  expect(drawn()).toBe(0)
  expect(readGalaxyProgress(board)?.walls).toEqual([])
  await click('Redo last move')
  expect(drawn()).toBe(2)

  await click(edge('0:1'))
  expect(drawn()).toBe(0)
  expect(readGalaxyProgress(board)?.walls).toEqual([])
})

it('shades a locally complete galaxy live and clears it when edited', async () => {
  serveSolution()
  await mount()
  // The walls bounding the galaxy that owns cell 0 in the verified solution.
  const owner = solution[0]!
  const cells = solution.map((value, cell) => value === owner ? cell : -1).filter(cell => cell >= 0)
  const regionWalls = [...solutionWalls].filter(wall => {
    const [a, b] = wall.split(':').map(Number)
    return solution[a!] === owner || solution[b!] === owner
  })
  const shaded = () => container.querySelectorAll('.galaxy-complete').length
  expect(shaded()).toBe(0)

  // Every boundary wall but the last: not yet enclosed, so no shading.
  for (const wall of regionWalls.slice(0, -1)) await click(edge(wall))
  expect(shaded()).toBe(0)

  // The final wall arrives as a live drag draft: shading follows before commit.
  const last = regionWalls[regionWalls.length - 1]!
  edge(last).setPointerCapture = () => {}
  const boardEl = container.querySelector<HTMLElement>('.galaxy-board')!
  await pointer(edge(last), 'pointerdown')
  expect(shaded()).toBe(cells.length)
  await pointer(boardEl, 'pointercancel')
  expect(shaded()).toBe(0)

  // Committed: shaded. Erasing one wall backtracks the shading away.
  await click(edge(last))
  expect(shaded()).toBe(cells.length)
  await click(edge(regionWalls[0]!))
  expect(shaded()).toBe(0)
  await click(edge(regionWalls[0]!))
  expect(shaded()).toBe(cells.length)
})

it('commits a drag stroke once and discards a cancelled gesture', async () => {
  serveSolution()
  await mount()
  edge('0:1').setPointerCapture = () => {}
  edge('1:2').setPointerCapture = () => {}
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => edge('1:2') })
  const boardEl = container.querySelector<HTMLElement>('.galaxy-board')!

  await pointer(edge('0:1'), 'pointerdown')
  expect(drawn()).toBe(1)
  expect(readGalaxyProgress(board)).toBeNull()
  await pointer(boardEl, 'pointermove')
  expect(drawn()).toBe(2)
  await pointer(boardEl, 'pointerup')
  expect(readGalaxyProgress(board)?.walls).toEqual(['0:1', '1:2'])
  await click('Undo last move')
  expect(drawn()).toBe(0)

  await pointer(edge('0:1'), 'pointerdown')
  expect(drawn()).toBe(1)
  await pointer(boardEl, 'pointercancel')
  expect(drawn()).toBe(0)
  expect(button('Undo last move').disabled).toBe(true)
})

it('keeps the saved revision and walls across a cancelled drag and clock flush', async () => {
  serveSolution()
  await mount()
  await click(edge('0:1'))
  const progressKey = `daily-puzzles.galaxies.v1.${id}`
  const before = localStorage.getItem(progressKey)
  const boardEl = container.querySelector<HTMLElement>('.galaxy-board')!

  await pointer(edge('5:6'), 'pointerdown')
  await pointer(boardEl, 'pointercancel')
  await act(async () => { window.dispatchEvent(new Event('blur')) })

  expect(localStorage.getItem(progressKey)).toBe(before)
  expect(readGalaxyProgress(board)?.walls).toEqual(['0:1'])
})

it('restores saved time and hints, confirms Reset, restarts the attempt and keeps Undo', async () => {
  serveSolution()
  storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 4000, attemptElapsedMs: 1500 }, 2)
  await mount()
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('[aria-label="Elapsed active time"]')?.textContent).toContain('0:04')
  expect(container.querySelector('[aria-label="Since reset"]')?.textContent).toContain('0:01')
  expect(container.querySelector('.game-status')?.textContent).toContain('Hints used: 2')

  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await click('Reset')
  expect(confirm).toHaveBeenCalledOnce()
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  confirm.mockReturnValue(true)
  await click('Reset')
  expect(drawn()).toBe(0)
  expect(readGalaxyProgress(board)).toMatchObject({ walls: [], elapsedMs: 4000, attemptElapsedMs: 0, hints: 2 })
  expect(container.querySelector('[aria-label="Since reset"]')?.textContent).toContain('0:00')
  await click('Undo last move')
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(readGalaxyProgress(board)?.hints).toBe(2)
})

it('auto-solves with the verified partition alone, locks the board and shares both variants', async () => {
  serveSolution()
  const ordered = [...solutionWalls].sort()
  const last = ordered.at(-1)!
  storeGalaxyProgress(board, new Set(ordered.slice(0, -1)), { elapsedMs: 5000, attemptElapsedMs: 5000 }, 2)
  await mount()
  await click(edge(last))

  expect(container.querySelector('.solved-banner')?.textContent).toContain('Solved — nice!')
  expect(container.querySelector('.galaxy-board [inert]')).not.toBeNull()
  for (const name of ['Get an explained hint', 'Check progress', 'Undo last move', 'Redo last move', 'Reset']) {
    expect(button(name).disabled, name).toBe(true)
  }
  expect(readGalaxyProgress(board)).toBeNull()
  expect(readStoredStats()).toHaveLength(1)
  expect(readStoredStats()[0]).toMatchObject({ id, puzzleType: 'galaxies', size: 7, hints: 2, elapsedMs: 5000 })
  expect(offered).toHaveBeenCalledOnce()

  await click(centre(0))
  expect(centre(0).getAttribute('aria-pressed')).toBe('false')

  await click('Copy result')
  expect(vi.mocked(copyText).mock.calls.at(-1)?.[0]).toContain('Galaxies 7×7')
  await click('Copy with solution')
  const share = vi.mocked(copyText).mock.calls.at(-1)![0]
  expect(share.split('\n').filter(line => /^[🟪🟦🟧🟨🟩🟥🟫⬜⬛]{7}$/u.test(line))).toHaveLength(7)
})

it('keeps a first solve and replays without replacing the recorded result', async () => {
  serveSolution()
  const first = { id, puzzleType: 'galaxies', size: 7, elapsedMs: 5000, hints: 2, solvedAt: 1_800_000_000_000 }
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify([first]))
  const ordered = [...solutionWalls].sort()
  storeGalaxyProgress(board, new Set(ordered.slice(0, -1)), { elapsedMs: 9000 }, 4)
  await mount()
  await click(edge(ordered.at(-1)!))

  expect(container.querySelector('.solved-banner')?.textContent).toContain('your first solve')
  expect(readStoredStats()).toEqual([first])
  expect(offered).not.toHaveBeenCalled()
  await click('Copy result')
  expect(vi.mocked(copyText).mock.calls.at(-1)?.[0]).toContain('0:05')
  expect(vi.mocked(copyText).mock.calls.at(-1)?.[0]).toContain('2 hints')
})

it('restores the pre-solve board after a failed stats write and retries the solve', async () => {
  serveSolution()
  const ordered = [...solutionWalls].sort()
  const before = new Set(ordered.slice(0, -1))
  storeGalaxyProgress(board, before, { elapsedMs: 5000 }, 2)
  await mount()
  const originalSetItem = Storage.prototype.setItem
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === STATS_STORAGE_KEY) throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    originalSetItem.call(this, key, value)
  })
  await click(edge(ordered.at(-1)!))

  expect(container.querySelector('.solved-banner')?.textContent).toContain('Solved — nice!')
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not save your solve')
  expect(readStoredStats()).toEqual([])
  expect(offered).not.toHaveBeenCalled()
  expect(readGalaxyProgress(board)?.walls).toEqual([...before].sort())
  expect(readGalaxyProgress(board)?.hints).toBe(2)
  expect(button('Retry saving solve')).toBeDefined()

  write.mockRestore()
  await click('Retry saving solve')
  expect(readStoredStats()[0]).toMatchObject({ id, puzzleType: 'galaxies', size: 7, hints: 2 })
  expect(readGalaxyProgress(board)).toBeNull()
  expect(offered).toHaveBeenCalledOnce()
  expect(button('Retry saving solve')).toBeUndefined()
})

it('plays and finishes without a solution asset, counting no hint when it is unavailable', async () => {
  const fetchMock = serveMissingSolution()
  await mount()
  await click('Get an explained hint')
  await vi.waitFor(() =>
    expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Could not load a verified Galaxies solution'))
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints ?? 0).toBe(0)

  await click(edge('0:1'))
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('needs the verified solution'))
  expect(container.querySelector('.game-check-result button')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(0)
  expect(fetchMock).toHaveBeenCalledTimes(2)

  for (const wall of [...solutionWalls].sort()) if (wall !== '0:1') await click(edge(wall))
  expect(container.querySelector('.solved-banner')).not.toBeNull()
  expect(readStoredStats()[0]).toMatchObject({ id, puzzleType: 'galaxies' })
})

it('reports correct-so-far for free and reveals only a paid mistake before Hint explains both wall actions', async () => {
  serveSolution()
  await mount()
  const edges = editableEdges(board)
  const wrong = edges.find(e => !solutionWalls.has(e.id))!
  const correct = edges.find(e => solutionWalls.has(e.id))!

  await click(edge(correct.id))
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('Correct so far'))
  expect(container.querySelector('.game-check-result button')).toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(0)

  await click('Undo last move')
  await click(edge(wrong.id))
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('At least one drawn wall disagrees'))
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(0)

  await click('Show the mistake')
  expect(container.querySelector('.hint-panel')?.textContent).toContain('Erase this wall')
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-galaxy-edge')).toBe(wrong.id)
  expect(container.querySelector('[aria-invalid="true"]')).not.toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(1)

  await click('Apply move')
  expect(edge(wrong.id).getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(1)

  await click('Undo last move')
  await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')?.textContent).toContain('Erase this wall')
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-galaxy-edge')).toBe(wrong.id)
  expect(container.querySelector('[aria-invalid="true"]')).not.toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(2)
  await click('Dismiss hint')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(document.activeElement).toBe(button('Get an explained hint'))

  await click(edge(wrong.id))
  await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')?.textContent).toContain('Draw this wall')
  const target = container.querySelector<HTMLElement>('[data-hint="target"]')!
  expect(solutionWalls.has(target.dataset['galaxyEdge']!)).toBe(true)
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(3)
  await click('Apply move')
  expect(edge(target.dataset['galaxyEdge']!).getAttribute('aria-pressed')).toBe('true')
  expect(readGalaxyProgress(board)?.hints).toBe(3)
})

it('discards a hint response that arrives after the board changed, then reuses the cached solution', async () => {
  let respond!: (response: Response) => void
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  await mount()
  const wrong = editableEdges(board).find(e => !solutionWalls.has(e.id))!

  await click('Get an explained hint')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Loading a verified hint')
  await click(edge(wrong.id))
  await act(async () => { respond(new Response(JSON.stringify(rawSolution), { status: 200 })) })

  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('At least one drawn wall disagrees'))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(0)
})

it('undoes and redoes strokes from Ctrl/Cmd+Z and Y while leaving text-field undo to the browser', async () => {
  serveSolution()
  await mount()
  await click(edge('0:1'))
  await click(edge('1:2'))
  expect(drawn()).toBe(2)
  const stage = container.querySelector<HTMLElement>('.galaxies-game')!
  const press = async (target: EventTarget, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    await act(async () => { target.dispatchEvent(event) })
    return event
  }
  await press(stage, { key: 'z', ctrlKey: true })
  expect(drawn()).toBe(1)
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  await press(stage, { key: 'y', ctrlKey: true })
  expect(drawn()).toBe(2)
  const input = document.createElement('input')
  stage.append(input)
  input.focus()
  const event = await press(input, { key: 'z', metaKey: true })
  expect(event.defaultPrevented).toBe(false)
  expect(drawn()).toBe(2)
  input.remove()
})

it('does not read or save daily progress and shows no daily panel without a puzzle prop', async () => {
  serveSolution()
  storeGalaxyProgress(board, new Set(['0:1']), { elapsedMs: 1000 }, 1)
  await mount({})
  expect(drawn()).toBe(0)
  for (const wall of [...solutionWalls].sort()) await click(edge(wall))
  expect(container.querySelector('.solved-panel')).toBeNull()
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull()
  expect(readGalaxyProgress(board)?.walls).toEqual(['0:1'])
})

it('warns when progress cannot be saved without discarding the move', async () => {
  serveSolution()
  await mount()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
  await click(edge('0:1'))
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('.status.error')?.textContent).toMatch(/can.t be saved in this browser/)
})

it('shows a symmetry guide on selection, updates on change, hides on deselect and solve', async () => {
  serveSolution()
  await mount()

  // No guide before any selection.
  expect(symmetryGuide()).toBeNull()

  // Select centre 1 at [6, 3] (edge centre): guide appears with correct bounds.
  await click(centre(1))
  const guide = symmetryGuide()
  expect(guide).not.toBeNull()
  const [x0, y0, x1, y1] = galaxySymmetryBounds(7, board.centres[1]!)
  expect(guide!.style.left).toBe(`calc(${x0} * var(--half))`)
  expect(guide!.style.top).toBe(`calc(${y0} * var(--half))`)
  expect(guide!.style.width).toBe(`calc(${x1 - x0} * var(--half))`)
  expect(guide!.style.height).toBe(`calc(${y1 - y0} * var(--half))`)
  expect(guide!.getAttribute('aria-hidden')).toBe('true')

  // Switch to centre 0 at [11, 1] (edge centre, top edge): guide updates.
  await click(centre(0))
  const [ux0, uy0, ux1, uy1] = galaxySymmetryBounds(7, board.centres[0]!)
  expect(symmetryGuide()!.style.left).toBe(`calc(${ux0} * var(--half))`)
  expect(symmetryGuide()!.style.top).toBe(`calc(${uy0} * var(--half))`)
  expect(symmetryGuide()!.style.width).toBe(`calc(${ux1 - ux0} * var(--half))`)
  expect(symmetryGuide()!.style.height).toBe(`calc(${uy1 - uy0} * var(--half))`)

  // Deselect: guide disappears.
  await click(centre(0))
  expect(symmetryGuide()).toBeNull()

  // Select again, draw all but the last solution wall, deselect, then draw the
  // final wall to solve. The guide stays hidden through the solve.
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()
  await click(centre(1))
  expect(symmetryGuide()).toBeNull()
  const ordered = [...solutionWalls].sort()
  for (const wall of ordered.slice(0, -1)) await click(edge(wall))
  await click(edge(ordered.at(-1)!))
  expect(container.querySelector('.solved-banner')).not.toBeNull()
  expect(symmetryGuide()).toBeNull()
})

it('keeps mirrored drawing intact while the symmetry guide is visible', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()

  const edges = editableEdges(board)
  const original = edges.find(e => e.id === '0:1')!
  const mirror = reflectedEdge(edges, original, board.centres[1]!)!

  await click(edge('0:1'))
  expect(drawn()).toBe(2)
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(edge(mirror.id).getAttribute('aria-pressed')).toBe('true')
  expect(symmetryGuide()).not.toBeNull()

  // Guide persists through undo/redo.
  await click('Undo last move')
  expect(drawn()).toBe(0)
  expect(symmetryGuide()).not.toBeNull()
  await click('Redo last move')
  expect(drawn()).toBe(2)
  expect(symmetryGuide()).not.toBeNull()
})
