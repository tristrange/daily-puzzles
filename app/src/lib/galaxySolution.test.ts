import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GalaxyGrid } from '../domain/galaxies'
import {
  GALAXY_SOLUTION_CACHE_CHANGED,
  GalaxySolutionUnavailableError,
  galaxySolutionUrl,
  loadGalaxySolution,
  parseGalaxySolution,
  readCachedGalaxySolution,
} from './galaxySolution'

const id = '2027-01-04-galaxies'
const centres = [[11, 1], [6, 3], [10, 3], [2, 6], [13, 6], [7, 10], [5, 11], [11, 11], [1, 12]] as const
const grid = new GalaxyGrid(id, 7, centres)
const solution = [3, 1, 1, 1, 2, 0, 4, 3, 3, 1, 1, 2, 2, 4, 3, 3, 1, 1, 1, 2, 4, 3, 3, 5, 5, 5, 5, 4, 3, 3, 5, 5, 7, 7, 4, 8, 3, 6, 5, 5, 7, 4, 8, 5, 5, 5, 5, 7, 7]
const raw = { id, generatorVersion: 1, board: { size: 7, centres }, solution }
const saved = new Map<string, Response>()
const cache = {
  match: vi.fn(async (url: string) => saved.get(url)?.clone()),
  put: vi.fn(async (url: string, response: Response) => { saved.set(url, response.clone()) }),
}
beforeEach(() => {
  saved.clear()
  cache.match.mockClear(); cache.put.mockClear()
  vi.stubGlobal('caches', { open: vi.fn(async () => cache) })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('Galaxies solution validation', () => {
  it('accepts a unique partition bound to this exact board and version', () => {
    expect(parseGalaxySolution(raw, id, grid)).toEqual(raw)
  })

  it.each([
    null,
    [],
    { ...raw, id: '2027-01-05-galaxies' },
    { ...raw, generatorVersion: 2 },
    { ...raw, extra: true },
    { ...raw, board: { size: 9, centres } },
    { ...raw, board: { size: 7, centres: centres.slice(1) } },
    { ...raw, board: { size: 7, centres: [[11, 1]] } },
    { ...raw, board: { size: 7, centres, extra: 1 } },
    { ...raw, solution: solution.slice(1) },
    { ...raw, solution: [...solution.slice(0, -1), 9] },
    { ...raw, solution: [...solution.slice(0, -1), -1] },
    { ...raw, solution: solution.map(value => value + 0.5) },
    { ...raw, solution: solution.map(() => 0) },
    { ...raw, solution: solution.map((value, index) => index === 4 ? 0 : value) },
  ])('rejects malformed, mismatched or unsolved assets: %j', (value) => {
    expect(parseGalaxySolution(value, id, grid)).toBeNull()
  })

  it('requires a Galaxies puzzle id', () => {
    expect(parseGalaxySolution(raw, '2027-01-04', grid)).toBeNull()
    expect(parseGalaxySolution({ ...raw, id: '2027-01-04' }, '2027-01-04', grid)).toBeNull()
  })
})

describe('Galaxies solution downloads', () => {
  it('validates and caches the response for later offline hints and checks', async () => {
    const fetcher = vi.fn(async (_url: string) => new Response(JSON.stringify(raw)))
    expect(await loadGalaxySolution(id, grid, fetcher)).toEqual(raw)
    expect(fetcher.mock.calls[0]?.[0]).toBe(galaxySolutionUrl(id))
    const offline = vi.fn(async (): Promise<Response> => { throw Error('offline') })
    expect(await loadGalaxySolution(id, grid, offline)).toEqual(raw)
    expect(offline).not.toHaveBeenCalled()
    expect(await readCachedGalaxySolution(id, grid)).toEqual(raw)
  })

  it('rejects a non-Galaxies id without fetching', async () => {
    const fetcher = vi.fn(async (_url: string) => new Response(JSON.stringify(raw)))
    await expect(loadGalaxySolution('2027-01-04', grid, fetcher)).rejects.toBeInstanceOf(GalaxySolutionUnavailableError)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    () => new Response('<html>SPA shell</html>'),
    () => new Response('missing', { status: 404 }),
    () => new Response(JSON.stringify({ ...raw, solution: raw.solution.map(() => 0) })),
    () => new Response(JSON.stringify({ ...raw, generatorVersion: 2 })),
  ])('never caches or displays an invalid download', async response => {
    await expect(loadGalaxySolution(id, grid, async () => response())).rejects.toBeInstanceOf(GalaxySolutionUnavailableError)
    expect(saved.size).toBe(0)
  })

  it('does not trust a stale or invalid cached asset', async () => {
    saved.set(galaxySolutionUrl(id), new Response(JSON.stringify({ ...raw, board: { ...raw.board, size: 9 } })))
    await expect(loadGalaxySolution(id, grid, async () => { throw new Error('offline') })).rejects.toBeInstanceOf(GalaxySolutionUnavailableError)
  })

  it('can fetch online when cache storage is blocked', async () => {
    vi.stubGlobal('caches', { open: async () => { throw new Error('blocked') } })
    expect(await loadGalaxySolution(id, grid, async () => new Response(JSON.stringify(raw)))).toEqual(raw)
  })

  it('reports a failed offline save while allowing the current fetch, then reports recovery', async () => {
    vi.stubGlobal('window', new EventTarget())
    const events: unknown[] = []
    window.addEventListener(GALAXY_SOLUTION_CACHE_CHANGED, event => {
      if (event instanceof CustomEvent) events.push(event.detail)
    })
    cache.put.mockRejectedValueOnce(new Error('quota'))
    const fetcher = async () => new Response(JSON.stringify(raw))
    expect(await loadGalaxySolution(id, grid, fetcher)).toEqual(raw)
    expect(events).toContainEqual({ id, saved: false })
    expect(saved.size).toBe(0)
    await loadGalaxySolution(id, grid, fetcher)
    expect(events).toContainEqual({ id, saved: true })
    expect(saved.size).toBe(1)
  })

  it('uses the app base path for solution URLs and caches', async () => {
    vi.stubEnv('BASE_URL', '/daily-puzzles/')
    const fetcher = vi.fn(async (_url: string) => new Response(JSON.stringify(raw)))
    await loadGalaxySolution(id, grid, fetcher)
    expect(galaxySolutionUrl(id)).toBe('/daily-puzzles/solutions/galaxies/2027-01-04-galaxies.json')
    expect(caches.open).toHaveBeenCalledWith('daily-puzzles.galaxy-solutions:/daily-puzzles/:v1')
  })
})
