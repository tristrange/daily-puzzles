/** The preview classifier's logical rules; notes never prove deductions. */
import type { expertSteps } from './sudokuExpert'
import { editSudoku, isSudokuSolved, solveSudoku, SUDOKU_COLUMNS, SUDOKU_PEERS, SUDOKU_ROWS, SUDOKU_UNITS,
  sudokuDigits, sudokuSingle, type SudokuBoard, type SudokuGame, type SudokuLevel, type SudokuSolution } from './sudoku'

export interface SudokuStep { cell: number; before: number; after: number; rule: string; group: readonly number[]; support?: readonly number[]; dependencies: readonly number[]; reason: string }
export interface SudokuHint { cell: number; candidates: number; source: SudokuGame; reasons: readonly string[]; supportingReasons?: readonly string[]; support: readonly number[]; correction?: boolean; rule?: string }
/** Hint results never consult the solution: a contradiction names visible evidence. */
export type SudokuHintResult = { kind: 'hint'; hint: SudokuHint } | { kind: 'none' }
  | { kind: 'contradiction'; reason: string; support: readonly number[]; supportingReasons?: readonly string[] }
export type SudokuEntryCheck = { kind: 'correct' } | { kind: 'unverified' } | { kind: 'mistake'; cell: number }
/**
 * Discriminated evidence for a deduction-path contradiction. Each variant
 * captures exactly what the failing rule knew at throw time — no guessing
 * about group semantics after the fact.
 */
export type SudokuContradictionEvidence =
  | { kind: 'invalid-mask'; cell: number; mask: number }
  | { kind: 'duplicate'; unit: readonly number[]; cells: readonly [number, number]; digit: number }
  | { kind: 'no-place'; unit: readonly number[]; digit: number; unitMasks: readonly number[] }
  | { kind: 'restriction-empty'; cell: number; before: number; allowed: number; rule: string; group: readonly number[]; premise: string }

/**
 * A deduction-path contradiction with the failing rule's evidence preserved.
 * `steps` carries the public deduction chain that led to the failure, so the
 * Hint panel can show transitive evidence without any solution lookup.
 */
export class SudokuContradictionError extends Error {
  readonly evidence: SudokuContradictionEvidence
  readonly steps: readonly SudokuStep[] | undefined
  constructor(message: string, evidence: SudokuContradictionEvidence, steps?: readonly SudokuStep[]) {
    super(message)
    this.name = 'SudokuContradictionError'
    this.evidence = evidence
    this.steps = steps
  }
}
const count = (mask: number) => sudokuDigits(mask).length
const cellLabel = (cell: number) => `R${Math.floor(cell / 9) + 1}C${cell % 9 + 1}`
const unitName = (unit: readonly number[]) => {
  const index = SUDOKU_UNITS.findIndex(other => other.length === unit.length && other.every((cell, i) => unit[i] === cell))
  return index < 9 ? `Row ${index + 1}` : index < 18 ? `Column ${index - 8}` : `Box ${index - 17}`
}
function* combinations<T>(items: readonly T[], size: number, start = 0, chosen: T[] = []): Generator<T[]> {
  if (chosen.length === size) { yield chosen; return }
  for (let i = start; i <= items.length - (size - chosen.length); i++) yield* combinations(items, size, i + 1, [...chosen, items[i]!])
}

