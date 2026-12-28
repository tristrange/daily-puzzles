import { exportWithGalaxyProgress, importWithGalaxyProgress } from '../../src/lib/galaxyBackup'
import { GalaxyGrid, galaxyFingerprint, galaxySolutionWalls } from '../../src/domain/galaxies'
import { connectGalaxyRepository } from '../../src/lib/galaxyRepository'
import asset from '../../public/solutions/galaxies/2026-09-26-galaxies.json'

const board = new GalaxyGrid(asset.id, asset.board.size, asset.board.centres)
const walls = galaxySolutionWalls(board, asset.solution)

async function connect() {
  const repository = await connectGalaxyRepository()
  return {
    repository, board,
    backup: () => exportWithGalaxyProgress(repository),
    restore: (value: string) => importWithGalaxyProgress(repository, value, async () => board),
    read: () => repository.read(board),
  }
}

async function fixture() {
  const connected = await connect()
  const { repository } = connected
  const { visit, progress } = await repository.open(board)
  return {
    ...connected, visit, progress, walls,
    solve: () => repository.solve(visit, walls, {
      id: board.id, puzzleType: 'galaxies', size: board.size, hints: 1, elapsedMs: 2000, solvedAt: Date.now(),
    }),
    edit: (edge: string, elapsedMs = 100, hints = 1) => repository.edit(visit,
      { walls: new Set([edge]), notes: { cells: new Map([[0, 1]]), edges: new Set(['5:6']) } },
      { elapsedMs, attemptElapsedMs: 5 }, hints),
  }
}

declare global {
  interface Window {
    galaxy: Awaited<ReturnType<typeof fixture>>
    connectGalaxy: typeof connect
    openGalaxy: () => Promise<void>
    legacy: { board: string; version: number; walls: string[]; elapsedMs: number; hints: number }
  }
}

window.connectGalaxy = connect
window.legacy = { board: galaxyFingerprint(board), version: 1, walls: ['0:1'], elapsedMs: 1900, hints: 2 }
window.openGalaxy = async () => { window.galaxy = await fixture() }
