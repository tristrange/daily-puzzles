/** Run from app/. Walk without Check. Only after the walk, test the app solver budget. */
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'vite'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
// Normalize region labels independently under each square symmetry.
function canonical({ size, regions }) {
  const layouts = []
  let grid = regions
  for (let turn = 0; turn < 4; turn++) {
    for (const flip of [false, true]) {
      const labels = new Map()
      layouts.push(grid.map((_, i) => {
        const label = grid[flip ? i + size - 1 - 2 * (i % size) : i]
        if (!labels.has(label)) labels.set(label, labels.size)
        return labels.get(label)
      }).join(','))
    }
    grid = grid.map((_, i) => grid[(size - 1 - i % size) * size + Math.floor(i / size)])
  }
  return layouts.sort()[0]
}

const seen = new Map()
const server = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'silent' })
try {
  const load = name => server.ssrLoadModule('/src/domain/' + name + '.ts')
  const { challengeHint } = await load('queensChallenge')
  const { solveMarks } = await load('checkedHints')
  const { Board } = await load('board')
  const { createGame, isSolved, toggleMark, toggleQueen } = await load('game')
  const { publicMarksHintFor, publicQueensHint } = await load('queensPressure')

  function walk(board, hint) {
    let game = createGame(board)
    const steps = []
    while (!isSolved(game) && steps.length < board.cellCount) {
      const result = hint(game)
      if (result.kind === 'none') break
      if (result.kind !== 'hint' || result.hint.action === 'clear' || result.hint.rule === 'trial') throw Error('Invalid path')
      const { cell, action, rule, sources, homes, support } = result.hint
      steps.push({ depth: game.queens.size, rule, cell, sources, homes, support })
      game = action === 'queen' ? toggleQueen(game, cell) : toggleMark(game, cell)
    }
    const distinct = rule => new Set(steps.filter(s => s.rule === rule).map(s => JSON.stringify([s.sources, s.homes]))).size
    return {
      solved: isSolved(game), moves: steps.length, queens: game.queens.size,
      subset: distinct('subset'), cover: distinct('cover'), pair: distinct('pair'),
      triple: distinct('triple'), steps,
    }
  }

  function report(id, data, hint) {
    const { size, regions } = data
    const board = new Board(size, regions, Array(size).fill(1), 'queens')
    const layout = canonical(board)
    const duplicate = seen.get(layout) ?? null
    if (!duplicate) seen.set(layout, id)
    const path = walk(board, hint)
    if (hint !== challengeHint) {
      console.log(JSON.stringify({ id, size, ...path }))
      return
    }
    const depths = [...new Set(path.steps.filter(s => ['cover', 'pair', 'triple'].includes(s.rule)).map(s => s.depth))]
    const baseline = walk(board, publicQueensHint)
    const stall = baseline.solved ? null : baseline.moves
    const floor = Math.min(...board.regionCapacity.map((_, r) => board.cellsOfRegion(r).length))
    const screen = !duplicate && [10, 11].includes(size) && floor >= 4
      && path.solved && stall !== null && path.steps[stall]?.rule === 'triple'
      && path.pair + path.triple >= 2 && depths.length >= 2 && path.subset > 0
    const check = screen ? solveMarks(board).kind : null
    console.log(JSON.stringify({ id, size, stall, depths, screen, check, ...path, duplicate }))
  }
  for (const file of readdirSync('public/puzzles').filter(name => /^\d{4}-\d\d-\d\d\.json$/.test(name)).sort()) {
    const puzzle = read('public/puzzles/' + file)
    report('v' + puzzle.generatorVersion + '-' + puzzle.id, puzzle.board,
      publicMarksHintFor({ puzzleType: 'queens', generatorVersion: puzzle.generatorVersion }))
  }
  read('src/data/queens-playtest.json').forEach((data, i) => report('dev-' + (i + 1), data, publicQueensHint))
  if (!process.argv[2]) {
    for (const data of read('src/data/queens-challenge-v1.json')) report(data.id, data, challengeHint)
  } else {
    for (const line of readFileSync(process.argv[2], 'utf8').trim().split('\n')) {
      const data = JSON.parse(line)
      report(['pool', data.seed, data.edit].filter(x => x !== undefined).join('-'), data, challengeHint)
    }
  }
} finally {
  await server.close()
}