export function nextSudokuStep(masks: readonly number[], level: SudokuLevel): SudokuStep | null {
  if (masks.length !== 81) throw new SudokuContradictionError('Invalid board', { kind: 'invalid-mask', cell: -1, mask: 0 })
  const badCell = masks.findIndex(mask => !Number.isInteger(mask) || mask <= 0 || mask > 511)
  if (badCell >= 0) throw new SudokuContradictionError('A cell has no candidates', { kind: 'invalid-mask', cell: badCell, mask: masks[badCell]! })
  for (const unit of SUDOKU_UNITS) {
    const fixed = unit.map(i => masks[i]!).filter(sudokuSingle)
    if (new Set(fixed).size !== fixed.length) {
      // Name the duplicate cells and digit so the player can see the conflict.
      const seen = new Map<number, number>()
      for (const cell of unit) {
        const mask = masks[cell]!
        if (!sudokuSingle(mask)) continue
        const prior = seen.get(mask)
        if (prior !== undefined) throw new SudokuContradictionError('A unit cannot contain every digit once',
          { kind: 'duplicate', unit, cells: [prior, cell], digit: Math.log2(mask) + 1 })
        seen.set(mask, cell)
      }
    }
    for (let digit = 0; digit < 9; digit++) {
      const bit = 1 << digit
      if (!unit.some(cell => masks[cell]! & bit)) throw new SudokuContradictionError('A unit cannot contain every digit once',
        { kind: 'no-place', unit, digit: digit + 1, unitMasks: unit.map(cell => masks[cell]!) })
    }
  }
  const restrict = (cell: number, allowed: number, rule: string, group: readonly number[], premise: string): SudokuStep | null => {
    const before = masks[cell]!, after = before & allowed
    if (!after) throw new SudokuContradictionError('A cell has no candidates',
      { kind: 'restriction-empty', cell, before, allowed, rule, group, premise })
    if (after === before) return null
    const conclusion = `${cellLabel(cell)}: only ${sudokuDigits(after).join(', ')} ${sudokuSingle(after) ? 'remains' : 'remain'}.`
    return { cell, before, after, rule, group, dependencies: [], reason: `${premise} ${conclusion}` }
  }
  for (const [cell, mask] of masks.entries()) if (!sudokuSingle(mask)) {
    const fixed = SUDOKU_PEERS[cell]!.filter(i => sudokuSingle(masks[i]!))
    const used = fixed.reduce((all, i) => all | masks[i]!, 0)
    const step = restrict(cell, 511 ^ used, sudokuSingle(mask & ~used) ? 'naked-single' : 'peer', fixed,
      'Digits already placed in this row, column or box are excluded.')
    if (step) return step
  }
  for (const unit of SUDOKU_UNITS) for (let digit = 0; digit < 9; digit++) {
    const bit = 1 << digit, places = unit.filter(i => masks[i]! & bit)
    if (places.length === 1) {
      const step = restrict(places[0]!, bit, 'hidden-single', unit, `${unitName(unit)} has only one possible position for ${digit + 1}.`)
      if (step) return step
    }
  }
  if (level === 'easy') return null
  for (const [sourceIndex, source] of SUDOKU_UNITS.entries()) for (let digit = 0; digit < 9; digit++) {
    const bit = 1 << digit, places = source.filter(i => masks[i]! & bit)
    if (places.length < 2) continue
    for (const [destIndex, dest] of SUDOKU_UNITS.entries()) {
      if ((sourceIndex < 18) === (destIndex < 18) || !places.every(i => dest.includes(i))) continue
      for (const cell of dest) if (!source.includes(cell)) {
        const step = restrict(cell, 511 ^ bit, 'locked-candidate', source,
          `${unitName(source)} can place ${digit + 1} only at ${places.map(cellLabel).join(', ')}. All are in ${unitName(dest).toLowerCase()}, so ${digit + 1} cannot appear elsewhere in it.`)
        if (step) return step
      }
    }
  }
  for (let size = 2; size <= (level === 'hard' ? 3 : 2); size++) for (const unit of SUDOKU_UNITS) {
    const name = size === 2 ? 'pair' : 'triple'
    const open = unit.filter(i => count(masks[i]!) > 1 && count(masks[i]!) <= size)
    for (const selected of combinations(open, size)) {
      const union = selected.reduce((mask, cell) => mask | masks[cell]!, 0)
      if (count(union) !== size) continue
      for (const cell of unit) if (!selected.includes(cell)) {
        const step = restrict(cell, 511 ^ union, `naked-${name}`, selected,
          `${selected.map(cellLabel).join(', ')} in ${unitName(unit).toLowerCase()} can contain only ${sudokuDigits(union).join(', ')}. Those digits must stay in these cells.`)
        if (step) return step
      }
    }
    for (const digits of combinations([0, 1, 2, 3, 4, 5, 6, 7, 8], size)) {
      const allowed = digits.reduce((mask, digit) => mask | (1 << digit), 0), places = unit.filter(i => masks[i]! & allowed)
      if (places.length !== size) continue
      for (const cell of places) {
        const step = restrict(cell, allowed, `hidden-${name}`, unit,
          `${unitName(unit)} can place ${sudokuDigits(allowed).join(', ')} only at ${places.map(cellLabel).join(', ')}. These ${size} cells must hold those digits.`)
        if (step) return step
      }
    }
  }
  if (level === 'hard') for (const lines of [SUDOKU_ROWS, SUDOKU_COLUMNS]) for (let digit = 0; digit < 9; digit++) {
    const bit = 1 << digit
    const eligible = lines.map(line => ({ line, offsets: line.flatMap((cell, offset) => masks[cell]! & bit ? [offset] : []) }))
    for (const [first, second] of combinations(eligible, 2)) {
      if (!first || !second || first.offsets.length !== 2 || first.offsets.some((offset, i) => second.offsets[i] !== offset) || second.offsets.length !== 2) continue
      for (const line of lines) if (line !== first.line && line !== second.line) for (const offset of first.offsets) {
        const step = restrict(line[offset]!, 511 ^ bit, 'x-wing', [...first.line, ...second.line],
          `${unitName(first.line)} and ${unitName(second.line).toLowerCase()} can place ${digit + 1} only in matching positions ${first.offsets.map(i => i + 1).join(' and ')}. This X-wing reserves both crossing lines for these two placements.`)
        if (step) return step
      }
    }
  }
  return null
}

