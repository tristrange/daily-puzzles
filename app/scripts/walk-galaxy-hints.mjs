// Read-only audit. Replay just the single action returned by each hint.
import { readFileSync, readdirSync } from 'node:fs'
import { checkGalaxies } from '../src/domain/galaxies.ts'
import { findGalaxyLogicHint } from '../src/domain/galaxyLogicHints.ts'

const directory = new URL('../public/puzzles/', import.meta.url)
const archive = readdirSync(directory).filter(name => name.endsWith('-galaxies.json')).sort()
if (!archive.length) throw Error('Empty Galaxies archive')
const lengths = []
for (const name of archive) {
  const { size, centres } = JSON.parse(readFileSync(new URL(name, directory), 'utf8')).board
  const board = { size, centres }
  const walls = new Set()
  for (let i = 0; i <= 2 * size * (size - 1); i++) {
    const hint = findGalaxyLogicHint(board, walls)
    if (hint.kind === 'none' && hint.reason === 'complete') break
    if (hint.kind !== 'draw' || walls.has(hint.edge) || !hint.proof.length) {
      throw Error(`${name} stopped after ${i} walls`)
    }
    walls.add(hint.edge)
    lengths.push(hint.proof.length)
  }
  if (!checkGalaxies(board, walls).startsWith('Solved!')) throw Error(`${name} failed validation`)
}
lengths.sort((a, b) => a - b)
console.log(archive.length, 'boards', lengths.length, 'draws', 'proof size min/median/p95/max',
  [0, 0.5, 0.95, 1].map(q => lengths[Math.floor(q * (lengths.length - 1))]))
