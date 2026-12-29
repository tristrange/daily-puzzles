import { build } from 'vite'

export async function buildGalaxyFixture() {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { write: false, lib: { entry: 'e2e/fixtures/galaxyRepository.ts', formats: ['es'] } },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw Error('Missing fixture bundle')
  return bundle.output[0].code
}
