/**
 * Loading and archive discovery for committed puzzle files.
 *
 * The app is a static site: every puzzle is a JSON file under `public/puzzles/`
 * that the daily pipeline (M8) commits. The archive uses a generated metadata
 * index when available and probes the requested window as a fallback.
 */

import { PUZZLE_TYPES } from '../domain/board'
import { PUZZLE_DOWNLOAD_FAILED } from './offline'
import { isPuzzleId, previousPuzzleIds, puzzleIdFor, puzzleIdsForDay } from '../domain/dates'
import { isEnclosurePuzzle, isGalaxyPuzzle, parsePuzzle, type Puzzle } from '../domain/puzzle'
import { loadEnclosureSolution } from './enclosureSolution'
import { loadGalaxySolution } from './galaxySolution'

export const ARCHIVE_WINDOW_DAYS = 7

export type Fetcher = (url: string) => Promise<Response>

export class PuzzleNotFoundError extends Error {
  readonly puzzleId: string

  constructor(puzzleId: string) {
    super(`no puzzle for ${puzzleId}`)
    this.name = 'PuzzleNotFoundError'
    this.puzzleId = puzzleId
  }
}

/**
 * The file exists but is not a valid puzzle: unparseable JSON on the static
 * host, a body that fails schema validation, or a valid puzzle carrying a
 * different id than the URL asked for. Reported distinctly from
 * {@link PuzzleNotFoundError} because the remedy differs — a missing day is
 * expected history, a corrupted file is a deployment fault worth naming.
 */
export class PuzzleCorruptError extends Error {
  readonly puzzleId: string

  constructor(puzzleId: string) {
    super(`the puzzle file for ${puzzleId} is corrupted`)
    this.name = 'PuzzleCorruptError'
    this.puzzleId = puzzleId
  }
}

export function puzzleUrl(id: string): string {
  return `${import.meta.env.BASE_URL}puzzles/${id}.json`
}

/**
 * Fetch and validate one puzzle file, or `null` when the day has none.
 *
 * `response.ok` cannot be trusted on its own. A dev or preview server has no
 * 404 for an unknown path under `public/`: it answers with the SPA shell, 200
 * and `text/html`. Both of the caller's failure modes hinge on telling a real
 * puzzle from that shell, so the body itself has to be the evidence.
 */
export class PuzzleUnavailableError extends Error {
  constructor() {
    super('This puzzle is not saved on this device. Connect to the internet and try again.')
    this.name = 'PuzzleUnavailableError'
  }
}

const DOWNLOAD_CACHE = `daily-puzzles.puzzles:${import.meta.env.BASE_URL}:v1`

async function cacheSolution(puzzle: Puzzle, fetcher: Fetcher): Promise<void> {
  try {
    if (isEnclosurePuzzle(puzzle)) await loadEnclosureSolution(puzzle.id, puzzle.board, fetcher)
    else if (isGalaxyPuzzle(puzzle)) await loadGalaxySolution(puzzle.id, puzzle.board, puzzle.generatorVersion, fetcher)
  } catch { /* An unavailable witness must not prevent playing its puzzle. */ }
}

async function parsedResponse(id: string, response: Response): Promise<Puzzle | null> {
  if (!response.ok) return null
  let data: unknown
  try {
    data = await response.clone().json()
  } catch {
    // A dev or preview server has no 404 under `public/`: an unknown path gets
    // the SPA shell at 200 with an HTML content type — that is a missing file.
    // On the static host a 200 whose body is not JSON is a corrupted file.
    if ((response.headers.get('content-type') ?? '').includes('html')) return null
    throw new PuzzleCorruptError(id)
  }
  try {
    const puzzle = parsePuzzle(data)
    if (puzzle.id !== id) throw new PuzzleCorruptError(id)
    return puzzle
  } catch (error) {
    throw error instanceof PuzzleCorruptError ? error : new PuzzleCorruptError(id)
  }
}

