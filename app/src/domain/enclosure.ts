/** Pure rules for Horse Enclosure. Cell indices are row-major. */
export class EnclosureGridError extends Error {}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

type Mechanics = {
  readonly version: 2
  readonly tiles: readonly (readonly [number, number])[]
  readonly portal: readonly number[]
}

function readMechanics(input: unknown, land: (cell: number) => boolean, size: number): Mechanics {
  if (!input || typeof input !== 'object' || !('version' in input) || input.version !== 2 ||
      !('tiles' in input) || !Array.isArray(input.tiles) || !('portal' in input) || !Array.isArray(input.portal)) {
    throw new EnclosureGridError('invalid mechanics')
  }
  const tiles: (readonly [number, number])[] = []
  let previous = -1
  for (const pair of input.tiles) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new EnclosureGridError('invalid tile')
    const [cell, delta] = pair
    if (!integer(cell) || !land(cell) || cell <= previous || !integer(delta) || ![-5, -3, 3, 5].includes(delta)) {
      throw new EnclosureGridError('invalid tile')
    }
    tiles.push(Object.freeze([cell, delta] as const))
    previous = cell
  }
  const portal: number[] = []
  if (input.portal.length !== 0) {
    const [a, b] = input.portal
    if (input.portal.length !== 2 || !integer(a) || !integer(b) || !land(a) || !land(b) || a >= b ||
        Math.abs(a % size - b % size) + Math.floor(b / size) - Math.floor(a / size) <= 1 ||
        tiles.some(([cell]) => cell === a || cell === b)) {
      throw new EnclosureGridError('invalid portal')
    }
    portal.push(a, b)
  }
  return Object.freeze({ version: 2, tiles: Object.freeze(tiles), portal: Object.freeze(portal) })
}

export class EnclosureGrid {
  readonly mechanics: Mechanics | null
  readonly size: number
  readonly water: readonly number[]
  readonly horse: number
  readonly wallBudget: number
  readonly optimalScore: number | null

  constructor(size: unknown, water: unknown, horse: unknown, wallBudget: unknown, optimalScore: unknown = null, mechanics: unknown = null) {
    if (!integer(size) || size < 1 || size > 16) throw new EnclosureGridError('invalid size')
    if (!Array.isArray(water)) throw new EnclosureGridError('invalid water')
    const input: unknown[] = water
    const cells: number[] = []
    for (const cell of input) {
      const previous = cells.at(-1)
      if (!integer(cell) || cell < 0 || cell >= size * size || (previous !== undefined && cell <= previous)) {
        throw new EnclosureGridError('invalid water')
      }
      cells.push(cell)
    }
    if (!integer(horse) || horse < 0 || horse >= size * size || cells.includes(horse)) {
      throw new EnclosureGridError('invalid horse')
    }
    if (!integer(wallBudget) || wallBudget < 0 || wallBudget >= size * size) {
      throw new EnclosureGridError('invalid wall budget')
    }
    const land = (cell: number) => cell >= 0 && cell < size * size && cell !== horse && !cells.includes(cell)
    this.mechanics = mechanics === null ? null : readMechanics(mechanics, land, size)
    let low = 1, high = size * size - cells.length
    for (const [, delta] of this.mechanics?.tiles ?? []) {
      low += Math.min(0, 1 + delta)
      high += Math.max(-1, delta)
    }
    if (optimalScore !== null && (!integer(optimalScore) || optimalScore < low || optimalScore > high)) {
      throw new EnclosureGridError('invalid optimal score')
    }
    this.size = size
    this.water = Object.freeze(cells)
    this.horse = horse
    this.wallBudget = wallBudget
    this.optimalScore = optimalScore
    Object.freeze(this)
  }
  wallAllowed(cell: number): boolean {
    return integer(cell) && cell >= 0 && cell < this.cellCount && cell !== this.horse &&
      !this.water.includes(cell) && !this.mechanics?.portal.includes(cell)
  }
  get width(): number { return this.size }
  get height(): number { return this.size }
  get cellCount(): number { return this.size * this.size }
}

function validateWalls(grid: EnclosureGrid, walls: readonly number[]): void {
  if (!Array.isArray(walls) || walls.length > grid.wallBudget) {
    throw new EnclosureGridError('invalid walls')
  }
  let previous = -1
  for (const cell of walls) {
    if (!grid.wallAllowed(cell) || cell <= previous) {
      throw new EnclosureGridError('invalid walls')
    }
    previous = cell
  }
}

