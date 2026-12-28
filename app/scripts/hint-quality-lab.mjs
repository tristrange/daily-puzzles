/**
 * Hint Quality Lab — reproducible frontend hint benchmark (Phase 3, milestone B2).
 *
 * Walks committed archive puzzles through the *actual* hint engines and
 * gameplay-state transitions the app uses (the same functions the stage
 * components call), and records per-hint and per-board measurements:
 *
 *   - completion through hints only (no manual moves)
 *   - each hint's class: direct deduction vs trial-and-contradiction vs
 *     correction vs (never used by these five families) solution-revealing
 *   - each hint's technique/rule label
 *   - correctness of each suggested action against the family's unique
 *     solution oracle (solveMarks / solveTracks / solveTents / solveNurikabe /
 *     solveKillerSudoku)
 *   - hint latency (median / p95 / max), hint counts per completed board,
 *     stalled states with remaining unsolved cells, repeated or unproductive
 *     hints
 *
 * Families covered: star-battle, train-tracks, tents, nurikabe, killer-sudoku,
 * sudoku. Word Paths and Horse Enclosure are deliberately excluded: they have
 * no logical-deduction hint contract to measure.
 *
 * This is a lab tool, like engine/tools/benchmark.py: it is NOT wired into
 * `npm test` or CI. Run it on demand:
 *
 *   node scripts/hint-quality-lab.mjs --out ../docs/measurements/hint-quality-lab.json
 *   node scripts/hint-quality-lab.mjs --families star-battle,nurikabe --limit 20 --sample-seed 7
 *   node scripts/hint-quality-lab.mjs --families nurikabe --capture-stalls /tmp/nurikabe-stalls.json
 *     (reproducible stalled states for analysis: puzzle id + serialized game at the stall)
 *   node scripts/hint-quality-lab.mjs --direct-only
 *     (trial-class hints count as a stall: measures direct-only completion)
 *
 * For large samples prefer this script (direct TypeScript instrumentation via
 * vite ssrLoadModule); for representative end-to-end verification see
 * e2e/hint-walk.spec.ts (Playwright).
 */
import { execSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEFAULT_ARCHIVE = fileURLToPath(new URL('../public/puzzles/', import.meta.url))

const ALL_FAMILIES = ['star-battle', 'train-tracks', 'tents', 'nurikabe', 'killer-sudoku', 'sudoku']

function parseArgs(argv) {
  const args = {
    families: ALL_FAMILIES,
    limit: 0, // 0 = every archive file of the family
    sampleSeed: 7,
    maxHintsPerPuzzle: 0, // 0 = cellCount * 2 + 8, like the verify scripts
    puzzleTimeoutMs: 60_000,
    autoMark: false, // the app's stored auto-mark preference defaults to off
    captureStalls: '', // path: write reproducible stalled states (id + serialized game) here
    archive: DEFAULT_ARCHIVE, // --archive <dir> measures a held-out directory instead
    directOnly: false, // --direct-only counts a trial-class hint as a stall: measures direct-only completion
    out: '-',
  }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = argv[i + 1]
    if (flag === '--families') { args.families = value.split(',').map((s) => s.trim()); i++ }
    else if (flag === '--limit') { args.limit = Number(value); i++ }
    else if (flag === '--sample-seed') { args.sampleSeed = Number(value); i++ }
    else if (flag === '--max-hints-per-puzzle') { args.maxHintsPerPuzzle = Number(value); i++ }
    else if (flag === '--puzzle-timeout-ms') { args.puzzleTimeoutMs = Number(value); i++ }
    else if (flag === '--auto-mark') { args.autoMark = true }
    else if (flag === '--capture-stalls') { args.captureStalls = value; i++ }
    else if (flag === '--archive') { args.archive = value; i++ }
    else if (flag === '--direct-only') { args.directOnly = true }
    else if (flag === '--out') { args.out = value; i++ }
    else throw new Error(`Unknown argument: ${flag}`)
  }
  for (const family of args.families) {
    if (!ALL_FAMILIES.includes(family)) throw new Error(`Unknown family: ${family} (choose from ${ALL_FAMILIES.join(', ')})`)
  }
  return args
}

