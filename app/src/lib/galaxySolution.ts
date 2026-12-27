import { checkGalaxies, galaxySolutionWalls, type Centre, type GalaxyGrid } from '../domain/galaxies'
import { puzzleTypeOf } from '../domain/dates'

export type GalaxySolution = {
  readonly id: string
  readonly generatorVersion: number
  readonly board: { readonly size: number; readonly centres: readonly Centre[] }
  readonly solution: readonly number[]
}

type SolutionFetcher = (url: string, options?: RequestInit) => Promise<Response>
export const GALAXY_SOLUTION_CACHE_CHANGED = 'daily-puzzles:galaxy-solution-cache'
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const cacheName = () => `daily-puzzles.galaxy-solutions:${import.meta.env.BASE_URL}:v1`

export function parseGalaxySolution(value: unknown, id: string, grid: GalaxyGrid, generatorVersion = 1): GalaxySolution | null {
  if (!object(value) || puzzleTypeOf(id) !== 'galaxies' || value['id'] !== id ||
      value['generatorVersion'] !== generatorVersion ||
      !Object.keys(value).every(key => ['id', 'generatorVersion', 'board', 'solution'].includes(key))) return null
  const board = value['board']
  if (!object(board) || board['size'] !== grid.size || !Array.isArray(board['centres']) ||
      !Object.keys(board).every(key => key === 'size' || key === 'centres') ||
      board['centres'].length !== grid.centres.length ||
      !grid.centres.every((centre, index) => {
        const saved = (board['centres'] as unknown[])[index]
        return Array.isArray(saved) && saved.length === 2 && saved[0] === centre[0] && saved[1] === centre[1]
      })) return null
  const solution = value['solution']
  if (!Array.isArray(solution) || solution.length !== grid.size ** 2 ||
      !solution.every(label => typeof label === 'number' && Number.isInteger(label) && label >= 0 && label < grid.centres.length)) return null
  const size = grid.size
  for (let index = 0; index < grid.centres.length; index++) {
    const [cx, cy] = grid.centres[index]!
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (Math.abs(2 * c + 1 - cx) <= 1 && Math.abs(2 * r + 1 - cy) <= 1 && solution[r * size + c] !== index) return null
    }
  }
  const walls = galaxySolutionWalls(grid, solution as number[])
  if (!checkGalaxies(grid, walls).startsWith('Solved!')) return null
  return {
    id,
    generatorVersion,
    board: { size: grid.size, centres: grid.centres.map(([x, y]) => [x, y] as const) },
    solution: [...(solution as number[])],
  }
}

export function galaxySolutionUrl(id: string): string {
  return `${import.meta.env.BASE_URL}solutions/galaxies/${id}.json`
}

export class GalaxySolutionUnavailableError extends Error {
  constructor() {
    super('Could not load a verified Galaxies solution. Connect to the internet and try again.')
    this.name = 'GalaxySolutionUnavailableError'
  }
}

async function parsed(response: Response | undefined, id: string, grid: GalaxyGrid, generatorVersion: number): Promise<GalaxySolution | null> {
  if (!response?.ok) return null
  try { return parseGalaxySolution(await response.clone().json(), id, grid, generatorVersion) } catch { return null }
}

function notify(id: string, saved: boolean): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(GALAXY_SOLUTION_CACHE_CHANGED, { detail: { id, saved } }))
}

function versionAndFetcher(generatorVersion: number | SolutionFetcher, fetcher: SolutionFetcher): [number, SolutionFetcher] {
  return typeof generatorVersion === 'function' ? [1, generatorVersion] : [generatorVersion, fetcher]
}

export async function readCachedGalaxySolution(id: string, grid: GalaxyGrid, generatorVersion: number | SolutionFetcher = 1): Promise<GalaxySolution | null> {
  const [version] = versionAndFetcher(generatorVersion, fetch)
  try {
    if (typeof caches === 'undefined') return null
    const storage = await caches.open(cacheName())
    return parsed(await storage.match(galaxySolutionUrl(id)), id, grid, version)
  } catch { return null }
}

/** A validated witness is immutable for its board, so an offline copy is sufficient. */
export async function loadGalaxySolution(
  id: string,
  grid: GalaxyGrid,
  generatorVersion: number | SolutionFetcher = 1,
  fetcher: SolutionFetcher = fetch,
): Promise<GalaxySolution> {
  const [version, get] = versionAndFetcher(generatorVersion, fetcher)
  if (puzzleTypeOf(id) !== 'galaxies') throw new GalaxySolutionUnavailableError()
  const url = galaxySolutionUrl(id)
  let storage: Cache | null = null
  try {
    if (typeof caches !== 'undefined') {
      storage = await caches.open(cacheName())
      const cached = await parsed(await storage.match(url), id, grid, version)
      if (cached) { notify(id, true); return cached }
    }
  } catch { /* Online reveal remains available when storage is blocked. */ }
  try {
    const response = await get(url, { signal: AbortSignal.timeout(8_000) })
    const solution = await parsed(response, id, grid, version)
    if (solution) {
      let saved = false
      try { if (storage) { await storage.put(url, response); saved = true } } catch { /* The fetched solution still works this visit. */ }
      notify(id, saved)
      return solution
    }
  } catch { /* Network and invalid-response failures share the retry path. */ }
  notify(id, false)
  throw new GalaxySolutionUnavailableError()
}
