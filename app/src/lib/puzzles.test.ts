import { describe, expect, it } from 'vitest'
import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { marksBoard } from '../domain/helpers'
import small from '../../../conformance/id-cases/tracks-small.accept.json'
import medium from '../../../conformance/id-cases/tracks-medium.accept.json'
import large from '../../../conformance/id-cases/tracks-large.accept.json'
import words from '../../../conformance/word-paths/2026-10-14-words.json'
import legacy from '../../public/puzzles/2026-10-16-tracks.json'

import type { DifficultyBand } from '../domain/puzzle'
import {
  ARCHIVE_WINDOW_DAYS,
  PuzzleCorruptError,
  PuzzleNotFoundError,
  groupPublishedPuzzles,
  listPublishedPuzzles,
  loadPuzzle,
  probePuzzles,
  puzzleUrl,
  type PublishedPuzzle,
} from './puzzles'

/**
 * A minimal committed puzzle file, shaped for the id given.
 *
 * No `difficulty` by default, which is what every file published before the
 * weekly ramp looks like. Pass one to model a ramped file.
 */
function puzzleBody(id: string, difficulty?: number) {
  const star = id.endsWith('-star')
  return {
    id,
    type: star ? 'star-battle' : 'queens',
    seed: 1,
    generatorVersion: 1,
    board: {
      size: 3,
      regions: [0, 0, 1, 0, 1, 1, 0, 0, 2],
      ...(star ? { regionCapacity: [1, 1, 1] } : {}),
    },
    ...(difficulty === undefined ? {} : { difficulty }),
  }
}

/** A day with a puzzle, as a static host serves it. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * A day with no puzzle, as a dev or preview server actually answers it: there is
 * no 404 for an unknown path under `public/`, only the SPA shell at 200. Modelled
 * with a real `Response` so that `json()` really throws the way the browser's
 * does, rather than a hand-rolled stub that quietly returns something valid.
 */
const SPA_SHELL = '<!doctype html><html lang="en"><head><script type="module" src="/assets/index.js"></script></head><body></body></html>'

function spaShellResponse(): Response {
  return new Response(SPA_SHELL, { status: 200, headers: { 'content-type': 'text/html' } })
}

/** Serves the given ids as puzzles and the SPA shell for everything else. */
function fetcherFor(published: readonly string[]) {
  return async (url: string) => {
    const id = url.split('/').at(-1)?.replace('.json', '') ?? ''
    return published.includes(id) ? jsonResponse(puzzleBody(id)) : spaShellResponse()
  }
}

describe('puzzleUrl', () => {
  it('points at the committed puzzle file', () => {
    expect(puzzleUrl('2026-09-30')).toContain('/puzzles/2026-09-30.json')
  })
})

