// One JSON request per line. Only public geometry crosses into Hint.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const app = new URL('../../../app/', import.meta.url)
const { createServer } = await import(createRequire(app.href + 'package.json').resolve('vite'))
const server = await createServer({
  root: fileURLToPath(app), configFile: false, appType: 'custom',
  server: { middlewareMode: true, watch: null }, logLevel: 'silent',
})
try {
  const { tentsLines, tentsNeighbours, TentsGrid, createTentsGame, editTent, isTentsSolved } =
    await server.ssrLoadModule('/src/domain/tents.ts')
  const { findTentsHint } = await server.ssrLoadModule('/src/domain/tentsHints.ts')
  const { solveTents } = await server.ssrLoadModule('/src/domain/tentsCheck.ts')
  // Called only at a true public stall on an offline reject. At that point all
  // open non-tree cells already have a tree and avoid all existing tents.
  function adjacentLine(board, game) {
    const open = game.flatMap((v, a) => !v && !board.trees.includes(a) ? [a] : [])
    for (const { cells, count, name } of tentsLines(board)) {
      const need = count - cells.filter(a => game[a] === 1).length
      for (const cell of open) {
        const touches = tentsNeighbours(board, cell, true)
        const blocked = cells.filter(a => open.includes(a) && touches.includes(a))
        if (cells.includes(cell) || !blocked.length) continue
        // Taking the first site in each run, then every other, attains the
        // maximum for that run (at most one tent per consecutive pair).
        const runs = cells.map(a => open.includes(a) && !touches.includes(a) ? 'x' : ' ')
          .join('').match(/x+/g) ?? []
        const caps = runs.map(run => Math.ceil(run.length / 2))
        const capacity = caps.reduce((sum, n) => sum + n, 0)
        if (capacity >= need) continue
        const axis = name.startsWith('Row') ? 'columns' : 'rows'
        const positions = blocked.map(a => cells.indexOf(a) + 1).join(', ')
        const detail = runs.length
          ? 'The remaining runs have lengths ' + runs.map(r => r.length).join(', ') +
            '. With gaps between tents, they fit at most ' + caps.join(' + ') + ' in total.'
          : 'No sites would remain.'
        return { rule: 'adjacent-line', cell, value: 2, support: cells, name, need, capacity, blocked,
          reason: name + ' still needs ' + need + '. A tent here would block these positions (' +
            axis + ') ' + positions + ', including diagonal neighbours. ' + detail +
            ' That leaves room for ' + capacity + ' at most, so mark grass here.' }
      }
    }
    return null
  }

  for await (const line of createInterface({ input: process.stdin })) {
    const { size, trees, rows, cols, probe } = JSON.parse(line)
    const board = new TentsGrid('study', size, trees, rows, cols)
    let game = createTentsGame(board)
    const hints = []
    let status = 'solved'
    while (!isTentsSolved(board, game)) {
      const result = findTentsHint(board, game)
      const hint = result.kind === 'hint' ? result.hint
        : result.kind === 'none' && probe ? adjacentLine(board, game) : null
      if (!hint) { status = result.kind; break }
      const { cell, value } = hint
      const next = editTent(board, game, cell, value)
      if (game[cell] !== 0 || next[cell] !== value || next === game ||
          next.some((mark, i) => i !== cell && mark !== game[i])) throw Error('Invalid Apply')
      hints.push(hint)
      game = next
    }
    // Check runs separately, only after the trace is complete.
    const check = solveTents(board)
    const answer = check.kind === 'unique' ? [...check.tents] : check.kind
    process.stdout.write(JSON.stringify({ status, hints, game, answer }) + '\n')
  }
} finally {
  await server.close()
}
