import { galaxyEdges, mirroredCell, type GalaxyBoard } from './galaxies.ts'
import { deduceGalaxies, type GalaxyStep, type GalaxyTrace } from './galaxyLogic.ts'

export type GalaxyReason = {
  step: GalaxyStep
  index: number
  text: string
  cells: number[]
  centres: number[]
}

export type GalaxyLogicHint =
  | { kind: 'draw' | 'erase'; edge: string; text: string; proof: GalaxyReason[] }
  | { kind: 'conflict'; cell: number; centres: number[]; walls: string[]; text: string }
  | { kind: 'none'; reason: 'complete' | 'stalled' | 'contradiction' | 'unknown-edge' }

function coordinate(size: number, i: number) {
  return `R${Math.floor(i / size) + 1}C${i % size + 1}`
}

function explain({ size, centres }: GalaxyBoard, steps: GalaxyStep[], index: number): GalaxyReason {
  const step = steps[index]!
  const at = (i: number) => coordinate(size, i)
  const circle = (k: number) => `#${k + 1}`
  const list = (cells: number[]) => cells.map(at).join(', ')
  if ('a' in step) {
    const { a, b, left, right } = step
    const text = step.rule === 'disjoint'
      ? `${at(a)} can belong only to ${left.map(circle).join(' or ')}, and ${at(b)} only to ${right.map(circle).join(' or ')}. No circle can take both, so draw a wall between them.`
      : step.rule === 'same'
        ? `Both ${at(a)} and ${at(b)} belong to circle ${circle(left[0]!)}. The wall cuts through one galaxy. Erase it.`
        : `Each galaxy contains just one circle. Draw a wall between ${at(a)} and ${at(b)} to separate ${circle(left[0]!)} from ${circle(right[0]!)}.`
    return { step, index, text, cells: [a, b], centres: [...new Set([...left, ...right])] }
  }
  const { cell, owner } = step
  const p = at(cell), k = circle(owner)
  const reason = (text: string, ...others: number[]): GalaxyReason =>
    ({ step, index, text, cells: [...new Set([cell, ...others])], centres: [owner] })
  switch (step.rule) {
    case 'footprint':
      return reason(`${p} touches circle ${k}, so it must belong to ${k}.`)
    case 'mirror':
      return reason(`${at(step.source)} belongs to ${k}. A half-turn around ${k} takes it to ${p}, so ${p} belongs to ${k} too.`, step.source)
    case 'outside':
      return reason(`A half-turn of ${p} around ${k} lands off the board, so ${k} cannot take ${p}.`)
    case 'blocked': {
      const cause = steps[step.because[0]!]!
      const why = cause.rule === 'footprint'
        ? `That cell touches circle ${circle(cause.owner)}, so it must stay with that circle.`
        : `That cell is already ruled out for ${k}.`
      return reason(`For ${k} to take ${p}, it would also need its half-turn partner ${at(step.opposite)}. ${why}`, step.opposite)
    }
    case 'disconnected':
      return reason(`${p} cannot reach ${k} by shared sides. The exits at ${list(step.frontier)} are all ruled out for ${k}.`, ...step.frontier)
    case 'bridge': {
      const blocked = step.frontier.filter(i => i !== cell && i !== step.opposite)
      const exits = blocked.length ? ` Other exits at ${list(blocked)} are ruled out for ${k}.` : ''
      return reason(`${at(step.target)} belongs to ${k}. Every route back to its circle uses ${p} or ${at(step.opposite)}.${exits} Those cells are half-turn partners, so ${k} needs both.`,
        step.target, step.opposite, ...step.frontier)
    }
    case 'competition': {
      const [a, b] = step.required
      const gates = [...step.required, ...(step.clash ?? [])]
      const need = (g: typeof a) => {
        const square = at(g.cell)
        if (g.source === g.cell) return `${square} itself`
        if (g.source === g.opposite) return `its half-turn partner ${square}`
        const blocked = g.frontier.filter(i => i !== g.cell && i !== g.opposite)
        return `the pair ${square} and ${at(g.opposite)} to reach the circle` +
          (blocked.length ? ` (other exits at ${list(blocked)} are blocked)` : '')
      }
      const option = (g: typeof a) => `${circle(g.owner)} taking ${at(g.source)} requires ${need(g)}.`
      let why = `${at(a.source)} can belong only to ${circle(a.owner)} or ${circle(b.owner)}.`
      if (step.clash) {
        const [c, d] = step.clash
        why = `${at(a.source)} has only ${circle(a.owner)} or ${circle(c.owner)}, and ${at(b.source)} only ${circle(b.owner)} or ${circle(d.owner)}. ` +
          `${option(c)} ${option(d)} These choices clash at ${at(c.cell)}, so at least one of the other two choices must hold.`
      }
      const text = `${why} ${option(a)} ${option(b)} Either way, ${k} cannot take ${p}.`
      const cells = gates.flatMap(g => [g.source, g.cell, g.opposite, ...g.frontier])
      return { step, index, text, cells: [...new Set(cells)], centres: [...new Set([owner, ...gates.map(g => g.owner)])] }
    }
    case 'only': {
      const counts = { outside: 0, blocked: 0, disconnected: 0, competition: 0 }
      for (const i of step.because) {
        const { rule } = steps[i]!
        if (rule === 'outside' || rule === 'blocked' || rule === 'disconnected' || rule === 'competition') counts[rule]++
      }
      const why = [
        counts.outside && `${counts.outside} with off-board partners`,
        counts.blocked && `${counts.blocked} with partners already ruled out`,
        counts.competition && `${counts.competition} that would take a cell needed by another circle`,
        counts.disconnected && `${counts.disconnected} with no connected path`,
      ].filter(Boolean)
      if (!why.length) return reason(`Circle ${k} is the only circle on the board, so it must take ${p}.`)
      const partner = mirroredCell(size, cell, centres[owner]!)!
      return reason(`Check the half-turn partners of ${p}. Rule out ${why.join(' and ')}. Only ${k} remains, pairing ${p} with ${at(partner)}.`, partner)
    }
  }
}

