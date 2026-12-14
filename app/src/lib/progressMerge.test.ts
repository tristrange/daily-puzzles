// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import queen from '@shared/conformance/hint-cases/2026-05-11.puzzle.json'
import tracksSmall from '@shared/conformance/id-cases/tracks-small.accept.json'
import sudokuPreviews from '../data/sudoku-previews.json'
import trioPreviews from '../data/trio-previews.json'
import tentsPreviews from '../data/tents-previews.json'
import nurikabePreviews from '../data/nurikabe-previews.json'
import { marksBoard } from '../domain/helpers'
import { parsePuzzle } from '../domain/puzzle'
import type { GameState } from '../domain/game'
import { TrackGrid } from '../domain/tracks'
import { createTracksGame, MAYBE } from '../domain/tracksGame'
import { createSudokuGame, editSudoku, parseSudokuBoards } from '../domain/sudoku'
import { createTrioGame, editTrio, parseTrioBoard } from '../domain/trio'
import { createTentsGame, editTent, parseTentsBoard } from '../domain/tents'
import { createNurikabeGame, editNurikabeCell, parseNurikabeBoards } from '../domain/nurikabe'
import { WordGrid } from '../domain/wordPaths'
import { createWordGame, submitWord, traceCell } from '../domain/wordGame'
import { EnclosureGrid, enclosureFingerprint, evaluate } from '../domain/enclosure'
import { forgetProgressKey, mergeProgressSnapshots, writeMergedProgress } from './progressMerge'
import { readMarksProgress, storeMarksProgress } from './marksProgress'
import { readTrackProgress, storeTrackProgress } from './trackProgress'
import { readSudokuProgress, storeSudokuProgress } from './sudokuProgress'
import { readTrioProgress, storeTrioProgress } from './trioProgress'
import { readTentsProgress, storeTentsProgress } from './tentsProgress'
import { readNurikabeProgress, storeNurikabeProgress } from './nurikabeProgress'
import { readWordProgress, storeWordProgress } from './wordProgress'
import { readEnclosureProgress, storeEnclosureProgress } from './enclosureProgress'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function memoryStorage() {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  return values
}

/** Another tab's setItem: store the value, then deliver its storage event here. */
function otherTabWrites(values: Map<string, string>, key: string, raw: string): void {
  values.set(key, raw)
  window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: raw, storageArea: localStorage }))
}

function storageEvent(key: string, newValue: string | null): void {
  window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue, storageArea: localStorage }))
}

