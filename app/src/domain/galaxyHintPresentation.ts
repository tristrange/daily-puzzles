import { mirroredCell, type GalaxyBoard } from './galaxies.ts'
import type { GalaxyStep } from './galaxyLogic.ts'
import type { GalaxyLogicHint, GalaxyReason } from './galaxyLogicHints.ts'

export type GalaxyHighlight = {
  readonly cells: readonly number[]
  readonly centres: readonly number[]
}

export type GalaxyProofGroup = GalaxyHighlight & {
  readonly key: string
  readonly rule: GalaxyStep['rule']
  readonly title: string
  readonly summary: string
  readonly reasons: readonly GalaxyReason[]
}

export type GalaxyHintPresentation = GalaxyHighlight & {
  readonly kind: 'action' | 'conflict' | 'none'
  readonly title: string
  readonly location: string
  readonly summary: string
  readonly action: 'add' | 'erase' | null
  readonly targetCells: readonly number[]
  readonly conflictWalls: readonly string[]
  readonly groups: readonly GalaxyProofGroup[]
  readonly reasonCount: number
}

const EXCLUSION_RULES = new Set<GalaxyStep['rule']>(['outside', 'blocked', 'disconnected'])
const ADVANCED_RULES = new Set<GalaxyStep['rule']>(['bridge', 'competition'])

export function galaxyCoordinate(size: number, cell: number): string {
  return `R${Math.floor(cell / size) + 1}C${cell % size + 1}`
}

function unique(values: Iterable<number>): number[] {
  return [...new Set(values)]
}

function circle(owner: number): string {
  return `#${owner + 1}`
}

function ownerList(owners: Iterable<number>, limit = 4): string {
  const names = unique(owners).sort((a, b) => a - b).map(circle)
  if (names.length <= limit) return names.join(', ')
  const shown = Math.max(1, limit - 1)
  return `${names.slice(0, shown).join(', ')}, and ${names.length - shown} more`
}

function coordinateList(size: number, cells: Iterable<number>): string {
  return unique(cells).map(cell => galaxyCoordinate(size, cell)).join(', ')
}

function isExclusion(reason: GalaxyReason): boolean {
  return EXCLUSION_RULES.has(reason.step.rule)
}

function exclusionKey(reason: GalaxyReason): string | null {
  const step = reason.step
  if (!('cell' in step) || !EXCLUSION_RULES.has(step.rule)) return null
  return `${step.rule}:${step.cell}`
}

/** Return premises before their dependents, without unrelated trace steps. */
function logicalOrder(proof: readonly GalaxyReason[]): GalaxyReason[] {
  const byIndex = new Map(proof.map(reason => [reason.index, reason]))
  const ordered: GalaxyReason[] = []
  const visited = new Set<number>()
  const visiting = new Set<number>()
  const visit = (reason: GalaxyReason | undefined) => {
    if (!reason || visited.has(reason.index) || visiting.has(reason.index)) return
    visiting.add(reason.index)
    for (const index of reason.step.because) visit(byIndex.get(index))
    visiting.delete(reason.index)
    visited.add(reason.index)
    ordered.push(reason)
  }
  visit(proof.at(-1))
  for (const reason of proof) visit(reason)
  return ordered
}

function exclusionClause(size: number, rule: GalaxyStep['rule'], reasons: readonly GalaxyReason[], prefixCell = true, compact = false): string {
  const first = reasons[0]!
  const step = first.step
  if (!('cell' in step)) return first.text
  const owners = reasons.map(reason => 'owner' in reason.step ? reason.step.owner : -1).filter(owner => owner >= 0)
  const count = reasons.length
  const noun = count === 1 ? 'circle' : 'circles'
  const verb = count === 1 ? 'has' : 'have'
  const names = ownerList(owners, compact ? 3 : 4)
  const prefix = prefixCell ? `${galaxyCoordinate(size, step.cell)}: ` : ''
  switch (rule) {
    case 'outside':
      return `${prefix}${count} ${noun} (${names}) ${verb} an off-board half-turn partner`
    case 'blocked':
      return `${prefix}${count} ${noun} (${names}) ${verb} a half-turn partner already ruled out`
    case 'disconnected':
      return `${prefix}${count} ${noun} (${names}) ${verb} no connected route to the circle`
    case 'competition':
      return `${prefix}${count} ${noun} (${names}) ${verb} been eliminated by competing ownership requirements`
    default:
      return first.text
  }
}

