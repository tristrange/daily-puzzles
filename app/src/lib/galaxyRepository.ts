import { puzzleTypeOf } from '../domain/dates'
import { checkGalaxies, galaxyFingerprint, GalaxyGrid, type GalaxySnapshot } from '../domain/galaxies'
import {
  decodeGalaxyProgress, encodeGalaxyProgress, galaxyProgressKey, serializeGalaxyAttempt,
  type GalaxyProgress, type GalaxySave,
} from './galaxySnapshot'
import { STATS_STORAGE_KEY, tryStoreSolve, type SolveRecord } from './stats'
import { validPlayTime, type PlayTime } from './playTime'

// Standalone until the app's backup, history recovery and page lifecycle
// paths can all switch together. No v1 writes, including on storage events.
const DATABASE = 'daily-puzzles.galaxies'
const STORE = 'attempts'
export const galaxyClaimPrefix = 'daily-puzzles.galaxies.claimed.'
const claimKey = (id: string) => galaxyClaimPrefix + id

// A revision belongs to one edit. The generation spans edits, Reset and undo.
// Never bind a queued command to the generation found at execution time.
export type GalaxyVisit = { readonly board: GalaxyGrid; readonly generation: string }
type Row = {
  version: 1
  id: string
  board: string
  generation: string
  progress: GalaxySave | null
}

function newRow(board: GalaxyGrid, progress: GalaxySave | null): Row {
  return { version: 1, id: board.id, board: galaxyFingerprint(board), generation: crypto.randomUUID(), progress }
}

function checked(board: GalaxyGrid, row: Row): Row {
  if (!row || row.version !== 1 || row.id !== board.id || row.board !== galaxyFingerprint(board)
    || typeof row.generation !== 'string' || !row.generation
    || (row.progress !== null && (!decodeGalaxyProgress(board, row.progress)
      || typeof row.progress.revision !== 'string' || !row.progress.revision || !Number.isFinite(row.progress.savedAt)))) {
    throw Error('Invalid Galaxies progress row')
  }
  return row
}

function stamp(board: GalaxyGrid, progress: GalaxyProgress): GalaxySave {
  return { version: 1, board: galaxyFingerprint(board), revision: crypto.randomUUID(), savedAt: Date.now(), ...progress }
}

function fromLegacy(board: GalaxyGrid, raw: string): GalaxySave {
  const value = JSON.parse(raw)
  const attempt = decodeGalaxyProgress(board, value)
  if (!attempt) throw Error('Invalid Galaxies save')
  const save = stamp(board, serializeGalaxyAttempt(attempt))
  return {
    ...save,
    revision: typeof value.revision === 'string' && value.revision ? value.revision : save.revision,
    savedAt: Number.isFinite(value.savedAt) ? value.savedAt : save.savedAt,
  }
}

function advance(saved: GalaxySave, revision: string | null, time: PlayTime, hints: number): GalaxySave {
  const attempt = saved.revision === revision ? time.attemptElapsedMs : undefined
  return {
    ...saved,
    elapsedMs: Math.max(saved.elapsedMs, time.elapsedMs),
    hints: Math.max(saved.hints, hints),
    ...(attempt === undefined ? {} : { attemptElapsedMs: Math.max(saved.attemptElapsedMs ?? 0, attempt) }),
  }
}

/** No transaction success escapes before commit, including a successful put followed by abort. */
function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest,
  apply: (result: unknown, store: IDBObjectStore) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const store = tx.objectStore(STORE)
    let result: T
    let failure: unknown
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(failure ?? tx.error ?? Error('Galaxies transaction aborted'))
    const request = work(store)
    request.onsuccess = () => {
      try { result = apply(request.result, store) }
      catch (error) { failure = error; tx.abort() }
    }
  })
}

