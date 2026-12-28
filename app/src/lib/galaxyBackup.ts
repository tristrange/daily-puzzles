import { puzzleTypeOf } from '../domain/dates'
import { STATS_STORAGE_KEY } from './stats'
import type { GalaxyGrid } from '../domain/galaxies'
import { exportBackup, importBackup, isBackupEnvelope, localBackupKeys, type BackupImport } from './backup'
import { galaxyClaimPrefix, type connectGalaxyRepository } from './galaxyRepository'
import { galaxyHistoryLock } from './galaxyFinish'
import { galaxyProgressPrefix } from './galaxySnapshot'

type Repository = Awaited<ReturnType<typeof connectGalaxyRepository>>

/** Standalone adapter. Switch Stats and published play together. */
export async function exportWithGalaxyProgress(repository: Repository): Promise<string> {
  return exportBackup(await repository.snapshotKeys(localBackupKeys))
}

export async function importWithGalaxyProgress(
  repository: Repository,
  value: string,
  boardFor: (id: string) => Promise<GalaxyGrid>,
): Promise<BackupImport> {
  const envelope: unknown = JSON.parse(value)
  if (Array.isArray(envelope)) return galaxyHistoryLock().request(STATS_STORAGE_KEY, () => importBackup(value))
  if (!isBackupEnvelope(envelope)) throw Error('Invalid backup')

  const other: Record<string, string> = {}
  const attempts = new Map<string, string>()
  for (const [key, raw] of Object.entries(envelope.keys)) {
    if (key.startsWith(galaxyClaimPrefix)) continue
    if (key.startsWith(galaxyProgressPrefix)) attempts.set(key.slice(galaxyProgressPrefix.length), raw)
    else other[key] = raw
  }
  const restoreOther = () => importBackup(JSON.stringify({ ...envelope, keys: other }))
  const result = STATS_STORAGE_KEY in other
    ? await galaxyHistoryLock().request(STATS_STORAGE_KEY, restoreOther)
    : restoreOther()
  let { restored, persisted } = result
  for (const [id, raw] of attempts) {
    try {
      if (puzzleTypeOf(id) !== 'galaxies') throw Error('Invalid Galaxies ID')
      const board = await boardFor(id)
      if (board.id !== id) throw Error('Wrong board for imported save')
      await repository.restore(board, raw)
      restored++
    } catch {
      persisted = false
    }
  }
  return { ...result, restored, persisted }
}