/** IDs already saved in this app's puzzle cache, without making network requests. */
export async function downloadedPuzzleIds(): Promise<readonly string[]> {
  if (typeof caches === 'undefined') return []
  try {
    const requests = await (await caches.open(DOWNLOAD_CACHE)).keys()
    const prefix = `${import.meta.env.BASE_URL}puzzles/`
    return requests.flatMap((request) => {
      const pathname = new URL(request.url).pathname
      if (!pathname.startsWith(prefix) || !pathname.endsWith('.json')) return []
      const id = pathname.slice(prefix.length, -'.json'.length)
      return isPuzzleId(id) && pathname === puzzleUrl(id) ? [id] : []
    })
  } catch { return [] }
}

/** Read and validate a previously downloaded puzzle without attempting a fetch. */
export async function readDownloadedPuzzle(id: string): Promise<Puzzle | null> {
  if (!isPuzzleId(id) || typeof caches === 'undefined') return null
  try {
    const response = await (await caches.open(DOWNLOAD_CACHE)).match(puzzleUrl(id))
    return response ? await parsedResponse(id, response) : null
  } catch { return null }
}

async function fetchPuzzle(id: string, fetcher: Fetcher): Promise<Puzzle | null> {
  if (!isPuzzleId(id)) return null
  const url = puzzleUrl(id)
  let unavailable = false
  let corrupt = false
  try {
    const response = await fetcher(url)
    const puzzle = await parsedResponse(id, response)
    if (puzzle !== null) {
      try {
        await (await caches.open(DOWNLOAD_CACHE)).put(url, response)
      } catch {
        // Keep online play usable, but do not promise this board is saved.
        if (typeof window !== 'undefined') window.dispatchEvent(new Event(PUZZLE_DOWNLOAD_FAILED))
      }
      void cacheSolution(puzzle, fetcher)
      return puzzle
    }
    unavailable = !response.ok && response.status !== 404
  } catch (error) {
    // A corrupted response still falls back to a validated download; only
    // when no good copy exists does it surface as PuzzleCorruptError below.
    if (error instanceof PuzzleCorruptError) corrupt = true
    else unavailable = true
  }
  try {
    if (typeof caches !== 'undefined') {
      const saved = await (await caches.open(DOWNLOAD_CACHE)).match(url)
      if (saved) {
        const puzzle = await parsedResponse(id, saved)
        if (puzzle !== null) { void cacheSolution(puzzle, fetcher); return puzzle }
      }
    }
  } catch { /* Missing, blocked or invalid storage is the same as no saved download. */ }
  if (unavailable) throw new PuzzleUnavailableError()
  if (corrupt) throw new PuzzleCorruptError(id)
  return null
}

/** One id asked for, and the puzzle behind it if the day has one published. */
export type ProbedPuzzle = {
  readonly id: string
  readonly puzzle: Puzzle | null
  readonly unavailable?: boolean
  readonly corrupt?: boolean
}

/**
 * Ask for several puzzles at once, reporting a miss as an absent entry rather
 * than a rejection. Never rejects.
 *
 * The chooser needs this because "today" is not guaranteed to be complete: a
 * companion can be missing on a day the Queens board is already out, and a
 * rejection there would take the whole page down over one absent file.
 *
 * Never rejecting is the whole point, and it has to be per probe rather than
 * around the group. `Promise.all` rejects on the first failure and throws away
 * the results already in hand, so a request that fails at the network layer --
 * offline, blocked, a transient 5xx -- would report the *other* puzzle as
 * unpublished too. One unreachable file would take out a board that had already
 * loaded perfectly. Caught per probe, a failure costs exactly the card it
 * belongs to and no more.
 */
export async function probePuzzles(
  ids: readonly string[],
  fetcher: Fetcher = fetch,
): Promise<readonly ProbedPuzzle[]> {
  return Promise.all(
    ids.map(async (id): Promise<ProbedPuzzle> => {
      try {
        return { id, puzzle: await fetchPuzzle(id, fetcher) }
      } catch (error) {
        return {
          id,
          puzzle: null,
          ...(error instanceof PuzzleUnavailableError ? { unavailable: true } : {}),
          ...(error instanceof PuzzleCorruptError ? { corrupt: true } : {}),
        }
      }
    }),
  )
}

