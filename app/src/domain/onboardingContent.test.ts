import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { ONBOARDING_CONTENT } from './onboardingContent'
import { conflicts, createGame, piecesNeeded } from './game'
import { solveMarks } from './checkedHints'
import { EnclosureGrid, evaluate } from './enclosure'
import { PIECE_ENDS, PIECE_GLYPHS, TrackGrid } from './tracks'
import { isTracksSolved } from './tracksGame'
import { hasTentsMatching, tentsConflicts, type TentsBoard, type TentsGame } from './tents'
import { isNurikabeSolved, type NurikabeBoard, type NurikabeGame } from './nurikabe'
import { trioConflicts, type TrioBoard, type TrioValue } from './trio'
import { sudokuConflicts } from './sudoku'
import { killerConflicts, type KillerSudokuBoard } from './killerSudoku'
import { spellPath, WordGrid, WORD_PATHS_VOCABULARY } from './wordPaths'
import { WORD_PATHS_WALKTHROUGH_GRID } from './wordPathsWalkthrough'
import { ENCLOSURE_WALKTHROUGH_CLASSIC, ENCLOSURE_WALKTHROUGH_WEIGHTED } from './enclosureWalkthrough'

/**
 * The decorative example boards must show legal positions, not just plausible
 * glyphs: a first-run player copies what they see. Each family's example is
 * checked with the same domain validators the live board uses — the marks
 * games with `conflicts` plus `solveMarks` (the board must be solvable and the
 * shown partial must admit a completion), the tracks route with
 * `isTracksSolved`, tents with `tentsConflicts`/`hasTentsMatching`, Nurikabe
 * with `isNurikabeSolved`, Trio with `trioConflicts`, the Sudoku family with
 * `sudokuConflicts`/`killerConflicts`, word paths with `WordGrid`/`spellPath`
 * against the real vocabulary, and the enclosure with the engine's own
 * reachability evaluation.
 */