function dependencies(steps: GalaxyStep[], index: number) {
  const needed = new Set([index])
  for (const i of needed) for (const cause of steps[i]!.because) needed.add(cause)
  return [...needed].sort((a, b) => a - b)
}

// On a stall, several walls together can cut a cell off even when no
// individual edge is settled. Treat every undrawn edge as a possible route.
// This check may flag a conflict, never prove an owner or name a wall to erase.
function cutOff(board: GalaxyBoard, trace: GalaxyTrace, walls: ReadonlySet<string>): GalaxyLogicHint | undefined {
  const { size, centres } = board
  const edges = galaxyEdges(size)
  const links = trace.domains.map((): number[] => [])
  for (const { id, a, b } of edges) {
    if (walls.has(id)) continue
    links[a]!.push(b)
    links[b]!.push(a)
  }
  const paths = centres.map(([x, y], owner) => {
    const reachable = new Set([Math.floor(y / 2) * size + Math.floor(x / 2)])
    for (const cell of reachable) {
      for (const i of links[cell]!) if (trace.domains[i]!.includes(owner)) reachable.add(i)
    }
    return reachable
  })
  const cell = trace.domains.findIndex((domain, i) => domain.every(k => !paths[k]!.has(i)))
  if (cell < 0) return
  const candidates = trace.domains[cell]!
  const cut = edges.filter(({ id, a, b }) => walls.has(id) && candidates.some(k =>
    trace.domains[a]!.includes(k) && trace.domains[b]!.includes(k) && paths[k]!.has(a) !== paths[k]!.has(b)))
  const names = candidates.map(k => `#${k + 1}`).join(' or ')
  return {
    kind: 'conflict', cell, centres: candidates, walls: cut.map(edge => edge.id),
    text: `${coordinate(size, cell)} must connect to ${names}. The drawn walls block every possible route. ${cut.length === 1 ? 'The highlighted wall blocks the only way through.' : 'At least one highlighted wall must go, but this deduction cannot tell which.'}`,
  }
}

