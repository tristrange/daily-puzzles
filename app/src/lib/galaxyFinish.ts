import { parseStats, STATS_STORAGE_KEY, type SolveRecord } from './stats'
import { currentRevision, type ProgressState } from './galaxyOutbox'

// Only read or written inside a serialized attempts transaction. If a
// renderer dies, the next transaction sees either the replacement generation
// or the original row plus evidence of how far the history write got.
const prefix = 'galaxy-local/finish/'
const forBoard = (id: string) => prefix + id + '/'
export const pendingFinishes = () => Object.keys(localStorage)
  .filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length).split('/')[0]!)

type Intent = {
  generation: string
  revision: string
  successor: string
  record: SolveRecord
  prior: SolveRecord | null
  confirmed: boolean
}

export class GalaxyLocksUnavailable extends Error {}

export function galaxyHistoryLock() {
  if (!navigator.locks) throw new GalaxyLocksUnavailable('Galaxies history requires Web Locks')
  return navigator.locks
}

function history(id: string) {
  return parseStats(localStorage.getItem(STATS_STORAGE_KEY)).find(entry => entry.id === id) ?? null
}

function same(a: SolveRecord | null, b: SolveRecord | null) {
  return a !== null && b !== null && a.id === b.id && a.puzzleType === b.puzzleType && a.size === b.size
    && a.elapsedMs === b.elapsedMs && a.attemptElapsedMs === b.attemptElapsedMs
    && a.hints === b.hints && a.solvedAt === b.solvedAt
}

export function prepareFinish(row: ProgressState, record: SolveRecord, successor: string) {
  const intent: Intent = {
    generation: row.generation, revision: currentRevision(row), successor,
    record, prior: history(record.id), confirmed: false,
  }
  const key = forBoard(record.id) + successor
  localStorage.setItem(key, JSON.stringify(intent))
  return {
    key,
    matches: () => same(history(record.id), intent.prior ?? record),
    confirm() {
      localStorage.setItem(key, JSON.stringify({ ...intent, confirmed: true }))
    },
  }
}

export function recoverFinish(id: string, row: ProgressState, cleanup: string[], retired: string[] = []) {
  const keys = Object.keys(localStorage).filter(key => key.startsWith(forBoard(id)))
  let successor: string | undefined
  const ambiguous: string[] = []
  for (const key of keys) {
    const raw = localStorage.getItem(key)
    if (!raw) continue
    const intent: Intent = JSON.parse(raw)
    cleanup.push(key)
    if (retired.includes(key)) {
      ambiguous.push(key)
      continue
    }
    if (intent.generation !== row.generation || intent.revision !== currentRevision(row)) continue
    if (intent.record.id !== id || intent.record.puzzleType !== 'galaxies' || typeof intent.successor !== 'string' || !intent.successor
      || key !== forBoard(id) + intent.successor || intent.successor === row.generation) throw Error('Invalid Galaxies intent')
    // Exact first-write evidence is sufficient when there was no prior
    // history. A replay leaves history unchanged and needs its own receipt.
    if (intent.prior === null ? same(history(id), intent.record)
      : intent.confirmed === true && same(history(id), intent.prior)) {
      successor = intent.successor
    } else {
      // Mark the decision in the row too. If post-commit removal fails,
      // restoring old history later must not turn uncertainty into a solve.
      ambiguous.push(key)
    }
  }
  return { successor, ambiguous }
}