/** Load a validated network/download response, distinguishing absence from an unavailable download. */
export async function loadPuzzle(id: string, fetcher: Fetcher = fetch): Promise<Puzzle> {
  if (!isPuzzleId(id)) throw new PuzzleNotFoundError(id)
  const puzzle = await fetchPuzzle(id, fetcher)
  if (puzzle === null) throw new PuzzleNotFoundError(id)
  return puzzle
}

/** A puzzle that is actually published, with the family and band its file declares. */
export type PublishedPuzzle = {
  readonly id: string
  readonly type: Puzzle['puzzleType']
  /** Null for files published before the weekly ramp, which record no band. */
  readonly difficulty: Puzzle['difficulty']
  readonly width?: number
  readonly height?: number
}

/**
 * Discover one bounded window, newest first. Probe every family's slots: a
 * valid file can declare a different family from its filename. The archive
 * selects from parsed types after discovery and reuses the results on switching.
 *
 * `olderDays` shifts the window back in whole days, so page two probes days
 * 7–13 without re-probing the first page. It has to be a non-negative safe
 * integer; malformed values fall back to the latest window.
 */
export async function listPublishedPuzzles(
  todayId: string,
  fetcher: Fetcher = fetch,
  olderDays = 0,
  windowDays = ARCHIVE_WINDOW_DAYS,
): Promise<readonly PublishedPuzzle[]> {
  const offset = Number.isSafeInteger(olderDays) && olderDays > 0 ? olderDays : 0
  const count = Number.isSafeInteger(windowDays) && windowDays > 0 && windowDays <= 30 ? windowDays : ARCHIVE_WINDOW_DAYS
  // Queued legacy boards remain accessible even after the daily slots change.
  const candidates = previousPuzzleIds(todayId, count, offset)
    .flatMap((day) =>
      [...new Set([...puzzleIdsForDay(day), puzzleIdFor(day, 'train-tracks')])],
    )
  const results = await Promise.allSettled(
    candidates.map(async (id) => ({ id, puzzle: await fetchPuzzle(id, fetcher) })),
  )
  return results.flatMap((result) =>
    result.status === 'fulfilled' && result.value.puzzle !== null
      ? [
          {
            id: result.value.id,
            type: result.value.puzzle.puzzleType,
            difficulty: result.value.puzzle.difficulty,
            width: result.value.puzzle.board.width,
            height: result.value.puzzle.board.height,
          },
        ]
      : [],
  )
}

/** One family's published puzzles, in the order they were listed. */
export type PublishedGroup = {
  readonly type: Puzzle['puzzleType']
  readonly puzzles: readonly PublishedPuzzle[]
}

/**
 * Group published puzzles under the family each file declares.
 *
 * A flat list of dates mixed the families together, which left the date as the
 * only thing to tell a Queens board from its companion on a day when both are
 * present. Naming the family once per run of dates moves that job to the heading
 * and lets each row be the date and its band alone.
 *
 * Groups come out in `PUZZLE_TYPES` order, not in the order they were first seen
 * in, so the page reads the way the app declares its families and a third family
 * lands where it was declared rather than wherever its oldest puzzle happened to
 * fall. A family with nothing published in the window is left out: an empty
 * heading under a game the player cannot yet play is noise.
 *
 * Grouping reads the same `type` field the files declare, so a mislabelled file
 * is filed as what it is rather than as what its name promised.
 */
export function groupPublishedPuzzles(
  puzzles: readonly PublishedPuzzle[],
): readonly PublishedGroup[] {
  const byType = new Map<Puzzle['puzzleType'], PublishedPuzzle[]>()
  for (const puzzle of puzzles) {
    const bucket = byType.get(puzzle.type)
    if (bucket === undefined) byType.set(puzzle.type, [puzzle])
    else bucket.push(puzzle)
  }
  return PUZZLE_TYPES.filter((type) => byType.has(type)).map((type) => ({
    type,
    puzzles: byType.get(type) ?? [],
  }))
}
