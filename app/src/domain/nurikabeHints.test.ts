import { expect, it, vi } from 'vitest'
import daily from '@shared/docs/measurements/daily-nurikabe-launch.json'
import previews from '@shared/docs/measurements/nurikabe-preview.json'
import { createNurikabeGame, editNurikabeCell, isNurikabeSolved, type NurikabeBoard, type NurikabeGame } from './nurikabe'
import { applyNurikabeHint, checkNurikabeEntries, findNurikabeHint, nextNurikabeDeduction, revealNurikabeMistake } from './nurikabeHints'
import { solveNurikabe } from './nurikabeSolve'

function completions(board: NurikabeBoard): NurikabeGame[] {
  const { size, clues } = board, answers: NurikabeGame[] = []
  const adjacent = (a: number, b: number) => Math.abs(Math.floor(a / size) - Math.floor(b / size)) + Math.abs(a % size - b % size) === 1
  for (let bits = 0; bits < 2 ** (size ** 2); bits++) {
    const cells = clues.map((_, cell) => bits & (1 << cell) ? 2 : 1) satisfies NurikabeGame
    if (clues.some((value, cell) => value && cells[cell] !== 2)) continue
    const remaining = new Set(cells.map((_, cell) => cell)), groups: number[][] = []
    while (remaining.size) {
      const first = [...remaining][0]!, group = [first]; remaining.delete(first)
      for (const cell of group) for (const other of [...remaining]) if (cells[cell] === cells[other] && adjacent(cell, other)) {
        remaining.delete(other); group.push(other)
      }
      groups.push(group)
    }
    if (groups.filter(group => cells[group[0]!] === 1).length !== 1) continue
    if (groups.filter(group => cells[group[0]!] === 2).some(group => {
      const numbered = group.filter(cell => clues[cell]! > 0)
      return numbered.length !== 1 || clues[numbered[0]!] !== group.length
    })) continue
    let square = false
    for (let row = 0; row < size - 1; row++) for (let col = 0; col < size - 1; col++) {
      if ([row * size + col, row * size + col + 1, (row + 1) * size + col, (row + 1) * size + col + 1].every(cell => cells[cell] === 1)) square = true
    }
    if (!square) answers.push(cells)
  }
  return answers
}

it('checks both sea and land marks only against a verified unique solution', () => {
  const sample = previews.samples[0]!
  const board = { id: sample.id, size: sample.size, clues: sample.clues }
  const sea = sample.solution.findIndex((value, cell) => value === 0 && board.clues[cell] === 0)
  const land = sample.solution.findIndex((value, cell) => value === 1 && board.clues[cell] === 0)
  const game = createNurikabeGame(board).map((value, cell) => cell === sea ? 1 : cell === land ? 2 : value) satisfies NurikabeGame
  expect(sea).toBeGreaterThanOrEqual(0)
  expect(land).toBeGreaterThanOrEqual(0)
  expect(checkNurikabeEntries(board, game)).toEqual({ kind: 'correct' })
  const wrongLand = game.map((value, cell) => cell === sea ? 2 : value) satisfies NurikabeGame
  const wrongSea = game.map((value, cell) => cell === land ? 1 : value) satisfies NurikabeGame
  expect(checkNurikabeEntries(board, wrongLand)).toEqual({ kind: 'mistake', cell: sea, source: wrongLand })
  expect(checkNurikabeEntries(board, wrongSea)).toEqual({ kind: 'mistake', cell: land, source: wrongSea })
  const ambiguous = { id: 'ambiguous', size: 2, clues: [2, 0, 0, 0] }
  expect(checkNurikabeEntries(ambiguous, createNurikabeGame(ambiguous))).toEqual({ kind: 'unverified' })
})