describe('loadPuzzle', () => {
  it('rejects a valid Small response returned for a Large route as corrupted', async () => {
    await expect(loadPuzzle(large.id, async () => jsonResponse(small))).rejects.toBeInstanceOf(PuzzleCorruptError)
  })
  const starBattle = {
    id: '2026-10-04',
    type: 'star-battle',
    seed: 894026858,
    generatorVersion: 2,
    board: {
      size: 8,
      regions: [
        0, 0, 0, 0, 0, 0, 0, 1,
        0, 0, 0, 2, 1, 1, 1, 1,
        2, 2, 2, 2, 2, 3, 3, 1,
        4, 4, 4, 2, 3, 3, 3, 3,
        4, 4, 4, 4, 4, 4, 5, 3,
        4, 4, 4, 5, 5, 5, 5, 5,
        6, 6, 6, 5, 5, 5, 5, 5,
        6, 6, 6, 7, 7, 7, 7, 5,
      ],
      regionCapacity: [2, 2, 2, 2, 2, 2, 2, 2],
    },
  }

  it('fetches, parses and validates a puzzle file', async () => {
    const fetcher = async () => jsonResponse(puzzleBody('2026-09-30'))
    const puzzle = await loadPuzzle('2026-09-30', fetcher)
    expect(puzzle.id).toBe('2026-09-30')
    expect(marksBoard(puzzle).size).toBe(3)
  })

  it('loads a star battle file with its region capacities', async () => {
    const fetcher = async () => jsonResponse(starBattle)
    const puzzle = await loadPuzzle('2026-10-04', fetcher)
    expect(puzzle.puzzleType).toBe('star-battle')
    expect(marksBoard(puzzle).regionCapacity).toEqual([2, 2, 2, 2, 2, 2, 2, 2])
  })

  it('rejects ids that are not calendar dates', async () => {
    await expect(loadPuzzle('not-a-date', fetch)).rejects.toBeInstanceOf(PuzzleNotFoundError)
  })

  it('raises PuzzleNotFoundError for missing files', async () => {
    const fetcher = async () => jsonResponse(puzzleBody('2026-09-30'), 404)
    await expect(loadPuzzle('2026-09-30', fetcher)).rejects.toBeInstanceOf(
      PuzzleNotFoundError,
    )
  })

  it('raises PuzzleNotFoundError when the server answers with the SPA shell', async () => {
    // Without this, a missing day reaches the user as "Something went wrong
    // loading that puzzle." instead of the accurate "no puzzle for <date>".
    const fetcher = async () => spaShellResponse()
    await expect(loadPuzzle('2026-09-20', fetcher)).rejects.toBeInstanceOf(
      PuzzleNotFoundError,
    )
  })

  it('raises PuzzleCorruptError for a file that no longer validates', async () => {
    const fetcher = async () => jsonResponse({ id: '2026-09-20', type: 'nope' })
    await expect(loadPuzzle('2026-09-20', fetcher)).rejects.toBeInstanceOf(
      PuzzleCorruptError,
    )
  })

  it('raises PuzzleCorruptError for a 200 body that is not JSON on a static host', async () => {
    const fetcher = async () =>
      new Response('not json at all', { status: 200, headers: { 'content-type': 'application/octet-stream' } })
    await expect(loadPuzzle('2026-09-20', fetcher)).rejects.toBeInstanceOf(PuzzleCorruptError)
  })

  it('still treats an HTML 200 as a missing file, not a corrupted one', async () => {
    const fetcher = async () => spaShellResponse()
    await expect(loadPuzzle('2026-09-20', fetcher)).rejects.toBeInstanceOf(PuzzleNotFoundError)
  })

  it('reports a corrupted probe distinctly in probePuzzles', async () => {
    const [hit, missing, corrupt] = await probePuzzles(
      ['2026-09-30', '2026-09-29', '2026-09-28'],
      async (url) => {
        if (url.endsWith('/2026-09-30.json')) return jsonResponse(puzzleBody('2026-09-30'))
        if (url.endsWith('/2026-09-28.json')) return jsonResponse({ id: '2026-09-28', type: 'nope' })
        return spaShellResponse()
      },
    )
    expect(hit?.puzzle?.id).toBe('2026-09-30')
    expect(missing).toMatchObject({ id: '2026-09-29', puzzle: null })
    expect(corrupt).toMatchObject({ id: '2026-09-28', puzzle: null, corrupt: true })
  })
})

