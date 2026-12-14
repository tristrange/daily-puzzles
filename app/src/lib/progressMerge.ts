/**
 * Cross-tab merging for per-puzzle progress snapshots.
 *
 * The play clock flushes the in-progress board to localStorage every 500 ms,
 * so two tabs playing the same puzzle would otherwise overwrite each other
 * (last writer wins) and drop each other's elapsed time. Each writer now
 * stamps its snapshot with `savedAt` and merges instead of overwriting:
 * `elapsedMs` and `hints` keep the maximum, while the board payload and the
 * `attemptElapsedMs` that belongs to it are last-writer-wins by `savedAt`
 * (a reset restarts the attempt timer, so it must never be max-merged).
 *
 * The merge runs in two places. At write time the fresh payload always keeps
 * the board (it is the latest state by definition) and only folds the
 * accumulating counters in from whatever another tab stored since our last
 * write. On `storage` events the other tab's write is folded back in, so a
 * write that landed between our read and our write still survives. Both
 * merges are commutative and idempotent, so the tabs converge instead of
 * ping-ponging, and a write-back only happens when it actually changes the
 * stored value.
 */

/** Snapshot fields that accumulate across tabs and merge by maximum. */
const COUNTERS = ['elapsedMs', 'hints'] as const

type Snapshot = Record<string, unknown>

const isSnapshot = (value: unknown): value is Snapshot =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const counter = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

const savedAtOf = (snapshot: Snapshot): number => {
  const savedAt = snapshot['savedAt']
  return typeof savedAt === 'number' && Number.isFinite(savedAt) ? savedAt : -1
}

/** Payload text without the counter fields, so ranking ignores the max-merge. */
const payloadOf = (snapshot: Snapshot): string => {
  const rest: Snapshot = { ...snapshot }
  for (const name of COUNTERS) delete rest[name]
  return JSON.stringify(rest)
}

/** Total order on snapshots: later `savedAt` wins, payload text breaks ties. */
const outranks = (a: Snapshot, b: Snapshot): boolean => {
  const left = savedAtOf(a), right = savedAtOf(b)
  if (left !== right) return left > right
  return payloadOf(a) > payloadOf(b)
}

/**
 * Merge two snapshots of the same progress key. `local` is the caller's own
 * latest payload and always describes the board it is playing, so a stored
 * snapshot with a different version or board fingerprint is stale and loses
 * wholesale. Counters merge by maximum; every other field, including
 * `attemptElapsedMs`, comes from the snapshot with the later `savedAt`.
 */
export function mergeProgressSnapshots(local: unknown, incoming: unknown): unknown {
  if (!isSnapshot(incoming)) return local
  if (!isSnapshot(local)) return incoming
  if (local['version'] !== incoming['version'] || local['board'] !== incoming['board']) return local
  const winner = outranks(incoming, local) ? incoming : local
  const merged: Snapshot = { ...winner }
  for (const name of COUNTERS) {
    const own = counter(local[name]), other = counter(incoming[name])
    if (own === undefined && other === undefined) delete merged[name]
    else merged[name] = own === undefined ? other : other === undefined ? own : Math.max(own, other)
  }
  return merged
}

/**
 * Lets one module merge a non-counter field its own way (enclosure keeps the
 * better preview best instead of the later one).
 */
export type ProgressMergeHook = (local: Snapshot, incoming: Snapshot, merged: Snapshot) => Snapshot

const tracked = new Map<string, { payload: Snapshot; hook: ProgressMergeHook | undefined }>()
let listening = false

function ensureListener(): void {
  if (listening || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  listening = true
  window.addEventListener('storage', event => {
    // A null key means clear() ran somewhere; a null newValue means another
    // tab cleared this key (for example it solved the puzzle), which stands.
    if (event.key === null || event.newValue === null) return
    if (event.storageArea !== null && event.storageArea !== localStorage) return
    const entry = tracked.get(event.key)
    if (!entry) return
    let incoming: unknown
    try { incoming = JSON.parse(event.newValue) } catch { return }
    if (!isSnapshot(incoming)) return
    const merged = mergeProgressSnapshots(entry.payload, incoming)
    if (!isSnapshot(merged)) return
    const result = entry.hook ? entry.hook(entry.payload, incoming, merged) : merged
    const raw = JSON.stringify(result)
    if (raw === event.newValue) return
    try {
      // A newer write or a removal may already have superseded this event.
      if (localStorage.getItem(event.key) !== event.newValue) return
      localStorage.setItem(event.key, raw)
    } catch { /* Storage unavailable; the next write retries the merge. */ }
  })
}

/**
 * Store `payload` under `key` as a cross-tab merge: the payload is stamped
 * with the current `savedAt`, the board fields are always taken from it (it
 * is the latest state by definition), the accumulating counters
 * (`elapsedMs`, `hints`) are max-merged with the stored value, and the
 * result is written back. Returns false when storage is unavailable, like
 * the plain writes it replaces.
 */
export function writeMergedProgress(key: string, payload: Snapshot, hook?: ProgressMergeHook): boolean {
  const stamped: Snapshot = { ...payload, savedAt: Date.now() }
  tracked.set(key, { payload: stamped, hook })
  ensureListener()
  try {
    const stored = localStorage.getItem(key)
    let outgoing: Snapshot = stamped
    if (stored !== null) {
      try {
        const incoming: unknown = JSON.parse(stored)
        if (isSnapshot(incoming) && incoming['version'] === stamped['version'] && incoming['board'] === stamped['board']) {
          outgoing = { ...stamped }
          for (const name of COUNTERS) {
            const own = counter(stamped[name]), other = counter(incoming[name])
            if (own === undefined) { if (other !== undefined) outgoing[name] = other }
            else if (other !== undefined) outgoing[name] = Math.max(own, other)
          }
          if (hook) outgoing = hook(stamped, incoming, outgoing)
        }
      } catch { /* An unreadable stored value is replaced by the fresh snapshot. */ }
    }
    localStorage.setItem(key, JSON.stringify(outgoing))
    return true
  } catch {
    return false
  }
}

/** Stop tracking `key`, for example when its progress is cleared on solve. */
export function forgetProgressKey(key: string): void {
  tracked.delete(key)
}