export function deduceSudoku(board: SudokuBoard, cells: readonly number[], level: SudokuLevel = board.level, preview?: typeof expertSteps) {
  const masks = cells.map(value => value ? 1 << (value - 1) : 511), latest = Array<number>(81).fill(-1), steps: SudokuStep[] = []
  while (true) {
    let step: SudokuStep | null
    try {
      step = nextSudokuStep(masks, level)
      if (!step && level === 'hard' && preview) step = preview(masks).next().value ?? null
    } catch (error) {
      // Attach the public deduction chain so the Hint panel can show the
      // transitive evidence behind a derived contradiction.
      if (error instanceof SudokuContradictionError && error.steps === undefined) {
        throw new SudokuContradictionError(error.message, error.evidence, steps)
      }
      throw error
    }
    if (step === null) break
    const dependencies = [...new Set([...step.group, step.cell].map(i => latest[i]!).filter(i => i >= 0))].sort((a, b) => a - b)
    steps.push({ ...step, dependencies }); latest[step.cell] = steps.length - 1; masks[step.cell] = step.after
  }
  const result = masks.map(mask => sudokuSingle(mask) ? Math.log2(mask) + 1 : 0)
  return { cells: result, candidates: masks, steps, solved: isSudokuSolved(board, result) }
}

const solutions = new WeakMap<SudokuBoard, SudokuSolution>()
export function checkEntriesAgainstSolution(solution: SudokuSolution, cells: readonly number[]): SudokuEntryCheck {
  if (solution.kind !== 'unique') return { kind: 'unverified' }
  const wrong = cells.findIndex((value, cell) => value !== 0 && value !== solution.cells[cell])
  return wrong < 0 ? { kind: 'correct' } : { kind: 'mistake', cell: wrong }
}

export function checkSudokuEntries(board: SudokuBoard, game: SudokuGame): SudokuEntryCheck {
  let verified = solutions.get(board)
  if (!verified) { verified = solveSudoku(board); solutions.set(board, verified) }
  return checkEntriesAgainstSolution(verified, game.cells)
}