describe('listPublishedPuzzles', () => {
  it('discovers all three daily boards with dimensions in one family', async () => {
    const fixtures = [small, medium, large]
    const found = await listPublishedPuzzles('2026-10-17', async (url) => {
      const data = fixtures.find((fixture) => url.endsWith(`/${fixture.id}.json`))
      return data ? jsonResponse(data) : spaShellResponse()
    })
    expect(found.map((puzzle) => [puzzle.id, puzzle.width, puzzle.height])).toEqual([
      [small.id, 8, 8], [medium.id, 10, 10], [large.id, 12, 12],
    ])
    expect(groupPublishedPuzzles(found)).toHaveLength(1)
  })
  it('keeps queued legacy boards discoverable beside the three daily sizes', async () => {
    const fixtures = [legacy, ...[small, medium, large].map(data => ({
      ...data, id: data.id.replace('2026-10-17', '2026-10-16'),
    }))]
    const requests: string[] = []
    const found = await listPublishedPuzzles('2026-10-16', async (url) => {
      requests.push(url)
      const data = fixtures.find(fixture => url.endsWith(`/${fixture.id}.json`))
      return data ? jsonResponse(data) : spaShellResponse()
    })
    expect(found.map(puzzle => puzzle.id)).toEqual([
      '2026-10-16-tracks-small', '2026-10-16-tracks-medium',
      '2026-10-16-tracks-large', '2026-10-16-tracks',
    ])
    expect(new Set(requests).size).toBe(requests.length)
    expect(groupPublishedPuzzles(found)).toHaveLength(1)
  })
  const published = ['2026-10-03', '2026-10-01', '2026-09-28']
  const queens = published.map((id) => ({ id, type: 'queens', difficulty: null, width: 3, height: 3 }))

  it('returns only days with a puzzle file, newest first', async () => {
    const found = await listPublishedPuzzles('2026-10-03', fetcherFor(published))
    expect(found).toEqual(queens)
  })

  it('reports the family the file declares, not the one its id suggests', async () => {
    // A file committed with a companion's name but the wrong family must show up
    // as what it is, or the archive would mislabel it.
    const mislabelled = async (url: string) => {
      const id = url.split('/').at(-1)?.replace('.json', '') ?? ''
      return id === '2026-10-03-star'
        ? jsonResponse({ ...puzzleBody(id), type: 'queens', regionCapacity: undefined })
        : spaShellResponse()
    }

    const found = await listPublishedPuzzles('2026-10-03', mislabelled)

    expect(found).toEqual([{ id: '2026-10-03-star', type: 'queens', difficulty: null, width: 3, height: 3 }])
  })

  it('probes a bounded recent window', async () => {
    const probes: string[] = []
    const probeFetcher = async (url: string) => {
      probes.push(url.split('/').at(-1) ?? '')
      return spaShellResponse()
    }
    await listPublishedPuzzles('2026-10-03', probeFetcher)
    // Each day has 15 daily slots plus the original Train Tracks board.
    expect(probes).toHaveLength(ARCHIVE_WINDOW_DAYS * 16)
    expect(probes).toContain('2026-10-03.json')
    expect(probes).toContain('2026-10-03-star.json')
    expect(probes).toContain('2026-09-27-trio.json')
    expect(probes).not.toContain('2026-09-26-trio.json')
  })

  it('probes an older window on demand without re-probing the first', async () => {
    const probes: string[] = []
    const olderFetcher = async (url: string) => {
      const id = url.split('/').at(-1)?.replace('.json', '') ?? ''
      probes.push(id)
      return id === '2026-09-26' ? jsonResponse(puzzleBody(id)) : spaShellResponse()
    }

    const found = await listPublishedPuzzles('2026-10-03', olderFetcher, ARCHIVE_WINDOW_DAYS)

    expect(found).toEqual([{ id: '2026-09-26', type: 'queens', difficulty: null, width: 3, height: 3 }])
    expect(probes).toContain('2026-09-26')
    expect(probes).not.toContain('2026-10-03')
    expect(probes).not.toContain('2026-09-27')
    expect(probes).toContain('2026-09-20')
    expect(probes).not.toContain('2026-09-19')
  })

  it('lists both puzzles of a day, the Queens one first', async () => {
    const both = ['2026-10-03', '2026-10-03-star', '2026-10-02']

    const found = await listPublishedPuzzles('2026-10-03', fetcherFor(both))

    expect(found).toEqual([
      { id: '2026-10-03', type: 'queens', difficulty: null, width: 3, height: 3 },
      { id: '2026-10-03-star', type: 'star-battle', difficulty: null, width: 3, height: 3 },
      { id: '2026-10-02', type: 'queens', difficulty: null, width: 3, height: 3 },
    ])
  })

  it('omits a companion that has not been published', async () => {
    // Days before companions existed have only the Queens puzzle, so the missing
    // one must be absent from the listing rather than listed as broken.
    const found = await listPublishedPuzzles('2026-10-03', fetcherFor(['2026-10-03']))

    expect(found).toEqual([{ id: '2026-10-03', type: 'queens', difficulty: null, width: 3, height: 3 }])
  })

  it('ignores days that answer 200 with the SPA shell rather than a puzzle', async () => {
    // The bug this file exists for: every day in the window "responds", so
    // `response.ok` alone listed a month of days that do not exist.
    let answeredOk = 0
    const countingFetcher = async (url: string) => {
      const response = await fetcherFor(published)(url)
      if (response.ok) answeredOk += 1
      return response
    }
    const found = await listPublishedPuzzles('2026-10-03', countingFetcher)
    expect(answeredOk).toBe(ARCHIVE_WINDOW_DAYS * 16)
    expect(found).toEqual(queens)
  })

  it('ignores a day whose file no longer validates', async () => {
    const broken = async (url: string) => {
      const id = url.split('/').at(-1)?.replace('.json', '') ?? ''
      return id === '2026-10-01'
        ? jsonResponse({ id, type: 'nope' })
        : fetcherFor(published)(url)
    }
    const found = await listPublishedPuzzles('2026-10-03', broken)
    expect(found).toEqual([
      { id: '2026-10-03', type: 'queens', difficulty: null, width: 3, height: 3 },
      { id: '2026-09-28', type: 'queens', difficulty: null, width: 3, height: 3 },
    ])
  })

  it('returns nothing when no day has a puzzle', async () => {
    expect(await listPublishedPuzzles('2026-10-03', fetcherFor([]))).toEqual([])
  })
})