function compactOnly(board: GalaxyBoard, reason: GalaxyReason, proof: readonly GalaxyReason[]): string {
  const step = reason.step
  if (step.rule !== 'only') return reason.text
  const byIndex = new Map(proof.map(item => [item.index, item]))
  const direct = step.because.map(index => byIndex.get(index)).filter((item): item is GalaxyReason => item !== undefined)
  const groups = new Map<GalaxyStep['rule'], GalaxyReason[]>()
  for (const item of direct) {
    if (!isExclusion(item) && item.step.rule !== 'competition') continue
    const group = groups.get(item.step.rule) ?? []
    group.push(item)
    groups.set(item.step.rule, group)
  }
  const clauses = [...groups.entries()].map(([rule, reasons]) => exclusionClause(board.size, rule, reasons, false, true))
  const cell = galaxyCoordinate(board.size, step.cell)
  if (!clauses.length) return reason.text
  const partner = mirroredCell(board.size, step.cell, board.centres[step.owner]!)
  const pairing = partner === undefined ? '' : ` Its half-turn partner is ${galaxyCoordinate(board.size, partner)}.`
  return `${cell} must belong to ${circle(step.owner)} because ${clauses.join('; ')}.${pairing}`
}

function compactCompetition(board: GalaxyBoard, reason: GalaxyReason): string {
  const step = reason.step
  if (step.rule !== 'competition') return reason.text
  const [a, b] = step.required
  const target = galaxyCoordinate(board.size, step.cell)
  const owner = circle(step.owner)
  if (step.clash) {
    const [c] = step.clash
    return `A competing-owner proof rules out ${owner} at ${target}: options from ${galaxyCoordinate(board.size, a.source)} and ${galaxyCoordinate(board.size, b.source)} clash at ${galaxyCoordinate(board.size, c.cell)}.`
  }
  return `${galaxyCoordinate(board.size, a.source)} can belong only to ${circle(a.owner)} or ${circle(b.owner)}; either choice requires ${target}, so ${owner} cannot take ${target}.`
}

function compactBridge(board: GalaxyBoard, reason: GalaxyReason): string {
  const step = reason.step
  if (step.rule !== 'bridge') return reason.text
  const blocked = step.frontier.filter(cell => cell !== step.cell && cell !== step.opposite)
  const exits = blocked.length ? `; other exits at ${coordinateList(board.size, blocked)} are ruled out` : ''
  return `${galaxyCoordinate(board.size, step.target)} belongs to ${circle(step.owner)}. Every route to that circle crosses ${galaxyCoordinate(board.size, step.cell)} or its half-turn partner ${galaxyCoordinate(board.size, step.opposite)}${exits}, so symmetry forces both.`
}

function compactReason(board: GalaxyBoard, reason: GalaxyReason, proof: readonly GalaxyReason[]): string {
  switch (reason.step.rule) {
    case 'only': return compactOnly(board, reason, proof)
    case 'competition': return compactCompetition(board, reason)
    case 'bridge': return compactBridge(board, reason)
    default: return reason.text
  }
}

function ruleTitle(board: GalaxyBoard, reason: GalaxyReason): string {
  const step = reason.step
  if ('a' in step) return `Boundary between ${galaxyCoordinate(board.size, step.a)} and ${galaxyCoordinate(board.size, step.b)}`
  const cell = galaxyCoordinate(board.size, step.cell)
  switch (step.rule) {
    case 'footprint': return `Circle footprint at ${cell}`
    case 'mirror': return `Half-turn partner at ${cell}`
    case 'only': return `Forced owner at ${cell}`
    case 'outside': return `Off-board half-turn partner at ${cell}`
    case 'blocked': return `Unavailable half-turn partner at ${cell}`
    case 'disconnected': return `Blocked route at ${cell}`
    case 'bridge': return `Forced bottleneck at ${cell}`
    case 'competition': return `Competing ownership requirements at ${cell}`
  }
}

function groupTitle(board: GalaxyBoard, reasons: readonly GalaxyReason[]): string {
  const first = reasons[0]!
  if (reasons.length === 1) return ruleTitle(board, first)
  const step = first.step
  if (!('cell' in step)) return ruleTitle(board, first)
  const cell = galaxyCoordinate(board.size, step.cell)
  switch (step.rule) {
    case 'outside': return `${cell}: ${reasons.length} off-board half-turn partners`
    case 'blocked': return `${cell}: ${reasons.length} unavailable half-turn partners`
    case 'disconnected': return `${cell}: ${reasons.length} blocked routes`
    default: return ruleTitle(board, first)
  }
}

