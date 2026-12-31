/** Trio direct rules plus a challenge-only pair deduction. Notes select useful hints, never prove them. */
import { editTrio, isTrioChallenge, isTrioValue, relationBroken, TRIO_LINES, TRIO_NAMES, type TrioBoard, type TrioGame, type TrioSymbol, type TrioValue } from './trio'

type Rule = 'row-count' | 'column-count' | 'no-three' | 'same' | 'different' | 'pair-quota'
export interface TrioHintStep {
  cell: number; before: number; after: number; rule: Rule; group: readonly number[]
  reason: string; dependencies: readonly number[]
}
export interface TrioHint { cell: number; candidates: number; source: TrioGame; steps: readonly TrioHintStep[] }

/** A visible rule violation with the cells that evidence it, named for the player. */
export interface TrioConflictEvidence {
  rule: Rule
  cells: readonly number[]
  reason: string
}
export type TrioHintResult = { kind: 'hint'; hint: TrioHint } | { kind: 'contradiction'; evidence: TrioConflictEvidence } | { kind: 'none' }
const symbols = [1, 2, 3] as const
const single = (mask: number) => mask > 0 && (mask & (mask - 1)) === 0
export const trioCellName = (cell: number) => `row ${Math.floor(cell / 9) + 1}, column ${cell % 9 + 1}`
export const trioCandidateNames = (mask: number) => symbols.filter((v) => mask & (1 << (v - 1))).map((v) => TRIO_NAMES[v]).join(' or ')

/**
 * At a direct fixed point both ends of an unresolved = have the same mask.
 * For any one symbol the pair uses either zero or two of the line's three
 * slots. Restrict one end and let normal equality propagate to the other.
 */
function pairQuota(board: TrioBoard, candidates: readonly number[]) {
  if (!isTrioChallenge(board)) return null
  for (const { first, second, kind } of board.relations) {
    if (kind !== 'same' || single(candidates[first]!)) continue
    const row = second === first + 1
    const index = row ? Math.floor(first / 9) : first % 9
    const line = TRIO_LINES[row ? index : 9 + index]!
    const outside = line.filter(cell => cell !== first && cell !== second)
    const name = `${row ? 'Row' : 'Column'} ${index + 1}`
    const pair = `The = pair at ${trioCellName(first)} and ${trioCellName(second)}`
    for (const symbol of symbols) {
      const bit = 1 << (symbol - 1)
      if (!(candidates[first]! & bit)) continue
      const plural = `${TRIO_NAMES[symbol].toLowerCase()}s`
      const fixed = outside.filter(cell => candidates[cell] === bit)
      if (fixed.length === 2) return {
        first, allowed: 7 ^ bit, group: [first, second, ...fixed], evidence: fixed,
        premise: `${name} already has two ${plural} at ${fixed.map(trioCellName).join(' and ')}. ${pair} would add two more, making four instead of three.`,
      }
      const possible = outside.filter(cell => candidates[cell]! & bit)
      if (possible.length === 2) return {
        first, allowed: bit, group: line, evidence: outside.filter(cell => !(candidates[cell]! & bit)),
        premise: `${name} needs three ${plural}. ${pair} must take two or none. Without the pair, only ${possible.map(trioCellName).join(' and ')} could hold them.`,
      }
    }
  }
  return null
}