/**
 * Name the first visible rule conflict in the player's entries, with the
 * specific unit and cells involved. Pure function of the committed cells:
 * no solution lookup, no solver.
 */
export function describeSudokuConflict(cells: readonly number[]): { reason: string; support: readonly number[] } | null {
  for (const [index, unit] of SUDOKU_UNITS.entries()) {
    for (let digit = 1; digit <= 9; digit++) {
      const places = unit.filter(cell => cells[cell] === digit)
      if (places.length < 2) continue
      const kind = index < 9 ? 'row' : index < 18 ? 'column' : 'box'
      const name = index < 9 ? `Row ${index + 1}` : index < 18 ? `Column ${index - 8}` : `Box ${index - 17}`
      const labels = places.map(cellLabel)
      const listed = labels.length === 2 ? `${labels[0]} and ${labels[1]}`
        : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
      return { reason: `${name} contains ${digit} at ${listed}. A digit can appear only once in each ${kind}.`,
        support: places }
    }
  }
  return null
}

export function findSudokuHint(board: SudokuBoard, game: SudokuGame, preview?: typeof expertSteps): SudokuHintResult {
  // Visible conflicts are reported with named evidence before any deduction.
  // The exact solver is never invoked here; Check owns solution verification.
  const visible = describeSudokuConflict(game.cells)
  if (visible) return { kind: 'contradiction', ...visible }
  try {
    const { steps } = deduceSudoku(board, game.cells, board.level, preview)
    const index = steps.findIndex(step => {
      if (game.cells[step.cell] !== 0) return false
      const notes = game.notes[step.cell]!
      if (sudokuSingle(step.after) || (notes & ~step.after) !== 0) return true
      // Expert can explain a pattern on an unnoted board without first
      // asking the player to fill every peer mask. Keep those checks in the proof.
      return notes === 0 && !(preview && board.level === 'hard' && step.rule === 'peer')
    })
    if (index < 0) return { kind: 'none' }
    const included = new Set<number>()
    const include = (i: number) => { if (included.has(i)) return; included.add(i); steps[i]!.dependencies.forEach(include) }
    include(index)
    const chain = [...included].sort((a, b) => a - b).map(i => steps[i]!)
    const supportingReasons: string[] = [], peerChecks: string[] = []
    const flushPeers = () => {
      if (peerChecks.length) supportingReasons.push(`Row/column/box checks exclude placed digits, leaving ${peerChecks.join('; ')}.`)
      peerChecks.length = 0
    }
    for (const step of chain.slice(0, -1)) {
      if (step.rule === 'peer' || step.rule === 'naked-single') peerChecks.push(`${cellLabel(step.cell)}: ${sudokuDigits(step.after).join(', ')}`)
      else { flushPeers(); supportingReasons.push(step.reason) }
    }
    flushPeers()
    return { kind: 'hint', hint: { cell: steps[index]!.cell, candidates: steps[index]!.after, rule: steps[index]!.rule, source: game,
      reasons: [steps[index]!.reason], supportingReasons, support: steps[index]!.support ?? [...new Set(chain.flatMap(step => [...step.group, step.cell]))] } }
  } catch (error) {
    if (error instanceof SudokuContradictionError) {
      // A direct visible conflict takes priority: it is the simplest evidence.
      const visible = describeSudokuConflict(game.cells)
      if (visible) return { kind: 'contradiction', ...visible }
      return { kind: 'contradiction', ...deriveContradictionEvidence(error, board, game) }
    }
    throw error
  }
}

/**
 * Recompute the latest-step pointer for each cell from the deduction chain.
 * Cells never modified by a step (givens, player entries) keep -1.
 */
function latestPointers(steps: readonly SudokuStep[]): number[] {
  const latest = Array<number>(81).fill(-1)
  steps.forEach((step, i) => { latest[step.cell] = i })
  return latest
}