/** Group equivalent exclusions only while their quotient graph stays acyclic. */
function proofGroups(board: GalaxyBoard, ordered: readonly GalaxyReason[]): GalaxyProofGroup[] {
  const chronological = new Map(ordered.map((reason, index) => [reason.index, index]))
  if (ordered.some((reason, index) => reason.step.because.some(dependency =>
    (chronological.get(dependency) ?? Number.POSITIVE_INFINITY) >= index))) {
    throw new Error('Invalid Galaxies proof dependency chronology')
  }

  const ancestors = new Map<number, Set<number>>()
  for (const reason of ordered) {
    const inherited = new Set(reason.step.because)
    for (const dependency of reason.step.because) {
      for (const ancestor of ancestors.get(dependency) ?? []) inherited.add(ancestor)
    }
    ancestors.set(reason.index, inherited)
  }
  const related = (a: GalaxyReason, b: GalaxyReason) =>
    ancestors.get(a.index)?.has(b.index) === true || ancestors.get(b.index)?.has(a.index) === true

  const grouped: { key: string; reasons: GalaxyReason[] }[] = []
  const byKey = new Map<string, number[]>()
  const reasonGroup = new Map<number, number>()
  const predecessors: Set<number>[] = []
  const successors: Set<number>[] = []
  const reaches = (start: number, target: number): boolean => {
    const pending = [start]
    const seen = new Set<number>()
    while (pending.length) {
      const current = pending.pop()!
      if (current === target) return true
      if (seen.has(current)) continue
      seen.add(current)
      pending.push(...successors[current]!)
    }
    return false
  }

  for (const reason of ordered) {
    const key = exclusionKey(reason) ?? `step:${reason.index}`
    const candidates = byKey.get(key) ?? []
    const parents = reason.step.because.map(dependency => reasonGroup.get(dependency))
      .filter((parent): parent is number => parent !== undefined)
    let existing: number | undefined
    for (const candidate of candidates) {
      if (!grouped[candidate]!.reasons.every(other => !related(reason, other))) continue
      // Chronological input adds only incoming edges to an existing candidate.
      // Reject the merge when one would close a path back to that candidate.
      if (parents.some(parent => parent === candidate || reaches(candidate, parent))) continue
      existing = candidate
      break
    }
    if (existing === undefined) {
      existing = grouped.length
      candidates.push(existing)
      byKey.set(key, candidates)
      grouped.push({ key, reasons: [] })
      predecessors.push(new Set())
      successors.push(new Set())
    }
    grouped[existing]!.reasons.push(reason)
    reasonGroup.set(reason.index, existing)
    for (const parent of parents) {
      if (predecessors[existing]!.has(parent)) continue
      predecessors[existing]!.add(parent)
      successors[parent]!.add(existing)
    }
  }
  const indegree = predecessors.map(parents => parents.size)
  const ready = indegree.map((degree, index) => degree === 0 ? index : -1).filter(index => index >= 0)
  const order: number[] = []
  while (ready.length) {
    ready.sort((a, b) => a - b)
    const current = ready.shift()!
    order.push(current)
    for (const next of successors[current]!) {
      indegree[next] = indegree[next]! - 1
      if (indegree[next] === 0) ready.push(next)
    }
  }
  const present = (group: { key: string; reasons: GalaxyReason[] }): GalaxyProofGroup => {
    const reasons = group.reasons
    const first = reasons[0]!
    const multiple = reasons.length > 1
    return {
      key: `${group.key}:${first.index}`,
      rule: first.step.rule,
      title: groupTitle(board, reasons),
      summary: multiple ? `${exclusionClause(board.size, first.step.rule, reasons)}.` : first.text,
      reasons,
      cells: unique(reasons.flatMap(reason => reason.cells)),
      centres: unique(reasons.flatMap(reason => reason.centres)),
    }
  }
  if (order.length !== grouped.length) {
    // The validated input is already chronological. If anything prevented a
    // complete quotient sort, discard merging rather than inventing an order.
    return ordered.map(reason => present({
      key: exclusionKey(reason) ?? `step:${reason.index}`,
      reasons: [reason],
    }))
  }
  return order.map(index => present(grouped[index]!))
}