// Compare marks only after proving the public facts. An unmarked edge is
// unknown. Notes are deliberately absent from the API.
export function findGalaxyLogicHint(board: GalaxyBoard, walls: ReadonlySet<string>): GalaxyLogicHint {
  const edges = new Set(galaxyEdges(board.size).map(edge => edge.id))
  for (const id of walls) if (!edges.has(id)) return { kind: 'none', reason: 'unknown-edge' }
  const trace = deduceGalaxies(board)
  const { steps, status } = trace
  if (status === 'contradiction') return { kind: 'none', reason: status }
  for (const kind of ['erase', 'draw'] as const) {
    if (kind === 'draw' && status === 'stalled' && walls.size) {
      const conflict = cutOff(board, trace, walls)
      if (conflict) return conflict
    }
    let best: { edge: string; indices: number[] } | undefined
    for (const [i, step] of steps.entries()) {
      if (!('a' in step) || (step.rule === 'same') !== (kind === 'erase')) continue
      const edge = `${step.a}:${step.b}`
      if (walls.has(edge) !== (kind === 'erase')) continue
      const indices = dependencies(steps, i)
      if (!best || indices.length < best.indices.length) best = { edge, indices }
    }
    if (best) {
      const proof = best.indices.map(i => explain(board, steps, i))
      const conclusion = proof.at(-1)!
      const summary = proof.filter(r => conclusion.step.because.includes(r.index) && 'cell' in r.step &&
        (r.step.rule === 'footprint' || r.step.rule === 'mirror' || r.step.rule === 'only' || r.step.rule === 'bridge'))
      const text = [...summary, conclusion].map(r => r.text).join(' ')
      return { kind, edge: best.edge, text, proof }
    }
  }
  return { kind: 'none', reason: status }
}

/**
 * One publicly-proven draw candidate: an undrawn boundary edge whose
 * separation is forced by the public clues, with its full proof chain.
 */
export type GalaxyDrawProof = {
  readonly edge: string
  readonly proof: GalaxyReason[]
  /** Rules used anywhere in the proof chain, for technique matching. */
  readonly rules: ReadonlySet<GalaxyStep['rule']>
}

/**
 * Enumerate every undrawn boundary edge the public clues prove must be
 * drawn, each with its full proof chain, shortest proof first.
 *
 * This is an additive read-only helper for curriculum tooling. It shares
 * the same trace, dependency and explanation logic as
 * `findGalaxyLogicHint` but returns all candidates rather than only the
 * shortest-proof one. Live hint behavior is unchanged.
 */
export function enumerateGalaxyDrawProofs(
  board: GalaxyBoard,
  walls: ReadonlySet<string>,
): GalaxyDrawProof[] {
  const edges = new Set(galaxyEdges(board.size).map(edge => edge.id))
  for (const id of walls) if (!edges.has(id)) return []
  const trace = deduceGalaxies(board)
  const { steps, status } = trace
  if (status === 'contradiction') return []
  const candidates: { edge: string; indices: number[] }[] = []
  for (const [i, step] of steps.entries()) {
    if (!('a' in step) || step.rule !== 'different') continue
    const edge = `${step.a}:${step.b}`
    if (walls.has(edge)) continue
    candidates.push({ edge, indices: dependencies(steps, i) })
  }
  candidates.sort((a, b) => a.indices.length - b.indices.length)
  return candidates.map(({ edge, indices }) => {
    const proof = indices.map(i => explain(board, steps, i))
    const rules = new Set(proof.map(r => r.step.rule))
    return { edge, proof, rules }
  })
}
