// Offline experiment. Play from blank walls using only the actual single-action Hint API.
import { readFileSync } from 'node:fs'
import { checkGalaxies } from '../src/domain/galaxies.ts'
import { presentGalaxyLogicHint } from '../src/domain/galaxyHintPresentation.ts'
import { deduceGalaxies } from '../src/domain/galaxyLogic.ts'
import { findGalaxyLogicHint } from '../src/domain/galaxyLogicHints.ts'

const { size, centres } = JSON.parse(readFileSync(0, 'utf8'))
const board = { size, centres }
const trace = deduceGalaxies(board)
const walls = new Set()
const lengths = []
const groups = []
const summaryChars = []
const techniques = { disconnected: 0, bridge: 0, competition: 0 }
for (;;) {
  const hint = findGalaxyLogicHint(board, walls)
  if (hint.kind === 'none' && hint.reason === trace.status) break
  if (hint.kind !== 'draw' || walls.has(hint.edge) || !hint.proof.length ||
      walls.size >= 2 * size * (size - 1)) {
    throw Error(`Invalid walk after ${walls.size} walls`)
  }
  walls.add(hint.edge)
  lengths.push(hint.proof.length)
  const presentation = presentGalaxyLogicHint(board, hint)
  groups.push(presentation.groups.length)
  summaryChars.push(presentation.summary.length)
  for (const rule of Object.keys(techniques)) {
    if (hint.proof.some(reason => reason.step.rule === rule)) techniques[rule]++
  }
}
if (trace.status === 'complete' && !checkGalaxies(board, walls).startsWith('Solved!')) {
  throw Error('Invalid final partition')
}
console.log(JSON.stringify({ trace, walls: [...walls], lengths, groups, summaryChars, techniques }))