/** Deterministic PRNG (mulberry32) so sampling does not depend on Math.random. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle(list, rand) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Id-suffix + board-shape stratum, mirroring the engine benchmark's stratification. */
function stratumOf(id, raw) {
  const suffix = id.replace(/^\d{4}-\d{2}-\d{2}/, '').replace(/^-/, '') || raw.type
  const board = raw.board ?? {}
  const shape = board.size ?? (board.width && board.height ? `${board.width}x${board.height}` : '')
  return shape ? `${suffix}:${shape}` : suffix
}

/** Stratified sample: largest-remainder quotas per stratum, seeded shuffle inside. */
function stratifiedSample(entries, limit, seed) {
  if (limit <= 0 || limit >= entries.length) {
    return { chosen: shuffle(entries, rng(seed)), strata: null }
  }
  const rand = rng(seed)
  const strata = new Map()
  for (const entry of entries) {
    const group = strata.get(entry.stratum) ?? []
    group.push(entry)
    strata.set(entry.stratum, group)
  }
  // Shuffle each stratum in place (stored back): shuffle() returns a new array,
  // and discarding it would make quota selection pick the oldest entries.
  for (const [name, group] of strata) strata.set(name, shuffle(group, rand))
  const names = [...strata.keys()]
  const quota = new Map()
  let remaining = limit
  if (limit >= names.length) {
    // Reserve one slot per nonempty stratum first, so a small variant in an
    // imbalanced archive cannot be zeroed out by pure proportionality.
    for (const name of names) { quota.set(name, 1); remaining-- }
  }
  const capacity = new Map(names.map((name) => [name, strata.get(name).length - (quota.get(name) ?? 0)]))
  const totalCapacity = [...capacity.values()].reduce((a, b) => a + b, 0)
  const exact = new Map(names.map((name) => [name, totalCapacity ? (remaining * capacity.get(name)) / totalCapacity : 0]))
  const granted = new Map(names.map((name) => [name, Math.min(capacity.get(name), Math.floor(exact.get(name)))]))
  for (const name of names) { quota.set(name, (quota.get(name) ?? 0) + granted.get(name)); remaining -= granted.get(name) }
  const byRemainder = [...names].sort((a, b) => (exact.get(b) - granted.get(b)) - (exact.get(a) - granted.get(a)) || (a < b ? -1 : 1))
  let index = 0
  while (remaining > 0) {
    const name = byRemainder[index % byRemainder.length]
    if (quota.get(name) < strata.get(name).length) { quota.set(name, quota.get(name) + 1); remaining-- }
    index++
  }
  const chosen = shuffle([...strata].flatMap(([name, group]) => group.slice(0, quota.get(name))), rand)
  return { chosen, strata: Object.fromEntries([...quota].map(([name, n]) => [name, n])) }
}