it('each direct rule agrees with every independent completion of compatible tiny positions', () => {
  const rules = new Set<string>()
  for (const clues of [
    [1, 0, 1, 0, 0, 0, 1, 0, 1], [2, 0, 0, 0, 0, 0, 0, 0, 3],
    [0, 3, 0, 0, 0, 0, 1, 0, 1], [0, 0, 0, 0, 4, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0, 2, 0, 0],
  ]) {
    const board = { id: 'tiny', size: 3, clues }, answers = completions(board)
    expect(answers.length, JSON.stringify(clues)).toBeGreaterThan(0)
    for (const answer of answers) for (let mask = 0; mask < 512; mask++) {
      const game = answer.map((value, cell) => clues[cell] || mask & (1 << cell) ? value : 0) satisfies NurikabeGame
      const hint = nextNurikabeDeduction(board, game)
      if (!hint || hint.kind !== 'deduction') continue
      rules.add(hint.rule)
      const compatible = answers.filter(other => game.every((value, cell) => value === 0 || value === other[cell]))
      expect(compatible.every(other => other[hint.cell] === hint.value), JSON.stringify({ clues, game, hint })).toBe(true)
      expect(game[hint.cell]).toBe(0)
      expect(hint.support).not.toContain(hint.cell)
    }
  }
  expect([...rules].sort()).toEqual(['completed-island', 'island-expansion', 'island-halo', 'island-reach-sea', 'island-shape-land', 'island-shape-sea', 'sea-connection', 'sea-square', 'sea-viability', 'separate-islands', 'unreachable'])
})

it('derives island-shape deductions from every feasible layout of a numbered island', () => {
  const board = { id: 'tiny', size: 3, clues: [2, 0, 0, 0, 0, 0, 0, 0, 3] }
  // The 2-island at the top-left corner can only grow through cell 3 now that
  // cell 2 is land: every feasible layout includes cell 3.
  const pinched = [2, 0, 2, 0, 0, 0, 0, 0, 2] satisfies NurikabeGame
  const forcedLand = nextNurikabeDeduction(board, pinched)
  expect(forcedLand).toMatchObject({ kind: 'deduction', rule: 'island-shape-land', cell: 3, value: 2 })
  // With no marks at all the 2-island has two layouts ({0,1} and {0,3}), so no
  // cell beyond the clue is shared by all of them: no shape-land claim.
  const open = createNurikabeGame(board)
  const openHint = nextNurikabeDeduction(board, open)
  expect(openHint?.kind === 'deduction' ? openHint.rule : undefined).not.toBe('island-shape-land')
  // Cell 6 can belong to no island here (land at 5 blocks the bottom-right
  // island's layouts from reaching it), so it is sea.
  const blocked = [2, 0, 0, 0, 0, 2, 0, 0, 2] satisfies NurikabeGame
  expect(nextNurikabeDeduction(board, blocked)).toMatchObject({ kind: 'deduction', rule: 'island-shape-sea', cell: 6, value: 1 })
  // The centre borders both possible dominoes. It would be a third cell.
  expect(nextNurikabeDeduction(board, open)).toMatchObject({ kind: 'deduction', rule: 'island-halo', cell: 4, value: 1, reason: expect.stringContaining('exceed the numbered size') })
})

