import type { GalaxyBoard } from './galaxies'
import catalog from './galaxyPractice.json'

export const galaxyPractice: readonly (GalaxyBoard & { name: string; solution: readonly number[] })[] = catalog.map(board => ({
  ...board, centres: board.centres.map(([x, y]) => [x!, y!] as const),
}))
