import { useCallback, useState } from 'react'
import { puzzleOfToday } from '../domain/dates'
import { storeSolveCoordinated, summarise, type SolveRecord, type Stats } from './stats'
import { useLeaderboard } from './useLeaderboard'

type State =
  | { kind: 'pending'; record: SolveRecord }
  | { kind: 'saved'; firstSolve: SolveRecord | null; candidate: SolveRecord | null; stats: Stats }

/**
 * Where a solve record is written. The default is the shared history under the
 * cross-tab lock; the enclosure family passes its own merge, which keeps a best
 * score per board instead of a first solve (see `EnclosureStage`).
 */
export type SolveStore = (record: SolveRecord) => Promise<{
  records: readonly SolveRecord[]
  firstSolve: SolveRecord | null
  persisted: boolean
}>

/**
 * The one solve-recording path for every published stage: persistence result,
 * retry, first-solve semantics, streak and the leaderboard offer are all decided
 * here, so the stages only build the record and render what this hook reports.
 */
export function usePublishedSolve(
  timeZone: string,
  { clearProgress, store = storeSolveCoordinated }: { clearProgress?: () => void; store?: SolveStore } = {},
) {
  const [state, setState] = useState<State | null>(null)
  const { offerSolve } = useLeaderboard()

  // The write goes through the cross-tab lock (see stats.ts), so `save` is
  // async: the boolean resolves once the record is durably stored, which is
  // what decides whether the unfinished-attempt snapshot may be cleared.
  const save = useCallback(async (record: SolveRecord): Promise<boolean> => {
    const { records, firstSolve, persisted } = await store(record)
    if (!persisted) {
      setState({ kind: 'pending', record })
      return false
    }
    clearProgress?.()
    const candidate = firstSolve === null ? record : null
    const stats = summarise(records, puzzleOfToday(new Date(record.solvedAt), timeZone))
    setState({ kind: 'saved', firstSolve, candidate, stats })
    if (candidate) void offerSolve(candidate)
    return true
  }, [timeZone, clearProgress, store, offerSolve])

  const saved = state?.kind === 'saved' ? state : null
  return {
    save,
    saved,
    retry: state?.kind === 'pending' ? () => { void save(state.record) } : undefined,
    stats: saved?.stats ?? null,
    firstSolve: saved?.firstSolve ?? null,
    candidate: saved?.candidate ?? null,
    streak: saved?.stats.currentStreak ?? 0,
  }
}