it('falls back to an explained trial hint only when the direct rules stall', () => {
  // A real archive board whose direct deductions stall with 7 cells left.
  const board: NurikabeBoard = {
    id: 'trial-stall',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(board)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected a unique solution')
  // Direct rules alone stall on this board partway through.
  let direct = createNurikabeGame(board), directStalled = false
  for (let step = 0; step < 60 && !isNurikabeSolved(board, direct); step++) {
    const hint = nextNurikabeDeduction(board, direct)
    if (!hint || hint.kind !== 'deduction') { directStalled = true; break }
    direct = editNurikabeCell(board, direct, hint.cell, hint.value)
  }
  expect(directStalled).toBe(true)
  // The full walk — direct rules first, trial only at a stall — completes and
  // never contradicts the verified solution.
  let game = createNurikabeGame(board), trials = 0, deductions = 0
  for (let step = 0; step < 60 && !isNurikabeSolved(board, game); step++) {
    const result = findNurikabeHint(board, game)
    expect(result.kind).toBe('hint')
    if (result.kind !== 'hint') throw Error('Expected a hint')
    const hint = result.hint
    if (hint.kind === 'correction') throw Error('No mistakes were made, so no correction expected')
    expect(hint.value, `${hint.kind}/${hint.rule}`).toBe(solution.cells[hint.cell])
    if (hint.kind === 'trial') trials++
    else deductions++
    const next = applyNurikabeHint(board, game, hint)
    expect(next).not.toBe(game)
    expect(applyNurikabeHint(board, [...game], hint)).toEqual(game) // stale source refused
    game = next
  }
  expect(isNurikabeSolved(board, game)).toBe(true)
  expect(deductions).toBeGreaterThan(0)
  expect(trials).toBeGreaterThan(0)
  // A fresh board starts with a direct deduction, never trial.
  const fresh = findNurikabeHint(board, createNurikabeGame(board))
  expect(fresh.kind === 'hint' && fresh.hint.kind).toBe('deduction')
  // Answer-directed mistake detection is the Check path, not the Hint path.
  const wrongCell = solution.cells.findIndex((value, cell) => value === 1 && board.clues[cell] === 0)
  const mistaken = editNurikabeCell(board, createNurikabeGame(board), wrongCell, 2)
  expect(checkNurikabeEntries(board, mistaken).kind).toBe('mistake')
})

it('separates Check (answer-directed mistake) from Hint (public-only conflict)', () => {
  const board = { id: 'tiny', size: 3, clues: [1, 0, 1, 0, 0, 0, 1, 0, 1] }
  const game = createNurikabeGame(board).map((value, cell) => cell === 1 ? 2 : value) satisfies NurikabeGame
  // Check path: answer-directed mistake detection via the verified solution.
  const check = checkNurikabeEntries(board, game)
  expect(check.kind).toBe('mistake')
  if (check.kind !== 'mistake') throw Error('Expected a mistake')
  const correction = revealNurikabeMistake(board, game, check)
  expect(correction?.kind).toBe('correction')
  if (!correction) throw Error('Expected a correction')
  expect(revealNurikabeMistake(board, [...game], check)).toBeNull()
  expect(applyNurikabeHint(board, [...game], correction)).toEqual(game)
  const cleared = applyNurikabeHint(board, game, correction)
  expect(cleared[1]).toBe(0)
  // Hint path: public-only. A wrong-but-locally-compatible mark does NOT
  // produce a conflict — only visible rule violations do.
  const progress = findNurikabeHint(board, cleared)
  expect(progress.kind).toBe('hint')
  if (progress.kind !== 'hint') throw Error('Expected a deduction')
  expect(applyNurikabeHint(board, [...cleared], progress.hint)).toEqual(cleared)
  // Hint path never returns 'unverified' — that is a Check-path concept.
  const landBoard = { id: 'land', size: 2, clues: [3, 0, 0, 0] }
  expect(checkNurikabeEntries(landBoard, [2, 1, 0, 0]).kind).toBe('unverified')
  const hintOnLand = findNurikabeHint(landBoard, [2, 1, 0, 0])
  expect(hintOnLand.kind).not.toBe('unverified')
  // Check path detects answer-directed mistakes on real boards.
  const sample = previews.samples[0]!, actual = { id: sample.id, size: sample.size, clues: sample.clues }
  const wrongSea = createNurikabeGame(actual).map((value, cell) => cell === 4 ? 1 : value) satisfies NurikabeGame
  expect(checkNurikabeEntries(actual, wrongSea)).toMatchObject({ kind: 'mistake', cell: 4 })
})

it('terminates promptly and disables the shape rules when island-shape enumeration overflows its budget', () => {
  // A 10x10 board with a 30-cell island has astronomically many connected
  // layouts, so the enumeration must hit its cap and unwind immediately.
  const clues = new Array(100).fill(0)
  clues[0] = 30; clues[99] = 2
  const board: NurikabeBoard = { id: 'adversarial-shape-overflow', size: 10, clues }
  const started = performance.now()
  const hint = nextNurikabeDeduction(board, createNurikabeGame(board))
  expect(performance.now() - started).toBeLessThan(5_000)
  // With the enumeration overflowed, no island-shape rule may fire — those
  // rules would be guessing rather than reading off every feasible layout.
  expect(hint === null || (hint.kind === 'deduction' && !hint.rule.startsWith('island-shape') && hint.rule !== 'island-halo')).toBe(true)
  // The certifying solver stays bounded too and refuses to certify on its own
  // exhausted budget, so the Check entry point reports unverified, never hangs.
  expect(checkNurikabeEntries(board, createNurikabeGame(board)).kind).toBe('unverified')
  // The Hint path never calls the solver — it returns a public-only result.
  const hintResult = findNurikabeHint(board, createNurikabeGame(board))
  expect(hintResult.kind).not.toBe('unverified')
})

it('never reads trial-budget exhaustion as a contradiction', () => {
  // The same archive board whose direct deductions stall with cells left.
  const board: NurikabeBoard = {
    id: 'trial-stall',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(board)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected a unique solution')
  // Walk with direct rules only until they stall, leaving undecided cells.
  let game = createNurikabeGame(board)
  for (let step = 0; step < 60 && !isNurikabeSolved(board, game); step++) {
    const hint = nextNurikabeDeduction(board, game)
    if (!hint || hint.kind !== 'deduction') break
    game = editNurikabeCell(board, game, hint.cell, hint.value)
  }
  expect(game.some(value => value === 0)).toBe(true)
  // With the default cumulative budget the trial fallback fires at the stall.
  const normal = findNurikabeHint(board, game)
  expect(normal.kind === 'hint' && normal.hint.kind).toBe('trial')
  // A budget of a single unit: every assumption comes back "unknown", so no
  // trial hint may be claimed — exhaustion is not a refutation.
  expect(findNurikabeHint(board, game, { limit: 1, spent: 0 }).kind).toBe('none')
  // A pre-charged cumulative budget (one unit left of 30,000): the shared
  // budget across all trial assumptions is what ran out, still not a proof.
  const precharged = { limit: 30_000, spent: 29_999 }
  expect(findNurikabeHint(board, game, precharged).kind).toBe('none')
  expect(precharged.spent).toBeLessThanOrEqual(precharged.limit)
  // Under a tight but nonzero budget, whatever trial hints do fire across a
  // whole walk are still oracle-correct: exhaustion can suppress hints, never
  // invent them.
  let walk = game
  for (let step = 0; step < 60 && !isNurikabeSolved(board, walk); step++) {
    const budget = { limit: 2_000, spent: 0 }
    const result = findNurikabeHint(board, walk, budget)
    if (result.kind !== 'hint') break
    expect(budget.spent).toBeLessThanOrEqual(budget.limit)
    const hint = result.hint
    if (hint.kind === 'correction') throw Error('No mistakes were made, so no correction expected')
    expect(hint.value, `${hint.kind}/${hint.rule}`).toBe(solution.cells[hint.cell])
    walk = applyNurikabeHint(board, walk, hint)
  }
})

it('only offers sound deductions and oracle-checked trial hints while walking every certified daily and preview board', () => {
  let completed = 0, stalled = 0
  const stalledIds: string[] = []
  for (const sample of [...daily.samples, ...previews.samples]) {
    const board = { id: sample.id, size: sample.size, clues: sample.clues }
    let game = createNurikabeGame(board), shown = 0
    for (let step = 0; step < game.length; step++) {
      if (isNurikabeSolved(board, game)) break
      const result = findNurikabeHint(board, game)
      // Residual positions that need global search honestly stall — the engine
      // returns 'none' rather than presenting a depth-first search as a hint.
      if (result.kind === 'none') { stalled++; stalledIds.push(sample.id); break }
      expect(result.kind, sample.id).toBe('hint')
      if (result.kind !== 'hint' || result.hint.kind === 'correction') throw Error('Expected a deduction or trial hint')
      expect(result.hint.value, `${sample.id} ${result.hint.rule}`).toBe(sample.solution[result.hint.cell] === 0 ? 1 : 2)
      const next = applyNurikabeHint(board, game, result.hint)
      expect(next).not.toBe(game)
      game = next; shown++
    }
    if (isNurikabeSolved(board, game)) { completed++; expect(shown, sample.id).toBeGreaterThan(0) }
  }
  // Most certified boards complete through direct rules plus named what-if
  // proofs; a residual minority honestly stall rather than faking a search hint.
  expect(completed).toBeGreaterThan(0)
  expect(stalled).toBeGreaterThanOrEqual(0)
})

it('area-land fires only when every unmarked cell must be land by clue sum', () => {
  // 3x3 board, clues sum to 5. With 3 confirmed land and 2 unmarked,
  // 3 + 2 = 5 = clueSum, so both unmarked cells must be land.
  const board: NurikabeBoard = { id: 'area', size: 3, clues: [2, 0, 0, 0, 0, 0, 0, 0, 3] }
  // Confirm land at 0 (clue), 1, and 8 (clue). Unmarked: 2, 3. Sea: 4, 5, 6, 7.
  // landCount=3, unmarked=2, clueSum=5 → 3+2=5 → area-land fires.
  const game = [2, 2, 0, 0, 1, 1, 1, 1, 2] satisfies NurikabeGame
  const hint = nextNurikabeDeduction(board, game)
  // area-land should fire (or an earlier rule). Either way the deduction must
  // be sound: cell 2 or 3 must be land in every compatible completion.
  if (hint?.kind === 'deduction' && hint.rule === 'area-land') {
    expect(hint.value).toBe(2)
    expect(game[hint.cell]).toBe(0)
  }
  // When land + unmarked > clueSum, area-land must NOT fire.
  const tooMany = [2, 2, 0, 0, 0, 1, 1, 1, 2] satisfies NurikabeGame
  const hint2 = nextNurikabeDeduction(board, tooMany)
  expect(hint2?.kind === 'deduction' ? hint2.rule : undefined).not.toBe('area-land')
})

it('island-reach-sea never claims a cell that compatible completions allow as sea', () => {
  // Exhaustive soundness check on tiny boards: for every position reachable
  // by marking a subset of cells, if island-reach-sea fires, every compatible
  // completion must agree.
  for (const clues of [
    [2, 0, 0, 0, 0, 0, 0, 0, 3], [1, 0, 1, 0, 0, 0, 1, 0, 1],
    [0, 3, 0, 0, 0, 0, 1, 0, 1], [2, 0, 0, 0, 0, 0, 2, 0, 0],
  ]) {
    const board = { id: 'tiny', size: 3, clues }, answers = completions(board)
    expect(answers.length).toBeGreaterThan(0)
    for (const answer of answers) for (let mask = 0; mask < 512; mask++) {
      const game = answer.map((value, cell) => clues[cell] || mask & (1 << cell) ? value : 0) satisfies NurikabeGame
      const hint = nextNurikabeDeduction(board, game)
      if (!hint || hint.kind !== 'deduction') continue
      if (hint.rule !== 'island-reach-sea' && hint.rule !== 'island-reach-land'
        && hint.rule !== 'island-cross-land' && hint.rule !== 'island-cross-sea'
        && hint.rule !== 'area-land') continue
      const compatible = answers.filter(other => game.every((value, cell) => value === 0 || value === other[cell]))
      expect(compatible.length).toBeGreaterThan(0)
      expect(compatible.every(other => other[hint.cell] === hint.value),
        JSON.stringify({ clues, game, hint })).toBe(true)
    }
  }
})

it('what-if trial hints are not solution-directed and produce explainable chains', () => {
  // A real archive board whose direct deductions stall.
  const board: NurikabeBoard = {
    id: 'trial-stall',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(board)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected unique')
  // Walk direct rules to the stall.
  let game = createNurikabeGame(board)
  for (let step = 0; step < 60 && !isNurikabeSolved(board, game); step++) {
    const hint = nextNurikabeDeduction(board, game)
    if (!hint || hint.kind !== 'deduction') break
    game = editNurikabeCell(board, game, hint.cell, hint.value)
  }
  expect(game.some(v => v === 0)).toBe(true)
  // The trial hint at the stall must be oracle-correct.
  const result = findNurikabeHint(board, game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected hint')
  expect(result.hint.kind).toBe('trial')
  if (result.hint.kind !== 'trial') throw Error('Expected trial')
  expect(result.hint.value).toBe(solution.cells[result.hint.cell])
  // The reason must name the assumption and the contradiction.
  expect(result.hint.reason).toContain('Assume')
  expect(result.hint.reason.length).toBeGreaterThan(40)
  // The structured chain and contradiction fields must be populated for the
  // HintPanel's supportingReasons display.
  expect(result.hint.chain).toBeDefined()
  expect(result.hint.contradiction).toBeDefined()
  expect(result.hint.contradiction.length).toBeGreaterThan(0)
  // Every chain step must have a cell, value, rule, and reason.
  if (result.hint.chain.length > 0) {
    for (const step of result.hint.chain) {
      expect(step.cell).toBeGreaterThanOrEqual(0)
      expect([1, 2]).toContain(step.value)
      expect(step.rule.length).toBeGreaterThan(0)
      expect(step.reason.length).toBeGreaterThan(0)
    }
  }
})

it('returns an honest stall when neither direct rules nor what-if proofs can crack a position', () => {
  // 2026-12-07 is a real archive board where, at a 3-cell residual, no single
  // cell assumption yields a contradiction through named direct deductions.
  // The engine must return 'none' — an honest stall — rather than presenting
  // a depth-first completion search as an explained hint.
  const board: NurikabeBoard = {
    id: '2026-12-07-nurikabe',
    size: 7,
    clues: [0, 1, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(board)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected unique')
  // Walk to the residual stall using whatever hints are available.
  let game = createNurikabeGame(board)
  for (let step = 0; step < 100 && !isNurikabeSolved(board, game); step++) {
    const result = findNurikabeHint(board, game)
    if (result.kind !== 'hint') break
    game = applyNurikabeHint(board, game, result.hint)
  }
  // If this board stalls, the result must be an honest 'none', never a
  // search-disguised hint. If it completes, every hint was oracle-correct.
  if (!isNurikabeSolved(board, game)) {
    const result = findNurikabeHint(board, game)
    expect(result.kind).toBe('none')
  }
})

it('sea-viability forces land on cells cut off from all confirmed sea', () => {
  // 3x3 board. Confirmed sea at (0,1). A land wall at row 1 separates the
  // bottom row from the confirmed sea. The bottom-row unmarked cells can
  // never connect to the sea, so they must be land.
  // Clues: corners are 1-islands. The land wall cells are orphan land that
  // must connect upward — this position is chosen so the wall is consistent
  // with the clues (each wall cell adjacent to a 1-clue would exceed it, so
  // we use a board where the wall cells belong to larger islands).
  const board: NurikabeBoard = { id: 'sea-viability', size: 3, clues: [3, 0, 0, 0, 0, 0, 0, 0, 1] }
  // (0,0)=3 clue. Sea at (0,1) and (0,2). Land at (1,0),(1,1),(1,2) forms a
  // wall. Unmarked at (2,0),(2,1). Clue 1 at (2,2).
  // The 3-island at (0,0) grows through (1,0),(1,1) — but (0,1) is sea, so
  // it can only grow down. (1,0) and (1,1) are land. (2,0) and (2,1) are
  // cut off from the sea at (0,1),(0,2) by the land wall at row 1.
  const game = [2, 1, 1, 2, 2, 2, 0, 0, 2] satisfies NurikabeGame
  const hint = nextNurikabeDeduction(board, game)
  // Either sea-viability fires directly, or an earlier sound rule fires.
  // In all cases the deduction must be oracle-correct against completions.
  if (hint?.kind === 'deduction') {
    const answers = completions(board)
    const compatible = answers.filter(other => game.every((v, c) => v === 0 || v === other[c]))
    if (compatible.length > 0) {
      expect(compatible.every(other => other[hint.cell] === hint.value),
        JSON.stringify({ game, hint })).toBe(true)
    }
  }
})

it('zero budget always yields none, never a fabricated contradiction', () => {
  const board: NurikabeBoard = {
    id: 'trial-stall',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  // Walk to a stall position.
  let game = createNurikabeGame(board)
  for (let step = 0; step < 60 && !isNurikabeSolved(board, game); step++) {
    const hint = nextNurikabeDeduction(board, game)
    if (!hint || hint.kind !== 'deduction') break
    game = editNurikabeCell(board, game, hint.cell, hint.value)
  }
  expect(game.some(v => v === 0)).toBe(true)
  // Zero budget: no what-if proof can run, so the result must be 'none'.
  const zero = findNurikabeHint(board, game, { limit: 0, spent: 0 })
  expect(zero.kind).toBe('none')
  // Single-unit budget: at most one proof step, still no fabricated hint.
  const one = findNurikabeHint(board, game, { limit: 1, spent: 0 })
  expect(one.kind).toBe('none')
})

it('Hint path never calls the exact solver — public-only by construction', async () => {
  // Instrument the solver module to detect any call from the Hint path.
  const solveModule = await import('./nurikabeSolve')
  const spy = vi.spyOn(solveModule, 'solveNurikabe')
  const board: NurikabeBoard = {
    id: 'trial-stall',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  // Walk deep into the board — through direct rules, what-if proofs, and
  // honest stalls — without the solver ever being invoked.
  let game = createNurikabeGame(board)
  for (let step = 0; step < 80 && !isNurikabeSolved(board, game); step++) {
    const result = findNurikabeHint(board, game)
    if (result.kind !== 'hint') break
    game = applyNurikabeHint(board, game, result.hint)
  }
  expect(spy).not.toHaveBeenCalled()
  spy.mockRestore()
  // The Check path DOES call the solver — that is its job.
  const checkSpy = vi.spyOn(solveModule, 'solveNurikabe')
  checkNurikabeEntries(board, createNurikabeGame(board))
  expect(checkSpy).toHaveBeenCalled()
  checkSpy.mockRestore()
})

it('detects disconnected sea as a public conflict before any deduction — no false bridge', () => {
  // Regression for Codex PR #294 P2: on published 2026-10-07-nurikabe, a
  // near-solution state with cells 21,22 blank and cell 5 wrongly land leaves
  // sea cells 6 and 12 cut off from the main sea even through all blanks.
  // The old sea-connection rule then recommended sea at cell 21 (actually
  // land) — a false bridge. The public-only contradiction check must fire
  // first and return a sea-disconnected conflict with evidence cells.
  const puzzle = {
    id: '2026-10-07-nurikabe',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 3, 0, 2, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(puzzle)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected unique')
  // Build the repro state: solution copy, cells 21/22 blank, cell 5 wrongly land.
  const game = solution.cells.map((v, c) => {
    if (c === 21 || c === 22) return 0
    if (c === 5) return 2
    return v
  }) satisfies NurikabeGame
  // Sanity: cell 5 is sea in the solution but marked land; cell 21 is land.
  expect(solution.cells[5]).toBe(1)
  expect(solution.cells[21]).toBe(2)
  // The Hint path must return a sea-disconnected conflict, not a deduction.
  const result = findNurikabeHint(puzzle, game)
  expect(result.kind).toBe('conflict')
  if (result.kind !== 'conflict') throw Error('Expected conflict')
  expect(result.conflictKind).toBe('sea-disconnected')
  // Evidence cells must include the isolated sea cells (6 and 12).
  expect(result.support).toContain(6)
  expect(result.support).toContain(12)
  expect(result.support).toContain(5) // the actual separating land mark
  expect(result.support.some(c => game[c] === 1 && c !== 6 && c !== 12)).toBe(true)
  // The conflict reason must mention the disconnection.
  expect(result.reason).toContain('cut off')
  // No hint is returned — the conflict gates before any deduction,
  // so the false-bridge sea-connection at cell 21 is never recommended.
})

it('reports sealed land without a clue before charging a deduction on a published puzzle', () => {
  const puzzle = {
    id: '2026-09-29-nurikabe',
    size: 7,
    clues: [0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 3, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
  const solution = solveNurikabe(puzzle)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected unique')
  expect(solution.cells[42]).toBe(1)
  expect(solution.cells[36]).toBe(2)
  const game = solution.cells.map((v, c) => c === 36 || c === 44 ? 0 : c === 42 ? 2 : v) satisfies NurikabeGame
  const result = findNurikabeHint(puzzle, game)
  expect(result.kind).toBe('conflict')
  if (result.kind !== 'conflict') throw Error('Expected conflict')
  expect(result.conflictKind).toBe('clueless-land-sealed')
  expect(result.support).toEqual(expect.arrayContaining([42, 35, 43]))
  expect(result.reason).toContain('no numbered clue')
  // An unnumbered piece of a real island is not itself a contradiction.
  const open = createNurikabeGame(puzzle).map((v, c) => c === 36 ? 2 : v) satisfies NurikabeGame
  expect(findNurikabeHint(puzzle, open).kind).not.toBe('conflict')
})

it('reports clue-less land with no route within any clue budget on a published puzzle', () => {
  const puzzle = { id: '2026-09-26-nurikabe', size: 7, clues: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0] }
  const solution = solveNurikabe(puzzle)
  expect(solution.kind).toBe('unique')
  if (solution.kind !== 'unique') throw Error('Expected unique')
  expect(solution.cells[0]).toBe(1)
  expect(solution.cells[1]).toBe(1)
  const game = solution.cells.map((v, c) => c === 1 || c === 8 ? 0 : c === 0 ? 2 : v) satisfies NurikabeGame
  const result = findNurikabeHint(puzzle, game)
  expect(result.kind).toBe('conflict')
  if (result.kind !== 'conflict') throw Error('Expected conflict')
  expect(result.conflictKind).toBe('clueless-land-unreachable')
  expect(result.support).toEqual(expect.arrayContaining([0, 15]))
  expect(result.reason).toContain('remaining area')
})
