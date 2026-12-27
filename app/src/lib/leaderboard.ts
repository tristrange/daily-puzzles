import { attemptTime, validPlayTime, type PlayTime } from './playTime'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isPuzzleId, puzzleTypeOf } from '../domain/dates'

export type LeaderboardConfig = { readonly url: string; readonly publishableKey: string; readonly siteKey: string }
export type LeaderboardEntry = { readonly rank: number; readonly nickname: string; readonly elapsed_ms: number; readonly attempt_elapsed_ms?: number; readonly hints: number; readonly score?: number; readonly is_you: boolean }
export type LeaderboardSnapshot = { readonly entries: readonly LeaderboardEntry[]; readonly total: number; readonly own_entry: LeaderboardEntry | null }
export type LeaderboardResult = PlayTime & { readonly id: string; readonly nickname: string; readonly hints: number; readonly score?: number }

export function parseLeaderboardConfig(values: Record<string, unknown>): LeaderboardConfig | null {
  const url = values['VITE_SUPABASE_URL'], publishableKey = values['VITE_SUPABASE_PUBLISHABLE_KEY'], siteKey = values['VITE_TURNSTILE_SITE_KEY']
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)
    || typeof publishableKey !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
    || typeof siteKey !== 'string' || !/^0x[A-Za-z0-9_-]+$/.test(siteKey)) return null
  return { url: url.replace(/\/$/, ''), publishableKey, siteKey }
}

export function leaderboardSessionKey(url: string): string {
  return `daily-puzzles:leaderboard:auth:${new URL(url).hostname}`
}

export function isLeaderboardCatalogReady(puzzleId: string): boolean {
  // Galaxies has no backend catalog migration; lift this narrow gate only with catalog readiness.
  return isPuzzleId(puzzleId) && puzzleTypeOf(puzzleId) !== 'galaxies'
}

export function createLeaderboardClient(config: LeaderboardConfig, storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): SupabaseClient {
  return createClient(config.url, config.publishableKey, {
    auth: { detectSessionInUrl: false, storageKey: leaderboardSessionKey(config.url), ...(storage ? { storage } : {}) },
    global: { fetch: (input, init) => fetch(input, { ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) }) },
  })
}

export function isScoreNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Enclosure scores are signed under the weighted rules: zero and negative
 * totals are valid, comparable results, so only the score itself relaxes.
 * Ranks, times and hint counts stay non-negative, and the backend still
 * validates the score against the puzzle's constructor bounds.
 */
export function isSignedScoreNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= -7 && value <= 206
}
export function isLeaderboardNickname(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim() && /^[-A-Za-z0-9_ ]{2,20}$/.test(value)
}
function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}
function entry(value: unknown, total: number, enclosure: boolean): LeaderboardEntry | null {
  const row = object(value)
  if (!row) return null
  const { rank, nickname, elapsed_ms, hints, is_you } = row
  if (!isScoreNumber(rank) || rank < 1 || rank > total || !isLeaderboardNickname(nickname)
    || !isScoreNumber(elapsed_ms) || !isScoreNumber(hints) || typeof is_you !== 'boolean') return null
  const score = row['score']
  if (enclosure && (!isSignedScoreNumber(score) || hints !== 0)) return null
  if (!enclosure && score !== undefined && score !== null) return null
  const attempt = attemptTime(row['attempt_elapsed_ms'], elapsed_ms).attemptElapsedMs
  return { rank, nickname, elapsed_ms, hints, is_you, ...(enclosure && typeof score === 'number' ? { score } : {}), ...(attempt === undefined ? {} : { attempt_elapsed_ms: attempt }) }
}
const unavailable = () => new Error('Leaderboard unavailable. Please try again.')

export async function readLeaderboard(client: SupabaseClient, puzzleId: string): Promise<LeaderboardSnapshot> {
  if (!isPuzzleId(puzzleId)) throw unavailable()
  const { data, error } = await client.rpc('get_leaderboard', { p_puzzle_id: puzzleId }).abortSignal(AbortSignal.timeout(15_000))
  if (error) throw error.code === '22023' ? new Error('This leaderboard is not available yet.') : unavailable()
  const board = object(data)
  if (!board || !isScoreNumber(board['total']) || !Array.isArray(board['entries']) || board['entries'].length > 25
    || board['entries'].length > board['total']) throw unavailable()
  const enclosure = puzzleTypeOf(puzzleId) === 'enclosure'
  const entries: LeaderboardEntry[] = []
  for (const value of board['entries']) {
    const row = entry(value, board['total'], enclosure)
    if (!row) throw unavailable()
    entries.push(row)
  }
  const own = board['own_entry'] === null ? null : entry(board['own_entry'], board['total'], enclosure)
  if (board['own_entry'] !== null && (!own || !own.is_you)) throw unavailable()
  return { entries, total: board['total'], own_entry: own }
}

async function ownerAuthorization(client: SupabaseClient, expectedOwner: string): Promise<string> {
  const { data, error } = await client.auth.getSession()
  if (error || !data.session || data.session.user.id !== expectedOwner) throw new Error('The original player session is required. Join again to publish.')
  return `Bearer ${data.session.access_token}`
}

export async function submitLeaderboardResult(client: SupabaseClient, result: LeaderboardResult, expectedOwner: string): Promise<'created' | 'existing'> {
  if (!isLeaderboardCatalogReady(result.id) || !isLeaderboardNickname(result.nickname) || !validPlayTime(result) || !isScoreNumber(result.hints)) throw unavailable()
  const enclosure = puzzleTypeOf(result.id) === 'enclosure'
  if (enclosure ? !isSignedScoreNumber(result.score) || result.hints !== 0 : result.score !== undefined) throw unavailable()
  const authorization = await ownerAuthorization(client, expectedOwner)
  const { data, error } = await client.rpc(enclosure ? 'submit_enclosure_result' : 'submit_result', { p_puzzle_id: result.id, p_nickname: result.nickname,
    p_elapsed_ms: result.elapsedMs, ...(enclosure ? { p_score: result.score } : { p_hints: result.hints }), ...(result.attemptElapsedMs === undefined ? {} : { p_attempt_elapsed_ms: result.attemptElapsedMs }) }).setHeader('Authorization', authorization).abortSignal(AbortSignal.timeout(15_000))
  const status = object(data)?.['status']
  if (error || (status !== 'created' && status !== 'existing')) throw unavailable()
  return status
}

export async function removeLeaderboardResults(client: SupabaseClient, expectedOwner: string): Promise<number> {
  const authorization = await ownerAuthorization(client, expectedOwner)
  const { data, error } = await client.rpc('remove_my_results').setHeader('Authorization', authorization).abortSignal(AbortSignal.timeout(15_000))
  if (error || !isScoreNumber(data)) throw unavailable()
  return data
}
