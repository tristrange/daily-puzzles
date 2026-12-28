export type Centre = readonly [number, number]
export type GalaxyBoard = { size: number; centres: readonly Centre[] }
export type Edge = { id: string; a: number; b: number; x: number; y: number; vertical: boolean }

/**
 * Player working notes: purely visual annotations that never affect the
 * solver, rules, region shading, hints or completion. Cell ownership marks
 * associate a cell with a centre index; edge crosses mark a known non-wall.
 */
export type GalaxyNotes = {
  readonly cells: ReadonlyMap<number, number>
  readonly edges: ReadonlySet<string>
}

/** A coherent committed board state: walls and notes move through history together. */
export type GalaxySnapshot = {
  readonly walls: ReadonlySet<string>
  readonly notes: GalaxyNotes
}

export function emptyGalaxyNotes(): GalaxyNotes {
  return { cells: new Map(), edges: new Set() }
}

export function copyGalaxyNotes(notes: GalaxyNotes): GalaxyNotes {
  return { cells: new Map(notes.cells), edges: new Set(notes.edges) }
}

export function sameGalaxyNotes(a: GalaxyNotes, b: GalaxyNotes): boolean {
  if (a.cells.size !== b.cells.size || a.edges.size !== b.edges.size) return false
  for (const [cell, centre] of a.cells) if (b.cells.get(cell) !== centre) return false
  for (const id of a.edges) if (!b.edges.has(id)) return false
  return true
}

export function sameGalaxySnapshot(a: GalaxySnapshot, b: GalaxySnapshot): boolean {
  if (a.walls.size !== b.walls.size) return false
  for (const id of a.walls) if (!b.walls.has(id)) return false
  return sameGalaxyNotes(a.notes, b.notes)
}

export function copyGalaxySnapshot(snapshot: GalaxySnapshot): GalaxySnapshot {
  return { walls: new Set(snapshot.walls), notes: copyGalaxyNotes(snapshot.notes) }
}

/**
 * The in-board half-turn partner of a cell around a centre, or undefined when
 * the reflection lands outside the board. Pure geometry: ignores walls, notes
 * and the solution.
 */
export function mirroredCell(size: number, cell: number, centre: Centre): number | undefined {
  const x = 2 * centre[0] - (2 * (cell % size) + 1)
  const y = 2 * centre[1] - (2 * Math.floor(cell / size) + 1)
  const c = (x - 1) / 2, r = (y - 1) / 2
  if (!Number.isInteger(c) || !Number.isInteger(r) || c < 0 || r < 0 || c >= size || r >= size) return undefined
  return r * size + c
}

export class GalaxyGridError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GalaxyGridError'
  }
}

function validCentres(size: number, centres: unknown): readonly Centre[] {
  if (!Array.isArray(centres) || centres.length === 0) throw new GalaxyGridError('Invalid Galaxies board data')
  const seen = new Set<string>()
  const result: Centre[] = []
  for (const point of centres) {
    if (!Array.isArray(point) || point.length !== 2) throw new GalaxyGridError('Invalid Galaxies board data')
    const [x, y] = point as [unknown, unknown]
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y) ||
        x <= 0 || y <= 0 || x >= 2 * size || y >= 2 * size) throw new GalaxyGridError('Invalid Galaxies board data')
    const key = `${x},${y}`
    if (seen.has(key)) throw new GalaxyGridError('Invalid Galaxies board data')
    seen.add(key)
    result.push(Object.freeze([x, y] as const))
  }
  return Object.freeze(result)
}

/** Daily Galaxies geometry, using doubled centre coordinates. */
export class GalaxyGrid implements GalaxyBoard {
  readonly id: string
  readonly size: 7 | 9
  readonly width: 7 | 9
  readonly height: 7 | 9
  readonly cellCount: number
  readonly centres: readonly Centre[]

  constructor(id: string, size: unknown, centres: unknown) {
    if (size !== 7 && size !== 9) throw new GalaxyGridError('Invalid Galaxies board size')
    this.id = id
    this.size = size
    this.width = size
    this.height = size
    this.cellCount = size * size
    this.centres = validCentres(size, centres)
    Object.freeze(this)
  }
}

export function galaxyFingerprint(board: GalaxyBoard): string {
  return JSON.stringify([board.size, board.centres])
}