describe('mergeProgressSnapshots', () => {
  it('keeps the maximum counters and the later board by savedAt', () => {
    const local = { version: 1, board: 'b', queens: [1], elapsedMs: 1000, hints: 5, savedAt: 100 }
    const incoming = { version: 1, board: 'b', queens: [2], elapsedMs: 400, attemptElapsedMs: 300, hints: 2, savedAt: 200 }
    expect(mergeProgressSnapshots(local, incoming)).toEqual({
      version: 1, board: 'b', queens: [2], elapsedMs: 1000, attemptElapsedMs: 300, hints: 5, savedAt: 200,
    })
  })

  it('is commutative and idempotent, also on savedAt ties', () => {
    const a = { version: 1, board: 'b', queens: [1], elapsedMs: 10, hints: 1, savedAt: 100 }
    const b = { version: 1, board: 'b', queens: [2], elapsedMs: 20, hints: 7, savedAt: 100 }
    const merged = mergeProgressSnapshots(a, b)
    expect(merged).toEqual({ version: 1, board: 'b', queens: [2], elapsedMs: 20, hints: 7, savedAt: 100 })
    expect(mergeProgressSnapshots(b, a)).toEqual(merged)
    expect(mergeProgressSnapshots(merged, b)).toEqual(merged)
    expect(mergeProgressSnapshots(a, merged)).toEqual(merged)
  })

  it('keeps the local snapshot when the stored one is for another board or version', () => {
    const local = { version: 1, board: 'b', elapsedMs: 5, savedAt: 1 }
    expect(mergeProgressSnapshots(local, { version: 1, board: 'other', elapsedMs: 999, savedAt: 9e9 })).toEqual(local)
    expect(mergeProgressSnapshots(local, { version: 2, board: 'b', elapsedMs: 999, savedAt: 9e9 })).toEqual(local)
  })

  it('returns the valid side when the other side is not a snapshot', () => {
    const local = { version: 1, board: 'b', elapsedMs: 5 }
    expect(mergeProgressSnapshots(local, 'junk')).toEqual(local)
    expect(mergeProgressSnapshots(local, null)).toEqual(local)
    expect(mergeProgressSnapshots(null, local)).toEqual(local)
    expect(mergeProgressSnapshots([1, 2], local)).toEqual(local)
  })

  it('keeps attemptElapsedMs with the later snapshot instead of maxing it', () => {
    const local = { version: 1, board: 'b', queens: [1], elapsedMs: 5000, attemptElapsedMs: 4000, savedAt: 100 }
    const incoming = { version: 1, board: 'b', queens: [2], elapsedMs: 1000, attemptElapsedMs: 0, savedAt: 200 }
    expect(mergeProgressSnapshots(local, incoming)).toEqual({
      version: 1, board: 'b', queens: [2], elapsedMs: 5000, attemptElapsedMs: 0, savedAt: 200,
    })
  })

  it('merges counters by maximum and drops invalid ones', () => {
    expect(mergeProgressSnapshots({ version: 1, board: 'b', elapsedMs: -1 }, { version: 1, board: 'b', elapsedMs: 5 }))
      .toEqual({ version: 1, board: 'b', elapsedMs: 5 })
    expect(mergeProgressSnapshots({ version: 1, board: 'b', elapsedMs: -1, hints: 2 }, { version: 1, board: 'b', elapsedMs: 'x', hints: 3 }))
      .toEqual({ version: 1, board: 'b', hints: 3 })
    // A snapshot written before savedAt existed still loses the board but keeps its counters.
    expect(mergeProgressSnapshots({ version: 1, board: 'b', queens: [1], elapsedMs: 50, savedAt: 10 },
      { version: 1, board: 'b', queens: [2], elapsedMs: 10, hints: 4 }))
      .toEqual({ version: 1, board: 'b', queens: [1], elapsedMs: 50, hints: 4, savedAt: 10 })
  })
})

describe('writeMergedProgress', () => {
  it('stamps savedAt and merges with the stored snapshot on every write', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const key = 'daily-puzzles.test.write'
    expect(writeMergedProgress(key, { version: 1, board: 'b', queens: [1], elapsedMs: 100, hints: 1 })).toBe(true)
    const first = JSON.parse(values.get(key)!)
    expect(first.savedAt).toBe(1000)
    now.mockReturnValue(2000)
    values.set(key, JSON.stringify({ version: 1, board: 'b', queens: [9], elapsedMs: 5000, hints: 0, savedAt: 1500 }))
    expect(writeMergedProgress(key, { version: 1, board: 'b', queens: [2], elapsedMs: 300, hints: 2 })).toBe(true)
    expect(JSON.parse(values.get(key)!)).toEqual({ version: 1, board: 'b', queens: [2], elapsedMs: 5000, hints: 2, savedAt: 2000 })
  })

  it('replaces an unreadable stored value and reports blocked storage', () => {
    const values = memoryStorage()
    const key = 'daily-puzzles.test.corrupt'
    values.set(key, '{')
    expect(writeMergedProgress(key, { version: 1, board: 'b', elapsedMs: 1 })).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ board: 'b', elapsedMs: 1 })
    forgetProgressKey(key)
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => {} })
    expect(writeMergedProgress(key, { version: 1, board: 'b', elapsedMs: 1 })).toBe(false)
  })

  it('folds another tab’s storage event back in without ping-ponging', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const key = 'daily-puzzles.test.event'
    writeMergedProgress(key, { version: 1, board: 'b', queens: [1], elapsedMs: 1000, hints: 5 })
    now.mockReturnValue(2000)
    const rawB = JSON.stringify({ version: 1, board: 'b', queens: [2], elapsedMs: 400, hints: 2, savedAt: 2000 })
    otherTabWrites(values, key, rawB)
    const merged = JSON.parse(values.get(key)!)
    // Tab B has the later board; tab A's larger counters survive the merge.
    expect(merged).toEqual({ version: 1, board: 'b', queens: [2], elapsedMs: 1000, hints: 5, savedAt: 2000 })
    // Re-delivering the same event changes nothing.
    storageEvent(key, rawB)
    expect(values.get(key)).toBe(JSON.stringify(merged))
    // Foreign keys, corrupt values and removals are ignored.
    storageEvent('daily-puzzles.unrelated', rawB)
    storageEvent(key, '{')
    expect(values.get(key)).toBe(JSON.stringify(merged))
    values.delete(key)
    storageEvent(key, null)
    storageEvent(key, rawB) // A queued notification can arrive after removal.
    expect(values.has(key)).toBe(false)
  })
})

