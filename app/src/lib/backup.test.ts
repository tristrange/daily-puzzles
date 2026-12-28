// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyStoredAppearance, BACKUP_VERSION, exportBackup, importBackup } from './backup'
import { readStoredStats, STATS_STORAGE_KEY, type SolveRecord } from './stats'

const solve = (id: string, solvedAt: number): SolveRecord => ({
  id,
  puzzleType: 'queens',
  size: 8,
  elapsedMs: 60_000,
  hints: 0,
  solvedAt,
})

/** A localStorage stub that supports enumeration, which export needs. */
function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    get length() { return map.size },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  })
  return map
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('exportBackup', () => {
  it('wraps every daily-puzzles key in a versioned envelope and skips foreign keys', () => {
    stubStorage({
      [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 1)]),
      'daily-puzzles:theme': 'dark',
      'daily-puzzles.trio.v1.2026-10-18-trio': '{"version":1}',
      'unrelated-key': 'nope',
    })
    const envelope = JSON.parse(exportBackup())
    expect(envelope['app']).toBe('daily-puzzles')
    expect(envelope['version']).toBe(BACKUP_VERSION)
    expect(typeof envelope['exportedAt']).toBe('number')
    expect(Object.keys(envelope['keys']).sort()).toEqual([
      'daily-puzzles.trio.v1.2026-10-18-trio',
      STATS_STORAGE_KEY,
      'daily-puzzles:theme',
    ])
    expect(envelope['keys']['daily-puzzles:theme']).toBe('dark')
  })
})

describe('importBackup', () => {
  it('restores every key of an envelope and merges its solve history', () => {
    const map = stubStorage({
      [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]),
      'daily-puzzles:theme': 'light',
    })
    const backup = JSON.stringify({
      app: 'daily-puzzles',
      version: BACKUP_VERSION,
      exportedAt: 5,
      keys: {
        [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 50), solve('2026-10-06', 60)]),
        'daily-puzzles:theme': 'dark',
        'daily-puzzles:auto-mark': 'true',
      },
    })

    const result = importBackup(backup)

    expect(result.legacy).toBe(false)
    expect(result.restored).toBe(2)
    // `imported` counts the valid records the file carried, not the ones newly added.
    expect(result.imported).toBe(2)
    expect(result.persisted).toBe(true)
    // Merge keeps the earliest solve per puzzle id, as a replay does.
    expect(result.records.map((record) => `${record.id}@${record.solvedAt}`)).toEqual([
      '2026-10-05@50',
      '2026-10-06@60',
    ])
    expect(map.get('daily-puzzles:theme')).toBe('dark')
    expect(map.get('daily-puzzles:auto-mark')).toBe('true')
    expect(readStoredStats()).toEqual(result.records)
  })

  it('accepts a legacy bare stats array', () => {
    const map = stubStorage({ [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]) })
    const result = importBackup(JSON.stringify([solve('2026-10-07', 70)]))
    expect(result.legacy).toBe(true)
    expect(result.restored).toBe(0)
    expect(result.imported).toBe(1)
    expect(result.persisted).toBe(true)
    expect(result.records.map((record) => record.id)).toEqual(['2026-10-05', '2026-10-07'])
    expect(map.get(STATS_STORAGE_KEY)).toBe(JSON.stringify(result.records))
  })

  it('restores an envelope without a stats entry and keeps the current history', () => {
    stubStorage({ [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]) })
    const result = importBackup(JSON.stringify({
      app: 'daily-puzzles',
      version: BACKUP_VERSION,
      exportedAt: 5,
      keys: { 'daily-puzzles:theme': 'dark' },
    }))
    expect(result.imported).toBe(0)
    expect(result.restored).toBe(1)
    expect(result.records.map((record) => record.id)).toEqual(['2026-10-05'])
  })

  it.each([
    '{not json',
    '"just a string"',
    JSON.stringify({ app: 'other-app', version: 1, exportedAt: 1, keys: {} }),
    JSON.stringify({ app: 'daily-puzzles', version: BACKUP_VERSION + 1, exportedAt: 1, keys: {} }),
    JSON.stringify({ app: 'daily-puzzles', version: 1, exportedAt: 1, keys: { 'foreign-key': 'x' } }),
    JSON.stringify({ app: 'daily-puzzles', version: 1, exportedAt: 1, keys: { 'daily-puzzles:theme': 7 } }),
  ])('rejects %s without touching storage', (text) => {
    const map = stubStorage({ [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]), 'daily-puzzles:theme': 'light' })
    expect(() => importBackup(text)).toThrow()
    expect(map.get(STATS_STORAGE_KEY)).toBe(JSON.stringify([solve('2026-10-05', 100)]))
    expect(map.get('daily-puzzles:theme')).toBe('light')
  })

  it('reports when the browser refuses the writes', () => {
    const map = new Map(Object.entries({
      [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]),
    }))
    vi.stubGlobal('localStorage', {
      get length() { return map.size },
      key: (index: number) => [...map.keys()][index] ?? null,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { if (key === 'daily-puzzles:theme') throw new Error('blocked'); map.set(key, value) },
      removeItem: (key: string) => void map.delete(key),
    })
    const result = importBackup(JSON.stringify({
      app: 'daily-puzzles',
      version: BACKUP_VERSION,
      exportedAt: 5,
      keys: {
        [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-06', 60)]),
        'daily-puzzles:theme': 'dark',
        'daily-puzzles:auto-mark': 'true',
      },
    }))
    expect(result.persisted).toBe(false)
    expect(result.restored).toBe(1)
    expect(result.imported).toBe(1)
    expect(map.get('daily-puzzles:auto-mark')).toBe('true')
  })
})