export function deduceTrio(board: TrioBoard, cells: TrioGame['cells']): { candidates: number[]; steps: TrioHintStep[] } | null {
  if (cells.length !== 81 || !cells.every(isTrioValue) || cells.some((v, i) => board.givens[i] && v !== board.givens[i])) return null
  const candidates = cells.map((v) => v ? 1 << (v - 1) : 7)
  const steps: TrioHintStep[] = [], latest = Array<number>(81).fill(-1)
  let valid = true
  const restrict = (cell: number, allowed: number, rule: Rule, group: readonly number[], premise: string, evidence = group) => {
    const before = candidates[cell]!, after = before & allowed
    if (!after) { valid = false; return }
    if (after === before) return
    const dependencies = [...new Set([...evidence, cell].map((i) => latest[i]!).filter((i) => i >= 0))]
    const conclusion = single(after) ? `must be ${trioCandidateNames(after)}.` : `cannot be ${trioCandidateNames(before & ~after)}.`
    latest[cell] = steps.length
    steps.push({ cell, before, after, rule, group, dependencies, reason: `${premise} Row ${Math.floor(cell / 9) + 1}, column ${cell % 9 + 1} ${conclusion}` })
    candidates[cell] = after
  }
  while (valid) {
    const previous = steps.length
    for (const [index, line] of TRIO_LINES.entries()) {
      const rule = index < 9 ? 'row-count' : 'column-count'
      const lineName = `${index < 9 ? 'Row' : 'Column'} ${index % 9 + 1}`
      for (const symbol of symbols) {
        const bit = 1 << (symbol - 1), fixed = line.filter((cell) => candidates[cell] === bit)
        const possible = line.filter((cell) => candidates[cell]! & bit)
        if (fixed.length > 3 || possible.length < 3) return null
        if (fixed.length === 3) {
          for (const cell of possible) if (candidates[cell] !== bit) restrict(cell, 7 ^ bit, rule, line,
            `${lineName} already contains three ${TRIO_NAMES[symbol].toLowerCase()}s.`, fixed)
        } else if (possible.length === 3) {
          for (const cell of possible) restrict(cell, bit, rule, line,
            `${lineName} needs three ${TRIO_NAMES[symbol].toLowerCase()} symbols, and only ${possible.map(trioCellName).join('; ')} can contain them.`,
            line.filter((i) => !(candidates[i]! & bit)))
        }
      }
    }
    for (const line of TRIO_LINES) for (let start = 0; start < 7; start++) {
      const group = line.slice(start, start + 3)
      for (const symbol of symbols) {
        const bit = 1 << (symbol - 1), fixed = group.filter((cell) => candidates[cell] === bit)
        if (fixed.length === 3) return null
        if (fixed.length === 2) for (const cell of group) if (candidates[cell] !== bit) restrict(cell, 7 ^ bit, 'no-three', group,
          `A ${TRIO_NAMES[symbol]} here would make three consecutive ${TRIO_NAMES[symbol].toLowerCase()}s.`)
      }
    }
    for (const edge of board.relations) {
      const { first: a, second: b } = edge, group = [a, b]
      if (edge.kind === 'same') {
        const shared = candidates[a]! & candidates[b]!
        const premise = `The = clue links ${trioCellName(a)} and ${trioCellName(b)}. These cells must use the same symbol, so only their shared possibilities remain.`
        restrict(a, shared, 'same', group, premise)
        restrict(b, shared, 'same', group, premise)
      } else {
        for (const [from, to] of [[a, b], [b, a]] as const) if (single(candidates[from]!)) restrict(to, 7 ^ candidates[from]!, 'different', group,
          `The × clue requires different symbols. The symbol at ${trioCellName(from)} is ${trioCandidateNames(candidates[from]!)}.`)
      }
    }
    if (valid && steps.length === previous) {
      const pair = pairQuota(board, candidates)
      if (!pair) break
      restrict(pair.first, pair.allowed, 'pair-quota', pair.group, pair.premise, pair.evidence)
    }
  }
  return valid ? { candidates, steps } : null
}

/**
 * Names the visible rule violation behind a contradiction, with the cells that
 * evidence it. Direct conflicts (too many of a symbol, three consecutive,
 * broken = or × clue) are reported as-is. When entries are individually legal
 * but jointly unsatisfiable, a blame-tracking deduction traces the failure back
 * to the player-entered cells responsible. No solution lookup is involved.
 */
