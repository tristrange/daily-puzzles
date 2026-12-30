/** Offline experiment only. Input is a batch of public boards, never solutions. */
import { json } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const MAX_SHAPES = 20_000
const MAX_COVERS = 6

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  appType: 'custom', server: { middlewareMode: true }, logLevel: 'silent',
})
try {
  const { NurikabeGrid, parseNurikabeBoard, createNurikabeGame, isNurikabeSolved, nurikabeNeighbours } =
    await server.ssrLoadModule('/src/domain/nurikabe.ts')
  const { findNurikabeHint, applyNurikabeHint } = await server.ssrLoadModule('/src/domain/nurikabeHints.ts')
  const { solveNurikabe } = await server.ssrLoadModule('/src/domain/nurikabeSolve.ts')

  function walk(board, experiment) {
    let game = createNurikabeGame(board)
    const steps = []
    while (!isNurikabeSolved(board, game)) {
      // Preserve direct priority, inserting square coverage only before trials.
      let result = experiment ? findNurikabeHint(board, game, { limit: 0, spent: 0 }) : findNurikabeHint(board, game)
      if (experiment && result.kind === 'none') {
        const hint = squareCover(board, game, nurikabeNeighbours)
        result = hint ? { kind: 'hint', hint } : findNurikabeHint(board, game)
      }
      if (result.kind === 'none') return { solved: false, steps }
      if (result.kind !== 'hint' || result.hint.kind === 'correction') throw Error('Unexpected public walk result')
      const { source, ...step } = result.hint
      if (source !== game || game[step.cell] !== 0 || !step.reason) throw Error('Invalid public move')
      const next = applyNurikabeHint(board, game, result.hint)
      if (next === game || next[step.cell] !== step.value) throw Error('Hint failed to advance')
      steps.push(step)
      game = next
    }
    return { solved: true, steps }
  }

  const rows = (await json(process.stdin)).map(({ size, clues }, i) => {
    const id = `nurikabe-preview-${i + 1}`
    const board = size === 7 ? new NurikabeGrid(id, size, clues) : parseNurikabeBoard({ id, size, clues })
    const current = walk(board, false)
    const experiment = walk(board, true)
    return { current, experiment, exact: solveNurikabe(board) }
  })
  process.stdout.write(JSON.stringify(rows))
} finally {
  await server.close()
}

// Each actual island covering this square must be among these shapes. We
// deliberately ignore compatibility with other unfinished islands. Extra
// shapes can hide a deduction but cannot create one. Never intersect a
// partial or empty enumeration.
function squareCover(board, game, neighbours) {
  const { size, clues } = board
  const adjacent = game.map((_, cell) => neighbours(size, cell))
  const numbers = clues.flatMap((n, cell) => n ? [cell] : [])
  const shapes = []
  let budget = MAX_SHAPES
  for (const clue of numbers) {
    const forbidden = new Set(numbers.filter(c => c !== clue).flatMap(c => [c, ...adjacent[c]]))
    const seen = new Set()
    const pending = [[clue]]
    for (const cells of pending) {
      if (--budget < 0) return null
      const halo = [...new Set(cells.flatMap(c => adjacent[c]))].filter(c => !cells.includes(c))
      if (cells.length === clues[clue]) {
        if (!halo.some(c => game[c] === 2)) shapes.push({ clue, cells, halo })
        continue
      }
      for (const cell of halo) {
        if (game[cell] === 1 || forbidden.has(cell)) continue
        const next = [...cells, cell].sort((a, b) => a - b)
        const key = next.join(',')
        if (!seen.has(key)) { seen.add(key); pending.push(next) }
      }
    }
  }
  for (let top = 0; top < game.length - size; top++) {
    if (top % size === size - 1) continue
    const square = [top, top + 1, top + size, top + size + 1]
    if (square.some(c => game[c] === 2)) continue
    const covers = shapes.filter(shape => square.some(c => shape.cells.includes(c)))
    // Skip crowded explanations only after counting every alternative.
    if (!covers.length || covers.length > MAX_COVERS) continue
    for (const field of ['cells', 'halo']) {
      const cell = covers[0][field].find(c => game[c] === 0 && covers.every(shape => shape[field].includes(c)))
      if (cell === undefined) continue
      const land = field === 'cells'
      const owners = [...new Set(covers.map(shape => shape.clue))]
      const at = c => `R${Math.floor(c / size) + 1}C${c % size + 1}`
      const alternatives = covers.map(shape => shape.cells.map(at).join(' ')).join(' / ')
      const reason = [
        `The 2×2 square starting at ${at(top)} needs land.`,
        'Grow each number to its size along edges. Avoid sea and other islands, and include any land that touches yours.',
        `Only ${owners.map(at).join(', ')} can reach this square. Compare these shapes (${alternatives}).`,
        land ? `They all include ${at(cell)}, so mark it land.`
          : `They all touch ${at(cell)} along an edge without including it. Mark it sea to keep the island at its numbered size.`,
      ].join(' ')
      return { kind: 'deduction', rule: 'square-cover', cell, value: land ? 2 : 1, source: game,
        reason, support: [...new Set([...square, ...owners])].filter(c => c !== cell), top,
        covers: covers.map(shape => shape.cells) }
    }
  }
  return null
}
