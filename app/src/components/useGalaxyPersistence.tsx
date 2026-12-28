import { useEffect, useRef, useState } from 'react'
import { galaxyFingerprint, type GalaxyGrid, type GalaxySnapshot } from '../domain/galaxies'
import { currentRevision, initialRevision } from '../lib/galaxyOutbox'
import { exportBackup } from '../lib/backup'
import { GalaxyLocksUnavailable } from '../lib/galaxyFinish'
import { encodeGalaxyProgress, galaxyProgressKey } from '../lib/galaxySnapshot'
import type { GalaxySession } from '../lib/galaxySession'
import type { PlayTime } from '../lib/playTime'
import type { SolveRecord } from '../lib/stats'
import { usePublishedSolve } from '../lib/usePublishedSolve'

type Failure = 'conflict' | 'superseded' | 'unavailable'
type Cleanup = () => Promise<'committed' | 'superseded' | 'unconfirmed'>

function download(board: GalaxyGrid, raw: string) {
  const blob = new Blob([exportBackup({ [galaxyProgressKey(board)]: raw })], { type: 'application/json' })
  const link = document.createElement('a')
  link.download = board.id + '-attempt.json'
  link.href = URL.createObjectURL(blob)
  link.click()
  URL.revokeObjectURL(link.href)
}

