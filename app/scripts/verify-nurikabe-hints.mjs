/**
 * Prospective Nurikabe publication gate — public-only hint walk transport.
 *
 * Reads one Nurikabe puzzle JSON from stdin, walks the board from empty using
 * ONLY the app's public-only hint engine (findNurikabeHint + applyNurikabeHint),
 * then independently verifies the result:
 *
 *   1. The finished grid is a legal Nurikabe solution (isNurikabeSolved).
 *   2. The finished grid matches the previously certified exact unique solution
 *      (solveNurikabe, computed independently after the walk — never consulted
 *      during it).
 *
 * The hint walk itself never touches the exact solver. findNurikabeHint is
 * public-only: visible contradiction checks, direct deduction rules, then
 * bounded what-if trial proofs that try both values for every cell in board
 * order — never ordered by the verified solution, never a recursive completion
 * branch search. An honest stall (kind 'none' while unsolved) is reported as
 * 'stalled', never guessed past.
 *
 * Output contract (mirrors verify-track-hints.mjs / verify-star-hints.mjs):
 *   stdout "solved",  exit 0 — walk completed and both independent checks passed
 *   stdout "stalled", exit 1 — the public hint engine honestly stalled
 *   stderr + exit 2         — checker error (bad input, mismatch, timeout)
 *
 * Usage:
 *   node scripts/verify-nurikabe-hints.mjs < puzzle.json
 *   node scripts/verify-nurikabe-hints.mjs --archive   (all committed nurikabe boards)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server
try {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--archive')) throw new Error('Expected --archive or a puzzle on stdin')
  const archive = args.length === 1
  const directory = fileURLToPath(new URL('../public/puzzles/', import.meta.url))
  const inputs = archive
    ? readdirSync(directory).filter(name => /-nurikabe\.json$/.test(name)).sort()
      .map(name => ({ name, contents: readFileSync(join(directory, name), 'utf8') }))
    : [{ name: 'stdin', contents: readFileSync(0, 'utf8') }]
  if (!inputs.length) throw new Error('No Nurikabe puzzles found')
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'silent',
  })
  const { NurikabeGrid, createNurikabeGame, isNurikabeSolved } = await server.ssrLoadModule('/src/domain/nurikabe.ts')
  const { findNurikabeHint, applyNurikabeHint } = await server.ssrLoadModule('/src/domain/nurikabeHints.ts')
  const { solveNurikabe } = await server.ssrLoadModule('/src/domain/nurikabeSolve.ts')
  let stalled = false
  for (const { name, contents } of inputs) {
    const record = JSON.parse(contents)
    const board = new NurikabeGrid(record.id, record.board.size, record.board.clues)
    // Phase 1: public-only hint walk from the empty board. The exact solver is
    // never consulted here — every move comes from findNurikabeHint, which uses
    // only public clues and explicit marks.
    let game = createNurikabeGame(board)
    let solved = false
    const maxMoves = board.size * board.size * 2 + 8
    for (let move = 0; move <= maxMoves; move++) {
      // isNurikabeSolved alone is insufficient: it can pass with unmarked
      // cells (they group with land in its component analysis). Require every
      // cell to be explicitly marked as well.
      if (isNurikabeSolved(board, game) && game.every(value => value !== 0)) { solved = true; break }
      const result = findNurikabeHint(board, game)
      if (result.kind === 'none') break // honest stall — never guessed past
      if (result.kind === 'conflict') throw new Error(`${name}: hint walk hit a contradiction on a fresh board`)
      if (result.kind !== 'hint') throw new Error(`${name}: unexpected hint result kind ${result.kind}`)
      const next = applyNurikabeHint(board, game, result.hint)
      if (next === game) throw new Error(`${name}: a hint did not change the board`)
      game = next
    }
    if (!solved) {
      if (archive) console.error(`${name}: hints stalled`)
      stalled = true
      break
    }
    // Phase 2: independent post-walk verification. The exact solver runs only
    // NOW, after the walk completed, and its result is compared against the
    // walked grid — it never directed any walk decision.
    // Note: isNurikabeSolved does not reject unmarked cells (an unmarked cell
    // is grouped with land in its component analysis), so the gate additionally
    // requires every cell to be explicitly marked before comparing.
    if (game.some(value => value === 0)) throw new Error(`${name}: walked grid has unmarked cells but isNurikabeSolved passed`)
    if (!isNurikabeSolved(board, game)) throw new Error(`${name}: walked grid is not a legal Nurikabe solution`)
    const exact = solveNurikabe(board)
    if (exact.kind !== 'unique') throw new Error(`${name}: exact solver did not certify a unique solution (got ${exact.kind})`)
    const mismatch = game.findIndex((value, cell) => value !== exact.cells[cell])
    if (mismatch >= 0) throw new Error(`${name}: walked grid disagrees with the certified exact solution at cell ${mismatch}`)
  }
  process.stdout.write(stalled ? 'stalled\n' : archive ? `solved ${inputs.length} puzzles\n` : 'solved\n')
  process.exitCode = stalled ? 1 : 0
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 2
} finally {
  if (server) {
    try { await server.close() } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 2
    }
  }
}
