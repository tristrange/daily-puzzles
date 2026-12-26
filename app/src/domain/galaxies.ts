import catalog from './galaxyPractice.json'

export type Centre = readonly [number, number]
export type GalaxyBoard = { size: number; centres: readonly Centre[] }
export type Edge = { id: string; a: number; b: number; x: number; y: number; vertical: boolean }

// Coordinates are doubled: cell centres are odd/odd, corners even/even.
export function galaxyEdges(size: number): Edge[] {
  const edges: Edge[] = []
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const a = r * size + c
    if (c + 1 < size) edges.push({ id: `${a}:${a + 1}`, a, b: a + 1, x: 2 * c + 2, y: 2 * r + 1, vertical: true })
    if (r + 1 < size) edges.push({ id: `${a}:${a + size}`, a, b: a + size, x: 2 * c + 1, y: 2 * r + 2, vertical: false })
  }
  return edges
}

// All cells incident to the same centre must stay together.
export function editableEdges(board: GalaxyBoard): Edge[] {
  return galaxyEdges(board.size).filter(edge => !board.centres.some(([x, y]) =>
    edge.vertical ? edge.x === x && Math.abs(edge.y - y) <= 1 : edge.y === y && Math.abs(edge.x - x) <= 1))
}

export function reflectedEdge(edges: readonly Edge[], edge: Edge, centre: Centre): Edge | undefined {
  return edges.find(e => e.x === 2 * centre[0] - edge.x && e.y === 2 * centre[1] - edge.y && e.vertical === edge.vertical)
}

export function checkGalaxies(board: GalaxyBoard, walls: ReadonlySet<string>): string {
  const { size, centres } = board
  if (!Number.isInteger(size) || size < 1 || !centres.length ||
    centres.some(p => p.length !== 2 || p.some(v => !Number.isInteger(v) || v <= 0 || v >= 2 * size)) ||
    new Set(centres.map(p => p.join(','))).size !== centres.length) return 'Invalid board.'
  const edges = galaxyEdges(size)
  if ([...walls].some(id => !edges.some(e => e.id === id))) return 'Unknown boundary.'
  const regions = Array<number>(size * size).fill(-1)
  let count = 0
  for (let start = 0; start < regions.length; start++) {
    if (regions[start] !== -1) continue
    regions[start] = count
    const queue = [start]
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i]!
      for (const edge of edges) {
        if (walls.has(edge.id)) continue
        const next = edge.a === cell ? edge.b : edge.b === cell ? edge.a : -1
        if (next >= 0 && regions[next] === -1) { regions[next] = count; queue.push(next) }
      }
    }
    count++
  }
  if (edges.some(e => walls.has(e.id) && regions[e.a] === regions[e.b])) return 'Remove boundaries that end inside a region.'
  const owners: number[][] = Array.from({ length: count }, () => [])
  for (let i = 0; i < centres.length; i++) {
    const [x, y] = centres[i]!
    const touching: number[] = []
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (Math.abs(2 * c + 1 - x) <= 1 && Math.abs(2 * r + 1 - y) <= 1) touching.push(regions[r * size + c]!)
    }
    if (!touching.length || touching.some(region => region !== touching[0])) return 'A boundary crosses a centre.'
    owners[touching[0]!]!.push(i)
  }
  for (let region = 0; region < count; region++) {
    if (owners[region]!.length !== 1) return 'Each region must contain exactly one centre.'
    const [cx, cy] = centres[owners[region]![0]!]!
    for (let cell = 0; cell < regions.length; cell++) if (regions[cell] === region) {
      const x = 2 * cx - (2 * (cell % size) + 1)
      const y = 2 * cy - (2 * Math.floor(cell / size) + 1)
      const c = (x - 1) / 2, r = (y - 1) / 2
      if (!Number.isInteger(c) || !Number.isInteger(r) || c < 0 || r < 0 || c >= size || r >= size || regions[r * size + c] !== region) return 'Each region must match itself after a half-turn around its centre.'
    }
  }
  return 'Solved! Every galaxy is connected and rotationally symmetric.'
}

export const galaxyPractice: readonly (GalaxyBoard & { name: string; solution: readonly number[] })[] = catalog.map(board => ({
  ...board, centres: board.centres.map(([x, y]) => [x!, y!] as const),
}))
