// Offline audit transport. Node 22.12+ with --experimental-strip-types.
// Run the app's actual deductions with just the public geometry on stdin.
import { createInterface } from 'node:readline'
import { deduceGalaxies } from '../src/domain/galaxyLogic.ts'

for await (const line of createInterface({ input: process.stdin })) {
  const { size, centres } = JSON.parse(line)
  console.log(JSON.stringify(deduceGalaxies({ size, centres })))
}
