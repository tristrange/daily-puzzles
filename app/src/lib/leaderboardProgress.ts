import { attemptTime } from './playTime'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SolveRecord } from './stats'
import { isPuzzleId, puzzleTypeOf } from '../domain/dates'
import { parseEnclosureBest } from './enclosureResults'
import { isLeaderboardCatalogReady, isLeaderboardNickname, isSignedScoreNumber, isScoreNumber, removeLeaderboardResults, submitLeaderboardResult, type LeaderboardConfig, type LeaderboardResult } from './leaderboard'

type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Progress = { project: string; owner: string | null; enabled: boolean; nickname: string; pending: LeaderboardResult[] }
export type LeaderboardStatus = 'disabled' | 'loading' | 'off' | 'on' | 'lost'
export type LeaderboardState = { readonly status: LeaderboardStatus; readonly nickname: string; readonly pendingCount: number; readonly message: string; readonly revision: number; readonly resultsRevision: number; readonly resultsPuzzleId: string | null }
export function leaderboardProgressKey(url: string): string { return `daily-puzzles:leaderboard:participation:${new URL(url).hostname}` }

function parse(raw: string | null, project: string): Progress {
  const empty: Progress = { project, owner: null, enabled: false, nickname: '', pending: [] }
  if (!raw) return empty
  try {
    const saved = JSON.parse(raw) as Progress
    if (!saved || saved.project !== project || typeof saved.enabled !== 'boolean' || typeof saved.owner !== 'string'
      || !saved.owner || !isLeaderboardNickname(saved.nickname) || !Array.isArray(saved.pending) || saved.pending.length > 100
      || saved.pending.some(result => !result || !isPuzzleId(result.id) || !isLeaderboardNickname(result.nickname)
        || !isScoreNumber(result.elapsedMs) || !isScoreNumber(result.hints)
        || (puzzleTypeOf(result.id) === 'enclosure' ? !isSignedScoreNumber(result.score) || result.hints !== 0 : result.score !== undefined))
      || new Set(saved.pending.map(result => result.id)).size !== saved.pending.length) return empty
    return { ...saved, pending: saved.enabled ? saved.pending.map(({ attemptElapsedMs, ...result }) => ({ ...result, ...attemptTime(attemptElapsedMs, result.elapsedMs) })) : [] }
  } catch { return empty }
}