/**
 * Build the transitive dependency closure from a set of starting cells.
 * Traces back through `latest` pointers and step `dependencies` to find every
 * deduction that contributed to the current state of those cells.
 */
function dependencyClosure(steps: readonly SudokuStep[], startCells: readonly number[]): SudokuStep[] {
  const latest = latestPointers(steps)
  const included = new Set<number>()
  const include = (i: number) => {
    if (i < 0 || included.has(i)) return
    included.add(i)
    steps[i]!.dependencies.forEach(include)
  }
  for (const cell of startCells) include(latest[cell]!)
  return [...included].sort((a, b) => a - b).map(i => steps[i]!)
}

/**
 * Find player entries (non-given cells with committed values) among the cells
 * referenced by a set of deduction steps and directly involved cells.
 */
function involvedPlayerEntries(steps: readonly SudokuStep[], directCells: readonly number[], board: SudokuBoard, game: SudokuGame): number[] {
  const referenced = new Set<number>(directCells)
  for (const step of steps) {
    referenced.add(step.cell)
    for (const g of step.group) referenced.add(g)
  }
  return [...referenced].filter(i => i >= 0 && i < 81 && board.givens[i] === 0 && game.cells[i] !== 0).sort((a, b) => a - b)
}

/**
 * Format a bounded list of supporting deduction reasons. When the closure
 * exceeds the display cap, the omission is stated honestly rather than
 * silently truncating.
 */
function boundedReasons(closure: readonly SudokuStep[], cap = 6): readonly string[] | undefined {
  if (closure.length === 0) return undefined
  const shown = closure.slice(0, cap).map(step => step.reason)
  if (closure.length > cap) shown.push(`…and ${closure.length - cap} more forced ${closure.length - cap === 1 ? 'deduction' : 'deductions'} not shown.`)
  return shown
}

/**
 * Build player-facing evidence from a deduction-path contradiction. Each
 * evidence variant is handled according to what the failing rule actually
 * knew at throw time. Player entries are identified through the transitive
 * dependency closure, not by guessing from group semantics. When no player
 * entry is identifiable, the message avoids prescribing arbitrary clears.
 * No solution lookup: every fact comes from the board, committed cells, and
 * recorded deduction steps.
 *
 * Exported for deterministic formatter tests with constructed evidence;
 * produced in practice only via findSudokuHint's deduction path.
 */