describe('onboarding example boards', () => {
  it.each(['queens', 'star-battle'] as const)('%s example is a legal partial position that admits a completion', (type) => {
    const example = ONBOARDING_CONTENT[type].example!
    const regionCount = Math.max(...example.regions!) + 1
    const board = new Board(
      example.size,
      example.regions!,
      Array.from({ length: regionCount }, () => (type === 'star-battle' ? 2 : 1)),
      type,
    )
    const glyph = type === 'queens' ? '♛' : '★'
    const pieces = example.cells.flatMap((cell, index) => (cell === glyph ? [index] : []))
    const marks = example.cells.flatMap((cell, index) => (cell === '×' ? [index] : []))
    const game = { ...createGame(board), queens: new Set(pieces), marks: new Set(marks) }
    expect(pieces.length).toBeGreaterThan(0)
    expect(pieces.length).toBeLessThan(piecesNeeded(board))
    expect(conflicts(game)).toEqual([])
    expect(example.complete).toBe(false)
    // Local legality is not enough for a board a first-run player copies: the
    // underlying board must be solvable, and the shown partial position must
    // admit at least one full completion. (A 4×4 two-star Star Battle board,
    // for instance, is inherently unsatisfiable — eight non-touching stars do
    // not fit — which is why the example is 8×8.)
    // `limit` is an inconclusive search, not a proof: only `unique` (or, for
    // the partial, `multiple`) certifies that a completion exists.
    const solution = solveMarks(board)
    expect(solution.kind, `${type} example board is solvable`).toBe('unique')
    expect(solveMarks(board, 100_000, new Set(pieces)).kind, `${type} partial admits a completion`).not.toMatch(/^(none|limit)$/)
    if (solution.kind === 'unique') {
      for (const cell of pieces) {
        expect(solution.cells.has(cell), `${type} piece ${cell} is part of the verified solution`).toBe(true)
      }
      for (const cell of marks) {
        expect(solution.cells.has(cell), `${type} cross ${cell} is not on a solution cell`).toBe(false)
      }
    }
  })

  it('train-tracks example is one connected route meeting every row and column clue', () => {
    const example = ONBOARDING_CONTENT['train-tracks'].example!
    const size = example.size
    const pieces = example.cells.map((glyph) => (glyph === null ? 0 : PIECE_GLYPHS.indexOf(glyph)))
    expect(pieces.every((piece) => piece >= 0), 'every glyph is a known track piece').toBe(true)
    // The two fixed ends are the cells whose piece runs off the grid.
    const givens = pieces.map((piece, cell) => {
      if (!piece) return 0
      const row = Math.floor(cell / size), col = cell % size
      const offGrid = PIECE_ENDS[piece]!.some((direction) => {
        const r = row + (direction === 0 ? -1 : direction === 2 ? 1 : 0)
        const c = col + (direction === 1 ? 1 : direction === 3 ? -1 : 0)
        return r < 0 || r >= size || c < 0 || c >= size
      })
      return offGrid ? piece : 0
    })
    // The grid validator itself refuses anything but exactly two given ends.
    const grid = new TrackGrid(size, size, example.rowClues!, example.colClues!, givens)
    expect(isTracksSolved({ grid, pieces })).toBe(true)
    expect(example.complete).toBe(true)
    for (const cell of example.highlight!) expect(pieces[cell]).toBeGreaterThan(0)
  })

  it('tents example is a legal partial position: tents pair with trees and never touch', () => {
    const example = ONBOARDING_CONTENT.tents.example!
    const size = example.size
    const trees = example.cells.flatMap((glyph, cell) => (glyph === '🌳' ? [cell] : []))
    const tents = example.cells.flatMap((glyph, cell) => (glyph === '⛺' ? [cell] : []))
    const board: TentsBoard = {
      id: 'onboarding-tents',
      size: size as TentsBoard['size'],
      trees,
      rowClues: example.rowClues!,
      colClues: example.colClues!,
    }
    const game: TentsGame = example.cells.map((glyph) => (glyph === '⛺' ? 1 : 0))
    expect(trees.length).toBeGreaterThan(0)
    expect(tents.length).toBeGreaterThan(0)
    expect(tents.length).toBeLessThan(trees.length) // partial: not every tree is paired yet
    expect(example.rowClues!.reduce((sum, clue) => sum + clue, 0)).toBe(trees.length)
    expect(example.colClues!.reduce((sum, clue) => sum + clue, 0)).toBe(trees.length)
    expect(tentsConflicts(board, game).size).toBe(0)
    expect(hasTentsMatching(board, tents)).toBe(true)
    expect(example.complete).toBe(false)
  })

  it('nurikabe example is a solved board: one connected sea, island sizes exact, no 2×2 sea', () => {
    const example = ONBOARDING_CONTENT.nurikabe.example!
    const clues = example.cells.map((glyph) => (glyph !== null && /^\d+$/.test(glyph) ? Number(glyph) : 0))
    // A complete board marks every cell: ◈ is sea, everything else is land.
    const game: NurikabeGame = example.cells.map((glyph) => (glyph === '◈' ? 1 : 2))
    const board: NurikabeBoard = { id: 'onboarding-nurikabe', size: example.size, clues }
    expect(isNurikabeSolved(board, game)).toBe(true)
    expect(example.complete).toBe(true)
  })

  it('trio example is a legal 9×9 position whose highlighted row has three of each symbol', () => {
    const example = ONBOARDING_CONTENT.trio.example!
    expect(example.size).toBe(9) // Trio is 9×9: three of each symbol per row and column
    const values = example.cells.map((glyph): TrioValue => (glyph === '☀' ? 1 : glyph === '☾' ? 2 : glyph === '★' ? 3 : 0))
    const board: TrioBoard = { id: 'onboarding-trio', givens: Array<TrioValue>(81).fill(0), relations: [] }
    expect(trioConflicts(board, values).size).toBe(0)
    const highlighted = example.highlight!
    const row = Math.floor(highlighted[0]! / 9)
    expect(highlighted.length).toBe(9)
    expect(highlighted.every((cell) => Math.floor(cell / 9) === row)).toBe(true)
    for (const symbol of [1, 2, 3]) {
      expect(highlighted.filter((cell) => values[cell] === symbol).length).toBe(3)
    }
    expect(example.complete).toBe(false)
  })

  it('sudoku example is a 9×9 partial grid whose givens conflict with nothing', () => {
    const example = ONBOARDING_CONTENT.sudoku.example!
    expect(example.size).toBe(9)
    expect(example.boxes).toBe(true)
    const givens = example.cells.map((glyph) => (glyph === null ? 0 : Number(glyph)))
    expect(givens.filter((value) => value > 0).length).toBeGreaterThan(0)
    expect(sudokuConflicts(givens).size).toBe(0)
    expect(example.complete).toBe(false)
  })

  it('killer-sudoku example has connected disjoint cages and conflict-free givens', () => {
    const example = ONBOARDING_CONTENT['killer-sudoku'].example!
    expect(example.size).toBe(9)
    expect(example.boxes).toBe(true)
    const givens = example.cells.map((glyph) => (glyph === null ? 0 : Number(glyph)))
    const board: KillerSudokuBoard = {
      id: 'onboarding-killer',
      level: 'easy',
      givens,
      cages: example.cages!.map((cage) => ({ sum: cage.sum, cells: [...cage.cells] })),
    }
    expect(killerConflicts(board, givens).size).toBe(0)
    const seen = new Set<number>()
    for (const cage of board.cages) {
      const cells = new Set(cage.cells)
      for (const cell of cells) {
        expect(seen.has(cell), 'cages do not overlap').toBe(false)
        seen.add(cell)
      }
      // Each cage is one orthogonally connected shape.
      const reached = new Set<number>([cage.cells[0]!])
      const stack = [cage.cells[0]!]
      while (stack.length > 0) {
        const cell = stack.pop()!
        const col = cell % 9
        // Vertical neighbours are always on the board; horizontal ones only
        // when they stay in the same row.
        for (const [next, valid] of [[cell - 9, true], [cell + 9, true], [cell - 1, col > 0], [cell + 1, col < 8]] as const) {
          if (valid && cells.has(next) && !reached.has(next)) { reached.add(next); stack.push(next) }
        }
      }
      expect(reached.size).toBe(cage.cells.length)
    }
    expect(example.complete).toBe(false)
  })

  it('word-paths example traces a real word of a listed length through adjoining letters', () => {
    const example = ONBOARDING_CONTENT['word-paths'].example!
    const letters = example.cells.map((glyph) => (glyph === '■' ? null : glyph))
    // The WordGrid constructor itself validates letters, blockers and lengths.
    const grid = new WordGrid(example.size, example.size, letters, example.wordLengths!)
    const word = spellPath(grid, example.highlight!)
    expect(WORD_PATHS_VOCABULARY).toContain(word)
    expect(grid.wordLengths).toContain(word.length)
    expect(example.complete).toBe(false)
  })

  it('galaxies onboarding uses the interactive walkthrough, not a static example', () => {
    // The galaxies first-run experience is the GalaxyWalkthrough component,
    // verified separately in galaxyWalkthrough.test.ts against the public-clue
    // deduction engine. The onboardingContent entry is a type-compatible
    // placeholder that OnboardingOverlay replaces with the walkthrough.
    const example = ONBOARDING_CONTENT.galaxies.example!
    expect(example.complete).toBe(false)
    expect(example.caption).toContain('walkthrough')
  })

  it('word-paths and enclosure walkthrough fixtures are dedicated boards, not copies of the static examples', () => {
    // OnboardingOverlay renders WordPathsWalkthrough and EnclosureWalkthrough
    // for these families (see OnboardingOverlay.test.tsx); their certified
    // practice fixtures live in domain/wordPathsWalkthrough.ts and
    // domain/enclosureWalkthrough.ts and must stay distinct from the static
    // example data below, which remains validated by the tests above as
    // reference material.
    const wordExample = ONBOARDING_CONTENT['word-paths'].example!
    const wordLetters = wordExample.cells.map((glyph) => (glyph === '■' ? null : glyph))
    expect(wordLetters.join(',')).not.toBe(WORD_PATHS_WALKTHROUGH_GRID.letters.join(','))
    expect(wordExample.wordLengths!.join(',')).not.toBe(WORD_PATHS_WALKTHROUGH_GRID.wordLengths.join(','))

    const classicExample = ONBOARDING_CONTENT.enclosure.example!.enclosure!
    expect(classicExample.water.join(',')).not.toBe(ENCLOSURE_WALKTHROUGH_CLASSIC.water.join(','))
    expect(classicExample.walls.length).not.toBe(ENCLOSURE_WALKTHROUGH_CLASSIC.wallBudget)
    const weightedExample = ONBOARDING_CONTENT.enclosure.extraExample!.enclosure!
    expect(weightedExample.water.join(',')).not.toBe(ENCLOSURE_WALKTHROUGH_WEIGHTED.water.join(','))
    expect(JSON.stringify(weightedExample.tiles ?? [])).not.toBe(JSON.stringify(ENCLOSURE_WALKTHROUGH_WEIGHTED.mechanics?.tiles ?? []))
  })

  it('enclosure classic example actually contains the horse', () => {
    const example = ONBOARDING_CONTENT.enclosure.example!
    const enc = example.enclosure!
    expect(enc.horse).toBeGreaterThanOrEqual(0)
    const grid = new EnclosureGrid(example.size, enc.water, enc.horse, enc.walls.length, null)
    const result = evaluate(grid, enc.walls)
    expect(result.escaped).toBe(false)
    expect(result.score).toBe(4)
    expect(result.reachable).toEqual(enc.reachable)
    expect(result.reachable).toEqual([5, 6, 9, 10])
    expect(example.complete).toBe(true)
  })

  it('enclosure weighted example scores area + cherry − bee with a portal', () => {
    const extra = ONBOARDING_CONTENT.enclosure.extraExample!
    const enc = extra.enclosure!
    const grid = new EnclosureGrid(extra.size, enc.water, enc.horse, enc.walls.length, null, {
      version: 2,
      tiles: (enc.tiles ?? []).map(([cell, delta]) => [cell, delta] as [number, number]),
      portal: enc.portal ?? [],
    })
    const result = evaluate(grid, enc.walls)
    expect(result.escaped).toBe(false)
    expect(result.reachable).toEqual(enc.reachable)
    // 5 reachable cells (area) + 5 (cherry at 7) − 3 (bee at 17) = 7.
    expect(result.score).toBe(7)
    // Both portal endpoints are reachable and protected from walls.
    expect(enc.portal).toHaveLength(2)
    for (const endpoint of enc.portal!) {
      expect(result.reachable).toContain(endpoint)
      expect(enc.walls).not.toContain(endpoint)
      expect(grid.wallAllowed(endpoint)).toBe(false)
    }
    // The cherry and bee are both reachable, so both affect the score.
    for (const [cell] of enc.tiles!) {
      expect(result.reachable).toContain(cell)
    }
    expect(extra.complete).toBe(true)
    expect(extra.label.length).toBeGreaterThan(0)
  })

  it('every family has rules and controls and a well-formed, labelled example', () => {
    for (const [type, content] of Object.entries(ONBOARDING_CONTENT)) {
      expect(content.rules.length, type).toBeGreaterThanOrEqual(3)
      expect(content.controls.length, type).toBeGreaterThanOrEqual(2)
      const examples = [content.example!, ...(content.extraExample ? [content.extraExample] : [])]
      for (const example of examples) {
        expect(example.cells.length, type).toBe(example.size * example.size)
        if (example.regions) expect(example.regions.length, type).toBe(example.size * example.size)
        if (example.rowClues) {
          expect(example.rowClues.length, type).toBe(example.size)
          expect(example.colClues!.length, type).toBe(example.size)
        }
        if (example.wordLengths) expect(new Set(example.wordLengths).size, type).toBe(example.wordLengths.length)
        const cells = example.size * example.size
        for (const cell of example.highlight ?? []) {
          expect(cell, type).toBeGreaterThanOrEqual(0)
          expect(cell, type).toBeLessThan(cells)
        }
        if (example.cages) {
          const cageCells = new Set<number>()
          for (const cage of example.cages) {
            for (const cell of cage.cells) {
              expect(cell, type).toBeGreaterThanOrEqual(0)
              expect(cell, type).toBeLessThan(cells)
              expect(cageCells.has(cell), type).toBe(false)
              cageCells.add(cell)
            }
          }
        }
        if (example.enclosure) {
          const enc = example.enclosure
          expect(enc.horse, type).toBeGreaterThanOrEqual(0)
          expect(enc.horse, type).toBeLessThan(cells)
          for (const cell of [...enc.water, ...enc.walls, ...enc.reachable, ...(enc.portal ?? []), ...(enc.tiles ?? []).map(([cell]) => cell)]) {
            expect(cell, type).toBeGreaterThanOrEqual(0)
            expect(cell, type).toBeLessThan(cells)
          }
          expect(enc.water, type).not.toContain(enc.horse)
          expect(enc.walls, type).not.toContain(enc.horse)
          for (const endpoint of enc.portal ?? []) {
            expect(enc.walls, type).not.toContain(endpoint)
            expect(enc.water, type).not.toContain(endpoint)
          }
        }
        // Partial vs solved must be stated, not left to the picture.
        expect(typeof example.complete, type).toBe('boolean')
        expect(example.caption.length, type).toBeGreaterThan(0)
      }
    }
  })
})