export async function connectGalaxyRepository() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  db.onversionchange = () => db.close()

  function access<T>(board: GalaxyGrid, mode: 'readonly' | 'readwrite',
    work: (row: Row | undefined, store: IDBObjectStore) => T) {
    if (puzzleTypeOf(board.id) !== 'galaxies') throw Error('Expected a published Galaxies ID')
    return transact(db, mode, store => store.get(board.id),
      (value, store) => work(value === undefined ? undefined : checked(board, value as Row), store))
  }

  function change(visit: GalaxyVisit, update: (row: Row) => Row) {
    const { board, generation } = visit
    return access(board, 'readwrite', (row, store) => {
      if (!row || row.generation !== generation) return 'superseded' as const
      const next = update(row)
      store.put(next)
      return 'committed' as const
    })
  }

  // Acquire the same history lock as other games *before* opening the
  // transaction. The generation check, synchronous history save and rotation
  // then run in one IDB callback. Never rerun this callback on lock rejection.
  async function solve(visit: GalaxyVisit, walls: ReadonlySet<string>, record: SolveRecord) {
    const { board, generation } = visit
    if (record.id !== board.id || record.size !== board.size || record.puzzleType !== 'galaxies'
      || !validPlayTime(record) || !Number.isSafeInteger(record.hints) || record.hints < 0
      || !Number.isSafeInteger(record.solvedAt) || record.solvedAt < 0
      || !checkGalaxies(board, walls).startsWith('Solved!')) throw Error('Invalid Galaxies result')
    const captured = { ...record }
    return navigator.locks.request(STATS_STORAGE_KEY, async () => {
      let saved: ReturnType<typeof tryStoreSolve> | undefined
      let revision: string | null = null
      try {
        return await access(board, 'readwrite', (row, store) => {
          if (!row || row.generation !== generation) return { status: 'superseded' } as const
          revision = row.progress?.revision ?? null
          const history = tryStoreSolve(captured)
          if (!history.persisted) return { status: 'unsaved', history } as const
          saved = history
          store.put(newRow(board, null))
          return { status: 'saved', history } as const
        })
      } catch (error) {
        if (!saved) throw error
        // localStorage cannot roll back with IDB. Retry cleanup only, and
        // never erase an edit made after the failed commit.
        const cleanup = () => access(board, 'readwrite', (row, store) => {
          if (!row || row.generation !== generation || (row.progress?.revision ?? null) !== revision) {
            return 'superseded' as const
          }
          store.put(newRow(board, null))
          return 'committed' as const
        })
        return { status: 'cleanup-pending', history: saved, cleanup } as const
      }
    })
  }

  async function open(board: GalaxyGrid) {
    const row = await access(board, 'readwrite', (existing, store) => {
      if (existing) return existing
      // Never silently re-import a shadow left by an old build after DB eviction.
      if (localStorage.getItem(claimKey(board.id)) !== null) throw Error('Galaxies recovery required')
      const raw = localStorage.getItem(galaxyProgressKey(board))
      const initial = newRow(board, raw === null ? null : fromLegacy(board, raw))
      store.add(initial)
      return initial
    })
    // Only a migration receipt. Never selects a generation or authorizes a write.
    localStorage.setItem(claimKey(board.id), '1')
    return { visit: { board, generation: row.generation }, progress: row.progress }
  }

  return {
    close: () => db.close(),
    solve,
    open,

    read(board: GalaxyGrid) {
      return access(board, 'readonly', row => row)
    },

    // Capture local history inside the same read transaction as progress.
    // The v1 key in a portable backup always denotes the live attempt.
    snapshotKeys(readLocal: () => Record<string, string>) {
      return transact(db, 'readonly', store => store.getAll(), values => {
        const keys = readLocal()
        const claimed = new Set<string>()
        for (const row of values as Row[]) {
          const [size, centres] = JSON.parse(row.board)
          const board = new GalaxyGrid(row.id, size, centres)
          if (puzzleTypeOf(board.id) !== 'galaxies') throw Error('Invalid Galaxies ID')
          checked(board, row)
          claimed.add(claimKey(row.id))
          const key = galaxyProgressKey(board)
          if (row.progress === null) delete keys[key]
          else keys[key] = JSON.stringify(row.progress)
        }
        for (const key of Object.keys(keys)) {
          if (!key.startsWith(galaxyClaimPrefix)) continue
          if (!claimed.has(key)) throw Error('Galaxies recovery required')
          delete keys[key]
        }
        return keys
      })
    },

    edit(visit: GalaxyVisit, snapshot: GalaxySnapshot, time: PlayTime, hints: number) {
      const payload = encodeGalaxyProgress(visit.board, snapshot, time, hints)
      if (!payload || checkGalaxies(visit.board, snapshot.walls).startsWith('Solved!')) throw Error('Invalid unfinished edit')
      const save = stamp(visit.board, payload)
      // Issue transactions in dispatch order, even when the previous one is pending.
      const committed = change(visit, row => ({
        ...row,
        progress: row.progress ? advance(save, null, row.progress, row.progress.hints) : save,
      }))
      return { revision: save.revision, committed }
    },

    flush(visit: GalaxyVisit, revision: string | null, time: PlayTime, hints: number) {
      if (!validPlayTime(time) || !Number.isSafeInteger(hints) || hints < 0) throw Error('Invalid Galaxies counters')
      const captured = { ...time }
      return change(visit, row => {
        const saved = row.progress ?? stamp(visit.board, { walls: [], elapsedMs: 0, hints: 0 })
        return { ...row, progress: advance(saved, revision, captured, hints) }
      })
    },

    async restore(board: GalaxyGrid, raw: string) {
      const save = fromLegacy(board, raw)
      // Receipt failure must not be reported as a failed restore after
      // replacing an active attempt. An explicit import can recover a lost DB.
      if (localStorage.getItem(claimKey(board.id)) === null) await open(board)
      await access(board, 'readwrite', (_, store) => { store.put(newRow(board, save)) })
    },
  }
}
