import { SUDOKU_COLUMNS, SUDOKU_PEERS, SUDOKU_ROWS, sudokuDigits, sudokuSingle } from './sudoku'
import type { SudokuStep } from './sudokuHints'

const label = (cell: number) => `R${Math.floor(cell / 9) + 1}C${cell % 9 + 1}`
const list = (mask: number) => sudokuDigits(mask).join(' or ')
const sees = (a: number, b: number) => SUDOKU_PEERS[a]!.includes(b)

// Called only at a Hard stall. The masks come from public deductions, never pencil marks.
export function* expertSteps(masks: readonly number[]): Generator<SudokuStep> {
  yield* xyWings(masks)
  yield* swordfish(masks)
}

function* xyWings(masks: readonly number[]): Generator<SudokuStep> {
  const pairs = masks.flatMap((mask, i) => sudokuDigits(mask).length === 2 ? [i] : [])
  for (const pivot of pairs) {
    const xy = masks[pivot]!
    const wings = pairs.filter(i => sees(pivot, i) && sudokuSingle(masks[i]! & xy))
    for (const a of wings) for (const b of wings) {
      if (a >= b || sees(a, b)) continue
      const xz = masks[a]!, yz = masks[b]!, z = xz & yz
      // Sharing exactly one non-pivot digit forces the other two to differ.
      if (!sudokuSingle(z) || (z & xy)) continue
      for (const cell of SUDOKU_PEERS[a]!) {
        const before = masks[cell]!
        if (!sees(cell, b) || !(before & z) || sudokuSingle(before)) continue
        const group = [pivot, a, b]
        yield { cell, before, after: before ^ z, rule: 'xy-wing', group, support: group, dependencies: [],
          reason: `In this XY-Wing, ${label(pivot)} is the pivot (${list(xy)}). It shares a row, column or box with each wing, `
            + `${label(a)} (${list(xz)}) and ${label(b)} (${list(yz)}). Either pivot digit rules itself out in one wing, `
            + `forcing that wing to be ${list(z)}. ${label(cell)} sees both wings, so remove ${list(z)} there. That leaves ${list(before ^ z)}.` }
      }
    }
  }
}

function* swordfish(masks: readonly number[]): Generator<SudokuStep> {
  for (const lines of [SUDOKU_ROWS, SUDOKU_COLUMNS]) for (let bit = 1; bit <= 256; bit <<= 1) {
    const eligible = lines.flatMap((line, index) => {
      const offsets = line.flatMap((cell, offset) => masks[cell]! & bit ? [offset] : [])
      return offsets.length >= 2 && offsets.length <= 3 && offsets.every(i => masks[line[i]!] !== bit)
        ? [{ index, line, offsets }] : []
    })
    for (const a of eligible) for (const b of eligible) for (const c of eligible) {
      if (a.index >= b.index || b.index >= c.index) continue
      const sources = [a, b, c]
      const offsets = [...new Set(sources.flatMap(s => s.offsets))].sort()
      // Require a genuine three-line pattern, excluding a smaller fish plus a spare line.
      if (offsets.length !== 3 || offsets.some(i => sources.filter(s => s.offsets.includes(i)).length < 2)) continue
      const [base, cross] = lines === SUDOKU_ROWS ? ['Rows', 'columns'] : ['Columns', 'rows']
      const support = sources.flatMap(s => s.offsets.map(j => s.line[j]!))
      // Absences elsewhere in the source lines also need dependency links.
      const group = sources.flatMap(s => s.line)
      for (const line of lines) {
        if (sources.some(s => s.line === line)) continue
        for (const i of offsets) {
          const cell = line[i]!, before = masks[cell]!
          if (!(before & bit) || sudokuSingle(before)) continue
          yield { cell, before, after: before ^ bit, rule: 'swordfish', group, support, dependencies: [],
            reason: `Look for a Swordfish. ${base} ${sources.map(s => s.index + 1).join(', ')} can place ${list(bit)} only at ${support.map(label).join(', ')}. `
              + `The three placements need different ${cross}, so they occupy ${cross} ${offsets.map(j => j + 1).join(', ')}. `
              + `Remove ${list(bit)} from ${label(cell)} outside those source lines. That leaves ${list(before ^ bit)}.` }
        }
      }
    }
  }
}
