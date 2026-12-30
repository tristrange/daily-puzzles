/** Public-only worker for the opt-in Killer qualification study. One board per line. */
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true, watch: null },
  logLevel: 'silent',
})

try {
  const { createSudokuGame, sudokuSingle } = await server.ssrLoadModule('/src/domain/sudoku.ts')
  const { parseKillerPreviews, isKillerSolved } = await server.ssrLoadModule('/src/domain/killerSudoku.ts')
  const { findKillerSudokuHint, applyKillerSudokuHint } = await server.ssrLoadModule('/src/domain/killerSudokuHints.ts')
  const { fortyFiveMoves } = await server.ssrLoadModule('/src/domain/killerFortyFiveHints.ts')

  function walk(board) {
    let game = createSudokuGame(board)
    const steps = []
    while (game.cells.includes(0)) {
      const result = findKillerSudokuHint(board, game)
      if (result.kind === 'none') return { steps, stop: 'none' }
      if (result.kind !== 'hint') throw Error(JSON.stringify(result))
      const { hint } = result
      if (hint.correction || !hint.reasons.length || game.cells[hint.cell] || steps.length >= 81) {
        throw Error('Expected an explained move on an empty cell')
      }
      if (!sudokuSingle(hint.candidates)) {
        return { steps, stop: hint.rule === 'rule-of-45-notes' ? '45-notes' : 'cage-notes' }
      }
      let proof = null
      if (hint.rule === 'rule-of-45') {
        // The panel displays the side containing the target, even for an outie.
        const moves = fortyFiveMoves(board, game.cells)
        const first = moves.find(m => m.kind === 'place')
        proof = moves.find(m => m.unitKind === first.unitKind && m.unitIndex === first.unitIndex
          && m.cell === hint.cell && m.targetCells.includes(m.cell))
        if (!proof || proof.after !== hint.candidates) throw Error('Missing 45 proof')
      }
      game = applyKillerSudokuHint(board, game, hint)
      const digit = game.cells[hint.cell]
      if (!digit || hint.candidates !== 1 << (digit - 1)) throw Error('Apply failed')
      steps.push({ cell: hint.cell, digit, proof })
    }
    if (!isKillerSolved(board, game.cells)) throw Error('Invalid completion')
    return { steps, stop: 'solved' }
  }

  console.log('ready')
  for await (const line of createInterface({ input: process.stdin })) {
    const [board] = parseKillerPreviews([JSON.parse(line)], true)
    console.log(JSON.stringify(walk(board)))
  }
} finally {
  await server.close()
}
