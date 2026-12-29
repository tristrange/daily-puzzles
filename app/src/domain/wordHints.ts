/** Find one completion from the current words, never from a shipped answer. */
import { remainingCounts, type WordGame } from './wordGame'
import { enumerateWordPaths, type CandidatePath } from './wordCandidates'

export type WordHintResult = { kind: 'hint'; path: readonly number[] }
  | { kind: 'dead-end' | 'limit' | 'none' }

// Check reports feasibility only. The historic labelled reveal is separate.
export function checkWordProgress(game: WordGame, maxStates = 50_000) {
  const result = searchCover(game, maxStates)
  return result.kind === 'hint' ? 'possible' : result.kind
}

export function findWordHint(game: WordGame, maxStates = 50_000): WordHintResult {
  if (game.grid.vocabularyVersion === 4) return { kind: 'none' }
  return searchCover(game, maxStates)
}

// shortcut: bounded synchronous search; use a worker if future board sizes make this slow on phones.
function searchCover(game: WordGame, maxStates: number): WordHintResult {
  if (!Number.isSafeInteger(maxStates) || maxStates < 0) throw new RangeError('Invalid word search budget')
  const { grid } = game
  const counts = remainingCounts(game)
  const lengths = [...counts.keys()]
  if (lengths.length === 0) return { kind: 'none' }
  const exhausted = new Error('Word search limit')
  let spent = 0
  const step = () => { if (++spent > maxStates) throw exhausted }
  try {
    step()
    const { byLength, occupied } = enumerateWordPaths(game, lengths, step, grid.vocabularyVersion === 4)
    const choices = lengths.flatMap(length => Array<CandidatePath[]>(counts.get(length)!).fill(byLength.get(length)!))
      .sort((a, b) => a.length - b.length)
    const taken = new Set<string>()
    const cover = (index: number, used: bigint, start = 0): CandidatePath[] | null => {
      step()
      if (index === choices.length) return []
      const paths = choices[index]!
      for (let i = start; i < paths.length; i++) {
        step()
        const path = paths[i]!
        if ((used & path.mask) || taken.has(path.word)) continue
        taken.add(path.word)
        const rest = cover(index + 1, used | path.mask, paths === choices[index + 1] ? i + 1 : 0)
        taken.delete(path.word)
        if (rest) return [path, ...rest]
      }
      return null
    }
    const solution = cover(0, occupied)
    if (!solution) return { kind: 'dead-end' }
    solution.sort((a, b) => a.cells.length - b.cells.length)
    return { kind: 'hint', path: solution[0]!.cells }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