describe('cross-tab progress merging per game', () => {
  it('merges marks progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const puzzle = parsePuzzle(queen), board = marksBoard(puzzle)
    const gameA: GameState = { board, queens: new Set([3]), marks: new Set([5]) }
    const gameB: GameState = { board, queens: new Set([10]), marks: new Set([20]) }
    const key = `daily-puzzles.marks-progress.${puzzle.id}`
    expect(storeMarksProgress(puzzle.id, gameA, { elapsedMs: 1000 }, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    expect(storedA.savedAt).toBe(1000)
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, queens: [10], marks: [20], elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readMarksProgress(puzzle.id, board)).toEqual({ game: gameB, elapsedMs: 9000, hints: 5 })
    now.mockReturnValue(3000)
    expect(storeMarksProgress(puzzle.id, gameA, { elapsedMs: 2000 }, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ queens: [3], marks: [5], elapsedMs: 9000, hints: 5, savedAt: 3000 })
    expect(readMarksProgress(puzzle.id, board)).toEqual({ game: gameA, elapsedMs: 9000, hints: 5 })
  })

  it('merges train tracks progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const { board } = parsePuzzle(tracksSmall)
    if (!(board instanceof TrackGrid)) throw new Error('expected track grid')
    const grid = board, id = tracksSmall.id
    const gameA = createTracksGame(grid)
    const piecesB = [...gameA.pieces]
    piecesB[grid.givens.findIndex(given => given === 0)] = MAYBE
    const gameB = { grid, pieces: piecesB }
    const key = `daily-puzzles.track-progress.${id}`
    expect(storeTrackProgress(id, gameA, { elapsedMs: 1000 }, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, pieces: piecesB, elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readTrackProgress(id, grid)).toEqual({ game: gameB, elapsedMs: 9000, hints: 5 })
    now.mockReturnValue(3000)
    expect(storeTrackProgress(id, gameA, { elapsedMs: 2000 }, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ pieces: gameA.pieces, elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges sudoku progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const board = parseSudokuBoards(sudokuPreviews)[0]!
    const cellA = board.givens.indexOf(0)
    const gameA = editSudoku(board, createSudokuGame(board), cellA, 9, true)
    const key = `daily-puzzles.sudoku-preview.v1.${board.id}`
    expect(storeSudokuProgress(board, gameA, { elapsedMs: 1000 }, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    const cellsB = [...storedA.cells]
    const cellB = storedA.cells.findIndex((value: number, cell: number) =>
      value === 0 && storedA.notes[cell] === 0 && board.givens[cell] === 0 && cell !== cellA)
    cellsB[cellB] = 5
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, cells: cellsB, elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readSudokuProgress(board)).toEqual({
      game: { cells: cellsB, notes: storedA.notes }, elapsedMs: 9000, hints: 5,
    })
    now.mockReturnValue(3000)
    expect(storeSudokuProgress(board, gameA, { elapsedMs: 2000 }, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ cells: storedA.cells, elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges trio progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const board = { ...parseTrioBoard(trioPreviews[0]), id: '2026-10-18-trio' }
    const gameA = editTrio(board, createTrioGame(board), board.givens.indexOf(0), { note: 2, enabled: true })
    const key = `daily-puzzles.trio.v1.${board.id}`
    expect(storeTrioProgress(board, gameA, { elapsedMs: 1000 }, true, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    const cellsB = [...storedA.cells]
    const cellB = storedA.cells.findIndex((value: number, cell: number) =>
      value === 0 && storedA.notes[cell] === 0 && board.givens[cell] === 0)
    cellsB[cellB] = 2
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, cells: cellsB, elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readTrioProgress(board, true)).toEqual({
      game: { cells: cellsB, notes: storedA.notes }, elapsedMs: 9000, hints: 5,
    })
    now.mockReturnValue(3000)
    expect(storeTrioProgress(board, gameA, { elapsedMs: 2000 }, true, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ cells: storedA.cells, elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges tents progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const board = parseTentsBoard(tentsPreviews[0])
    const gameA = editTent(board, createTentsGame(board), 0, 2)
    const key = `daily-puzzles.tents-preview.v1.${board.id}`
    expect(storeTentsProgress(board, gameA, { elapsedMs: 1000 }, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    const gameB = [...gameA]
    gameB[gameA.findIndex((mark, cell) => mark === 0 && !board.trees.includes(cell) && cell !== 0)] = 1
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, game: gameB, elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readTentsProgress(board)).toEqual({ game: gameB, elapsedMs: 9000, hints: 5 })
    now.mockReturnValue(3000)
    expect(storeTentsProgress(board, gameA, { elapsedMs: 2000 }, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ game: gameA, elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges nurikabe progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const board = parseNurikabeBoards(nurikabePreviews)[0]!
    const gameA = editNurikabeCell(board, createNurikabeGame(board), 1, 1)
    const key = `daily-puzzles.nurikabe-preview.v1.${board.id}`
    expect(storeNurikabeProgress(board, gameA, { elapsedMs: 1000 }, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    const gameB = [...gameA]
    gameB[gameA.findIndex((mark, cell) => mark === 0 && board.clues[cell] === 0 && cell !== 1)] = 2
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, game: gameB, elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readNurikabeProgress(board)).toEqual({ game: gameB, elapsedMs: 9000, hints: 5 })
    now.mockReturnValue(3000)
    expect(storeNurikabeProgress(board, gameA, { elapsedMs: 2000 }, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ game: gameA, elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges word paths progress across two tabs', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const grid = new WordGrid(4, 2, ['C', 'A', 'T', null, 'L', 'I', 'O', 'N'], [3, 4])
    const id = '2026-10-14-words'
    const gameA = traceCell(submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game, 4)
    const key = `daily-puzzles.word-progress.${id}`
    expect(storeWordProgress(id, gameA, { elapsedMs: 1000 }, false, 5)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({ ...storedA, trace: [5], elapsedMs: 9000, hints: 2, savedAt: 2000 }))
    expect(readWordProgress(id, grid)).toEqual({ game: { ...gameA, trace: [5] }, elapsedMs: 9000, hints: 5 })
    now.mockReturnValue(3000)
    expect(storeWordProgress(id, gameA, { elapsedMs: 2000 }, false, 1)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ trace: [4], elapsedMs: 9000, hints: 5, savedAt: 3000 })
  })

  it('merges enclosure progress across two tabs and keeps the better preview best', () => {
    const values = memoryStorage()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const id = '2026-11-11-enclosure'
    const grid = new EnclosureGrid(3, [], 4, 4)
    const fingerprint = enclosureFingerprint(grid)
    const wallsA = [1, 3, 5, 7], wallsB = [0, 2, 6, 8]
    const resultA = evaluate(grid, wallsA), resultB = evaluate(grid, wallsB)
    const bestA = { score: resultA.score, walls: wallsA, board: fingerprint, achievedAt: 10 }
    const bestB = resultB.escaped ? undefined : { score: resultB.score, walls: wallsB, board: fingerprint, achievedAt: 20 }
    const gameA = { grid, walls: wallsA }
    const key = `daily-puzzles.enclosure-progress.${id}`
    expect(storeEnclosureProgress(id, gameA, { elapsedMs: 1000, attemptElapsedMs: 100 }, bestA)).toBe(true)
    const storedA = JSON.parse(values.get(key)!)
    now.mockReturnValue(2000)
    otherTabWrites(values, key, JSON.stringify({
      ...storedA, walls: wallsB, ...(bestB ? { previewBest: bestB } : {}),
      elapsedMs: 9000, attemptElapsedMs: 900, savedAt: 2000,
    }))
    const merged = readEnclosureProgress(id, grid)
    expect(merged).toEqual({ game: { grid, walls: wallsB }, elapsedMs: 9000, attemptElapsedMs: 900,
      ...(bestA ? { previewBest: bestB && bestB.score > bestA.score ? bestB : bestA } : {}) })
    now.mockReturnValue(3000)
    expect(storeEnclosureProgress(id, gameA, { elapsedMs: 2000, attemptElapsedMs: 200 }, bestA)).toBe(true)
    expect(JSON.parse(values.get(key)!)).toMatchObject({ walls: wallsA, elapsedMs: 9000, attemptElapsedMs: 200, savedAt: 3000 })
  })
})
