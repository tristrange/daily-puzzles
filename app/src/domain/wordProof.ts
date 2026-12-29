import { createWordGame, isWordSolved, submitWord } from './wordGame'
import type { WordGrid } from './wordPaths'
import { findWordTeachHint, type WordTeachHint } from './wordTeachHints'

/** One named deduction and one legal submission per word. No fallback search. */
export function walkWordProof(grid: WordGrid, maxStates = 50_000) {
  let game = createWordGame(grid)
  const steps: WordTeachHint[] = []
  for (let i = 0; i < grid.wordLengths.length; i++) {
    const result = findWordTeachHint(game, maxStates)
    if (result.kind !== 'hint') return { kind: result.kind, steps }
    const next = submitWord({ ...game, trace: result.hint.path })
    if (!next.accepted || !result.hint.reasons.length) throw new Error('Invalid teaching step')
    steps.push(result.hint)
    game = next.game
  }
  if (!isWordSolved(game)) throw new Error('Incomplete Word Paths proof')
  return { kind: 'solved' as const, steps }
}