describe('probePuzzles', () => {
  it('returns the puzzle behind each id it can reach', async () => {
    const probes = await probePuzzles(['2026-10-01', '2026-10-01-star'], fetcherFor(['2026-10-01', '2026-10-01-star']))
    expect(probes.map((probe) => probe.puzzle?.puzzleType)).toEqual(['queens', 'star-battle'])
  })

  it('reports an absent id as null instead of rejecting', async () => {
    // A day mid-publish has its Queens board out and no companion yet.
    const probes = await probePuzzles(['2026-10-01', '2026-10-01-star'], fetcherFor(['2026-10-01']))
    expect(probes).toHaveLength(2)
    expect(probes[0]?.puzzle?.puzzleType).toBe('queens')
    expect(probes[1]).toEqual({ id: '2026-10-01-star', puzzle: null })
  })

  it('keeps every id in the order asked, so the chooser shows both families', async () => {
    const probes = await probePuzzles(['2026-10-01-star', '2026-10-01'], fetcherFor([]))
    expect(probes.map((probe) => probe.id)).toEqual(['2026-10-01-star', '2026-10-01'])
    expect(probes.every((probe) => probe.puzzle === null)).toBe(true)
  })

  it('keeps the other probe when one request fails at the network layer', async () => {
    // `Promise.all` would reject here and throw away the board that had already
    // loaded, reporting both cards as unpublished over one unreachable file.
    const flaky = async (url: string) => {
      if (url.includes('-star.json')) throw new TypeError('Failed to fetch')
      return fetcherFor(['2026-10-01'])(url)
    }
    const probes = await probePuzzles(['2026-10-01', '2026-10-01-star'], flaky)
    expect(probes[0]?.puzzle?.puzzleType).toBe('queens')
    expect(probes[1]).toEqual({ id: '2026-10-01-star', puzzle: null, unavailable: true })
  })

  it('does not reject when every request fails', async () => {
    const allDown = async () => {
      throw new TypeError('Failed to fetch')
    }
    const probes = await probePuzzles(['2026-10-01', '2026-10-01-star'], allDown)
    expect(probes.every((probe) => probe.puzzle === null)).toBe(true)
  })

  it('treats a puzzle file that no longer validates as absent', async () => {
    const broken = async (url: string) =>
      url.includes('2026-10-01.json') ? jsonResponse({ id: '2026-10-01', type: 'nope' }) : spaShellResponse()
    const probes = await probePuzzles(['2026-10-01', '2026-10-01-star'], broken)
    expect(probes.map((probe) => probe.puzzle)).toEqual([null, null])
  })
})

