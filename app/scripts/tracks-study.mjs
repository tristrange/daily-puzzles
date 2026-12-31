/** Run from app/. With no file, replay the dated archive with the default Hint.
 * A JSON candidate pool uses only the techniques enabled on the preview page. */
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'vite'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const pool = process.argv[2]
const archive = readdirSync('public/puzzles')
  .filter(name => /^\d{4}-\d{2}-\d{2}-tracks(-(small|medium|large))?\.json$/.test(name))
  .sort().map(name => read('public/puzzles/' + name))
const inputs = pool ? read(pool) : archive
const fingerprint = ({ width, height, rowClues, colClues, givens }) =>
  JSON.stringify([width, height, rowClues, colClues, givens])
const published = new Set(archive.map(({ board }) => fingerprint(board)))
const codes = { 'line-connection': 'J', 'line-capacity': 'C', loop: 'L', 'line-pattern': 'P', contradiction: 'X' }
const vite = await createServer({
  configFile: false, appType: 'custom', server: { middlewareMode: true }, logLevel: 'silent',
  optimizeDeps: { noDiscovery: true },
})
try {
  const { TrackGrid } = await vite.ssrLoadModule('/src/domain/tracks.ts')
  const { createTracksGame, isTracksSolved } = await vite.ssrLoadModule('/src/domain/tracksGame.ts')
  const { findTrackHint, applyTrackHint } = await vite.ssrLoadModule('/src/domain/trackHints.ts')
  const results = []
  for (const { id, board } of inputs) {
    const { width, height, rowClues, colClues, givens } = board
    const grid = new TrackGrid(width, height, rowClues, colClues, givens)
    let game = createTracksGame(grid)
    const trace = [], stalls = []
    while (!isTracksSolved(game) && trace.length < grid.cellCount * 2) {
      const result = findTrackHint(game, pool ? 'direct' : 'all')
      if (result.kind === 'none') break
      if (result.kind === 'contradiction') throw Error(`Contradiction on ${id}`)
      const { steps } = result.hint
      const code = [...new Set(steps.map(step => codes[step.rule]).filter(Boolean))].join('') || '.'
      trace.push(code)
      // A basic-only proof already demonstrates an available basic move.
      if (code !== '.' && findTrackHint(game, 'basic').kind === 'none') stalls.push(trace.length)
      game = applyTrackHint(game, result.hint)
    }
    const runs = stalls.filter((n, i) => n - 1 !== stalls[i - 1]).length
    const mix = ['C', 'J', 'L'].map(code => stalls.filter(n => trace[n - 1] === code).length)
    const solved = isTracksSolved(game)
    const eligible = solved && stalls.length >= 12 && runs >= 5 && Math.min(...mix) >= 2
      && (!pool || !published.has(fingerprint(board)))
    results.push({ id, width, solved, eligible, moves: trace.length, trace, stalls, runs, mix })
  }
  for (const [width, rows] of Object.entries(Object.groupBy(results, row => row.width))) {
    const solved = rows.filter(row => row.solved)
    const stats = measure => {
      const values = solved.map(measure).sort((a, b) => a - b)
      const mid = Math.floor(values.length / 2)
      const median = (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2
      return { median, p90: values[Math.ceil(values.length * 0.9) - 1], max: values.at(-1) }
    }
    console.log(JSON.stringify({ width, total: rows.length, solved: solved.length,
      moves: stats(row => row.moves), beyondBasic: stats(row => row.stalls.length),
      runs: stats(row => row.runs), share: stats(row => row.stalls.length / row.moves),
      matches: rows.filter(row => row.eligible).map(({ id, moves, mix, runs, stalls, trace }) =>
        ({ id, moves, mix, runs, sequence: stalls.map(i => i + trace[i - 1]) })),
    }))
  }
} finally {
  await vite.close()
}
