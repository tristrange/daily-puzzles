/** Prospective V4 only. No seed, solution, reveal or completion search input. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
const server = await createServer({
  root, configFile: false, appType: 'custom', logLevel: 'silent',
  resolve: { alias: { '@shared': repo } },
  server: { middlewareMode: true, fs: { allow: [repo] } },
})
try {
  const { WordGrid } = await server.ssrLoadModule('/src/domain/wordPaths.ts')
  const { walkWordProof } = await server.ssrLoadModule('/src/domain/wordProof.ts')
  const { width, height, letters, wordLengths } = JSON.parse(readFileSync(0, 'utf8'))
  const proof = walkWordProof(new WordGrid(width, height, letters, wordLengths, 4))
  if (process.argv.includes('--trace')) process.stdout.write(JSON.stringify(proof))
  else process.stdout.write(proof.kind === 'solved' ? 'solved\n' : 'stalled\n')
  process.exitCode = proof.kind === 'solved' ? 0 : 1
} finally {
  await server.close()
}
