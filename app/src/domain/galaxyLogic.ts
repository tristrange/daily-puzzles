import { galaxyEdges, mirroredCell, type GalaxyBoard } from './galaxies.ts'

// Every step cites earlier step indices. Cell and owner indices are zero-based.
// An exclusion removes one candidate, an assignment proves one owner, and an
// edge settles just one boundary. No wall state participates in discovery.
type Candidate = { cell: number; owner: number }
type Assignment = Candidate & (
  | { rule: 'footprint' | 'only' }
  | { rule: 'mirror'; source: number }
  | { rule: 'bridge'; target: number; opposite: number; frontier: number[] }
)
// To own source, this circle must also own cell, either by direct
// symmetry or because cell and its opposite form a cut on every path.
type Requirement = Candidate & { source: number; opposite: number; frontier: number[] }
type Pair = [Requirement, Requirement]
type Exclusion = Candidate & (
  | { rule: 'outside' }
  | { rule: 'competition'; required: Pair; clash: Pair | null }
  | { rule: 'blocked'; opposite: number }
  | { rule: 'disconnected'; frontier: number[] }
)
export type GalaxyBoundary = {
  rule: 'different' | 'same' | 'disjoint'
  a: number
  b: number
  left: number[]
  right: number[]
}
export type GalaxyStep = (Assignment | Exclusion | GalaxyBoundary) & { because: number[] }
export type GalaxyTrace = {
  status: 'complete' | 'stalled' | 'contradiction'
  steps: GalaxyStep[]
  domains: number[][]
}

function component(start: number, allowed: Set<number>, links: number[][]) {
  const reached = new Set([start])
  const frontier = new Set<number>()
  for (const cell of reached) {
    for (const other of links[cell]!) {
      if (allowed.has(other)) reached.add(other)
      else frontier.add(other)
    }
  }
  return { reached, frontier: [...frontier].sort((a, b) => a - b) }
}

