/**
 * The Stats adapter projects current Galaxies rows into the localStorage
 * snapshot before export and routes their imports through IndexedDB.
 * The remaining `daily-puzzles*` keys travel with those rows in one
 * versioned envelope, so moving to another browser or device carries
 * in-progress games, lesson progress, preferences, the returned hint, the
 * anonymous leaderboard identity and the solve history — not just the stats.
 *
 * Download caches live in CacheStorage, not localStorage, so they are
 * naturally out of the backup: they are re-fetched on demand and would only
 * bloat the file. The envelope is versioned so a future format change can be
 * recognised instead of misread; a bare array is still accepted as the
 * pre-envelope stats-only backup.
 */

import { importStoredStats, readStoredStats, STATS_STORAGE_KEY, type SolveRecord } from './stats'
import { announceStoredTheme, applyTheme, readStoredTheme } from './theme'
import { applyCustomization, readCustomization } from './customization'

/** Portable keys only. Galaxies commands and finish receipts stay on this device. */
export const BACKUP_PREFIX = 'daily-puzzles'
export const BACKUP_APP = 'daily-puzzles'
export const BACKUP_VERSION = 1

export type BackupEnvelope = {
  readonly app: typeof BACKUP_APP
  readonly version: number
  readonly exportedAt: number
  readonly keys: Readonly<Record<string, string>>
}

/** Snapshot the app-owned localStorage keys for the v1 envelope. */
export function localBackupKeys(): Record<string, string> {
  const keys: Record<string, string> = {}
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index)
    if (key === null || !key.startsWith(BACKUP_PREFIX)) continue
    const value = localStorage.getItem(key)
    if (value !== null) keys[key] = value
  }
  return keys
}

export function exportBackup(keys = localBackupKeys()): string {
  const envelope: BackupEnvelope = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    keys,
  }
  return JSON.stringify(envelope, null, 2)
}

/**
 * Re-apply the stored appearance to the running page. An import writes the
 * theme and customization keys, but the document attributes are set at boot
 * and by the pickers, and a mounted picker holds its own state — so without
 * this, a restored theme would only appear after a reload.
 */
export function applyStoredAppearance(): void {
  applyTheme(readStoredTheme())
  applyCustomization(readCustomization())
  announceStoredTheme()
}

export type BackupImport = {
  /** Non-stats keys written from the envelope. */
  readonly restored: number
  /** The merged solve history after the import. */
  readonly records: readonly SolveRecord[]
  /** Valid solves the backup's stats entry added. */
  readonly imported: number
  /** Whether every write landed; false means this browser refused storage. */
  readonly persisted: boolean
  /** True for a bare stats array, the pre-envelope backup format. */
  readonly legacy: boolean
}

export function isBackupEnvelope(value: unknown): value is BackupEnvelope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record['app'] !== BACKUP_APP) return false
  const version = record['version']
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > BACKUP_VERSION) return false
  if (typeof record['exportedAt'] !== 'number' || !Number.isFinite(record['exportedAt'])) return false
  const keys = record['keys']
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) return false
  return Object.entries(keys).every(([key, raw]) => key.startsWith(BACKUP_PREFIX) && typeof raw === 'string')
}

/**
 * Restore a backup file. An envelope restores every key it carries (the solve
 * history still merges through `importStoredStats`, so a replayed first solve
 * never overwrites the one already here); a bare array is treated as the
 * legacy stats-only backup. Throws on malformed JSON or an unrecognised
 * envelope, leaving storage untouched.
 */
export function importBackup(value: string): BackupImport {
  const parsed: unknown = JSON.parse(value)
  if (Array.isArray(parsed)) {
    const result = importStoredStats(value)
    return { restored: 0, records: result.records, imported: result.imported, persisted: result.persisted, legacy: true }
  }
  if (!isBackupEnvelope(parsed)) throw new Error('not a daily-puzzles backup')
  const statsValue = parsed.keys[STATS_STORAGE_KEY]
  const stats = statsValue === undefined
    ? { records: readStoredStats(), imported: 0, persisted: true }
    : importStoredStats(statsValue)
  let restored = 0
  let persisted = stats.persisted
  for (const [key, raw] of Object.entries(parsed.keys)) {
    if (key === STATS_STORAGE_KEY) continue
    try {
      localStorage.setItem(key, raw)
      restored++
    } catch {
      persisted = false
    }
  }
  return { restored, records: stats.records, imported: stats.imported, persisted, legacy: false }
}
