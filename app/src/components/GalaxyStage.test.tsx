// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editableEdges, emptyGalaxyNotes, galaxySolutionWalls, galaxySymmetryBounds, GalaxyGrid, reflectedEdge, type GalaxySnapshot } from '../domain/galaxies'
import type { Puzzle } from '../domain/puzzle'
import { createLeaderboardStore } from '../lib/leaderboardProgress'
import { readGalaxyProgress, storeGalaxyProgress } from '../lib/legacyGalaxyProgress.fixture'
import { copyText } from '../lib/share'
import type { PlayTime } from '../lib/playTime'
import { readStoredStats, STATS_STORAGE_KEY, type SolveRecord } from '../lib/stats'
import { LeaderboardContext } from '../lib/useLeaderboard'
import GalaxyStage from './GalaxyStage'

// jsdom has no IndexedDB. Keep the existing stage interaction assertions
// against the v1 codec. Pages tests exercise the real transaction boundary.
vi.mock('../lib/galaxySession', async () => {
  const legacy = await import('../lib/legacyGalaxyProgress.fixture')
  const { tryStoreSolve } = await import('../lib/stats')
  return {
    openGalaxySession: async (board: GalaxyGrid) => {
      const initial = legacy.readGalaxyAttempt(board)
      let snapshot: GalaxySnapshot = initial ?? snap([])
      const raw = localStorage.getItem('daily-puzzles.galaxies.v1.' + board.id)
      const progress = raw && JSON.parse(raw)
      const visit = { board, generation: 'unit' }
      return { initial, progress, visit, legacy: raw, db: {
        read: async () => ({ ...visit, progress }),
        edit: (_: unknown, next: GalaxySnapshot, time: PlayTime, hints: number) => {
          if (!legacy.storeGalaxyProgress(board, next, time, hints)) throw Error('Storage refused')
          snapshot = next
          return { revision: 'edit', committed: Promise.resolve('committed') }
        },
        flush: async (_: unknown, _revision: string, time: PlayTime, hints: number) => {
          if (!legacy.storeGalaxyHints(board, snapshot, time, hints)) throw Error('Storage refused')
          return 'committed'
        },
        solve: async (_: unknown, _walls: unknown, record: SolveRecord) => {
          const history = tryStoreSolve(record)
          if (history.persisted) legacy.clearGalaxyProgress(board)
          return { status: history.persisted ? 'saved' : 'unsaved', history }
        },
      } }
    },
  }
})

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

async function mountBoard(grid: GalaxyGrid) {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <LeaderboardContext.Provider value={leaderboard}>
          <GalaxyStage board={grid} />
        </LeaderboardContext.Provider>
      </MemoryRouter>,
    )
  })
}