describe('groupPublishedPuzzles', () => {
  /** A published entry with the given family and day. */
  const entry = (
    id: string,
    type: PuzzleType,
    difficulty: DifficultyBand | null = null,
  ): PublishedPuzzle => ({ id, type, difficulty })

  it('puts each family under its own heading', () => {
    // The whole point of the change: a date no longer has to carry the family,
    // so two puzzles from the same day land in different lists.
    const groups = groupPublishedPuzzles([
      entry('2026-10-03', 'queens'),
      entry('2026-10-03-star', 'star-battle'),
    ])
    expect(groups.map((group) => group.type)).toEqual(['queens', 'star-battle'])
    expect(groups[0]?.puzzles.map((puzzle) => puzzle.id)).toEqual(['2026-10-03'])
    expect(groups[1]?.puzzles.map((puzzle) => puzzle.id)).toEqual(['2026-10-03-star'])
  })

  it('orders the groups by the declared family order, not by first seen', () => {
    // A player scrolling a window that opens on a companion day should still meet
    // the games in the order the app declares them, and a third family added to
    // `PUZZLE_TYPES` belongs where it was declared rather than at the end.
    const groups = groupPublishedPuzzles([
      entry('2026-10-02-star', 'star-battle'),
      entry('2026-10-01', 'queens'),
    ])
    expect(groups.map((group) => group.type)).toEqual(['queens', 'star-battle'])
  })

  it('keeps the newest day first inside a group', () => {
    // `listPublishedPuzzles` already returns newest first, and grouping must not
    // shuffle that on its way to the page.
    const groups = groupPublishedPuzzles([
      entry('2026-10-03', 'queens'),
      entry('2026-10-02', 'queens'),
      entry('2026-10-01', 'queens'),
    ])
    expect(groups[0]?.puzzles.map((puzzle) => puzzle.id)).toEqual([
      '2026-10-03',
      '2026-10-02',
      '2026-10-01',
    ])
  })

  it('omits a family with nothing published in the window', () => {
    // Companions did not exist for the earliest days, and an empty heading over a
    // game the player cannot yet open is noise rather than information.
    const groups = groupPublishedPuzzles([entry('2026-09-20', 'queens')])
    expect(groups.map((group) => group.type)).toEqual(['queens'])
  })

  it('has nothing to group when nothing is published', () => {
    expect(groupPublishedPuzzles([])).toEqual([])
  })

  it('files a mislabelled file under the family it declares', () => {
    // A file committed with a companion's name but the wrong family is grouped by
    // its own `type`, so the heading is never a lie about what is underneath it.
    const groups = groupPublishedPuzzles([entry('2026-10-03', 'queens'), entry('2026-10-03-star', 'queens')])
    expect(groups.map((group) => group.type)).toEqual(['queens'])
    expect(groups[0]?.puzzles.map((puzzle) => puzzle.id)).toEqual([
      '2026-10-03',
      '2026-10-03-star',
    ])
  })

  it('gives every declared family a heading the app can name', () => {
    // The page prints `PUZZLE_TYPE_LABEL[group.type]`, so a family that reaches the
    // registry without a name would render as "undefined" rather than fail here.
    for (const group of groupPublishedPuzzles([
      entry('2026-10-03', 'queens'),
      entry('2026-10-03-star', 'star-battle'),
    ])) {
      expect(PUZZLE_TYPE_LABEL[group.type]).toBeTruthy()
    }
    expect(Object.keys(PUZZLE_TYPE_LABEL).sort()).toEqual([...PUZZLE_TYPES].sort())
  })
})


it('discovers backfilled Word Paths and tolerates a missing daily file', async () => {
  const requested: string[] = []
  const fetcher = async (url: string) => {
    const id = url.split('/').at(-1)?.replace('.json', '') ?? ''
    requested.push(id)
    return id === '2026-10-15-words'
      ? jsonResponse({ ...words, id }) : spaShellResponse()
  }
  expect(await listPublishedPuzzles('2026-10-16', fetcher)).toEqual([
    { id: '2026-10-15-words', type: 'word-paths', difficulty: null, width: 5, height: 5 },
  ])
  expect(requested.filter((id) => id.endsWith('-words'))).toEqual([
    '2026-10-16-words', '2026-10-15-words', '2026-10-14-words', '2026-10-13-words',
    '2026-10-12-words', '2026-10-11-words', '2026-10-10-words',
  ])
})
