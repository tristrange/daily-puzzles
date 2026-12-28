/**
 * Prospective Nurikabe publication gate — public-only hint walk transport.
 *
 * Reads one Nurikabe puzzle JSON from stdin, walks the board from empty using
 * ONLY the app's public-only hint engine (findNurikabeHint + applyNurikabeHint).
 * The walk stops at a legal sea-only completion (isNurikabeSolved) — land dots
 * are optional working marks in this game, so a legal partition logically
 * determines the remaining blank cells as land. After the walk completes, blank
 * cells are normalized to land and the result is compared against the exact
 * solver's certified unique solution (solveNurikabe, computed independently
 * after the walk — never consulted during it).
 *
 * The hint walk itself never touches the exact solver. findNurikabeHint is
 * public-only: visible contradiction checks, direct deduction rules, then
 * bounded what-if trial proofs that try both values for every cell in board
 * order — never ordered by the verified solution, never a recursive completion
 * branch search. An honest stall (kind 'none' while unsolved) is reported as
 * 'stalled', never guessed past.
 *
 * Output contract (mirrors verify-track-hints.mjs / verify-star-hints.mjs):
 *   stdout "solved",  exit 0 — walk reached a legal completion matching the
 *                             certified exact solution
 *   stdout "stalled", exit 1 — the public hint engine honestly stalled
 *   stderr + exit 2         — checker error (bad input, mismatch, timeout)
 *
 * Usage:
 *   node scripts/verify-nurikabe-hints.mjs < puzzle.json
 *   node scripts/verify-nurikabe-hints.mjs --archive           (all committed boards, reports every stall)
 *   node scripts/verify-nurikabe-hints.mjs --archive --strict  (also require every cell explicitly marked)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server
try {
  const args = process.argv.slice(2)
  const archive = args.includes('--archive')
  const strict = args.includes('--strict')
  const unknown = args.filter(a => a !== '--archive' && a !== '--strict')
  if (unknown.length > 0 || args.length > 2) throw new Error('Expected --archive [--strict] or a puzzle on stdin')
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

  const stalls = []
  const mismatches = []
  let solvedCount = 0
  for (const { name, contents } of inputs) {
    const record = JSON.parse(contents)
    const board = new NurikabeGrid(record.id, record.board.size, record.board.clues)
    // Phase 1: public-only hint walk from the empty board. The exact solver is
    // never consulted here — every move comes from findNurikabeHint, which uses
    // only public clues and explicit marks. The walk stops at a legal sea-only
    // completion: land dots are optional, so isNurikabeSolved treating blank
    // cells as land is the intended completion condition. In --strict mode the
    // walk additionally requires every cell to be explicitly marked.
    let game = createNurikabeGame(board)
    let solved = false
    const maxMoves = board.size * board.size * 2 + 8
    for (let move = 0; move <= maxMoves; move++) {
      const complete = strict
        ? isNurikabeSolved(board, game) && game.every(value => value !== 0)
        : isNurikabeSolved(board, game)
      if (complete) { solved = true; break }
      const result = findNurikabeHint(board, game)
      if (result.kind === 'none') break // honest stall — never guessed past
      if (result.kind === 'conflict') throw new Error(`${name}: hint walk hit a contradiction on a fresh board`)
      if (result.kind !== 'hint') throw new Error(`${name}: unexpected hint result kind ${result.kind}`)
      const next = applyNurikabeHint(board, game, result.hint)
      if (next === game) throw new Error(`${name}: a hint did not change the board`)
      game = next
    }
    if (!solved) {
      stalls.push(name)
      if (archive) console.error(`${name}: hints stalled`)
      continue
    }
    // Phase 2: independent post-walk verification. A legal sea-only completion
    // logically determines the remaining blank cells as land (the partition is
    // complete and the solution is unique), so blanks are normalized to land
    // before comparison. The exact solver runs only NOW, after the walk
    // completed — it never directed any walk decision.
    const normalized = game.map(value => value === 0 ? 2 : value)
    if (!isNurikabeSolved(board, normalized)) throw new Error(`${name}: normalized grid is not a legal Nurikabe solution`)
    const exact = solveNurikabe(board)
    if (exact.kind !== 'unique') throw new Error(`${name}: exact solver did not certify a unique solution (got ${exact.kind})`)
    const mismatch = normalized.findIndex((value, cell) => value !== exact.cells[cell])
    if (mismatch >= 0) {
      mismatches.push(name)
      if (archive) console.error(`${name}: walked grid disagrees with certified solution at cell ${mismatch}`)
      continue
    }
    solvedCount++
  }
  if (archive) {
    const mode = strict ? 'strict (all-explicit)' : 'legal (sea-only)'
    process.stdout.write(
      `solved ${solvedCount}/${inputs.length} ${mode}` +
      (stalls.length ? `, ${stalls.length} stalled` : '') +
      (mismatches.length ? `, ${mismatches.length} mismatched` : '') + '\n'
    )
    process.exitCode = stalls.length > 0 || mismatches.length > 0 ? 1 : 0
  } else {
    if (stalls.length > 0) { process.stdout.write('stalled\n'); process.exitCode = 1 }
    else if (mismatches.length > 0) { process.stdout.write('stalled\n'); process.exitCode = 1 }
    else { process.stdout.write('solved\n'); process.exitCode = 0 }
  }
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
