import { galaxyFingerprint, type GalaxyGrid } from '../domain/galaxies'
import { decodeGalaxyProgress, type GalaxySave } from './galaxySnapshot'
import { validPlayTime, type PlayTime } from './playTime'

// Outside the portable daily-puzzles keyspace. Neither old nor new backups
// can export or supply local work, visit identities or solver receipts.
export const initialRevision = 'initial'
const prefix = 'galaxy-local/command/'
const forBoard = (id: string) => prefix + id + '/'
export const pendingBoards = () => new Set(Object.keys(localStorage)
  .filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length).split('/')[0]!))

export type GalaxyVisit = { readonly board: GalaxyGrid; readonly generation: string }
type Cursor = { visit: string; sequence: number; revision: string }
const cursors = new WeakMap<GalaxyVisit, Cursor>()

export function startVisit(board: GalaxyGrid, generation: string, progress: GalaxySave | null): GalaxyVisit {
  const handle = Object.freeze({ board, generation })
  cursors.set(handle, { visit: crypto.randomUUID(), sequence: 0, revision: progress?.revision ?? initialRevision })
  return handle
}

export function currentRevision(row: ProgressState) {
  return row.progress?.revision ?? initialRevision
}

export function visitRevision(handle: GalaxyVisit) {
  const cursor = cursors.get(handle)
  if (!cursor) throw Error('Unknown Galaxies visit')
  return cursor.revision
}

type Command = Cursor & {
  generation: string
  time: PlayTime
  hints: number
  edit?: GalaxySave
}
type Ack = { sequence: number; conflict?: number }
export type ProgressState = {
  generation: string
  progress: GalaxySave | null
  acknowledgements?: Map<string, Ack>
}

const commandKey = (id: string, cmd: Command) => forBoard(id) + cmd.generation + '/' + cmd.visit + '/' + cmd.sequence

export function enqueue(handle: GalaxyVisit, time: PlayTime, hints: number, edit?: GalaxySave, revision?: string | null) {
  const cursor = cursors.get(handle)
  if (!cursor) throw Error('Unknown Galaxies visit')
  const visitPrefix = forBoard(handle.board.id) + handle.generation + '/' + cursor.visit + '/'
  if (Object.keys(localStorage).filter(key => key.startsWith(visitPrefix)).length >= 64) {
    throw Error('Galaxies pending queue full')
  }
  const cmd: Command = {
    visit: cursor.visit, sequence: cursor.sequence + 1, generation: handle.generation,
    revision: edit ? cursor.revision : revision ?? initialRevision,
    time: { elapsedMs: time.elapsedMs, ...(time.attemptElapsedMs === undefined ? {} : { attemptElapsedMs: time.attemptElapsedMs }) },
    hints, ...(edit ? { edit } : {}),
  }
  // One immutable key per outstanding operation. A late acknowledgement can
  // never remove the next entry, even when it arrives from another document.
  const key = commandKey(handle.board.id, cmd)
  localStorage.setItem(key, JSON.stringify(cmd))
  cursor.sequence = cmd.sequence
  if (edit) cursor.revision = edit.revision
  return cmd
}

export function outcome(row: ProgressState | undefined, cmd: Command) {
  if (row?.generation !== cmd.generation) return 'superseded'
  const ack = row.acknowledgements?.get(cmd.visit)
  if (!ack || ack.sequence < cmd.sequence) throw Error('Galaxies command was not acknowledged')
  return ack.conflict !== undefined && ack.conflict <= cmd.sequence ? 'conflict' : 'committed'
}

function parse(board: GalaxyGrid, key: string, raw: string): Command {
  const cmd: Command = JSON.parse(raw)
  if (typeof cmd.visit !== 'string' || typeof cmd.generation !== 'string' || typeof cmd.revision !== 'string'
    || commandKey(board.id, cmd) !== key || !Number.isSafeInteger(cmd.sequence) || cmd.sequence < 1
    || !validPlayTime(cmd.time) || !Number.isSafeInteger(cmd.hints) || cmd.hints < 0
    || (cmd.edit !== undefined && (!decodeGalaxyProgress(board, cmd.edit) || !Number.isFinite(cmd.edit.savedAt)
      || typeof cmd.edit.revision !== 'string' || !cmd.edit.revision))) throw Error('Invalid pending Galaxies command')
  return cmd
}

// Compare the parent revision inside the write transaction, never by wall
// contents or timestamp. Independent counter increases survive a lost edit.
function apply(board: GalaxyGrid, row: ProgressState, cmd: Command, ack: Ack) {
  const previous = row.progress
  const matches = currentRevision(row) === cmd.revision
  if (cmd.edit && !matches) ack.conflict ??= cmd.sequence
  const selected: GalaxySave = cmd.edit && matches ? cmd.edit : previous ?? {
    version: 1, board: galaxyFingerprint(board), walls: [], revision: initialRevision,
    savedAt: Date.now(), elapsedMs: 0, hints: 0,
  }
  const attempt = !cmd.edit && matches ? cmd.time.attemptElapsedMs : undefined
  row.progress = {
    ...selected,
    elapsedMs: Math.max(previous?.elapsedMs ?? 0, cmd.time.elapsedMs),
    hints: Math.max(previous?.hints ?? 0, cmd.hints),
    ...(attempt === undefined ? {} : { attemptElapsedMs: Math.max(selected.attemptElapsedMs ?? 0, attempt) }),
  }
  ack.sequence = cmd.sequence
}

/** Mutate only the transaction's private copy. Remove keys only after commit. */
export function reconcileCommands(board: GalaxyGrid, row: ProgressState, removeAfterCommit: string[]) {
  const keys = Object.keys(localStorage).filter(key => key.startsWith(forBoard(board.id)))
  const commands: Command[] = []
  for (const key of keys) {
    const raw = localStorage.getItem(key)
    if (raw === null) continue
    removeAfterCommit.push(key)
    if (key.startsWith(forBoard(board.id) + row.generation + '/')) commands.push(parse(board, key, raw))
  }
  // A visit's edits form a chain. Across visits the first matching parent
  // wins. Storage enumeration order is not a chronology.
  commands.sort((a, b) => a.visit.localeCompare(b.visit) || a.sequence - b.sequence)
  let changed = false
  for (const cmd of commands) {
    const acks = row.acknowledgements ??= new Map()
    const ack = acks.get(cmd.visit) ?? { sequence: 0 }
    if (ack.sequence >= cmd.sequence) continue
    if (ack.sequence + 1 !== cmd.sequence) throw Error('Missing earlier Galaxies command')
    apply(board, row, cmd, ack)
    acks.set(cmd.visit, ack)
    changed = true
  }
  return changed
}