describe('applyStoredAppearance', () => {
  it('re-applies the stored theme and palette to the document after an import', () => {
    stubStorage({
      'daily-puzzles:theme': 'dark',
      'daily-puzzles:customization': JSON.stringify({ version: 1, palette: 'warm', games: [] }),
    })
    applyStoredAppearance()
    expect(document.documentElement.dataset['theme']).toBe('dark')
    expect(document.documentElement.dataset['palette']).toBe('warm')
  })

  it('falls back to system and classic when the backup had no appearance keys', () => {
    stubStorage()
    document.documentElement.dataset['theme'] = 'light'
    document.documentElement.dataset['palette'] = 'cool'
    applyStoredAppearance()
    expect(document.documentElement.dataset['theme']).toBe('system')
    expect(document.documentElement.dataset['palette']).toBe('classic')
  })
})

describe('customization roundtrip through the general backup', () => {
  afterEach(() => {
    delete document.documentElement.dataset['regionOutlines']
    delete document.documentElement.dataset['palette']
    delete document.documentElement.dataset['theme']
  })

  it('restores regionOutlines, the root appearance attributes and every other customization field', () => {
    // A fully customized save: non-default palette, reordered games, outlines on.
    stubStorage({
      [STATS_STORAGE_KEY]: JSON.stringify([solve('2026-10-05', 100)]),
      'daily-puzzles:theme': 'dark',
      'daily-puzzles:customization': JSON.stringify({ version: 1, palette: 'forest', games: ['tents', 'queens'], regionOutlines: true }),
      'daily-puzzles:auto-mark': 'true',
    })
    const exported = exportBackup()

    // Simulate a fresh device: empty storage, no appearance attributes applied.
    const map = stubStorage()
    const result = importBackup(exported)
    expect(result.persisted).toBe(true)
    applyStoredAppearance()

    // The customization survives the roundtrip field for field...
    const restored = JSON.parse(map.get('daily-puzzles:customization')!)
    expect(restored.regionOutlines).toBe(true)
    expect(restored.palette).toBe('forest')
    expect(restored.games.slice(0, 2)).toEqual(['tents', 'queens'])
    // ...and the root attributes follow it, regionOutlines included — this is
    // the applyStoredAppearance path a backup import runs on.
    expect(document.documentElement.dataset['regionOutlines']).toBe('true')
    expect(document.documentElement.dataset['palette']).toBe('forest')
    expect(document.documentElement.dataset['theme']).toBe('dark')
    // The rest of the envelope comes along too.
    expect(map.get('daily-puzzles:auto-mark')).toBe('true')
    expect(result.records.map((record) => record.id)).toEqual(['2026-10-05'])
  })

  it('reads a legacy customization save without the flag as outlines off and clears the attribute', () => {
    // A save written before regionOutlines existed carries no such field.
    const legacy = JSON.stringify({ version: 1, palette: 'cool', games: ['queens'] })
    stubStorage({ 'daily-puzzles:customization': legacy })
    const exported = exportBackup()

    const map = stubStorage()
    // A previous session on this device had outlines on; the legacy restore
    // must clear the attribute rather than leave it stale.
    document.documentElement.dataset['regionOutlines'] = 'true'
    importBackup(exported)
    applyStoredAppearance()

    // The legacy save is preserved verbatim...
    expect(map.get('daily-puzzles:customization')).toBe(legacy)
    // ...reads as outlines off, and the other fields still apply.
    expect(document.documentElement.dataset['regionOutlines']).toBeUndefined()
    expect(document.documentElement.dataset['palette']).toBe('cool')
  })
})
