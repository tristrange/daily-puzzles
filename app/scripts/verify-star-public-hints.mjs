/**
 * Prospective Star Battle public-logic gate — public-only hint walk transport.
 *
 * Reads one Star Battle puzzle JSON from stdin, walks the board from empty using
 * ONLY the app's public-only hint engine (publicMarksHintFor → publicHint), then
 * independently verifies the result:
 *
 *   1. The finished board is a legal Star Battle solution (isSolved).
 *   2. The finished board matches the exact unique solution certified by
 *      solveMarks, computed independently AFTER the walk — never consulted
 *      during it.
 *
 * The hint walk itself never touches the exact solver or the verified solution.
 * publicHint is solution-free: visible conflict checks, direct named deduction
 * rules (singles, fill, intersection, subset, arrangement, joint-pair,
 * triple-joint), then bounded what-if trial refutations that try both
 * assumptions per candidate cell in deterministic board order — never ordered
 * by the verified solution, never a recursive completion branch search. An
 * honest stall (kind 'none' while unsolved) is reported as 'stalled', never
 * guessed past.
 *
 * This script is distinct from verify-star-hints.mjs, which uses the
 * answer-dependent checkedHint (marksHintFor) and preserves the historical
 * generation/replay contract. This script exists only for the prospective
 * public-logic admission gate; it changes no existing behavior.
 *
 * Output contract (mirrors verify-star-hints.mjs / verify-nurikabe-hints.mjs):
 *   stdout "solved",  exit 0 — walk completed and both independent checks passed
 *   stdout "stalled", exit 1 — the public hint engine honestly stalled
 *   stderr + exit 2         — checker error (bad input, mismatch, timeout)
 *
 * Usage:
 *   node scripts/verify-star-public-hints.mjs < puzzle.json
 *   node scripts/verify-star-public-hints.mjs --archive           (all committed star boards)
 *   node scripts/verify-star-public-hints.mjs --archive --stats   (JSON stats to stdout)
 *   node scripts/verify-star-public-hints.mjs --batch             (JSON array of puzzles on stdin,
 *                                                                  JSON stats to stdout — used by
 *                                                                  the benchmark tool to amortize
 *                                                                  Vite startup across many boards)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server
try {
  const args = process.argv.slice(2)
  const archive = args.includes('--archive')
  const stats = args.includes('--stats')
  const batch = args.includes('--batch')
  const unknown = args.filter(a => a !== '--archive' && a !== '--stats' && a !== '--batch')
  if (unknown.length > 0 || args.length > 2) throw new Error('Expected --archive [--stats] | --batch | a puzzle on stdin')
  if (batch && (archive || stats)) throw new Error('--batch cannot be combined with --archive or --stats')
  const directory = fileURLToPath(new URL('../public/puzzles/', import.meta.url))
  const inputs = batch
    ? JSON.parse(readFileSync(0, 'utf8')).map((entry, i) => ({
        name: entry.name ?? `batch-${i}`,
        contents: typeof entry.contents === 'string' ? entry.contents : JSON.stringify(entry.contents),
      }))
    : archive
    ? readdirSync(directory).filter(name => /-star\.json$/.test(name)).sort()
      .map(name => ({ name, contents: readFileSync(join(directory, name), 'utf8') }))
    : [{ name: 'stdin', contents: readFileSync(0, 'utf8') }]
  if (!inputs.length) throw new Error('No Star Battle puzzles found')
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    resolve: { alias: { '@shared': fileURLToPath(new URL('../../', import.meta.url)) } },
    server: { middlewareMode: true },
    logLevel: 'silent',
  })
  const { parsePuzzle } = await server.ssrLoadModule('/src/domain/puzzle.ts')
  const { createGame, isSolved, placeQueenAutoMark, toggleMark } = await server.ssrLoadModule('/src/domain/game.ts')
  const { publicMarksHintFor } = await server.ssrLoadModule('/src/domain/queensPressure.ts')
  const { solveMarks } = await server.ssrLoadModule('/src/domain/checkedHints.ts')

  const stalls = []
  const mismatches = []
  const errors = []
  const results = []
  let solvedCount = 0
  for (const { name, contents } of inputs) {
    try {
      const puzzle = parsePuzzle(JSON.parse(contents))
      const board = puzzle.board
      // Phase 1: public-only hint walk from the empty board. The exact solver and
      // the verified solution are never consulted here — every move comes from
      // publicHint via publicMarksHintFor, which uses only public constraints.
      // Direct named deductions and bounded trial refutations are counted
      // separately: a 'trial' rule hint is a refutation proof, anything else is a
      // direct deduction.
      const hintFor = publicMarksHintFor(puzzle)
      let game = createGame(board)
      let solved = false
      let directCount = 0
      let refutationCount = 0
      const walkStart = performance.now()
      const maxMoves = board.cellCount * 2 + 8
      for (let move = 0; move <= maxMoves; move++) {
        if (isSolved(game)) { solved = true; break }
        const result = hintFor(game)
        if (result.kind === 'none') break // honest stall — never guessed past
        if (result.kind === 'conflict') throw new Error(`${name}: hint walk hit a contradiction on a fresh board`)
        if (result.kind === 'unverified') throw new Error(`${name}: unexpected unverified result from publicHint`)
        if (result.kind !== 'hint') throw new Error(`${name}: unexpected hint result kind ${result.kind}`)
        if (result.hint.action === 'clear') throw new Error(`${name}: public hint tried to clear an entry`)
        if (result.hint.rule === 'trial') refutationCount += 1
        else directCount += 1
        const next = result.hint.action === 'queen'
          ? placeQueenAutoMark(game, result.hint.cell)
          : toggleMark(game, result.hint.cell)
        if (next.queens.size === game.queens.size && next.marks.size === game.marks.size) {
          throw new Error(`${name}: a hint did not change the board`)
        }
        game = next
      }
      const walkMs = performance.now() - walkStart
      if (!solved) {
        stalls.push(name)
        if (archive) console.error(`${name}: hints stalled`)
        results.push({ name, solved: false, directCount, refutationCount, walkMs })
        continue
      }
      // Phase 2: independent post-walk verification. The exact solver runs only
      // NOW, after the walk completed, and its result is compared against the
      // walked board — it never directed any walk decision.
      if (!isSolved(game)) throw new Error(`${name}: walked board is not a legal Star Battle solution`)
      const verifyStart = performance.now()
      const exact = solveMarks(board)
      const verifyMs = performance.now() - verifyStart
      if (exact.kind !== 'unique') throw new Error(`${name}: exact solver did not certify a unique solution (got ${exact.kind})`)
      const walked = [...game.queens].sort((a, b) => a - b)
      const expected = [...exact.cells].sort((a, b) => a - b)
      if (walked.length !== expected.length || walked.some((cell, i) => cell !== expected[i])) {
        mismatches.push(name)
        if (archive) console.error(`${name}: walked board disagrees with certified exact solution`)
        results.push({ name, solved: false, directCount, refutationCount, walkMs, verifyMs, mismatch: true })
        continue
      }
      solvedCount++
      results.push({ name, solved: true, directCount, refutationCount, walkMs, verifyMs })
    } catch (error) {
      // In batch mode, record the per-board error and continue with the rest.
      // The overall exit code still fails closed (2) if any board errored.
      // In single/archive mode, rethrow to preserve the existing contract.
      if (!batch) throw error
      const message = error instanceof Error ? error.message : String(error)
      errors.push({ name, message })
      results.push({ name, solved: false, error: message })
      console.error(`${name}: ${message}`)
    }
  }
  if (stats || batch) {
    process.stdout.write(JSON.stringify({ results, stalls, mismatches, errors, solvedCount, total: inputs.length }) + '\n')
    process.exitCode = errors.length > 0 ? 2 : stalls.length > 0 || mismatches.length > 0 ? 1 : 0
  } else if (archive) {
    process.stdout.write(
      `solved ${solvedCount}/${inputs.length}` +
      (stalls.length ? `, ${stalls.length} stalled` : '') +
      (mismatches.length ? `, ${mismatches.length} mismatched` : '') + '\n'
    )
    process.exitCode = stalls.length > 0 || mismatches.length > 0 ? 1 : 0
  } else {
    if (stalls.length > 0 || mismatches.length > 0) { process.stdout.write('stalled\n'); process.exitCode = 1 }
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
