import type { GalaxyGrid } from '../domain/galaxies'
import { isGalaxyPuzzle } from '../domain/puzzle'
import { localBackupKeys } from './backup'
import { exportWithGalaxyProgress, importWithGalaxyProgress } from './galaxyBackup'
import { connectGalaxyRepository } from './galaxyRepository'
import { decodeGalaxyProgress, galaxyProgressKey } from './galaxySnapshot'
import { loadPuzzle, readDownloadedPuzzle } from './puzzles'

// Keep the connection alive across route changes. A pagehide flush or
// a pending solve can still be waiting for the history lock after unmount.
let connection: ReturnType<typeof connectGalaxyRepository> | undefined
function repository() {
  return connection ??= connectGalaxyRepository().catch(error => {
    connection = undefined
    throw error
  })
}

export async function openGalaxySession(board: GalaxyGrid) {
  const db = await repository()
  const opened = await db.open(board)
  return { ...opened, db, initial: decodeGalaxyProgress(board, opened.progress) }
}

export type GalaxySession = Awaited<ReturnType<typeof openGalaxySession>>

export async function galaxyElapsed(board: GalaxyGrid) {
  const row = await (await repository()).read(board)
  if (row) return row.progress?.elapsedMs ?? null
  return decodeGalaxyProgress(board, JSON.parse(localStorage.getItem(galaxyProgressKey(board)) ?? 'null'))?.elapsedMs ?? null
}

export async function galaxyKeys() {
  return (await repository()).snapshotKeys(localBackupKeys)
}

export async function exportPlayerBackup() {
  return exportWithGalaxyProgress(await repository())
}

export async function restorePlayerBackup(value: string) {
  // Non-Galaxies imports should not require an IndexedDB connection.
  return importWithGalaxyProgress({
    restore: async (board, raw) => (await repository()).restore(board, raw),
  }, value, async id => {
    const puzzle = await readDownloadedPuzzle(id) ?? await loadPuzzle(id)
    if (!isGalaxyPuzzle(puzzle)) throw Error('Expected Galaxies puzzle')
    return puzzle.board
  })
}