export function trioConflictEvidence(board: TrioBoard, cells: readonly TrioValue[]): TrioConflictEvidence | null {
  for (const [index, line] of TRIO_LINES.entries()) {
    const lineName = `${index < 9 ? 'Row' : 'Column'} ${index % 9 + 1}`
    const rule: Rule = index < 9 ? 'row-count' : 'column-count'
    for (const symbol of symbols) {
      const occupied = line.filter((cell) => cells[cell] === symbol)
      if (occupied.length > 3) return {
        rule, cells: occupied,
        reason: `${lineName} holds ${occupied.length} ${TRIO_NAMES[symbol].toLowerCase()}s at ${occupied.map(trioCellName).join(', ')}. Every row and column holds exactly three of each symbol.`,
      }
    }
    for (let start = 0; start < 7; start++) {
      const group = line.slice(start, start + 3), first = cells[group[0]!]
      if (first !== 0 && group.every((cell) => cells[cell] === first)) return {
        rule: 'no-three', cells: group,
        reason: `${lineName} has three consecutive ${TRIO_NAMES[first as TrioSymbol].toLowerCase()}s at ${group.map(trioCellName).join(', ')}. Three identical symbols cannot sit in a row.`,
      }
    }
  }
  for (const edge of board.relations) {
    if (!relationBroken(cells, edge)) continue
    const a = trioCellName(edge.first), b = trioCellName(edge.second)
    const va = TRIO_NAMES[cells[edge.first] as TrioSymbol].toLowerCase(), vb = TRIO_NAMES[cells[edge.second] as TrioSymbol].toLowerCase()
    return edge.kind === 'same'
      ? { rule: 'same', cells: [edge.first, edge.second],
          reason: `The = clue links ${a} and ${b}, but they hold ${va} and ${vb}. Linked cells must show the same symbol.` }
      : { rule: 'different', cells: [edge.first, edge.second],
          reason: `The × clue links ${a} and ${b}, but both hold ${va}. Linked cells must show different symbols.` }
  }
  return derivedTrioConflict(board, cells)
}

/**
 * Traces a deduction-chain contradiction back to the player-entered cells that
 * cause it. Runs the same rules as deduceTrio but tracks, for each cell, which
 * player entries contributed to its candidate restrictions. When a rule reduces
 * a cell to zero candidates or a line cannot meet its quota, the blamed entries
 * are the evidence. Returns null when the givens alone are consistent.
 */
function derivedTrioConflict(board: TrioBoard, cells: readonly TrioValue[]): TrioConflictEvidence | null {
  const candidates = cells.map((v) => v ? 1 << (v - 1) : 7)
  const blame = cells.map((v, i) => new Set<number>(v !== 0 && !board.givens[i] ? [i] : []))
  const blamed = (indices: readonly number[]): number[] => {
    const result = new Set<number>()
    for (const i of indices) for (const b of blame[i]!) result.add(b)
    return [...result].sort((a, b) => a - b)
  }
  let evidence: TrioConflictEvidence | null = null
  const restrict = (cell: number, allowed: number, rule: Rule, group: readonly number[], premise: string, source = group) => {
    if (evidence) return
    const before = candidates[cell]!, after = before & allowed
    if (!after) {
      const cells_ = blamed([...source, cell])
      evidence = { rule, cells: cells_.length ? cells_ : [cell],
        reason: `${premise} No symbol remains for ${trioCellName(cell)}. The highlighted entries cause this.` }
      return
    }
    if (after === before) return
    for (const e of source) for (const b of blame[e]!) blame[cell]!.add(b)
    candidates[cell] = after
  }
  while (!evidence) {
    const previous = candidates.join(',')
    for (const [index, line] of TRIO_LINES.entries()) {
      const rule: Rule = index < 9 ? 'row-count' : 'column-count'
      const lineName = `${index < 9 ? 'Row' : 'Column'} ${index % 9 + 1}`
      for (const symbol of symbols) {
        const bit = 1 << (symbol - 1), fixed = line.filter((cell) => candidates[cell] === bit)
        const possible = line.filter((cell) => candidates[cell]! & bit)
        if (fixed.length > 3) {
          const cells_ = blamed(fixed)
          evidence = { rule, cells: cells_.length ? cells_ : fixed,
            reason: `${lineName} is forced to hold more than three ${TRIO_NAMES[symbol].toLowerCase()}s. The highlighted entries cause this.` }
          break
        }
        if (possible.length < 3) {
          const blockers = line.filter((cell) => !(candidates[cell]! & bit))
          const cells_ = blamed(blockers)
          evidence = { rule, cells: cells_.length ? cells_ : blockers,
            reason: `${lineName} needs three ${TRIO_NAMES[symbol].toLowerCase()}s, but only ${possible.length} cell${possible.length === 1 ? '' : 's'} can still hold ${possible.length === 1 ? 'one' : 'them'}. The highlighted entries rule out the rest.` }
          break
        }
        if (fixed.length === 3) {
          for (const cell of possible) if (candidates[cell] !== bit) restrict(cell, 7 ^ bit, rule, line,
            `${lineName} already contains three ${TRIO_NAMES[symbol].toLowerCase()}s.`, fixed)
        } else if (possible.length === 3) {
          for (const cell of possible) restrict(cell, bit, rule, line,
            `${lineName} needs three ${TRIO_NAMES[symbol].toLowerCase()}s, and only ${possible.map(trioCellName).join('; ')} can contain them.`,
            line.filter((i) => !(candidates[i]! & bit)))
        }
        if (evidence) break
      }
      if (evidence) break
    }
    if (evidence) break
    for (const line of TRIO_LINES) for (let start = 0; start < 7 && !evidence; start++) {
      const group = line.slice(start, start + 3)
      for (const symbol of symbols) {
        const bit = 1 << (symbol - 1), fixed = group.filter((cell) => candidates[cell] === bit)
        if (fixed.length === 3) {
          const cells_ = blamed(group)
          evidence = { rule: 'no-three', cells: cells_.length ? cells_ : group,
            reason: `Three consecutive cells are forced to the same ${TRIO_NAMES[symbol].toLowerCase()}. The highlighted entries cause this.` }
          break
        }
        if (fixed.length === 2) for (const cell of group) if (candidates[cell] !== bit) restrict(cell, 7 ^ bit, 'no-three', group,
          `A ${TRIO_NAMES[symbol]} here would make three consecutive ${TRIO_NAMES[symbol].toLowerCase()}s.`)
        if (evidence) break
      }
    }
    if (evidence) break
    for (const edge of board.relations) {
      const { first: a, second: b } = edge, group = [a, b]
      if (edge.kind === 'same') {
        const shared = candidates[a]! & candidates[b]!
        const premise = `The = clue links ${trioCellName(a)} and ${trioCellName(b)}. These cells must use the same symbol, so only their shared possibilities remain.`
        restrict(a, shared, 'same', group, premise)
        restrict(b, shared, 'same', group, premise)
      } else {
        for (const [from, to] of [[a, b], [b, a]] as const) if (single(candidates[from]!)) restrict(to, 7 ^ candidates[from]!, 'different', group,
          `The × clue requires different symbols. The symbol at ${trioCellName(from)} is ${trioCandidateNames(candidates[from]!)}.`)
      }
      if (evidence) break
    }
    if (!evidence && candidates.join(',') === previous) {
      const pair = pairQuota(board, candidates)
      if (!pair) break
      restrict(pair.first, pair.allowed, 'pair-quota', pair.group, pair.premise, pair.evidence)
    }
  }
  return evidence
}

