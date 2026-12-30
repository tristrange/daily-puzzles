import { checkGalaxies, galaxyFingerprint, galaxySolutionWalls, type GalaxyGrid, type GalaxySnapshot } from '../domain/galaxies'
import { deduceGalaxies } from '../domain/galaxyLogic'
import { decodeGalaxyProgress, encodeGalaxyProgress } from './galaxySnapshot'
import type { PlayTime } from './playTime'

// Keep playtests outside both the daily repository and the daily-puzzles backup prefix.
export function openGalaxyPreview(board: GalaxyGrid, onSaveFailure: () => void) {
  const key = 'preview.' + board.id
  let previous: string | null = null
  let initial = null
  try {
    previous = localStorage.getItem(key)
    if (previous) initial = decodeGalaxyProgress(board, JSON.parse(previous))
  } catch { /* Start in memory. Report a blocked write when play begins. */ }

  function write(raw: string | null) {
    try {
      // Don't let a stale clock flush replace another tab's edits or resurrect a solve.
      if (localStorage.getItem(key) !== previous) return onSaveFailure()
      if (raw === null) localStorage.removeItem(key)
      else localStorage.setItem(key, raw)
      previous = raw
    } catch { onSaveFailure() }
  }

  return {
    initial,
    persist(time: PlayTime, hints: number, snapshot: GalaxySnapshot) {
      const progress = encodeGalaxyProgress(board, snapshot, time, hints)
      if (!progress) return onSaveFailure()
      write(JSON.stringify({ version: 1, board: galaxyFingerprint(board), ...progress }))
    },
    finish: () => write(null),
    // Only Check needs the full partition. Derive it on demand from the public
    // proof, with no daily asset, answer bundled in the catalog or search fallback.
    async check() {
      const trace = deduceGalaxies(board)
      if (trace.status !== 'complete') throw Error('Incomplete preview proof')
      const solution = trace.domains.map(domain => domain[0]!)
      if (!checkGalaxies(board, galaxySolutionWalls(board, solution)).startsWith('Solved!')) {
        throw Error('Invalid preview partition')
      }
      return { solution }
    },
  }
}

export type GalaxyPreview = ReturnType<typeof openGalaxyPreview>
