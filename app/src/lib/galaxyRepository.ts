import { puzzleTypeOf } from '../domain/dates'
import { checkGalaxies, galaxyFingerprint, GalaxyGrid, type GalaxySnapshot } from '../domain/galaxies'
import {
  decodeGalaxyProgress, encodeGalaxyProgress, galaxyProgressKey, serializeGalaxyAttempt,
  type GalaxyProgress, type GalaxySave,
} from './galaxySnapshot'
import { galaxyHistoryLock, pendingFinishes, prepareFinish, recoverFinish } from './galaxyFinish'
import { STATS_STORAGE_KEY, tryStoreSolve, type SolveRecord } from './stats'
import {
  currentRevision, enqueue, outcome, pendingBoards, reconcileCommands, startVisit, visitRevision,
  type GalaxyVisit, type ProgressState,
} from './galaxyOutbox'
import { validPlayTime, type PlayTime } from './playTime'

// The retained v1 copy belongs to older builds. Never write it, even on storage events.
const DATABASE = 'daily-puzzles.galaxies'
const STORE = 'attempts'
export const galaxyClaimPrefix = 'daily-puzzles.galaxies.claimed.'
const claimKey = (id: string) => galaxyClaimPrefix + id

type Row = ProgressState & {
  version: 1
  id: string
  board: string
  legacy?: string | null
  unconfirmedSolve?: true
  retiredIntents?: string[]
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

function queueClock(visit: GalaxyVisit, revision: string | null, time: PlayTime, hints: number) {
  if (!validPlayTime(time) || !Number.isSafeInteger(hints) || hints < 0) throw Error('Invalid Galaxies counters')
  return enqueue(visit, time, hints, undefined, revision)
}

function fromLegacy(board: GalaxyGrid, raw: string): GalaxySave | null {
  let value
  try { value = JSON.parse(raw) } catch { return null }
  const attempt = decodeGalaxyProgress(board, value)
  if (!attempt) return null
  const save = stamp(board, serializeGalaxyAttempt(attempt))
  return {
    ...save,
    revision: typeof value.revision === 'string' && value.revision ? value.revision : save.revision,
    savedAt: Number.isFinite(value.savedAt) ? value.savedAt : save.savedAt,
  }
}

/** No transaction success escapes before commit, including a successful put followed by abort. */
function transact<T>(db: IDBDatabase, work: (store: IDBObjectStore) => IDBRequest,
  apply: (result: unknown, store: IDBObjectStore, cleanup: string[]) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' })
    const cleanup: string[] = []
    const store = tx.objectStore(STORE)
    let result: T
    let failure: unknown
    tx.oncomplete = () => {
      for (const key of cleanup) {
        try { localStorage.removeItem(key) } catch { /* Acknowledged, safe to collect next time. */ }
      }
      resolve(result)
    }
    tx.onabort = () => reject(failure ?? tx.error ?? Error('Galaxies transaction aborted'))
    const request = work(store)
    request.onsuccess = () => {
      try { result = apply(request.result, store, cleanup) }
      catch (error) { failure = error; tx.abort() }
    }
  })
}

