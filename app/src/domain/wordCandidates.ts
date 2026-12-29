import { acceptedSpellings, spellPath, type WordGame } from './wordGame'
import type { WordGrid } from './wordPaths'

const prefixCache = new WeakMap<ReadonlySet<string>, Set<string>>()
function prefixesFor(words: ReadonlySet<string>) {
  let prefixes = prefixCache.get(words)
  if (!prefixes) {
    prefixes = new Set<string>()
    for (const word of words) for (let n = 1; n <= word.length; n++) prefixes.add(word.slice(0, n))
    prefixCache.set(words, prefixes)
  }
  return prefixes
}

function neighbours(grid: WordGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width), col = cell % grid.width
  return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
    .filter((other) => other >= 0 && grid.letters[other] !== null)
}

export interface CandidatePath {
  cells: readonly number[]
  mask: bigint
  word: string
}

// Keep DFS order for historic reveals. Teaching and V4 Check collapse equivalent
// traversals by spelling and cell set. Every visited state consumes caller budget.
export function enumerateWordPaths(game: WordGame, remaining: readonly number[], step: () => void, deduplicate = true) {
  const { grid } = game
  const words = acceptedSpellings(grid)
  const prefixes = prefixesFor(words)
  const taken = new Set(game.words.map(path => spellPath(grid, path)))
  // BigInt covers every position of the 7×7 model, including V4 cells 32–35.
  const bits = grid.letters.map((letter, cell) => letter === null ? 0n : 1n << BigInt(cell))
  const occupied = game.words.flat().reduce((mask, cell) => mask | bits[cell]!, 0n)
  const adjacent = grid.letters.map((letter, cell) => letter === null ? [] : neighbours(grid, cell))
  const longest = Math.max(...remaining)

  // Enumerate every legal path for each remaining length slot, avoiding
  // cells already claimed by accepted words. Multiple traversals of the
  // same (word, cell set) are one choice in a cover, so they are
  // deduplicated — matching the Python engine.
  const byLength = new Map<number, CandidatePath[]>()
  for (const length of remaining) byLength.set(length, [])
  const seen = new Set<string>()
  const walk = (cell: number, prefix: string, cells: readonly number[], mask: bigint) => {
    step()
    const word = prefix + grid.letters[cell]!
    if (!prefixes.has(word)) return
    const next = [...cells, cell], used = mask | bits[cell]!
    if (byLength.has(next.length) && words.has(word) && !taken.has(word)) {
      const key = `${word}:${used}`
      if (!deduplicate || !seen.has(key)) {
        seen.add(key)
        byLength.get(next.length)!.push({ cells: next, mask: used, word })
      }
    }
    if (next.length === longest) return
    for (const other of adjacent[cell]!) {
      if (!((used | occupied) & bits[other]!)) walk(other, word, next, used)
    }
  }
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (bits[cell] && !(occupied & bits[cell]!)) walk(cell, '', [], 0n)
  }

  return { byLength, bits, occupied }
}