/** The walls separating cells with different owners in a complete partition. */
export function galaxySolutionWalls(board: GalaxyBoard, solution: readonly number[]): Set<string> {
  return new Set(galaxyEdges(board.size)
    .filter(edge => solution[edge.a] !== solution[edge.b])
    .map(edge => edge.id))
}

/** Component ids for a board with the given walls, numbered row-major. */
export function galaxyRegionLabels(board: GalaxyBoard, walls: ReadonlySet<string>): number[] {
  const { size } = board
  const edges = galaxyEdges(size)
  const labels = Array<number>(size * size).fill(-1)
  let next = 0
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== -1) continue
    labels[start] = next
    const queue = [start]
    for (let index = 0; index < queue.length; index++) {
      const cell = queue[index]!
      for (const edge of edges) {
        if (walls.has(edge.id)) continue
        const other = edge.a === cell ? edge.b : edge.b === cell ? edge.a : -1
        if (other >= 0 && labels[other] === -1) {
          labels[other] = next
          queue.push(other)
        }
      }
    }
    next++
  }
  return labels
}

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

/**
 * Bounds of the largest cell-aligned rectangle whose cells all have in-board
 * half-turn counterparts around the given centre, in doubled coordinates as
 * [x0, y0, x1, y1]. All four bounds are even, so the rectangle aligns to cell
 * boundaries. Pure geometry: ignores walls, the solution and other centres.
 * This is a visual aid only — it does not indicate legality or correctness.
 */
export function galaxySymmetryBounds(size: number, centre: Centre): readonly [number, number, number, number] {
  const [cx, cy] = centre
  const limit = 2 * size
  return [
    Math.max(0, 2 * cx - limit),
    Math.max(0, 2 * cy - limit),
    Math.min(limit, 2 * cx),
    Math.min(limit, 2 * cy),
  ] as const
}

/**
 * Locally complete regions, derived only from the drawn walls and the public
 * centre coordinates — never from the solution, so this is a visual aid and
 * not a correctness signal. A connected component across non-wall edges is
 * locally complete when:
 *
 * - exactly one centre is wholly contained in it — every cell the centre
 *   touches belongs to the component, for cell (odd/odd), edge (even/odd)
 *   and intersection (even/even) centres alike — and no centre is split
 *   across its boundary (a split centre invalidates every component it
 *   touches, since each holds half of it),
 * - every cell's half-turn image around that centre is an in-board cell of
 *   the same component,
 * - no drawn wall has both endpoints inside the component (a wall ending
 *   inside a region is extraneous).
 *
 * Enclosure needs no separate check: a component is maximal across non-wall
 * edges, so every in-board edge leaving it is a wall by construction.
 * Returns the cell indices of each locally complete region, row-major.
 */
export function galaxyCompleteRegions(board: GalaxyBoard, walls: ReadonlySet<string>): number[][] {
  const { size, centres } = board
  const labels = galaxyRegionLabels(board, walls)
  const regions = new Map<number, number[]>()
  labels.forEach((label, cell) => {
    const cells = regions.get(label)
    if (cells) cells.push(cell)
    else regions.set(label, [cell])
  })
  // The set of region labels each centre touches. A centre is wholly
  // contained when the set holds exactly one label; split when it holds more.
  const touched = centres.map(([x, y]) => {
    const owners = new Set<number>()
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (Math.abs(2 * c + 1 - x) <= 1 && Math.abs(2 * r + 1 - y) <= 1) owners.add(labels[r * size + c]!)
    }
    return owners
  })
  const complete: number[][] = []
  for (const [label, cells] of regions) {
    const owned = touched.filter(set => set.size === 1 && set.has(label)).length
    const split = touched.some(set => set.size > 1 && set.has(label))
    if (owned !== 1 || split) continue
    const centreIndex = touched.findIndex(set => set.size === 1 && set.has(label))
    const [cx, cy] = centres[centreIndex]!
    // Half-turn symmetry around the contained centre.
    const symmetric = cells.every(cell => {
      const x = 2 * cx - (2 * (cell % size) + 1)
      const y = 2 * cy - (2 * Math.floor(cell / size) + 1)
      const c = (x - 1) / 2, r = (y - 1) / 2
      return Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < size && r < size
        && labels[r * size + c] === label
    })
    if (!symmetric) continue
    // No drawn wall may end inside the region.
    const internal = galaxyEdges(size).some(edge =>
      walls.has(edge.id) && labels[edge.a] === label && labels[edge.b] === label)
    if (internal) continue
    complete.push(cells)
  }
  return complete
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