export function evaluate(grid: EnclosureGrid, walls: readonly number[]): { readonly escaped: boolean; readonly reachable: readonly number[]; readonly score: number } {
  validateWalls(grid, walls)
  const blocked = new Set([...grid.water, ...walls])
  const seen = new Set([grid.horse])
  const queue = [grid.horse]
  function visit(next: number) {
    if (blocked.has(next) || seen.has(next)) return
    seen.add(next)
    queue.push(next)
  }
  const portal = grid.mechanics?.portal
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]
    if (cell === undefined) continue
    const row = Math.floor(cell / grid.size), col = cell % grid.size
    const adjacent: [number, number][] = [[row - 1, col], [row, col - 1], [row, col + 1], [row + 1, col]]
    if (portal?.includes(cell)) portal.forEach(visit)
    for (const [r, c] of adjacent) {
      if (r >= 0 && r < grid.size && c >= 0 && c < grid.size) visit(r * grid.size + c)
    }
  }
  const reachable = [...seen].sort((a, b) => a - b)
  const escaped = reachable.some(cell => Math.floor(cell / grid.size) === 0 || Math.floor(cell / grid.size) === grid.size - 1 || cell % grid.size === 0 || cell % grid.size === grid.size - 1)
  let score = reachable.length
  for (const [cell, delta] of grid.mechanics?.tiles ?? []) {
    if (seen.has(cell)) score += delta
  }
  return { escaped, reachable, score: escaped ? 0 : score }
}

/**
 * One shortest deterministic escape route from the horse to a boundary cell,
 * using the same public graph as `evaluate` (orthogonal steps plus portal
 * edges, water and walls blocked). Returns null when the horse is enclosed.
 * The path lists every visited cell in order, including both portal endpoints
 * when the route traverses the portal, and ends on the actual boundary exit.
 * Neighbour order matches `evaluate` (portal partner, then up/left/right/down)
 * so the witness is stable for a given board and wall set. It is one possible
 * route among potentially many shortest ones, not a solution.
 */
export function escapeWitness(grid: EnclosureGrid, walls: readonly number[]): readonly number[] | null {
  validateWalls(grid, walls)
  const blocked = new Set([...grid.water, ...walls])
  const onBoundary = (cell: number) => {
    const row = Math.floor(cell / grid.size), col = cell % grid.size
    return row === 0 || row === grid.size - 1 || col === 0 || col === grid.size - 1
  }
  if (onBoundary(grid.horse)) return [grid.horse]
  const parent = new Map<number, number>([[grid.horse, -1]])
  const queue = [grid.horse]
  const portal = grid.mechanics?.portal
  let exit: number | null = null
  for (let i = 0; i < queue.length && exit === null; i++) {
    const cell = queue[i]
    if (cell === undefined) continue
    const row = Math.floor(cell / grid.size), col = cell % grid.size
    const candidates: number[] = []
    if (portal?.includes(cell)) {
      for (const endpoint of portal) if (endpoint !== cell) candidates.push(endpoint)
    }
    for (const [r, c] of [[row - 1, col], [row, col - 1], [row, col + 1], [row + 1, col]] as [number, number][]) {
      if (r >= 0 && r < grid.size && c >= 0 && c < grid.size) candidates.push(r * grid.size + c)
    }
    for (const next of candidates) {
      if (blocked.has(next) || parent.has(next)) continue
      parent.set(next, cell)
      if (onBoundary(next)) { exit = next; break }
      queue.push(next)
    }
  }
  if (exit === null) return null
  const path: number[] = []
  for (let cell: number | undefined = exit; cell !== undefined && cell !== -1; cell = parent.get(cell)) {
    path.push(cell)
  }
  return path.reverse()
}

/** True when consecutive witness cells a and b are linked by the portal rather than orthogonal adjacency. */
export function isPortalHop(grid: EnclosureGrid, a: number, b: number): boolean {
  const portal = grid.mechanics?.portal
  if (!portal || portal.length !== 2) return false
  if (!portal.includes(a) || !portal.includes(b) || a === b) return false
  const rowA = Math.floor(a / grid.size), colA = a % grid.size
  const rowB = Math.floor(b / grid.size), colB = b % grid.size
  return Math.abs(rowA - rowB) + Math.abs(colA - colB) !== 1
}

/** Score breakdown for weighted boards: reachable area plus tile deltas. */
export function enclosureScoreBreakdown(grid: EnclosureGrid, reachable: readonly number[]): { readonly area: number; readonly bonus: number; readonly penalty: number } {
  const seen = new Set(reachable)
  let bonus = 0, penalty = 0
  for (const [cell, delta] of grid.mechanics?.tiles ?? []) {
    if (!seen.has(cell)) continue
    if (delta > 0) bonus += delta
    else penalty += delta
  }
  return { area: reachable.length, bonus, penalty }
}

export type EnclosureGame = { readonly grid: EnclosureGrid; readonly walls: readonly number[] }
export function createEnclosureGame(grid: EnclosureGrid): EnclosureGame { return { grid, walls: [] } }
export function toggleWall(game: EnclosureGame, cell: number): EnclosureGame {
  validateWalls(game.grid, game.walls)
  if (game.walls.includes(cell)) return { ...game, walls: game.walls.filter(wall => wall !== cell) }
  if (!game.grid.wallAllowed(cell) || game.walls.length >= game.grid.wallBudget) {
    return game
  }
  return { ...game, walls: [...game.walls, cell].sort((a, b) => a - b) }
}
export function resetEnclosure(game: EnclosureGame): EnclosureGame {
  validateWalls(game.grid, game.walls)
  return game.walls.length === 0 ? game : { ...game, walls: [] }
}
export function enclosureFingerprint(grid: EnclosureGrid): string { return JSON.stringify([grid.size, grid.water, grid.horse, grid.wallBudget, grid.optimalScore, ...(grid.mechanics ? [grid.mechanics] : [])]) }