export function useGalaxyPersistence(session: GalaxySession | undefined, timeZone: string) {
  const revision = useRef(session?.progress?.revision ?? initialRevision)
  const suspended = useRef(false)
  const blocked = useRef(false)
  const finishing = useRef(false)
  const [failure, setFailure] = useState<Failure>()
  const [cleanup, setCleanup] = useState<Cleanup>()
  const [uncertain, setUncertain] = useState(session?.unconfirmedSolve)
  const [shadow, setShadow] = useState<string>()
  const legacy = useRef(session?.legacy)
  const frozen = useRef<SolveRecord | null>(null)
  const finalWalls = useRef<ReadonlySet<string>>(new Set())
  const previous = useRef<GalaxySnapshot | null>(null)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [missingLocks, setMissingLocks] = useState(false)

  function block(reason: Failure) {
    if (blocked.current) return
    blocked.current = true
    setFailure(reason)
  }

  useEffect(() => {
    if (!session) return
    const { db, visit } = session
    const key = galaxyProgressKey(visit.board)
    let active = true
    const check = () => {
      if (finishing.current || blocked.current || suspended.current) return
      const expected = revision.current
      void db.read(visit.board).then(row => {
        if (!active || finishing.current || blocked.current || expected !== revision.current) return
        if (row?.generation !== visit.generation) return block('superseded')
        if (currentRevision(row) !== expected) return block('conflict')
        const raw = localStorage.getItem(key)
        setShadow(raw && raw !== legacy.current ? raw : undefined)
      }).catch(() => { if (active && !finishing.current) block('unavailable') })
    }
    const hide = () => { suspended.current = true }
    const show = () => { suspended.current = false; check() }
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) check() }
    check()
    window.addEventListener('focus', check)
    window.addEventListener('pagehide', hide, true)
    window.addEventListener('pageshow', show, true)
    window.addEventListener('storage', storage)
    return () => {
      active = false
      window.removeEventListener('focus', check)
      window.removeEventListener('pagehide', hide, true)
      window.removeEventListener('pageshow', show, true)
      window.removeEventListener('storage', storage)
    }
  }, [session])

  function persist(time: PlayTime, hints: number, snapshot?: GalaxySnapshot) {
    if (!session || blocked.current || finishing.current) return
    const { db, visit } = session
    try {
      // IndexedDB callbacks delivered while frozen can evict a BFCache entry.
      // Let the next reader (including pageshow) acknowledge this final flush.
      if (suspended.current && !snapshot) {
        db.suspend(visit, revision.current, time, hints)
        return
      }
      const edit = snapshot && db.edit(visit, snapshot, time, hints)
      if (edit) {
        revision.current = edit.revision
        setUncertain(false)
      }
      const pending = edit?.committed ?? db.flush(visit, revision.current, time, hints)
      void pending.then(status => {
        if (status !== 'committed' && !finishing.current) block(status)
      }).catch(() => { if (!finishing.current) block('unavailable') })
    } catch { block('unavailable') }
  }

  const unsaved = { persisted: false, records: [], firstSolve: null }
  const store = async (record: SolveRecord) => {
    if (!session || blocked.current) return unsaved
    const { db, visit } = session
    try {
      // Queue the stopped counters synchronously, including on a failed solve.
      const flushed = await db.flush(visit, revision.current, record, record.hints)
      if (flushed !== 'committed') {
        block(flushed)
        return unsaved
      }
      const result = await db.solve(visit, finalWalls.current, record)
      if (result.status === 'superseded') {
        block('superseded')
        return unsaved
      }
      if (result.status === 'cleanup-pending') setCleanup(() => result.cleanup)
      return result.history
    } catch (error) {
      setMissingLocks(error instanceof GalaxyLocksUnavailable)
      return unsaved
    }
  }
  const published = usePublishedSolve(timeZone, { store })
  const run = async (task: () => Promise<unknown>) => {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    try { await task() }
    finally { saving.current = false; setBusy(false) }
  }
  function finish(record: SolveRecord, before: GalaxySnapshot, walls: ReadonlySet<string>) {
    finishing.current = true
    frozen.current = record
    previous.current = before
    setUncertain(false)
    setShadow(undefined)
    finalWalls.current = walls
    void run(() => published.save(record))
  }
  function recovery(snapshot: GalaxySnapshot, time: PlayTime, hints: number) {
    if (!session) return null
    const { db, visit } = session
    const board = visit.board
    if (failure) return <div className="status error" role="alert">
      {failure === 'unavailable' ? 'Progress can’t be saved in this browser.'
        : failure === 'conflict' ? 'Another tab changed this board.' : 'This attempt has ended or been replaced.'}
      {' '}This tab is paused. Download your moves before discarding them. You can import the file in Stats.
      <button className="tool-button" type="button" onClick={() => {
        const payload = encodeGalaxyProgress(board, previous.current ?? snapshot, time, hints)
        download(board, JSON.stringify({ version: 1, board: galaxyFingerprint(board), ...payload }))
      }}>Download my moves</button>
      <button className="tool-button" type="button" onClick={() => window.location.reload()}>Discard local changes and reload</button>
    </div>
    if (missingLocks && published.retry) return <p role="status">Saving a solve requires Web Locks. Your unfinished board is kept.</p>
    if (cleanup) return <div role="alert">Solve saved. Progress cleanup is pending.
      <button className="tool-button" type="button" disabled={busy} onClick={() => void run(async () => {
        try {
          const outcome = await cleanup()
          setCleanup(undefined)
          setUncertain(outcome === 'unconfirmed')
        } catch { /* Leave the original guarded retry available. */ }
      })}>Retry cleanup</button>
    </div>
    if (uncertain) return <p role="alert">We couldn’t verify the last finish. Your unfinished attempt was kept.</p>
    if (shadow) return <div role="alert">An older version saved a different copy. This board is still current.
      Download the older copy and import it in Stats to replace this attempt.
      <button className="tool-button" type="button" onClick={() => download(board, shadow)}>Download older copy</button>
      <button className="tool-button" type="button" onClick={() => {
        void db.keepCurrent(visit, shadow).then(kept => {
          if (!kept) return block('conflict')
          legacy.current = shadow
          setShadow(raw => raw === shadow ? undefined : raw)
        }).catch(() => block('unavailable'))
      }}>Keep current board</button>
    </div>
    return null
  }
  return { persist, finish, recovery, failure, ...published,
    retry: published.retry && !failure && !busy ? () => void run(() => published.save(frozen.current!)) : undefined }
}