const edge = (edgeId: string) => container.querySelector<HTMLButtonElement>(`[data-galaxy-edge="${edgeId}"]`)!
const centre = (index: number) => container.querySelectorAll<HTMLButtonElement>('.galaxy-centre')[index]!
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-galaxy-cell="${index}"]`)!
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(b =>
  b.getAttribute('aria-label') === name || b.textContent?.trim() === name)!
const drawn = () => container.querySelectorAll('.galaxy-edge.drawn').length
const symmetryGuide = () => container.querySelector<HTMLElement>('.galaxy-symmetry-guide')
const cellNotes = () => container.querySelectorAll('.galaxy-cell-note').length
const edgeCrosses = () => container.querySelectorAll('.galaxy-edge-cross').length

/** Convenience: build a snapshot from walls alone (no notes). */
function snap(walls: Iterable<string>, notes?: GalaxySnapshot['notes']): GalaxySnapshot {
  return { walls: new Set(walls), notes: notes ?? emptyGalaxyNotes() }
}

/** Pick a board mode via its radio input. */
async function pickMode(name: string) {
  const radio = [...container.querySelectorAll<HTMLInputElement>('.galaxy-mode-picker input[type="radio"]')]
    .find(input => input.getAttribute('aria-label') === name)!
  expect(radio, `mode radio ${name}`).toBeDefined()
  await act(async () => { radio.click() })
}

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

/** Hover simulation: React derives pointerenter/pointerleave from pointerover/pointerout. */
async function hover(target: Element, type: 'pointerover' | 'pointerout', pointerType = 'mouse') {
  const event = new MouseEvent(type, { bubbles: true })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  await act(async () => { target.dispatchEvent(event) })
}

/**
 * Pointer-originated click (detail >= 1), unlike element.click() whose
 * detail is 0 (keyboard/screen-reader semantics).
 */
async function pointerClick(target: Element) {
  await act(async () => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })) })
}

/** The on-screen symmetry guide's bounds, or null when no guide is rendered. */
function guideBounds() {
  const guide = symmetryGuide()
  return guide ? {
    left: guide.style.left, top: guide.style.top,
    width: guide.style.width, height: guide.style.height,
  } : null
}

/** The bounds the guide must have for the given centre index. */
function expectedBounds(index: number) {
  const [x0, y0, x1, y1] = galaxySymmetryBounds(7, board.centres[index]!)
  return {
    left: `calc(${x0} * var(--half))`,
    top: `calc(${y0} * var(--half))`,
    width: `calc(${x1 - x0} * var(--half))`,
    height: `calc(${y1 - y0} * var(--half))`,
  }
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
  storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 4000, attemptElapsedMs: 1500 }, 2)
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
  storeGalaxyProgress(board, snap(ordered.slice(0, -1)), { elapsedMs: 5000, attemptElapsedMs: 5000 }, 2)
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
  storeGalaxyProgress(board, snap(ordered.slice(0, -1)), { elapsedMs: 9000 }, 4)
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
  storeGalaxyProgress(board, snap(before), { elapsedMs: 5000 }, 2)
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

it('teaches and finishes without a solution asset while Check keeps its explicit unavailable semantics', async () => {
  const fetchMock = serveMissingSolution()
  await mount()
  await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')?.textContent).toContain('No solution asset is used')
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(1)
  expect(fetchMock).not.toHaveBeenCalled()

  await click(edge('0:1'))
  expect(container.querySelector('.hint-panel')).toBeNull()
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('needs the verified solution'))
  expect(container.querySelector('.game-check-result button')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(1)
  expect(fetchMock).toHaveBeenCalledTimes(1)

  for (const wall of [...solutionWalls].sort()) if (wall !== '0:1') await click(edge(wall))
  expect(container.querySelector('.solved-banner')).not.toBeNull()
  expect(readStoredStats()[0]).toMatchObject({ id, puzzleType: 'galaxies', hints: 1 })
})

it('keeps Check answer-based while Hint teaches a public correction and a public draw', async () => {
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
  expect(container.querySelector('.hint-panel')?.textContent).toContain('No solution asset is used')
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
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

it('invalidates a visible hint on edit and keeps the cached solution only for Check', async () => {
  let respond!: (response: Response) => void
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  await mount()
  const wrong = editableEdges(board).find(e => !solutionWalls.has(e.id))!

  await click('Get an explained hint')
  expect(container.querySelector('.hint-panel')).not.toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
  expect(readGalaxyProgress(board)?.hints).toBe(1)
  await click(edge('0:1'))
  expect(container.querySelector('.hint-panel')).toBeNull()

  await click('Check progress')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  await click(edge(wrong.id))
  await act(async () => { respond(new Response(JSON.stringify(rawSolution), { status: 200 })) })
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('At least one drawn wall disagrees'))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelector('[aria-invalid="true"]')).toBeNull()
  expect(readGalaxyProgress(board)?.hints).toBe(1)
})

it('shows public evidence, numbered circle highlights and an expandable proof that clears on edit', async () => {
  const fetchMock = serveMissingSolution()
  await mount()
  await click('Get an explained hint')
  const panel = container.querySelector<HTMLElement>('.galaxy-hint-panel')!
  expect(panel.textContent).toContain('R1C6 touches circle #1')
  expect(panel.textContent).toContain('R2C6 touches circle #3')
  expect(panel.textContent).toContain('No solution asset is used')
  expect(fetchMock).not.toHaveBeenCalled()
  const summary = panel.querySelector<HTMLElement>('.galaxy-hint-summary')!
  expect(container.querySelector('.galaxies-feedback')?.textContent).not.toBe(summary.textContent)
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Hint open')
  expect(panel.getAttribute('aria-describedby')).toBe(summary.id)
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-galaxy-edge')).toBe('5:12')
  expect(container.querySelectorAll('[data-galaxy-hint-cell]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-galaxy-hint-cell][data-hint="support"]')).toHaveLength(2)
  expect(container.querySelectorAll('.galaxy-centre.hint-centre.numbered')).toHaveLength(2)

  const details = panel.querySelector<HTMLDetailsElement>('details.galaxy-proof-details')!
  expect(details.open).toBe(false)
  await click(details.querySelector('summary')!)
  expect(details.open).toBe(true)
  expect(panel.querySelectorAll('.galaxy-proof-group')).toHaveLength(3)
  for (const group of panel.querySelectorAll('.galaxy-proof-group')) {
    expect(group.querySelectorAll('.galaxy-proof-highlight')).toHaveLength(1)
  }
  const highlight = panel.querySelector<HTMLButtonElement>('.galaxy-proof-group-heading .galaxy-proof-highlight')!
  await click(highlight)
  expect(highlight.getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelectorAll('[data-galaxy-hint-cell]').length).toBeGreaterThan(0)

  await click(edge('0:1'))
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelectorAll('[data-galaxy-hint-cell]')).toHaveLength(0)
  expect(readGalaxyProgress(board)?.hints).toBe(1)
})

it('does not charge or offer Apply for a collective conflict or an honest stall', async () => {
  const small = {
    id: 'ambiguous-galaxies', size: 3, width: 3, height: 3, cellCount: 9,
    centres: [[1, 3], [3, 3], [5, 3]],
  } as unknown as GalaxyGrid
  await mountBoard(small)
  await click(edge('0:1'))
  await click(edge('0:3'))
  await click('Get an explained hint')
  let panel = container.querySelector<HTMLElement>('.galaxy-hint-panel')!
  expect(panel.textContent).toContain('No single wall is blamed')
  expect(panel.textContent).toContain('cannot tell which')
  expect(panel.querySelector('.apply-hint')).toBeNull()
  expect(container.querySelectorAll('[data-hint="conflict"]')).toHaveLength(2)
  expect(container.querySelector('.game-status')?.textContent).toContain('Hints used: 0')

  await click('Dismiss hint')
  await click('Undo last move')
  await click('Undo last move')
  await click(edge('3:4'))
  await click(edge('4:5'))
  await click('Get an explained hint')
  panel = container.querySelector<HTMLElement>('.galaxy-hint-panel')!
  expect(panel.textContent).toContain('No proven move')
  expect(panel.textContent).toContain('does not prove that guessing is necessary')
  expect(panel.querySelector('.apply-hint')).toBeNull()
  expect(container.querySelector('.game-status')?.textContent).toContain('Hints used: 0')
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
  storeGalaxyProgress(board, snap(['0:1']), { elapsedMs: 1000 }, 1)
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

it('keeps mirrored drawing intact when a board edit releases the symmetry guide pin', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()

  const edges = editableEdges(board)
  const original = edges.find(e => e.id === '0:1')!
  const mirror = reflectedEdge(edges, original, board.centres[1]!)!

  // Editing an edge releases the pinned guide, but the functional selection
  // survives: the wall still mirrors around the selected circle.
  await click(edge('0:1'))
  expect(drawn()).toBe(2)
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(edge(mirror.id).getAttribute('aria-pressed')).toBe('true')
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')

  // Undo/redo never restore the released pin.
  await click('Undo last move')
  expect(drawn()).toBe(0)
  expect(symmetryGuide()).toBeNull()
  await click('Redo last move')
  expect(drawn()).toBe(2)
  expect(symmetryGuide()).toBeNull()
})

it('ownership mode marks cells for the selected centre, mirrored, and undoes as one move', async () => {
  serveSolution()
  await mount()
  await pickMode('Ownership')

  // No centre selected: tapping a cell shows guidance and changes nothing.
  await click(cell(0))
  expect(cellNotes()).toBe(0)
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Select a circle first')

  // Select centre 1 at [6,3], then mark cell 0. The half-turn partner of cell 0
  // around [6,3] is cell 40 (col 5, row 5 → reflected to col 1, row 1... verify
  // via mirroredCell). Both cells gain a note in one undoable move.
  await click(centre(1))
  await click(cell(0))
  expect(cellNotes()).toBe(2)
  const progress = readGalaxyProgress(board)!
  expect(progress.notes?.cells).toHaveLength(2)
  expect(progress.walls).toEqual([])

  // Undo removes both marks as one move.
  await click('Undo last move')
  expect(cellNotes()).toBe(0)
  await click('Redo last move')
  expect(cellNotes()).toBe(2)

  // Tapping the same cell again unmarks it and its partner.
  await click(cell(0))
  expect(cellNotes()).toBe(0)
})

it('cross mode toggles edge X marks; a cross never removes a wall', async () => {
  serveSolution()
  await mount()
  await pickMode('Cross out')

  // Place a cross on an empty edge.
  await click(edge('0:1'))
  expect(edgeCrosses()).toBe(1)
  expect(edge('0:1').getAttribute('aria-pressed')).toBe('true')
  expect(drawn()).toBe(0)
  expect(readGalaxyProgress(board)?.notes?.edges).toEqual(['0:1'])

  // Draw a wall on a different edge, then try to cross it: refused.
  await pickMode('Walls')
  await click(edge('5:6'))
  expect(drawn()).toBe(1)
  await pickMode('Cross out')
  await click(edge('5:6'))
  expect(edgeCrosses()).toBe(1)
  expect(drawn()).toBe(1)
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('never removes a wall')

  // Toggle the first cross off.
  await click(edge('0:1'))
  expect(edgeCrosses()).toBe(0)
})

it('drawing a wall clears a contradictory cross in the same undo', async () => {
  serveSolution()
  await mount()
  await pickMode('Cross out')
  await click(edge('0:1'))
  expect(edgeCrosses()).toBe(1)

  await pickMode('Walls')
  await click(edge('0:1'))
  expect(drawn()).toBe(1)
  expect(edgeCrosses()).toBe(0)
  const progress = readGalaxyProgress(board)!
  expect(progress.walls).toEqual(['0:1'])
  expect(progress.notes?.edges ?? []).toEqual([])

  // One undo restores both the cross and removes the wall.
  await click('Undo last move')
  expect(drawn()).toBe(0)
  expect(edgeCrosses()).toBe(1)
})

it('erase mode removes notes without touching walls', async () => {
  serveSolution()
  await mount()
  // Set up: a wall, a cross on another edge, and a cell note.
  await click(edge('5:6'))
  await pickMode('Cross out')
  await click(edge('0:1'))
  await pickMode('Ownership')
  await click(centre(1))
  await click(cell(0))
  expect(drawn()).toBe(1)
  expect(edgeCrosses()).toBe(1)
  expect(cellNotes()).toBe(2)

  await pickMode('Erase notes')
  // Erase the cross.
  await click(edge('0:1'))
  expect(edgeCrosses()).toBe(0)
  expect(drawn()).toBe(1)
  // Erase one cell note.
  await click(cell(0))
  expect(cellNotes()).toBe(1)
  expect(drawn()).toBe(1)
  // The wall is untouched throughout.
  expect(edge('5:6').getAttribute('aria-pressed')).toBe('true')
})

it('reset clears notes and walls together as one undoable move', async () => {
  serveSolution()
  await mount()
  await click(edge('0:1'))
  await pickMode('Cross out')
  await click(edge('5:6'))
  await pickMode('Ownership')
  await click(centre(1))
  await click(cell(0))
  expect(drawn()).toBe(1)
  expect(edgeCrosses()).toBe(1)
  expect(cellNotes()).toBe(2)

  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await click('Reset')
  expect(confirm).toHaveBeenCalledOnce()
  expect(drawn()).toBe(0)
  expect(edgeCrosses()).toBe(0)
  expect(cellNotes()).toBe(0)
  const progress = readGalaxyProgress(board)!
  expect(progress.walls).toEqual([])
  expect(progress.notes).toBeUndefined()

  // Undo restores everything.
  await click('Undo last move')
  expect(drawn()).toBe(1)
  expect(edgeCrosses()).toBe(1)
  expect(cellNotes()).toBe(2)
})

it('notes persist across reload and never affect completion or shading', async () => {
  serveSolution()
  // Pre-seed a save with walls and notes.
  storeGalaxyProgress(board, {
    walls: new Set(['0:1']),
    notes: { cells: new Map([[0, 3], [5, 3]]), edges: new Set(['5:6']) },
  }, { elapsedMs: 1000 }, 1)
  await mount()
  expect(drawn()).toBe(1)
  expect(cellNotes()).toBe(2)
  expect(edgeCrosses()).toBe(1)

  // Notes do not affect the complete-region shading: only walls matter.
  // Solve the board; notes are irrelevant to completion.
  for (const wall of [...solutionWalls].sort()) {
    if (wall !== '0:1') await click(edge(wall))
  }
  expect(container.querySelector('.solved-banner')).not.toBeNull()
  expect(readGalaxyProgress(board)).toBeNull()
})

it('notes do not affect hint or check, which look only at walls', async () => {
  serveSolution()
  await mount()
  // Add notes but no walls.
  await pickMode('Cross out')
  await click(edge('0:1'))
  await pickMode('Ownership')
  await click(centre(1))
  await click(cell(0))
  expect(drawn()).toBe(0)

  // Check with no walls reports empty, ignoring notes.
  await click('Check progress')
  await vi.waitFor(() =>
    expect(container.querySelector('.game-check-result [role="status"]')?.textContent).toContain('No walls are drawn yet'))
  expect(readGalaxyProgress(board)?.hints ?? 0).toBe(0)

  // Hint finds a missing wall, ignoring notes.
  await click('Get an explained hint')
  await vi.waitFor(() => expect(container.querySelector('.hint-panel')).not.toBeNull())
  expect(container.querySelector('.hint-panel')?.textContent).toContain('Draw this wall')
})

it('draft snapshots are immutable: shading updates on every pointermove during a multi-edge stroke', async () => {
  serveSolution()
  await mount()
  // Build the boundary walls of the galaxy owning cell 0, leaving the last
  // two for the drag. Shading must appear mid-drag the moment the region
  // closes, not only on release.
  const owner = solution[0]!
  const regionWalls = [...solutionWalls].filter(wall => {
    const [a, b] = wall.split(':').map(Number)
    return solution[a!] === owner || solution[b!] === owner
  })
  for (const wall of regionWalls.slice(0, -2)) await click(edge(wall))
  const shaded = () => container.querySelectorAll('.galaxy-complete').length
  expect(shaded()).toBe(0)

  const boardEl = container.querySelector<HTMLElement>('.galaxy-board')!
  const secondLast = regionWalls[regionWalls.length - 2]!
  const last = regionWalls[regionWalls.length - 1]!
  edge(secondLast).setPointerCapture = () => {}
  edge(last).setPointerCapture = () => {}

  // Pointerdown on the second-to-last wall: still not enclosed.
  await pointer(edge(secondLast), 'pointerdown')
  expect(shaded()).toBe(0)

  // Pointermove onto the final wall: the region closes mid-drag. Each draft
  // must be a fresh immutable snapshot so the useMemo recomputes.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => edge(last) })
  await pointer(boardEl, 'pointermove')
  expect(shaded()).toBeGreaterThan(0)

  // Move back off: draft reverts, shading clears — again mid-drag.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => edge(secondLast) })
  // The second-to-last edge was already seen, so use a fresh edge to force a
  // draft change; cancel instead to verify the draft clears.
  await pointer(boardEl, 'pointercancel')
  expect(shaded()).toBe(0)
})

it('unmarking a cell preserves a mirrored partner reassigned to a different circle', async () => {
  serveSolution()
  await mount()
  await pickMode('Ownership')

  // Select centre 1, mark cell 0 — cell 0 and its partner both get centre 1.
  await click(centre(1))
  await click(cell(0))
  const firstMark = readGalaxyProgress(board)!.notes!.cells
  expect(firstMark).toHaveLength(2)
  const partner = firstMark.find(([cell]) => cell !== 0)![0]

  // Reassign the partner to centre 2 by selecting centre 2 and tapping it.
  await click(centre(1)) // re-pins centre 1; the selection is kept
  await click(centre(2)) // switch the selection to centre 2
  await click(cell(partner))
  let cells = readGalaxyProgress(board)!.notes!.cells
  expect(cells.find(([cell]) => cell === partner)?.[1]).toBe(2)
  expect(cells.find(([cell]) => cell === 0)?.[1]).toBe(1)

  // Reselect centre 1 and unmark cell 0. The partner (now centre 2) survives.
  await click(centre(2)) // re-pins centre 2; the selection is kept
  await click(centre(1)) // switch the selection back to centre 1
  await click(cell(0))
  cells = readGalaxyProgress(board)!.notes!.cells
  expect(cells.find(([cell]) => cell === 0)).toBeUndefined()
  expect(cells.find(([cell]) => cell === partner)?.[1]).toBe(2)
})

it('centre number badges appear in ownership mode and on circles with notes', async () => {
  serveSolution()
  await mount()

  // No badges in walls mode with no notes.
  expect(container.querySelectorAll('.galaxy-centre.numbered')).toHaveLength(0)

  // Ownership mode shows badges on every circle.
  await pickMode('Ownership')
  const numbered = container.querySelectorAll('.galaxy-centre.numbered')
  expect(numbered.length).toBe(board.centres.length)
  expect(numbered[0]!.getAttribute('data-centre-number')).toBe('1')

  // Back to walls mode: badges disappear when no notes exist.
  await pickMode('Walls')
  expect(container.querySelectorAll('.galaxy-centre.numbered')).toHaveLength(0)

  // Place a note for centre 1: its circle keeps a badge in walls mode.
  await pickMode('Ownership')
  await click(centre(1))
  await click(cell(0))
  await pickMode('Walls')
  const badges = container.querySelectorAll('.galaxy-centre.numbered')
  expect(badges.length).toBeGreaterThan(0)
  expect(badges[0]!.getAttribute('data-centre-number')).toBe('2')

  // The cell note carries the matching centre number.
  const note = container.querySelector('.galaxy-cell-note')!
  expect(note.getAttribute('data-centre-number')).toBe('2')
})

it('cross out and erase modes show mode-specific status even with a centre selected', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Mirroring around the selected circle')

  await pickMode('Cross out')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('known non-wall')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('not mirrored')

  await pickMode('Erase notes')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('erase its note')

  await pickMode('Ownership')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Tap cells to mark')

  await pickMode('Walls')
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Mirroring around the selected circle')
})

it('hovering a circle previews its symmetry guide transiently and persists nothing', async () => {
  serveSolution()
  await mount()
  const feedback = () => container.querySelector('.galaxies-feedback')?.textContent
  const before = feedback()

  // The mouse rests on centre 1: its guide previews with that circle's bounds.
  await hover(centre(1), 'pointerover')
  expect(guideBounds()).toEqual(expectedBounds(1))
  // Hover alone selects nothing, changes no text and saves nothing.
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
  expect(feedback()).toBe(before)
  expect(readGalaxyProgress(board)).toBeNull()

  // Pointer leave clears the preview immediately.
  await hover(centre(1), 'pointerout')
  expect(symmetryGuide()).toBeNull()
  expect(readGalaxyProgress(board)).toBeNull()

  // Touch pointers never hover: no phantom preview around a tap.
  await hover(centre(1), 'pointerover', 'touch')
  expect(symmetryGuide()).toBeNull()
})

it('clicking a circle pins the guide until the same circle is clicked again', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(guideBounds()).toEqual(expectedBounds(1))

  // Pointer leave does not clear a pin.
  await hover(centre(1), 'pointerover')
  await hover(centre(1), 'pointerout')
  expect(guideBounds()).toEqual(expectedBounds(1))

  // Clicking the same circle again releases pin and selection together.
  await click(centre(1))
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
})

it('hover follows the hovered circle while pinned and the pin resumes on leave', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(guideBounds()).toEqual(expectedBounds(1))

  // Hovering a different circle previews that one without moving the pin.
  await hover(centre(0), 'pointerover')
  expect(guideBounds()).toEqual(expectedBounds(0))
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  expect(centre(0).getAttribute('aria-pressed')).toBe('false')

  // Leaving restores the pinned circle's guide.
  await hover(centre(0), 'pointerout')
  expect(guideBounds()).toEqual(expectedBounds(1))
})

it('clicking a different circle pins that circle', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  await click(centre(0))
  expect(centre(0).getAttribute('aria-pressed')).toBe('true')
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
  expect(guideBounds()).toEqual(expectedBounds(0))
})

it('a cell or edge activation clears the pin but keeps the selection for mirroring and ownership', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()

  // Edge activation: pin released, wall still mirrored around centre 1.
  await click(edge('0:1'))
  expect(symmetryGuide()).toBeNull()
  expect(drawn()).toBe(2)
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')

  // Ownership mode: cell taps keep assigning to the still-selected circle,
  // and each tap releases the (already cleared) pin without deselecting.
  await pickMode('Ownership')
  await click(cell(0))
  expect(cellNotes()).toBe(2)
  expect(symmetryGuide()).toBeNull()
  await click(cell(1))
  const cells = readGalaxyProgress(board)!.notes!.cells
  expect(cells.length).toBeGreaterThan(2)
  for (const [, owner] of cells) expect(owner).toBe(1)
})

it('touch tap toggles the pin without any synthetic hover', async () => {
  serveSolution()
  await mount()
  // Touch enter/leave never preview...
  await hover(centre(1), 'pointerover', 'touch')
  expect(symmetryGuide()).toBeNull()
  // ...and neither does pointer-induced focus: a tap focuses the button,
  // but touch focus does not match :focus-visible in real browsers.
  const matches = vi.spyOn(centre(1), 'matches').mockReturnValue(false)
  await act(async () => { centre(1).focus() })
  expect(symmetryGuide()).toBeNull()
  matches.mockRestore()
  await act(async () => { centre(1).blur() })
  // A tap pins via the click.
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()
  await hover(centre(1), 'pointerout', 'touch')
  expect(symmetryGuide()).not.toBeNull()
  // A second tap releases the pin.
  await click(centre(1))
  expect(symmetryGuide()).toBeNull()
})

it('keyboard focus previews the guide and Enter toggles the pin', async () => {
  serveSolution()
  await mount()
  // Keyboard-style focus previews. Real browsers match :focus-visible for
  // keyboard focus (verified in the browser suite); jsdom's heuristic leaks
  // state between tests, so the modality signal is stubbed here.
  const matches = vi.spyOn(centre(1), 'matches').mockReturnValue(true)
  await act(async () => { centre(1).focus() })
  expect(guideBounds()).toEqual(expectedBounds(1))
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
  await act(async () => { centre(1).blur() })
  expect(symmetryGuide()).toBeNull()

  // Enter (a click) pins; blur leaves the pin in place.
  await act(async () => { centre(1).focus() })
  await click(centre(1))
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  await act(async () => { centre(1).blur() })
  expect(guideBounds()).toEqual(expectedBounds(1))
  // Activating again releases pin and selection.
  await click(centre(1))
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
  matches.mockRestore()
})

it('renders no contextual rule paragraph during play', async () => {
  serveSolution()
  await mount()
  const ruleText = 'The circle is the center of its rotational symmetry'
  // The normal mode instruction shows beneath the board.
  expect(container.querySelector('.galaxies-feedback')?.textContent).toContain('Tap or drag along edges')
  expect(container.querySelector('#galaxy-rule')).toBeNull()

  // Hovering and pinning a circle raises the guide but no contextual text.
  await hover(centre(1), 'pointerover')
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()
  expect(container.querySelector('#galaxy-rule')).toBeNull()
  const outsideHelp = [...container.querySelectorAll('p')].filter(
    p => p.textContent?.includes(ruleText) && !p.closest('details'),
  )
  expect(outsideHelp).toHaveLength(0)

  // The rules themselves survive inside the how-to-play details.
  expect(container.querySelector('details.game-help')?.textContent).toContain(ruleText)
})

it('pointer clicks outside circles dismiss the pin but keep the selection', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()

  // Inert board background (walls mode renders no cell targets): a pointer
  // click there releases the pin; selection and board are untouched.
  await pointerClick(container.querySelector<HTMLElement>('.galaxy-board')!)
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  expect(drawn()).toBe(0)

  // Toolbar control click: the pin releases and the button's own action runs.
  await click(centre(0))
  expect(symmetryGuide()).not.toBeNull()
  await pointerClick(button('Check progress'))
  expect(symmetryGuide()).toBeNull()
  expect(centre(0).getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('.game-check-result')?.textContent).toContain('No walls are drawn yet')

  // Mode picker click dismisses as well.
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()
  await pointerClick(container.querySelector<HTMLElement>('.galaxy-mode-picker')!)
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
})

it('switching circles with a pointer click moves the pin without a premature clear', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(guideBounds()).toEqual(expectedBounds(1))

  // A real pointer click on another circle: the container handler must leave
  // circle clicks to the circle's own toggle, so the guide follows the new
  // circle instead of being cleared.
  await pointerClick(centre(0))
  expect(centre(0).getAttribute('aria-pressed')).toBe('true')
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
  expect(guideBounds()).toEqual(expectedBounds(0))
})

it('keyboard-originated clicks outside circles keep the pin', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(symmetryGuide()).not.toBeNull()

  // detail 0 marks keyboard/screen-reader activation: existing semantics.
  await act(async () => {
    container.querySelector<HTMLElement>('.galaxy-board')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
  })
  expect(symmetryGuide()).not.toBeNull()
  await click(button('Check progress')) // element.click() has detail 0
  expect(symmetryGuide()).not.toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
})

it('clicking the still-selected circle after an outside click re-pins in one click', async () => {
  serveSolution()
  await mount()
  await click(centre(1))
  expect(guideBounds()).toEqual(expectedBounds(1))

  // An outside pointer click dismisses the pin but keeps the selection.
  await pointerClick(container.querySelector<HTMLElement>('.galaxy-board')!)
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')

  // One click on the still-selected circle re-pins immediately instead of
  // deselecting (the pre-fix behavior required a second click).
  await click(centre(1))
  expect(guideBounds()).toEqual(expectedBounds(1))
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')

  // Toggling the still-pinned circle off keeps the existing deselection.
  await click(centre(1))
  expect(symmetryGuide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
})
