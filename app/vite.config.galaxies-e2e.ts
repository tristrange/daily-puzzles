import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vitest/config'
import { offlineShell } from './build/offline.ts'
import { archiveIndex } from './build/archiveIndex.ts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const base = process.env['BASE_PATH'] ?? '/'

/**
 * E2E-only plugin: serves a manifest with galaxies.enabled=true so the daily
 * route can be tested against a production build. The real manifest on disk
 * is never modified. Only used by playwright.galaxies-daily.config.ts.
 */
function galaxiesEnabledManifest(): Plugin {
  const manifestPath = fileURLToPath(new URL('../conformance/id-cases/manifest.json', import.meta.url))
  return {
    name: 'galaxies-enabled-manifest',
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith('conformance/id-cases/manifest.json')) return null
      const { readFile } = await import('node:fs/promises')
      const raw = await readFile(manifestPath, 'utf-8')
      const data = JSON.parse(raw) as Record<string, unknown>
      const galaxies = data['galaxies'] as Record<string, unknown>
      data['galaxies'] = { ...galaxies, enabled: true }
      // Return raw JSON; the built-in JSON plugin transforms it to a module.
      return JSON.stringify(data)
    },
  }
}

export default defineConfig({
  plugins: [galaxiesEnabledManifest(), react(), archiveIndex(), offlineShell()],
  base: base.endsWith('/') ? base : `${base}/`,
  resolve: { alias: { '@shared': repoRoot } },
  server: { fs: { allow: [repoRoot] } },
})