function actionPresentation(board: GalaxyBoard, hint: Extract<GalaxyLogicHint, { kind: 'draw' | 'erase' }>): GalaxyHintPresentation {
  const ordered = logicalOrder(hint.proof)
  const conclusion = ordered.at(-1) ?? hint.proof.at(-1)!
  const directIds = new Set(conclusion.step.because)
  const direct = ordered.filter(reason => directIds.has(reason.index))
  const parts: string[] = []
  const rawExclusions: GalaxyReason[] = []
  for (const reason of direct) {
    if (isExclusion(reason)) rawExclusions.push(reason)
    else parts.push(compactReason(board, reason, ordered))
  }
  const rawGroups = new Map<string, GalaxyReason[]>()
  for (const reason of rawExclusions) {
    const key = exclusionKey(reason) ?? `step:${reason.index}`
    const group = rawGroups.get(key) ?? []
    group.push(reason)
    rawGroups.set(key, group)
  }
  for (const reasons of rawGroups.values()) parts.push(`${exclusionClause(board.size, reasons[0]!.step.rule, reasons)}.`)

  const directAdvanced = direct.some(reason => ADVANCED_RULES.has(reason.step.rule))
  const advanced = directAdvanced ? undefined : ordered.filter(reason =>
    !directIds.has(reason.index) && ADVANCED_RULES.has(reason.step.rule)).at(-1)
  if (advanced) parts.push(`Supporting deduction: ${compactReason(board, advanced, ordered)}`)
  parts.push(conclusion.text)

  const [a, b] = hint.edge.split(':').map(Number) as [number, number]
  const targetCells = [a, b]
  const highlightReasons = direct.filter(reason => !isExclusion(reason))
  if (advanced) highlightReasons.push(advanced)
  const cells = unique([...highlightReasons.flatMap(reason => reason.cells), ...conclusion.cells])
  const centres = unique([...highlightReasons.flatMap(reason => reason.centres), ...conclusion.centres])
  return {
    kind: 'action',
    title: hint.kind === 'draw' ? 'Draw this wall' : 'Erase this wall',
    location: `${galaxyCoordinate(board.size, a)} and ${galaxyCoordinate(board.size, b)}`,
    summary: parts.join(' '),
    action: hint.kind === 'draw' ? 'add' : 'erase',
    targetCells,
    cells,
    centres,
    conflictWalls: [],
    groups: proofGroups(board, ordered),
    reasonCount: hint.proof.length,
  }
}

const NO_MOVE: Record<Extract<GalaxyLogicHint, { kind: 'none' }>['reason'], string> = {
  complete: 'The public deductions settle every wall, so there is no new move to apply. No hint was counted.',
  stalled: 'These rules found no further proven wall. This does not prove that guessing is necessary. No hint was counted.',
  contradiction: 'The public clues lead to a contradiction, so no honest move can be offered. No hint was counted.',
  'unknown-edge': 'That wall is not part of this board. No hint was counted.',
}

/** Convert a sound selector result into concise, navigable UI data. */
export function presentGalaxyLogicHint(board: GalaxyBoard, hint: GalaxyLogicHint): GalaxyHintPresentation {
  if ((hint.kind === 'draw' || hint.kind === 'erase') && hint.proof.length === 0) return {
    kind: 'none',
    title: 'No proven move',
    location: '',
    summary: 'No supporting proof was returned, so no move is offered. No hint was counted.',
    action: null,
    targetCells: [],
    cells: [],
    centres: [],
    conflictWalls: [],
    groups: [],
    reasonCount: 0,
  }
  if (hint.kind === 'none') return {
    kind: 'none',
    title: 'No proven move',
    location: '',
    summary: NO_MOVE[hint.reason],
    action: null,
    targetCells: [],
    cells: [],
    centres: [],
    conflictWalls: [],
    groups: [],
    reasonCount: 0,
  }
  if (hint.kind === 'conflict') return {
    kind: 'conflict',
    title: 'Check the highlighted route',
    location: galaxyCoordinate(board.size, hint.cell),
    summary: hint.text,
    action: null,
    targetCells: [hint.cell],
    cells: [],
    centres: hint.centres,
    conflictWalls: hint.walls,
    groups: [],
    reasonCount: 0,
  }
  return actionPresentation(board, hint)
}
