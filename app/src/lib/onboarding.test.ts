// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PUZZLE_TYPES } from '../domain/board'
import { STATS_STORAGE_KEY } from './stats'
import {
  emptyOnboardingRecord,
  familyOfStoredKey,
  hasPlayedEvidence,
  isIntroduced,
  isPlayedProgressValue,
  markIntroduced,
  ONBOARDING_STORAGE_KEY,
  parseOnboardingRecord,
  readOnboardingRecord,
  shouldShowOnboarding,
} from './onboarding'

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('parseOnboardingRecord', () => {
  it('treats absent, empty, corrupt and wrong-version values as nothing introduced', () => {
    expect(parseOnboardingRecord(null)).toEqual(emptyOnboardingRecord())
    expect(parseOnboardingRecord('')).toEqual(emptyOnboardingRecord())
    expect(parseOnboardingRecord('{not json')).toEqual(emptyOnboardingRecord())
    expect(parseOnboardingRecord('42')).toEqual(emptyOnboardingRecord())
    expect(parseOnboardingRecord('{"version":2,"introduced":{"queens":1}}')).toEqual(emptyOnboardingRecord())
    expect(parseOnboardingRecord('{"version":1}')).toEqual(emptyOnboardingRecord())
  })

  it('keeps only known families with whole-number timestamps', () => {
    const record = parseOnboardingRecord(JSON.stringify({
      version: 1,
      introduced: { queens: 1761500000000, trio: -1, 'star-battle': 1.5, 'not-a-game': 5 },
      futureField: 'kept nowhere',
    }))
    expect(record.introduced).toEqual({ queens: 1761500000000 })
  })
})

describe('markIntroduced and readOnboardingRecord', () => {
  it('round-trips per family and preserves earlier acknowledgements', () => {
    expect(markIntroduced('queens', 1000)).toBe(true)
    expect(markIntroduced('trio', 2000)).toBe(true)
    const record = readOnboardingRecord()
    expect(isIntroduced(record, 'queens')).toBe(true)
    expect(isIntroduced(record, 'trio')).toBe(true)
    expect(isIntroduced(record, 'sudoku')).toBe(false)
    expect(record.introduced['queens']).toBe(1000)
    expect(JSON.parse(localStorage.getItem(ONBOARDING_STORAGE_KEY)!).version).toBe(1)
  })

  it('returns false without throwing when storage rejects the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    expect(markIntroduced('queens')).toBe(false)
    expect(readOnboardingRecord()).toEqual(emptyOnboardingRecord())
  })

  it('reads as empty without throwing when storage rejects the read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(readOnboardingRecord()).toEqual(emptyOnboardingRecord())
    expect(shouldShowOnboarding('queens')).toBe(true)
  })
})

describe('familyOfStoredKey', () => {
  it('maps daily progress keys to their family through the puzzle id', () => {
    expect(familyOfStoredKey('daily-puzzles.marks-progress.2026-10-27')).toBe('queens')
    expect(familyOfStoredKey('daily-puzzles.marks-progress.2026-10-27-star')).toBe('star-battle')
    expect(familyOfStoredKey('daily-puzzles.track-progress.2026-10-27-tracks-small')).toBe('train-tracks')
    expect(familyOfStoredKey('daily-puzzles.sudoku.v1.2026-10-27-sudoku-hard')).toBe('sudoku')
    expect(familyOfStoredKey('daily-puzzles.word-progress.2026-10-27-words.v2')).toBe('word-paths')
    expect(familyOfStoredKey('daily-puzzles.enclosure-progress.2026-10-27-enclosure')).toBe('enclosure')
  })

  it('ignores preview attempts and unrelated keys', () => {
    expect(familyOfStoredKey('daily-puzzles.word-progress.preview.2026-10-14-words')).toBeNull()
    expect(familyOfStoredKey('daily-puzzles.trio-preview.v1.abc')).toBeNull()
    expect(familyOfStoredKey('daily-puzzles:theme')).toBeNull()
    expect(familyOfStoredKey('daily-puzzles:stats')).toBeNull()
  })

  it('maps lesson keys to their family', () => {
    expect(familyOfStoredKey('daily-puzzles:queens-lessons:v1')).toBe('queens')
    expect(familyOfStoredKey('daily-puzzles:train-tracks-lessons:v1')).toBe('train-tracks')
    expect(familyOfStoredKey('daily-puzzles:no-such-game-lessons:v1')).toBeNull()
  })
})