function median(sorted) {
  if (!sorted.length) return 0
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
function percentile(sorted, q) {
  if (!sorted.length) return 0
  const rank = Math.max(1, Math.ceil(q * sorted.length))
  return sorted[Math.min(rank, sorted.length) - 1]
}
function latencyStats(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return { median: median(sorted), p95: percentile(sorted, 0.95), max: sorted.length ? sorted[sorted.length - 1] : 0 }
}

function emptyAggregates() {
  return {
    puzzles: 0, completed: 0, stalled: 0, timeout: 0, unverified: 0,
    hints_total: 0,
    hints_per_completed: { median: 0, p95: 0, max: 0 },
    hint_classes: {}, technique_counts: {},
    // Correctness is three-valued: verified correct against the family oracle,
    // proven incorrect, or unverifiable (the oracle was not unique).
    correct_actions: 0, incorrect_actions: 0, unverifiable_actions: 0,
    unproductive_hints: 0, repeated_hints: 0,
    hint_latency_ms: { median: 0, p95: 0, max: 0 },
    stall_remaining_cells: { median: 0, max: 0, boards: 0 },
    sample_strata: null,
  }
}

function recordHint(agg, record) {
  agg.hints_total++
  agg.hint_classes[record.hintClass] = (agg.hint_classes[record.hintClass] ?? 0) + 1
  agg.technique_counts[record.technique] = (agg.technique_counts[record.technique] ?? 0) + 1
  if (record.correct === true) agg.correct_actions++
  else if (record.correct === false) agg.incorrect_actions++
  else agg.unverifiable_actions++
  if (record.unproductive) agg.unproductive_hints++
  if (record.repeated) agg.repeated_hints++
}

function finalizeAgg(agg, perCompleted, latencies, stallRemaining) {
  agg.hints_per_completed = latencyStats(perCompleted)
  agg.hint_latency_ms = latencyStats(latencies)
  const remaining = [...stallRemaining].sort((a, b) => a - b)
  agg.stall_remaining_cells = { median: median(remaining), max: remaining.length ? remaining[remaining.length - 1] : 0, boards: remaining.length }
  agg.hint_classes = Object.fromEntries(Object.entries(agg.hint_classes).sort())
  agg.technique_counts = Object.fromEntries(Object.entries(agg.technique_counts).sort())
  return agg
}

/**
 * One hint-walk over one puzzle. `steps` is the family driver: given the current
 * state it returns { done, remaining, result, apply } — mirroring the stage's
 * requestHint/acceptHint flow. Shared bookkeeping (latency, repetition,
 * productivity, caps) lives here so every family is measured identically.
 */
function walkPuzzle(id, stratum, driver, args) {
  const record = { id, stratum, outcome: 'stalled', hints: [], completed: false }
  const latencies = []
  const perHint = []
  let state = driver.initial()
  const cap = args.maxHintsPerPuzzle > 0 ? args.maxHintsPerPuzzle : driver.cellCount * 2 + 8
  const started = Date.now()
  let lastSignature = null
  let trialSeen = false
  for (let n = 0; n <= cap; n++) {
    if (driver.isSolved(state)) { record.outcome = 'completed'; record.completed = true; break }
    if (Date.now() - started > args.puzzleTimeoutMs) { record.outcome = 'timeout'; break }
    const t0 = performance.now()
    let step = driver.hint(state)
    // --direct-only: trial-and-contradiction hints count as a stall, so the
    // walk measures completion by direct deductions alone.
    if (args.directOnly && step.kind === 'hint' && step.hintClass === 'trial') step = { kind: 'none' }
    const latencyMs = Math.round((performance.now() - t0) * 1000) / 1000
    latencies.push(latencyMs)
    if (step.kind !== 'hint') {
      // 'none' means the engine found nothing forced while unsolved: a stall.
      record.outcome = step.kind === 'none' ? 'stalled' : step.kind
      record.remainingCells = driver.remaining(state)
      // Reproducible stall capture: the puzzle id plus the serialized state at
      // the stall lets an analysis script replay the walk to the same position.
      if (record.outcome === 'stalled' && driver.serializeState) record.stallState = driver.serializeState(state)
      break
    }
    const signature = `${step.signature}`
    const entry = {
      n,
      hintClass: step.hintClass,
      technique: step.technique,
      correct: step.correct,
      latencyMs,
      repeated: signature === lastSignature,
      unproductive: false,
    }
    // Trial onset: the first state at which direct deductions have exhausted and
    // trial reasoning begins. Recorded on every walk (when the driver can
    // serialize state); --capture-stalls collects them into trialOnsets[].
    if (entry.hintClass === 'trial' && !trialSeen && driver.serializeState) {
      record.trialOnset = driver.serializeState(state)
      trialSeen = true
    }
    const next = driver.apply(state, step)
    entry.unproductive = next === state || driver.sameState(next, state)
    record.hints.push(entry)
    perHint.push(entry)
    lastSignature = signature
    if (entry.unproductive) { record.outcome = 'unproductive'; record.remainingCells = driver.remaining(next); break }
    state = next
  }
  if (!record.completed && record.outcome !== 'timeout' && record.hints.length > cap) record.outcome = 'hint-cap'
  record.hintCount = record.hints.length
  record.latencyMs = latencyStats(latencies)
  if (record.outcome !== 'completed' && record.remainingCells === undefined) record.remainingCells = driver.remaining(state)
  return { record, latencies, perHint }
}

let server
try {
  const args = parseArgs(process.argv.slice(2))
  const ARCHIVE = args.archive
  server = await createServer({
    root: APP_ROOT,
    configFile: false,
    appType: 'custom',
    resolve: { alias: { '@shared': fileURLToPath(new URL('../../', import.meta.url)) } },
    server: { middlewareMode: true },
    logLevel: 'silent',
  })
  const load = (path) => server.ssrLoadModule(`/src/${path}`)
  const puzzleMod = await load('domain/puzzle.ts')
  const game = await load('domain/game.ts')
  const checkedHints = await load('domain/checkedHints.ts')
  const tracksGame = await load('domain/tracksGame.ts')
  const trackHints = await load('domain/trackHints.ts')
  const tracksCheck = await load('domain/tracksCheck.ts')
  const tents = await load('domain/tents.ts')
  const tentsHints = await load('domain/tentsHints.ts')
  const tentsCheck = await load('domain/tentsCheck.ts')
  const nurikabe = await load('domain/nurikabe.ts')
  const nurikabeHints = await load('domain/nurikabeHints.ts')
  const nurikabeSolve = await load('domain/nurikabeSolve.ts')
  const sudoku = await load('domain/sudoku.ts')
  const sudokuHints = await load('domain/sudokuHints.ts')
  const killer = await load('domain/killerSudoku.ts')
  const killerHints = await load('domain/killerSudokuHints.ts')

  const { parsePuzzle } = puzzleMod
  const { CROSS, MAYBE } = tracksGame

  /** Family drivers: exactly the stage components' requestHint/acceptHint flow. */
  const drivers = {
    'star-battle': {
      cellCount: (board) => board.cellCount,
      initial: (board) => game.createGame(board),
      isSolved: (state) => game.isSolved(state),
      remaining: (state) => state.board.cellCount - state.queens.size - state.marks.size,
      sameState: (a, b) => a.queens.size === b.queens.size && a.marks.size === b.marks.size,
      serializeState: (state) => ({ queens: [...state.queens], marks: [...state.marks] }),
      solutionOf: (board) => checkedHints.solveMarks(board),
      hint(state, solution) {
        // Use publicHint (solution-free) for hint generation. The solution
        // oracle is used only to verify correctness, never to generate hints.
        const result = checkedHints.publicHint(state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        const hintClass = hint.rule === 'trial' ? 'trial' : hint.action === 'clear' ? 'correction' : 'direct'
        let correct = null
        if (solution.kind === 'unique') {
          const inSolution = solution.cells.has(hint.cell)
          if (hint.action === 'queen') correct = inSolution
          else if (hint.action === 'x') correct = !inSolution
          else correct = hint.rule === 'wrong-piece' ? !inSolution : inSolution
        }
        return {
          kind: 'hint', hintClass, technique: hint.rule, correct,
          signature: `${hint.cell}:${hint.action}:${hint.rule}`,
          // Mirrors PuzzleView.acceptHint: with the default auto-mark off a
          // 'queen' hint applies toggleQueen, not placeQueenAutoMark.
          apply: () => (hint.action === 'queen'
            ? args.autoMark ? game.placeQueenAutoMark(state, hint.cell) : game.toggleQueen(state, hint.cell)
            : hint.action === 'x'
              ? game.toggleMark(state, hint.cell)
              : game.clearCell(state, hint.cell)),
        }
      },
    },
    'train-tracks': {
      cellCount: (grid) => grid.cellCount,
      initial: (grid) => tracksGame.createTracksGame(grid),
      isSolved: (state) => tracksGame.isTracksSolved(state),
      remaining: (state) => state.pieces.filter((v) => v === 0).length,
      sameState: (a, b) => a.pieces.every((v, i) => v === b.pieces[i]),
      solutionOf: (grid) => tracksCheck.solveTracks(grid),
      hint(state, solution) {
        const result = trackHints.findTrackHint(state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        const lastStep = hint.steps[hint.steps.length - 1]
        const hintClass = lastStep && lastStep.rule === 'contradiction' ? 'trial' : 'direct'
        let correct = null
        if (solution.kind === 'unique') {
          const piece = solution.pieces[hint.cell]
          correct = hint.brush === MAYBE ? piece !== 0 : hint.brush === CROSS ? piece === 0 : hint.brush === piece
        }
        return {
          kind: 'hint', hintClass, technique: lastStep ? lastStep.rule : 'unknown', correct,
          signature: `${hint.cell}:${hint.brush}`,
          apply: () => trackHints.applyTrackHint(state, hint),
        }
      },
    },
    tents: {
      cellCount: (board) => board.size ** 2,
      initial: (board) => tents.createTentsGame(board),
      isSolved: (state, board) => tents.isTentsSolved(board, state),
      remaining: (state, board) => state.filter((v, cell) => v === 0 && !board.trees.includes(cell)).length,
      sameState: (a, b) => a.every((v, i) => v === b[i]),
      solutionOf: (board) => tentsCheck.solveTents(board),
      hint(state, solution, board) {
        const result = tentsHints.findTentsHint(board, state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        let correct = null
        if (solution.kind === 'unique') correct = hint.value === 1 ? solution.tents.has(hint.cell) : !solution.tents.has(hint.cell)
        return {
          kind: 'hint', hintClass: 'direct', technique: hint.rule ?? 'placement-rule', correct,
          signature: `${hint.cell}:${hint.value}`,
          apply: () => tents.editTent(board, state, hint.cell, hint.value),
        }
      },
    },
    nurikabe: {
      cellCount: (board) => board.size ** 2,
      initial: (board) => nurikabe.createNurikabeGame(board),
      isSolved: (state, board) => nurikabe.isNurikabeSolved(board, state),
      remaining: (state) => state.filter((v) => v === 0).length,
      sameState: (a, b) => a.every((v, i) => v === b[i]),
      serializeState: (state) => [...state],
      solutionOf: (board) => nurikabeSolve.solveNurikabe(board),
      hint(state, solution, board) {
        const result = nurikabeHints.findNurikabeHint(board, state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        const hintClass = hint.kind === 'correction' ? 'correction' : hint.kind === 'trial' ? 'trial' : 'direct'
        let correct = null
        if (solution.kind === 'unique' && hint.kind !== 'correction') correct = solution.cells[hint.cell] === hint.value
        return {
          kind: 'hint', hintClass, technique: hint.kind === 'correction' ? 'correction' : hint.rule, correct,
          signature: `${hint.cell}:${hint.kind === 'correction' ? 'clear' : hint.value}`,
          apply: () => nurikabeHints.applyNurikabeHint(board, state, hint),
        }
      },
    },
    'killer-sudoku': {
      cellCount: () => 81,
      initial: (board) => sudoku.createSudokuGame(board),
      isSolved: (state, board) => killer.isKillerSolved(board, state.cells),
      remaining: (state) => state.cells.filter((v) => v === 0).length,
      sameState: (a, b) => a.cells.every((v, i) => v === b.cells[i]) && a.notes.every((v, i) => v === b.notes[i]),
      solutionOf: (board) => killerHints.solveKillerSudoku(board),
      hint(state, solution, board) {
        const result = killerHints.findKillerSudokuHint(board, state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        const technique = hint.correction ? 'correction'
          : hint.rule === 'cage-combinations' ? 'cage-combinations'
            : hint.supportingReasons ? 'hidden-single' : 'single'
        const hintClass = hint.correction ? 'correction' : 'direct'
        let correct = null
        if (solution.kind === 'unique') {
          if (hint.correction) correct = state.cells[hint.cell] !== solution.cells[hint.cell]
          else {
            const digit = solution.cells[hint.cell]
            const bit = 1 << (digit - 1)
            correct = (hint.candidates & bit) !== 0
          }
        }
        return {
          kind: 'hint', hintClass, technique, correct,
          signature: `${hint.cell}:${hint.candidates}:${hint.correction ? 'c' : 'd'}`,
          apply: () => killerHints.applyKillerSudokuHint(board, state, hint),
        }
      },
    },
    sudoku: {
      cellCount: () => 81,
      initial: (board) => sudoku.createSudokuGame(board),
      isSolved: (state, board) => sudoku.isSudokuSolved(board, state.cells),
      remaining: (state) => state.cells.filter((v) => v === 0).length,
      sameState: (a, b) => a.cells.every((v, i) => v === b.cells[i]) && a.notes.every((v, i) => v === b.notes[i]),
      serializeState: (state) => ({ cells: [...state.cells], notes: [...state.notes] }),
      solutionOf: (board) => sudoku.solveSudoku(board),
      hint(state, solution, board) {
        const result = sudokuHints.findSudokuHint(board, state)
        if (result.kind !== 'hint') return { kind: result.kind }
        const hint = result.hint
        const hintClass = hint.correction ? 'correction' : 'direct'
        let correct = null
        if (solution.kind === 'unique') {
          if (hint.correction) correct = state.cells[hint.cell] !== solution.cells[hint.cell]
          else {
            const digit = solution.cells[hint.cell]
            const bit = 1 << (digit - 1)
            correct = (hint.candidates & bit) !== 0
          }
        }
        return {
          kind: 'hint', hintClass, technique: hint.rule ?? 'single', correct,
          signature: `${hint.cell}:${hint.candidates}:${hint.correction ? 'c' : 'd'}`,
          apply: () => sudokuHints.applySudokuHint(board, state, hint),
        }
      },
    },
  }

  // Discover archive entries for the requested families.
  const entries = []
  for (const name of readdirSync(ARCHIVE).filter((n) => n.endsWith('.json')).sort()) {
    const raw = JSON.parse(readFileSync(join(ARCHIVE, name), 'utf8'))
    if (!args.families.includes(raw.type)) continue
    entries.push({ id: name.replace(/\.json$/, ''), type: raw.type, contents: readFileSync(join(ARCHIVE, name), 'utf8'), raw, stratum: stratumOf(name.replace(/\.json$/, ''), raw) })
  }

  const families = {}
  for (const family of args.families) {
    const ofFamily = entries.filter((e) => e.type === family)
    const { chosen, strata } = stratifiedSample(ofFamily, args.limit, args.sampleSeed)
    const agg = emptyAggregates()
    agg.puzzles = chosen.length
    agg.sample_strata = strata
    const perCompleted = []
    const latencies = []
    const stallRemaining = []
    const puzzlesOut = []
    for (const entry of chosen) {
      const puzzle = parsePuzzle(JSON.parse(entry.contents))
      const board = puzzle.board
      const driver = drivers[family]
      const cellCount = driver.cellCount(board)
      const solution = driver.solutionOf(board)
      const walk = walkPuzzle(entry.id, entry.stratum, {
        initial: () => driver.initial(board),
        isSolved: (state) => driver.isSolved(state, board),
        remaining: (state) => driver.remaining(state, board),
        sameState: driver.sameState,
        serializeState: driver.serializeState ? (state) => driver.serializeState(state) : undefined,
        cellCount,
        hint: (state) => driver.hint(state, solution, board),
        apply: (state, step) => step.apply(),
      }, args)
      for (const h of walk.perHint) { recordHint(agg, h); latencies.push(h.latencyMs) }
      if (walk.record.completed) perCompleted.push(walk.record.hintCount)
      if (!walk.record.completed) stallRemaining.push(walk.record.remainingCells ?? 0)
      const outcome = walk.record.outcome
      if (outcome === 'completed') agg.completed++
      else if (outcome === 'timeout') agg.timeout++
      else if (outcome === 'unverified') agg.unverified++
      else agg.stalled++
      puzzlesOut.push(walk.record)
    }
    families[family] = { aggregates: finalizeAgg(agg, perCompleted, latencies, stallRemaining), puzzles: puzzlesOut }
    const a = families[family].aggregates
    process.stderr.write(
      `${family}: n=${a.puzzles} completed=${a.completed} stalled=${a.stalled} timeout=${a.timeout} ` +
      `hints=${a.hints_total} classes=${JSON.stringify(a.hint_classes)} ` +
      `latency_ms med=${a.hint_latency_ms.median} p95=${a.hint_latency_ms.p95} max=${a.hint_latency_ms.max}\n`,
    )
  }

  const document = {
    meta: {
      tool: 'app/scripts/hint-quality-lab.mjs',
      schema_version: 1,
      commit: execSync('git rev-parse HEAD', { cwd: APP_ROOT }).toString().trim(),
      // Provenance: was the measured worktree clean, or did it carry uncommitted changes?
      worktree_dirty: execSync('git status --porcelain', { cwd: APP_ROOT }).toString().trim().length > 0,
      node: process.version,
      generated_at: new Date().toISOString(),
      families: args.families,
      limit_per_family: args.limit,
      sample_seed: args.sampleSeed,
      max_hints_per_puzzle: args.maxHintsPerPuzzle,
      puzzle_timeout_ms: args.puzzleTimeoutMs,
      auto_mark: args.autoMark,
      direct_only: args.directOnly,
      archive: ARCHIVE,
      archive_files_total: readdirSync(ARCHIVE).filter((n) => n.endsWith('.json')).length,
      percentile_method: 'median: middle value, or mean of the two middle values for even n; p95: nearest-rank index ceil(0.95*n)-1',
      definitions: {
        walk: 'per puzzle: repeatedly ask the family hint engine (the same function the stage component calls) and apply the returned hint through the same state transition the stage uses; no manual moves. Star Battle applies queen hints with toggleQueen unless --auto-mark is passed (the app default is auto-mark off)',
        hintClass: 'direct = a stated deduction rule; trial = trial-and-contradiction (star-battle rule "trial", train-tracks contradiction steps, nurikabe rule "trial"); correction = fixing a wrong player entry; solution-revealing fallbacks do not exist in these families and would be recorded here if they did',
        correct: 'the suggested action agrees with the family unique-solution oracle (solveMarks/solveTracks/solveTents/solveNurikabe/solveKillerSudoku/solveSudoku); true = verified correct, false = incorrect, null = unverifiable because the oracle was not unique; aggregates count the three separately as correct_actions/incorrect_actions/unverifiable_actions',
        stalled: 'the hint engine returned none/contradiction while the board is not solved; remainingCells counts unsolved cells at that point',
        unproductive: 'applying the hint left the game state unchanged',
        repeated: 'the same hint signature as the immediately previous hint in the same walk',
      },
    },
    families,
  }
  const text = JSON.stringify(document, null, 1)
  if (args.out === '-') process.stdout.write(text + '\n')
  else {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(args.out, text + '\n')
    process.stderr.write(`wrote ${args.out}\n`)
  }
  if (args.captureStalls) {
    const { writeFileSync } = await import('node:fs')
    const stalls = Object.entries(families).flatMap(([family, result]) =>
      result.puzzles
        .filter((p) => p.outcome === 'stalled' && p.stallState !== undefined)
        .map((p) => ({ family, id: p.id, stratum: p.stratum, remainingCells: p.remainingCells, hintCount: p.hintCount, state: p.stallState })),
    )
    const trialOnsets = Object.entries(families).flatMap(([family, result]) =>
      result.puzzles
        .filter((p) => p.trialOnset !== undefined)
        .map((p) => ({ family, id: p.id, stratum: p.stratum, hintCount: p.hintCount, state: p.trialOnset })),
    )
    const capture = {
      meta: {
        tool: 'app/scripts/hint-quality-lab.mjs --capture-stalls',
        commit: document.meta.commit,
        worktree_dirty: document.meta.worktree_dirty,
        generated_at: document.meta.generated_at,
        note: 'Reproducible captured states: stalls[] are the states where the engine returned none while unsolved; trialOnsets[] are the first states where direct deductions exhausted and trial reasoning began. Replay the walk for each id (same families/limit/seed flags) to reach the identical position, or rebuild it from the puzzle file plus `state`.',
        families: args.families,
        limit_per_family: args.limit,
        sample_seed: args.sampleSeed,
      },
      stalls,
      trialOnsets,
    }
    writeFileSync(args.captureStalls, JSON.stringify(capture, null, 1) + '\n')
    process.stderr.write(`wrote ${args.captureStalls} (${stalls.length} stalled states)\n`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 2
} finally {
  if (server) await server.close().catch(() => {})
}
