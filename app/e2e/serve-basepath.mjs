/**
 * Static server that mounts `dist/` under a URL prefix, mirroring how GitHub
 * Pages serves a *project* site (the whole artifact under /<repo>/, so
 * /daily-puzzles/assets/… resolves). `vite preview` cannot do this — it
 * always serves dist at `/` — which is exactly why the base-path smoke needs
 * this server instead of the preview command.
 *
 * Cache behavior mirrors a static host for a hashed-asset build:
 * `/assets/*` (content-hashed filenames) is immutable; everything else,
 * including index.html, is no-cache so deploys propagate. (GitHub Pages
 * itself applies its own max-age=600 layer on top; the build's guarantee is
 * the hashing, which the tests assert.)
 *
 * Usage: node e2e/serve-basepath.mjs --port 4174 --base /daily-puzzles/ --root dist
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const port = Number(arg('port', '4174'))
const base = arg('base', '/daily-puzzles/')
const root = arg('root', 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    let pathname = decodeURIComponent(url.pathname)
    if (!pathname.startsWith(base)) {
      // Outside the prefix: Pages would 404 here too (nothing else is deployed).
      res.writeHead(404).end('not found')
      return
    }
    pathname = normalize(pathname.slice(base.length - 1)) // keep leading /
    if (pathname.includes('..')) { res.writeHead(400).end('bad path'); return }
    let file = join(root, pathname)
    let info = await stat(file).catch(() => null)
    if (info?.isDirectory()) { file = join(file, 'index.html'); info = await stat(file).catch(() => null) }
    if (!info && !extname(pathname)) {
      // SPA fallback for extensionless routes (hash routing never hits this,
      // but keep the server honest for direct path hits).
      file = join(root, 'index.html')
      info = await stat(file).catch(() => null)
    }
    if (!info) { res.writeHead(404).end('not found'); return }
    const body = await readFile(file)
    const isAsset = pathname.startsWith('/assets/')
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    res.end(body)
  } catch (error) {
    res.writeHead(500).end(String(error))
  }
}).listen(port, '127.0.0.1', () => {
  process.stdout.write(`serving ${root} at http://127.0.0.1:${port}${base}\n`)
})