export function deduceGalaxies({ size, centres }: GalaxyBoard): GalaxyTrace {
  if (!Number.isInteger(size) || size < 1 || !centres.length ||
    centres.some(p => p.length !== 2 || p.some(v => !Number.isInteger(v) || v <= 0 || v >= 2 * size)) ||
    new Set(centres.map(p => p.join(','))).size !== centres.length) {
    throw new Error('Invalid Galaxies clues')
  }
  const cells = Array.from({ length: size ** 2 }, (_, i) => i)
  const owners = centres.map((_, k) => k)
  const roots = centres.map(([x, y]) => Math.floor(y / 2) * size + Math.floor(x / 2))
  const mirrors = centres.map(p => cells.map(i => mirroredCell(size, i, p)))
  const edges = galaxyEdges(size)
  const links = cells.map((): number[] => [])
  for (const { a, b } of edges) {
    links[a]!.push(b)
    links[b]!.push(a)
  }

  const steps: GalaxyStep[] = []
  const domains = cells.map(() => new Set(owners))
  const fixed = new Map<number, number>() // cell -> assignment step
  const removed = cells.map(() => new Map<number, number>()) // owner -> exclusion step
  const result = (status: GalaxyTrace['status']): GalaxyTrace =>
    ({ status, steps, domains: domains.map(d => [...d]) })
  const excludedBy = (cell: number, owner: number) =>
    removed[cell]!.get(owner) ?? fixed.get(cell)!
  const domainProof = (cell: number) =>
    fixed.has(cell) ? [fixed.get(cell)!] : [...removed[cell]!.values()]

  function assign(fact: Assignment, because: number[]) {
    const { cell, owner } = fact
    fixed.set(cell, steps.length)
    domains[cell] = new Set([owner])
    steps.push({ ...fact, because })
  }

  function exclude(fact: Exclusion, because: number[]) {
    const { cell, owner } = fact
    removed[cell]!.set(owner, steps.length)
    steps.push({ ...fact, because })
    const domain = domains[cell]!
    domain.delete(owner)
    if (domain.size === 1) assign({ rule: 'only', cell, owner: [...domain][0]! }, domainProof(cell))
  }

  for (const [owner, [x, y]] of centres.entries()) {
    for (const cell of cells) {
      if (Math.abs(2 * (cell % size) + 1 - x) > 1 || Math.abs(2 * Math.floor(cell / size) + 1 - y) > 1) continue
      if (fixed.has(cell)) return result('contradiction')
      assign({ rule: 'footprint', cell, owner }, [])
    }
  }

  if (owners.length === 1) {
    for (const cell of cells) if (!fixed.has(cell)) assign({ rule: 'only', cell, owner: 0 }, [])
  }

  function rotate() {
    for (const [source, reason] of fixed) {
      const owner = [...domains[source]!][0]!
      const cell = mirrors[owner]![source]
      if (cell === undefined || !domains[cell]!.has(owner)) return false
      if (!fixed.has(cell)) assign({ rule: 'mirror', source, cell, owner }, [reason])
    }
    for (const cell of cells) {
      if (fixed.has(cell)) continue
      for (const owner of domains[cell]!) {
        const opposite = mirrors[owner]![cell]
        if (opposite === undefined) exclude({ rule: 'outside', cell, owner }, [])
        else if (!domains[opposite]!.has(owner)) {
          exclude({ rule: 'blocked', cell, owner, opposite }, [excludedBy(opposite, owner)])
        }
        if (fixed.has(cell)) break
      }
    }
    return true
  }

  function connect() {
    for (const owner of owners) {
      const allowed = new Set(cells.filter(i => domains[i]!.has(owner)))
      const { reached } = component(roots[owner]!, allowed, links)
      for (const cell of allowed) {
        if (reached.has(cell)) continue
        if (fixed.has(cell)) return false
        const { frontier } = component(cell, allowed, links)
        exclude({ rule: 'disconnected', cell, owner, frontier }, frontier.map(i => excludedBy(i, owner)))
        allowed.delete(cell)
      }
    }
    return true
  }

  // At a fixed point every available cell has an available opposite. A
  // symmetric region takes both or neither. Find a cut separating an already
  // owned cell from its centre, without branching on any ownership choice.
  function bottlenecks() {
    const binary = cells.filter(i => domains[i]!.size === 2)
    const needs = cells.map(() => new Map<number, Map<number, Requirement>>())
    for (const owner of owners) {
      const allowed = new Set(cells.filter(i => domains[i]!.has(owner)))
      const targets = [...allowed].filter(i => fixed.has(i))
      const sources = binary.filter(i => allowed.has(i))
      for (const i of sources) needs[i]!.set(owner, new Map())
      for (const cell of allowed) {
        const opposite = mirrors[owner]![cell]!
        if (fixed.has(cell) || opposite < cell) continue
        const rest = new Set(allowed)
        rest.delete(cell)
        rest.delete(opposite)
        const { reached } = component(roots[owner]!, rest, links)
        const target = targets.find(i => !reached.has(i))
        if (target !== undefined) {
          const { frontier } = component(target, rest, links)
          const blockers = frontier.filter(i => i !== cell && i !== opposite)
          assign({ rule: 'bridge', cell, owner, opposite, target, frontier },
            [fixed.get(target)!, ...blockers.map(i => excludedBy(i, owner))])
          return true
        }
        for (const source of sources) {
          if (reached.has(source)) continue
          const frontier = rest.has(source) ? component(source, rest, links).frontier : []
          const gates = needs[source]!.get(owner)!
          gates.set(cell, { source, owner, cell, opposite, frontier })
          gates.set(opposite, { source, owner, cell: opposite, opposite: cell, frontier })
        }
      }
    }

    // One binary cell needs a shared square whichever circle takes it.
    // For two binary cells, two options needing the same square for
    // different circles are mutually exclusive. At least one of the
    // remaining options must hold. Intersect their required squares.
    function restrict(first: Map<number, Requirement>, second: Map<number, Requirement>, clash: Pair | null) {
      for (const [cell, a] of first) {
        const b = second.get(cell)
        if (!b) continue
        const owner = [...domains[cell]!].find(k => k !== a.owner && k !== b.owner)
        if (owner === undefined) continue
        const reasons = [...domainProof(a.source)]
        if (clash) reasons.push(...domainProof(b.source))
        for (const gate of [a, b, ...(clash ?? [])]) {
          for (const i of gate.frontier) {
            if (i !== gate.cell && i !== gate.opposite) reasons.push(excludedBy(i, gate.owner))
          }
        }
        exclude({ rule: 'competition', cell, owner, required: [a, b], clash }, [...new Set(reasons)])
        return true
      }
      return false
    }

    for (const i of binary) {
      const options = [...needs[i]!.values()]
      if (restrict(options[0]!, options[1]!, null)) return true
    }
    for (const i of binary) for (const j of binary) {
      if (i >= j) continue
      const left = [...needs[i]!.values()], right = [...needs[j]!.values()]
      for (const l of [0, 1]) for (const r of [0, 1]) {
        for (const [cell, a] of left[1 - l]!) {
          const b = right[1 - r]!.get(cell)
          if (b && a.owner !== b.owner && restrict(left[l]!, right[r]!, [a, b])) return true
        }
      }
    }
    return false
  }

  for (;;) {
    const before = steps.length
    if (!rotate()) return result('contradiction')
    if (steps.length !== before) continue
    if (!connect()) return result('contradiction')
    if (steps.length === before && (fixed.size === cells.length || !bottlenecks())) break
  }

  for (const { a, b } of edges) {
    const left = [...domains[a]!], right = [...domains[b]!]
    const known = fixed.has(a) && fixed.has(b)
    if (!known && left.some(k => right.includes(k))) continue
    const rule = !known ? 'disjoint' : left[0] === right[0] ? 'same' : 'different'
    steps.push({ rule, a, b, left, right, because: [...domainProof(a), ...domainProof(b)] })
  }
  return result(fixed.size === cells.length ? 'complete' : 'stalled')
}
