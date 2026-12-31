/** Offline study only. Read fresh v1 grids from stdin, never answers. See docs/trio-challenges.md. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'vite'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const archive = readdirSync('public/puzzles').filter(name => name.endsWith('-trio.json') && name <= '2027-01-03-trio.json').sort()
let input = ''
for await (const chunk of process.stdin) input += chunk
const seeds = input.trim().split('\n').map(line => JSON.parse(line))
const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
try {
  const { createTrioGame, isTrioSolved, parseTrioBoard, TrioGrid } = await vite.ssrLoadModule('/src/domain/trio.ts')
  const { applyTrioHint, deduceTrio, findTrioHint } = await vite.ssrLoadModule('/src/domain/trioHints.ts')
  const { solveTrio } = await vite.ssrLoadModule('/src/domain/trioCheck.ts')
  const single = mask => (mask & (mask - 1)) === 0
  const seen = new Set()
  const family = rule => rule.endsWith('-count') ? 'quota' : rule
  function measure(board) {
    const direct = deduceTrio({ ...board, id: 'control' }, board.givens)
    const trace = deduceTrio(board, board.givens)
    const depths = []
    for (const step of trace.steps) depths.push(1 + Math.max(0, ...step.dependencies.map(i => depths[i])))
    let game = createTrioGame(board)
    let moves = 0, mixed = 0, maxReasons = 0
    const pairs = new Set(), rules = new Set()
    while (!isTrioSolved(board, game.cells)) {
      const result = findTrioHint(board, game)
      assert.equal(result.kind, 'hint')
      const { hint } = result
      assert.ok(++moves <= 162 && hint.steps.every(step => step.reason))
      const last = hint.steps.at(-1)
      rules.add(family(last.rule))
      if (last.rule === 'pair-quota') pairs.add(last.cell)
      if (new Set(hint.steps.map(step => family(step.rule))).size > 1) mixed++
      maxReasons = Math.max(maxReasons, hint.steps.length)
      game = applyTrioHint(board, game, hint)
    }
    const exact = solveTrio(board)
    assert.equal(exact.kind, 'unique')
    assert.deepEqual(exact.cells, game.cells)
    const signature = game.cells.join('')
    assert.ok(!seen.has(signature))
    seen.add(signature)
    return { givens: board.givens.filter(Boolean).length, links: board.relations.length,
      unresolved: direct.candidates.filter(mask => !single(mask)).length, depth: Math.max(...depths),
      moves, mixed, maxReasons, rules: rules.size, pairs: pairs.size }
  }
  const daily = archive.map(name => {
    const { id, board } = read('public/puzzles/' + name)
    return { id, ...measure(new TrioGrid(id, board.givens, board.relations)) }
  })
  assert.equal(daily.length, 100)
  const legacy = read('src/data/trio-previews.json').map(parseTrioBoard).map(measure)
  const candidates = []
  const boards = new Map()
  assert.deepEqual(seeds.map(row => row.seed), [
    ...Array.from({ length: 24 }, (_, i) => 52000 + i),
    ...Array.from({ length: 64 }, (_, i) => 53000 + i),
    ...Array.from({ length: 64 }, (_, i) => 54000 + i),
  ])
  for (const { seed, givens, relations } of seeds) {
    const board = parseTrioBoard({ id: 'trio-challenge-v1-1', givens, relations })
    // Use the ordinary v1 deduction only during construction to add truthful
    // pairs. Thin givens and then redundant links in a fixed order.
    const masks = deduceTrio({ ...board, id: 'control' }, givens).candidates
    assert.ok(masks.every(single))
    const extra = []
    for (let first = 0; first < 81; first++) {
      for (const second of [first + 1, first + 9]) {
        if (second === first + 1 && first % 9 === 8) continue
        if (masks[first] !== masks[second] || relations.some(r => r.first === first && r.second === second)) continue
        extra.push({ first, second, kind: 'same' })
      }
    }
    board.relations = [...relations, ...extra.filter((_, i) => i % 2 === 0)].sort((a, b) => a.first - b.first || a.second - b.second)
    for (const [cell, value] of givens.entries()) {
      if (!value) continue
      const trial = { ...board, givens: board.givens.with(cell, 0) }
      if (deduceTrio(trial, trial.givens).candidates.every(single)) board.givens = trial.givens
    }
    for (const edge of board.relations) {
      const trial = { ...board, relations: board.relations.filter(item => item !== edge) }
      if (deduceTrio(trial, trial.givens).candidates.every(single)) board.relations = trial.relations
    }
    boards.set(seed, board)
    candidates.push({ seed, ...measure(board) })
  }
  const qualified = candidates.filter(row => row.seed >= 54000 && row.depth > 29 && row.mixed > 28
    && row.mixed / row.moves >= 0.26 && row.rules === 5 && row.pairs >= 4
    && row.maxReasons <= 7 && row.links <= 18 && row.unresolved >= 40)
    .sort((a, b) => b.depth - a.depth || b.mixed / b.moves - a.mixed / a.moves || a.seed - b.seed)
  const selected = qualified.slice(0, 3).map(({ seed }, i) => ({ ...boards.get(seed), id: `trio-challenge-v1-${i + 1}` }))
  assert.deepEqual(selected, read('src/data/trio-challenges.json'))
  console.log(JSON.stringify({ daily, legacy, candidates, qualified }, null, 2))
} finally {
  await vite.close()
}