export function deriveContradictionEvidence(error: SudokuContradictionError, board: SudokuBoard, game: SudokuGame): {
  reason: string; support: readonly number[]; supportingReasons?: readonly string[]
} {
  const { evidence, steps = [] } = error

  switch (evidence.kind) {
    case 'invalid-mask': {
      // Should not arise from committed game cells; report honestly.
      return {
        reason: 'The board state is invalid and cannot be analysed. Reset the puzzle or reload the page to continue.',
        support: evidence.cell >= 0 ? [evidence.cell] : [],
      }
    }

    case 'duplicate': {
      const [a, b] = evidence.cells
      const name = unitName(evidence.unit)
      // These are derived fixed values: either may be a player entry, a
      // given, or a value placed by an earlier deduction step.
      const closure = dependencyClosure(steps, [a, b])
      const entries = involvedPlayerEntries(closure, [a, b], board, game)
      const directA = game.cells[a] !== 0 ? `${game.cells[a]} at ${cellLabel(a)}` : `a derived ${evidence.digit} at ${cellLabel(a)}`
      const directB = game.cells[b] !== 0 ? `${game.cells[b]} at ${cellLabel(b)}` : `a derived ${evidence.digit} at ${cellLabel(b)}`
      const entryText = entries.length > 0
        ? ` Your ${entries.length === 1 ? 'entry' : 'entries'} ${entries.map(i => `${game.cells[i]} at ${cellLabel(i)}`).join(', ')} ${entries.length === 1 ? 'is' : 'are'} implicated; review ${entries.length === 1 ? 'it' : 'them'} against the visible clues.`
        : ' The conflict arises from forced deductions on the current entries; review recent placements against the visible clues.'
      const reasons = boundedReasons(closure)
      return {
        reason: `${name} forces ${evidence.digit} into both ${cellLabel(a)} and ${cellLabel(b)} (${directA}; ${directB}). A digit can appear only once in each unit.${entryText}`,
        support: [...new Set([a, b, ...closure.flatMap(s => [s.cell, ...s.group])])],
        ...(reasons ? { supportingReasons: reasons } : {}),
      }
    }

    case 'no-place': {
      const name = unitName(evidence.unit)
      // unitMasks captures each unit cell's candidates at the point of
      // failure. Cells still holding the digit bit should not exist (the
      // check passed); fixed cells hold other digits; the rest had the digit
      // eliminated by peer placements or subset rules recorded in steps.
      const closure = dependencyClosure(steps, evidence.unit)
      const entries = involvedPlayerEntries(closure, evidence.unit, board, game)
      const entryText = entries.length > 0
        ? ` Your ${entries.length === 1 ? 'entry' : 'entries'} ${entries.map(i => `${game.cells[i]} at ${cellLabel(i)}`).join(', ')} ${entries.length === 1 ? 'is' : 'are'} implicated; review ${entries.length === 1 ? 'it' : 'them'} against the visible clues.`
        : ' The elimination follows from forced deductions on the current entries; review recent placements against the visible clues.'
      const reasons = boundedReasons(closure)
      return {
        reason: `${name} has no remaining cell for ${evidence.digit}: every position is eliminated by the current entries and forced deductions.${entryText}`,
        support: [...new Set([...evidence.unit, ...closure.flatMap(s => [s.cell, ...s.group])])],
        ...(reasons ? { supportingReasons: reasons } : {}),
      }
    }

    case 'restriction-empty': {
      const name = cellLabel(evidence.cell)
      const eliminatedDigits = sudokuDigits(evidence.before & ~evidence.allowed)
      // The rule and premise describe exactly what was applied. The group
      // semantics depend on the rule: peer→fixed peers, hidden-single→unit,
      // locked-candidate→source unit, naked/hidden subset→subset or unit.
      // Use the premise as the authoritative explanation rather than
      // reinterpreting group cells.
      const closure = dependencyClosure(steps, [...evidence.group, evidence.cell])
      const entries = involvedPlayerEntries(closure, [...evidence.group, evidence.cell], board, game)
      const entryText = entries.length > 0
        ? ` Your ${entries.length === 1 ? 'entry' : 'entries'} ${entries.map(i => `${game.cells[i]} at ${cellLabel(i)}`).join(', ')} ${entries.length === 1 ? 'is' : 'are'} implicated; review ${entries.length === 1 ? 'it' : 'them'} against the visible clues.`
        : ' The elimination follows from forced deductions on the current entries; review recent placements against the visible clues.'
      const digitText = eliminatedDigits.length > 0
        ? ` Digits ${eliminatedDigits.join(', ')} are excluded by this rule.`
        : ''
      const reasons = boundedReasons(closure)
      return {
        reason: `${name} has no candidates left.${digitText} ${evidence.premise}${entryText}`,
        support: [...new Set([evidence.cell, ...evidence.group, ...closure.flatMap(s => [s.cell, ...s.group])])],
        ...(reasons ? { supportingReasons: reasons } : {}),
      }
    }
  }
}

export function applySudokuHint(board: SudokuBoard, game: SudokuGame, hint: SudokuHint): SudokuGame {
  if (game !== hint.source || board.givens[hint.cell] !== 0) return game
  if (hint.correction) return editSudoku(board, game, hint.cell, 0)
  if (sudokuSingle(hint.candidates)) return editSudoku(board, game, hint.cell, Math.log2(hint.candidates) + 1)
  const notes = [...game.notes]; notes[hint.cell] = hint.candidates
  return { ...game, notes }
}
