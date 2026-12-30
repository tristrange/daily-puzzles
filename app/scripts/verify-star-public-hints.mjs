/** Public proof from stdin or --archive. Exit 1 only for stalls, 2 for checker errors. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server
try {
  const args = process.argv.slice(2)
  const archive = args.includes('--archive')
  const batch = args.includes('--batch')
  const stats = batch || args.includes('--stats')
  if (args.some(arg => !['--archive', '--batch', '--stats'].includes(arg)) ||
      new Set(args).size !== args.length || (batch && args.length !== 1)) {
    throw new Error('Expected [--archive] [--stats] or --batch')
  }
  const directory = fileURLToPath(new URL('../public/puzzles/', import.meta.url))
  const inputs = archive
    ? readdirSync(directory).filter(name => name.endsWith('-star.json')).sort()
      .map(name => ({ name, contents: JSON.parse(readFileSync(join(directory, name), 'utf8')) }))
    : batch ? JSON.parse(await text(process.stdin)) : [{ name: 'stdin', contents: JSON.parse(await text(process.stdin)) }]
  if (!Array.isArray(inputs) || !inputs.length) throw new Error('Expected Star Battle puzzles')
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    resolve: { alias: { '@shared': fileURLToPath(new URL('../../', import.meta.url)) } },
    server: { middlewareMode: true, watch: null },
    logLevel: 'silent',
  })
  const { parsePuzzle } = await server.ssrLoadModule('/src/domain/puzzle.ts')
  const { verifyStarPublicProof } = await server.ssrLoadModule('/src/domain/starPublicProof.ts')
  const results = inputs.map(({ name, contents }) => {
    try {
      const puzzle = parsePuzzle(typeof contents === 'string' ? JSON.parse(contents) : contents)
      if (archive && name !== `${puzzle.id}.json`) throw new Error('Archive ID mismatch')
      return { name, ...verifyStarPublicProof(puzzle) }
    } catch (error) {
      throw new Error(`${name}: ${error.message}`)
    }
  })
  const stalls = results.filter(result => !result.solved).map(result => result.name)
  const solvedCount = results.length - stalls.length
  if (stats) console.log(JSON.stringify({ results, stalls, solvedCount, total: results.length }))
  else if (archive) {
    for (const name of stalls) console.error(`${name}: hints stalled`)
    console.log(`solved ${solvedCount}/${results.length}`)
  } else console.log(stalls.length ? 'stalled' : 'solved')
  process.exitCode = stalls.length ? 1 : 0
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 2
} finally {
  try { await server?.close() } catch (error) {
    console.error(error)
    process.exitCode = 2
  }
}