export function findTrioHint(board: TrioBoard, game: TrioGame): TrioHintResult {
  const deduction = deduceTrio(board, game.cells)
  if (!deduction) {
    const evidence = trioConflictEvidence(board, game.cells)
    return evidence
      ? { kind: 'contradiction', evidence }
      : { kind: 'contradiction', evidence: { rule: 'row-count', cells: [], reason: 'The given clues and your entries cannot be completed. Check your entries or Undo.' } }
  }
  const { steps } = deduction
  const index = steps.findIndex((step) => game.cells[step.cell] === 0 &&
    (single(step.after) || game.notes[step.cell] === 0 || (game.notes[step.cell]! & ~step.after) !== 0))
  if (index < 0) return { kind: 'none' }
  const needed = new Set<number>()
  const include = (i: number) => {
    if (needed.has(i)) return
    needed.add(i)
    steps[i]!.dependencies.forEach(include)
  }
  include(index)
  const step = steps[index]!
  return { kind: 'hint', hint: { cell: step.cell, candidates: step.after, source: game,
    steps: [...needed].sort((a, b) => a - b).map((i) => steps[i]!) } }
}

export function applyTrioHint(board: TrioBoard, game: TrioGame, hint: TrioHint): TrioGame {
  if (game !== hint.source || game.cells[hint.cell] !== 0 || board.givens[hint.cell] !== 0) return game
  if (single(hint.candidates)) return editTrio(board, game, hint.cell, { value: Math.log2(hint.candidates) + 1 as TrioSymbol })
  const notes = [...game.notes]
  notes[hint.cell] = hint.candidates
  return { cells: game.cells, notes }
}