export async function connectGalaxyRepository() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onblocked = () => reject(Error('Galaxies database blocked'))
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  db.onversionchange = () => db.close()

  function reconcile(board: GalaxyGrid, row: Row, store: IDBObjectStore, cleanup: string[]) {
    checked(board, row)
    const { successor, ambiguous } = recoverFinish(board.id, row, cleanup, row.retiredIntents)
    if (successor) row = { ...newRow(board, null), generation: successor, legacy: row.legacy ?? null }
    else if (ambiguous.length) {
      row.unconfirmedSolve = true
      row.retiredIntents = ambiguous
    }
    const before = currentRevision(row)
    const changed = reconcileCommands(board, row, cleanup)
    if (currentRevision(row) !== before) {
      delete row.unconfirmedSolve
      delete row.retiredIntents
    }
    if (successor || ambiguous.length || changed) store.put(row)
    return row
  }

  function access<T>(board: GalaxyGrid, work: (row: Row | undefined, store: IDBObjectStore, cleanup: string[]) => T) {
    if (puzzleTypeOf(board.id) !== 'galaxies') throw Error('Expected a published Galaxies ID')
    return transact(db, store => store.get(board.id), (value, store, cleanup) => {
      const row = value === undefined ? undefined : reconcile(board, value as Row, store, cleanup)
      return work(row, store, cleanup)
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
    const revision = visitRevision(visit)
    const locks = galaxyHistoryLock()
    // A rolled-back rotation must still have a durable parent revision.
    // Drain queued edits separately. Recheck both tokens below because an
    // edit, import or another finish can win between the transactions.
    await access(board, () => undefined)
    return locks.request(STATS_STORAGE_KEY, async () => {
      let saved: ReturnType<typeof tryStoreSolve> | undefined
      const next = newRow(board, null)
      try {
        return await access(board, (row, store, cleanup) => {
          if (!row || row.generation !== generation || currentRevision(row) !== revision) {
            return { status: 'superseded' } as const
          }
          const intent = prepareFinish(row, captured, next.generation)
          cleanup.push(intent.key)
          const history = tryStoreSolve(captured)
          if (!history.persisted || !intent.matches()) {
            return { status: 'unsaved', history: { ...history, persisted: false } } as const
          }
          saved = history
          intent.confirm()
          next.legacy = row.legacy ?? null
          store.put(next)
          return { status: 'saved', history } as const
        })
      } catch (error) {
        if (!saved) throw error
        // Do not write history twice. The same evidence checks govern an
        // explicit retry, a new tab, a backup and a replay after a crash.
        const cleanup = () => access(board, row => {
          if (row?.generation === next.generation) return 'committed' as const
          if (row?.generation === generation && currentRevision(row) === revision) return 'unconfirmed' as const
          return 'superseded' as const
        })
        return { status: 'cleanup-pending', history: saved, cleanup } as const
      }
    })
  }

  function assertUnclaimed(id: string) {
    if (localStorage.getItem(claimKey(id)) !== null || pendingBoards().has(id)
      || pendingFinishes().includes(id)) throw Error('Galaxies recovery required')
  }

  async function claim(board: GalaxyGrid, mode: 'play' | 'restore') {
    const row = await access(board, (existing, store) => {
      if (existing) return existing
      // Never silently re-import a shadow left by an old build after DB eviction.
      assertUnclaimed(board.id)
      const raw = localStorage.getItem(galaxyProgressKey(board))
      const progress = raw === null ? null : fromLegacy(board, raw)
      if (raw !== null && !progress) {
        // Preserve the unreadable bytes. Only an explicit validated import
        // may proceed without adopting the old board first.
        if (mode === 'restore') return null
        throw Error('Invalid Galaxies save')
      }
      const initial = newRow(board, progress)
      initial.legacy = raw
      store.add(initial)
      return initial
    })
    // Only a migration receipt. Never selects a generation or authorizes a write.
    localStorage.setItem(claimKey(board.id), '1')
    return row
  }

  async function open(board: GalaxyGrid) {
    const row = await claim(board, 'play')
    if (!row) throw Error('Galaxies recovery required')
    return {
      visit: startVisit(board, row.generation, row.progress), progress: row.progress,
      unconfirmedSolve: row.unconfirmedSolve === true, legacy: row.legacy ?? null,
    }
  }

  return {
    close: () => db.close(),
    solve,
    open,

    keepCurrent(visit: GalaxyVisit, legacy: string) {
      return access(visit.board, (row, store) => {
        if (!row || row.generation !== visit.generation || currentRevision(row) !== visitRevision(visit)) return false
        row.legacy = legacy
        store.put(row)
        return true
      })
    },

    read(board: GalaxyGrid) {
      return access(board, row => {
        if (!row) assertUnclaimed(board.id)
        return row
      })
    },

    // Capture local history inside the same read transaction as progress.
    // The v1 key in a portable backup always denotes the live attempt.
    snapshotKeys(readLocal: () => Record<string, string>) {
      return transact(db, store => store.getAll(), (values, store, cleanup) => {
        const keys = readLocal()
        const claimed = new Set<string>()
        for (const stored of values as Row[]) {
          const [size, centres] = JSON.parse(stored.board)
          const board = new GalaxyGrid(stored.id, size, centres)
          if (puzzleTypeOf(board.id) !== 'galaxies') throw Error('Invalid Galaxies ID')
          const row = reconcile(board, stored, store, cleanup)
          claimed.add(claimKey(row.id))
          const key = galaxyProgressKey(board)
          if (row.progress === null) delete keys[key]
          else keys[key] = JSON.stringify(row.progress)
        }
        for (const id of [...pendingBoards(), ...pendingFinishes()]) {
          if (!claimed.has(claimKey(id))) throw Error('Galaxies recovery required')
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
      const command = enqueue(visit, payload, hints, save)
      const committed = access(visit.board, row => outcome(row, command))
      return { revision: save.revision, committed }
    },

    suspend(visit: GalaxyVisit, revision: string | null, time: PlayTime, hints: number) {
      queueClock(visit, revision, time, hints)
    },

    flush(visit: GalaxyVisit, revision: string | null, time: PlayTime, hints: number) {
      const command = queueClock(visit, revision, time, hints)
      return access(visit.board, row => outcome(row, command))
    },

    async restore(board: GalaxyGrid, raw: string) {
      const save = fromLegacy(board, raw)
      if (!save) throw Error('Invalid Galaxies save')
      // Receipt failure must not be reported as a failed restore after
      // replacing an active attempt. An explicit import can recover a lost DB.
      if (localStorage.getItem(claimKey(board.id)) === null) await claim(board, 'restore')
      await access(board, (row, store) => {
        const legacy = row ? row.legacy ?? null : localStorage.getItem(galaxyProgressKey(board))
        store.put({ ...newRow(board, save), legacy })
      })
    },
  }
}