describe('isPlayedProgressValue', () => {
  it('counts recorded play time or shown hints', () => {
    expect(isPlayedProgressValue('{"elapsedMs":5000,"queens":[]}')).toBe(true)
    expect(isPlayedProgressValue('{"elapsedMs":0,"hints":1}')).toBe(true)
  })

  it('does not count a zero-time save written just by opening the page', () => {
    expect(isPlayedProgressValue('{"version":1,"elapsedMs":0,"hints":0,"queens":[],"marks":[]}')).toBe(false)
    expect(isPlayedProgressValue('{"version":1}')).toBe(false)
    expect(isPlayedProgressValue('not json')).toBe(false)
    expect(isPlayedProgressValue(null)).toBe(false)
  })
})

describe('shouldShowOnboarding', () => {
  it('shows for every family on a fresh browser, and never touches the network', () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    vi.stubGlobal('caches', undefined)
    for (const type of PUZZLE_TYPES) expect(shouldShowOnboarding(type)).toBe(true)
    vi.unstubAllGlobals()
  })

  it('stays hidden once the family is acknowledged', () => {
    markIntroduced('queens', 1)
    expect(shouldShowOnboarding('queens')).toBe(false)
    expect(shouldShowOnboarding('star-battle')).toBe(true)
  })

  it('treats a recorded solve as evidence the family was played', () => {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify([
      { id: '2026-10-27', puzzleType: 'queens', size: 8, elapsedMs: 61000, hints: 1, solvedAt: 1761500000000 },
    ]))
    expect(hasPlayedEvidence('queens')).toBe(true)
    expect(shouldShowOnboarding('queens')).toBe(false)
    expect(shouldShowOnboarding('tents')).toBe(true)
  })

  it('treats a saved unfinished daily attempt with play time as evidence', () => {
    localStorage.setItem('daily-puzzles.marks-progress.2026-10-26', '{"version":1,"elapsedMs":42000,"hints":0,"queens":[3],"marks":[]}')
    expect(shouldShowOnboarding('queens')).toBe(false)
  })

  it('still shows when the only progress record is the zero-time save written by opening a page', () => {
    // The play clock saves on unmount even with no moves, so a bare visit must
    // not count as having played — that is the prefetch guard.
    localStorage.setItem('daily-puzzles.marks-progress.2026-10-26', '{"version":1,"elapsedMs":0,"hints":0,"queens":[],"marks":[]}')
    expect(hasPlayedEvidence('queens')).toBe(false)
    expect(shouldShowOnboarding('queens')).toBe(true)
  })

  it('ignores preview progress and finished lessons of other families', () => {
    localStorage.setItem('daily-puzzles.word-progress.preview.2026-10-14-words', '{}')
    localStorage.setItem('daily-puzzles:trio-lessons:v1', '["t1"]')
    expect(shouldShowOnboarding('word-paths')).toBe(true)
    expect(shouldShowOnboarding('trio')).toBe(false)
    expect(shouldShowOnboarding('queens')).toBe(true)
  })

  it('survives a throwing localStorage by showing (the safe default) without crashing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => { throw new Error('denied') })
    expect(shouldShowOnboarding('queens')).toBe(true)
  })
})

it('uses reconciled Galaxies progress for first-run evidence and ignores a retired v1 shadow', () => {
  const key = 'daily-puzzles.galaxies.v1.2026-09-26-galaxies'
  localStorage.setItem(key, '{"elapsedMs":500}')
  expect(shouldShowOnboarding('galaxies', {})).toBe(true)
  expect(shouldShowOnboarding('galaxies', { [key]: '{"elapsedMs":0,"hints":0}' })).toBe(true)
  localStorage.removeItem(key)
  expect(shouldShowOnboarding('galaxies', { [key]: '{"hints":1}' })).toBe(false)
})