export function createLeaderboardStore(config: LeaderboardConfig | null, client: SupabaseClient | null, storage: StoragePort | null) {
  const key = config ? leaderboardProgressKey(config.url) : ''
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  const locked = <T,>(work: () => T | Promise<T>): Promise<T> => {
    if (!locks) return Promise.reject(Error('This browser cannot safely coordinate publishing. Update your browser to join.'))
    return locks.request(key, work)
  }
  let saved = parse(null, config?.url ?? '')
  let storageFailed = false
  const load = () => {
    try { return parse(storage?.getItem(key) ?? null, config?.url ?? '') }
    catch { storageFailed = true; return saved }
  }
  saved = load()
  let identity: string | null = null
  let verified = false
  let stopped = false, joining = false, removing = false, generation = 0
  let notice = '', overflow = false
  let draining: Promise<void> | null = null
  let state: LeaderboardState = { status: config && client ? 'loading' : 'disabled', nickname: saved.nickname, pendingCount: saved.pending.length, message: '', revision: 0, resultsRevision: 0, resultsPuzzleId: null }
  const listeners = new Set<() => void>()
  const emit = () => {
    const status: LeaderboardStatus = !config || !client ? 'disabled' : !saved.enabled || stopped || storageFailed ? 'off'
      : saved.owner === identity && identity !== null ? 'on' : 'lost'
    state = { ...state, status, nickname: saved.nickname, pendingCount: saved.pending.length,
      message: overflow ? 'Pending uploads are full. This solve was saved locally but not queued.' : notice, revision: state.revision + 1 }
    for (const listener of listeners) listener()
  }
  const persist = (next: Progress) => {
    if (!storage) throw Error('Browser storage is unavailable. Publishing cannot be enabled.')
    storage.setItem(key, JSON.stringify(next))
    saved = next
  }
  const storageError = () => { storageFailed = true; notice = 'Browser storage is unavailable. Publishing is stopped; local play still works.'; emit() }
  const verifyIdentity = async () => {
    if (!client) return
    try {
      const { data, error } = await client.auth.getSession()
      identity = error ? null : data.session?.user.id ?? null
    } catch { identity = null }
    verified = true
    saved = load()
    if (saved.enabled && identity !== saved.owner) notice = 'Your player session is unavailable. Join again to publish; old pending results will not move to a new identity.'
    emit()
  }
  const retry = (): Promise<void> => {
    if (!client || !config) return Promise.resolve()
    if (draining) return draining
    draining = (async () => {
      try {
        await verifyIdentity()
        while (!stopped && !storageFailed) {
          const sent = await locked(async () => {
            saved = load()
            if (stopped || storageFailed || !saved.enabled || !identity || saved.owner !== identity || !saved.pending.length) return false
            const result = saved.pending[0]!, owner = saved.owner
            await submitLeaderboardResult(client, result, owner)
            const latest = load()
            if (!latest.enabled || latest.owner !== owner || stopped || storageFailed) return false
            persist({ ...latest, pending: latest.pending.filter(entry => entry.id !== result.id) })
            state = { ...state, resultsRevision: state.resultsRevision + 1, resultsPuzzleId: result.id }
            notice = 'Result published.'; emit()
            return true
          })
          if (!sent) break
        }
      } catch {
        if (!stopped && saved.enabled && !storageFailed) notice = 'Results are pending. Connect and use Retry to publish them.'
        emit()
      }
    })().finally(() => { draining = null })
    return draining
  }
  const offerSolve = async (record: SolveRecord) => {
    if (!config || !client || removing || storageFailed) return
    if (!isPuzzleId(record.id) || !isScoreNumber(record.elapsedMs) || !isScoreNumber(record.hints)) return
    const enclosure = record.puzzleType === 'enclosure'
    if (puzzleTypeOf(record.id) !== record.puzzleType || !isLeaderboardCatalogReady(record.id)) return
    const first = enclosure ? parseEnclosureBest(record.enclosureFirst) : null
    if (enclosure && (!first || first.achievedAt !== record.solvedAt || record.hints !== 0)) return
    const restoring = !verified
    try {
      await locked(async () => {
        saved = load()
        const owner = saved.owner
        // A delayed cross-tab event can leave `stopped` stale; the participation read under the lock is authoritative.
        if (removing || storageFailed || !saved.enabled || !owner || saved.pending.some(result => result.id === record.id)) return
        if (!restoring && owner !== identity) {
          await verifyIdentity()
          if (owner !== identity || removing || storageFailed) return
        }
        if (saved.pending.length >= 100) { overflow = true; emit(); return }
        persist({ ...saved, pending: [...saved.pending, { id: record.id, nickname: saved.nickname, elapsedMs: record.elapsedMs, ...attemptTime(record.attemptElapsedMs, record.elapsedMs), hints: record.hints, ...(first ? { score: first.score } : {}) }] })
        notice = 'Result queued.'; emit()
      })
      void retry()
    } catch { storageError() }
  }
  const beginStop = () => {
    generation++; stopped = true; overflow = false
    notice = 'Stopping publishing…'; emit()
  }
  const persistStop = () => {
    persist({ ...load(), enabled: false, pending: [] })
    notice = 'Publishing stopped. Already published results remain; an in-flight request may still finish.'
    emit()
  }
  const stop = async () => {
    beginStop()
    try { await locked(persistStop) }
    catch { notice = 'Publishing stopped here, but browser storage could not save that setting.'; emit() }
  }
  const join = async (nickname: string, captchaToken: string, candidate?: SolveRecord) => {
    const name = nickname.trim()
    if (!client || !config || !isLeaderboardNickname(name) || !captchaToken || joining || removing) throw Error('Enter a valid nickname and complete verification.')
    if (!locks) throw Error('This browser cannot safely coordinate publishing. Update your browser to join.')
    try {
      if (!storage) throw Error()
      storage.setItem(`${key}:check`, '1')
      if (storage.getItem(`${key}:check`) !== '1') throw Error()
      storage.removeItem(`${key}:check`)
    } catch { throw Error('Browser storage is unavailable. Publishing cannot be enabled.') }
    joining = true
    const attempt = ++generation
    const priorDrain = draining
    try {
      await locked(async () => {
        const current = await client.auth.getSession()
        if (current.error) throw Error('Player session unavailable. Reconnect and try again.')
        const signed = current.data.session ? { data: current.data, error: null }
          : await client.auth.signInAnonymously({ options: { captchaToken } })
        if (signed.error || !signed.data.session) throw Error('Could not join. Complete verification again and retry.')
        if (attempt !== generation) return
        identity = signed.data.session.user.id; verified = true
        const latest = load()
        persist({ project: config.url, owner: identity, enabled: true, nickname: name,
          pending: latest.owner === identity ? latest.pending : [] })
        stopped = false; storageFailed = false; overflow = false; notice = 'Publishing enabled for future first solves.'; emit()
      })
      if (attempt !== generation) return
      if (candidate) await offerSolve(candidate)
      if (priorDrain) await priorDrain
      await retry()
    } catch (error) { emit(); throw error }
    finally { joining = false }
  }
  const removeResults = async () => {
    if (!client || removing) return
    removing = true
    beginStop()
    try {
      await locked(async () => {
        persistStop()
        await verifyIdentity()
        if (!identity || identity !== saved.owner) throw Error('The original player session is required to remove these results.')
        await removeLeaderboardResults(client, saved.owner!)
        state = { ...state, resultsRevision: state.resultsRevision + 1, resultsPuzzleId: null }
        notice = 'Your published results have been removed.'; emit()
      })
    } catch (error) { notice = error instanceof Error ? error.message : 'Could not remove results. Please retry.'; emit(); throw error }
    finally { removing = false }
  }
  const start = () => {
    if (!client || !config) return () => {}
    // A route gate can unmount this listener while another tab changes
    // participation. Re-read storage on every mount so a missed stop/enable
    // event cannot leave the singleton store stopped forever.
    saved = load()
    stopped = !saved.enabled
    const online = () => { void retry() }
    const changed = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key) return
      saved = load(); stopped = !saved.enabled; generation++; emit()
      if (saved.enabled) void retry()
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      identity = session?.user.id ?? null
      emit()
      if (saved.enabled && saved.owner === identity) queueMicrotask(online)
    })
    if (typeof window !== 'undefined') {
      window.addEventListener('online', online)
      window.addEventListener('storage', changed)
    }
    void retry()
    return () => {
      subscription.unsubscribe()
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', online)
        window.removeEventListener('storage', changed)
      }
    }
  }
  return { client, config, getSnapshot: () => state, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    start, join, offerSolve, stop, retry, removeResults }
}
export type LeaderboardStore = ReturnType<typeof createLeaderboardStore>
