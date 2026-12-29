import catalog from '../data/tents-nurikabe-lessons.json'
import advancedTents from '../data/tents-advanced-lessons.json'
import tentsMatching from '../data/tents-matching-lessons.json'
import advancedNurikabe from '../data/nurikabe-advanced-lessons.json'
import beginnerNurikabe from '../data/nurikabe-beginner-lessons.json'
import beginnerTents from '../data/tents-beginner-lessons.json'
import beginnerTracks from '../data/tracks-beginner-lessons.json'
import tracksLessons from '../data/tracks-lessons.json'
import advancedTracks from '../data/tracks-advanced-lessons.json'
import { isNurikabeGame, type NurikabeBoard, type NurikabeGame } from './nurikabe'
import { isTentsMark, parseTentsBoard, type TentsBoard, type TentsGame } from './tents'
import { TrackGrid } from './tracks'
import { MAYBE, type TracksGame } from './tracksGame'

type Answer = { cell: number; support: number[] }
type Common = { id: string; source: string; axis: string; line: number; exerciseNumber: number; guidance: 'guided' | 'practice'; technique: string; value: 1 | 2 }
export type GridLesson = Common & (
  | { kind: 'nurikabe'; board: NurikabeBoard; state: NurikabeGame; answers: Answer[]; reason?: string; prompt?: string }
  | { kind: 'tents'; board: TentsBoard; state: TentsGame; answers: Answer[]; reason: string; prompt?: string }
  | { kind: 'train-tracks'; board: TrackGrid; state: TracksGame; answers: (Answer & { brush: number })[]; reason: string; prompt: string }
)

export const GRID_TECHNIQUES = {
  nurikabe: [
    { id: 'island-complete', title: 'Surround a finished island', stage: 'Beginner', intro: 'An island that has all its cells is complete. Every cell orthogonally adjacent to it must be sea.' },
    { id: 'sea-square', title: 'Prevent a 2×2 sea pool', stage: 'Beginner', intro: 'Nurikabe forbids a solid 2×2 block of sea. When three cells of a 2×2 square are sea, the fourth must be land.' },
    { id: 'sea', title: 'Keep the sea connected', stage: 'Core', intro: 'The sea must form one connected area. Look for a cell that every possible route between two sea areas must cross.' },
    { id: 'island-shapes', title: 'Overlap island shapes', stage: 'Advanced', intro: 'Compare all shapes that fit an island’s size and its surroundings. A cell in every shape must be land.' },
    { id: 'connect-land', title: 'Connect isolated land', stage: 'Advanced', intro: 'Find which island can reach isolated land, then compare its possible routes to that land.' },
  ],
  tents: [
    { id: 'forced-tent', title: 'Place a tree’s only tent', stage: 'Beginner', intro: 'A tree whose neighbouring cells are almost all ruled out has only one place left for its tent. Put it there.' },
    { id: 'line-complete', title: 'Grass a completed line', stage: 'Beginner', intro: 'A row or column that already holds all its tents cannot take another. Every remaining unknown cell in that line is grass.' },
    { id: 'protect', title: 'Protect a tree’s options', stage: 'Advanced', intro: 'A tent cannot touch another tent. Look for a placement that would block every remaining tent position for a tree.' },
    { id: 'line', title: 'Reserve space for trees', stage: 'Advanced', intro: 'Trees whose remaining tent positions all lie in one line reserve space in that line.' },
    { id: 'arrangements', title: 'Compare line arrangements', stage: 'Core', intro: 'List the possible tent arrangements in a row or column. A cell used in every arrangement must contain a tent.' },
    { id: 'matching', title: 'Pair competing trees', stage: 'Advanced', intro: 'Several trees can share tent positions. Compare ways to give each tree its own tent without any tents touching.' },
    { id: 'matching-count', title: 'Combine tree pairings and counts', stage: 'Advanced', intro: 'Use a row or column limit to rule out tree pairings, then look for a cell decided by the remaining possibilities.' },
  ],
  'train-tracks': [
    { id: 'piece-connection', title: 'Connect a placed piece', stage: 'Beginner', intro: 'Every end of a placed track must be met in the finished route. An open end of a fixed piece directly forces the cell it faces to contain track.' },
    { id: 'line-full', title: 'Cross out a full line', stage: 'Beginner', intro: 'A row or column that already holds all its track cells cannot take another. Every remaining blank cell in that line must be empty.' },
    { id: 'corridor', title: 'Find a necessary route', stage: 'Core', intro: 'Two known tracks must belong to one route. Look for cells that every possible connection between them has to use.' },
    { id: 'counts', title: 'Combine counts and connections', stage: 'Core', intro: 'A full row or column closes its remaining cells. Use that restriction to find where the route must pass.' },
    { id: 'loop', title: 'Avoid closing a loop', stage: 'Core', intro: 'Two open ends of the same track segment cannot join each other before the route reaches both edge ends.' },
    { id: 'edges', title: 'Combine edges, counts and connections', stage: 'Core', intro: 'A track cannot leave the board except at the two line ends. Use that, a row or column count, and the connections each track needs to decide a cell.' },
    { id: 'line-pattern', title: 'Compare line arrangements', stage: 'Advanced', intro: 'Combine a row or column count with its track connections. A cell used in every possible arrangement must contain track; one used in none must be empty.' },
    { id: 'contradiction', title: 'Rule out a possibility', stage: 'Advanced', intro: 'Temporarily consider one of two possibilities. If its consequences break a rule, the other must be correct.' },
  ],
} as const satisfies Record<GridLesson['kind'], readonly { id: string; title: string; stage: string; intro: string }[]>

export const GRID_LESSONS: GridLesson[] = beginnerNurikabe.map((exercise, index): GridLesson => {
  const board: NurikabeBoard = exercise.board
  if (!isNurikabeGame(board, exercise.state)) throw Error(`Invalid lesson state: ${exercise.id}`)
  if (exercise.value !== 1 && exercise.value !== 2) throw Error(`Invalid lesson value: ${exercise.id}`)
  return { kind: 'nurikabe', id: exercise.id, source: exercise.source, board, state: exercise.state,
    technique: exercise.technique, value: exercise.value, axis: exercise.axis, line: exercise.line,
    answers: exercise.answers, prompt: exercise.prompt, reason: exercise.reason,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
}).concat(beginnerTents.map((exercise, index): GridLesson => {
  const board = parseTentsBoard(exercise.board)
  if (exercise.state.length !== board.size ** 2 || !exercise.state.every(isTentsMark)
    || board.trees.some(cell => exercise.state[cell] !== 0)) throw Error(`Invalid lesson state: ${exercise.id}`)
  if (exercise.value !== 1 && exercise.value !== 2) throw Error(`Invalid lesson value: ${exercise.id}`)
  return { kind: 'tents', id: exercise.id, source: exercise.source, board, state: exercise.state,
    technique: exercise.technique, value: exercise.value, axis: exercise.axis, line: exercise.line,
    answers: exercise.answers, prompt: exercise.prompt, reason: exercise.reason,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})).concat(beginnerTracks.map((exercise, index): GridLesson => {
  const raw = exercise.board
  const board = new TrackGrid(raw.width, raw.height, raw.rowClues, raw.colClues, raw.givens)
  if (exercise.pieces.length !== board.cellCount || exercise.pieces.some((piece, cell) => !Number.isInteger(piece) || piece < 0 || piece > MAYBE || (board.givens[cell] !== 0 && piece !== board.givens[cell]))) throw Error(`Invalid lesson state: ${exercise.id}`)
  return { kind: 'train-tracks', id: exercise.id, source: exercise.source, board, state: { grid: board, pieces: exercise.pieces },
    technique: exercise.technique, value: 1, axis: exercise.axis, line: exercise.line, answers: exercise.answers,
    prompt: exercise.prompt, reason: exercise.reason, exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})).concat(catalog.map((exercise, index): GridLesson => {
  const common: Common = { id: exercise.id, source: exercise.source, axis: exercise.axis, line: exercise.line,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice',
    technique: exercise.game === 'nurikabe' ? 'sea' : 'arrangements', value: 1 }
  if (exercise.game === 'nurikabe' && 'clues' in exercise.board && Array.isArray(exercise.board.clues)) {
    const board: NurikabeBoard = { id: exercise.board.id, size: exercise.board.size, clues: exercise.board.clues }
    if (!isNurikabeGame(board, exercise.state)) throw Error(`Invalid lesson state: ${exercise.id}`)
    return { ...common, kind: 'nurikabe', board, state: exercise.state, answers: exercise.answers }
  }
  if (exercise.game === 'tents' && typeof exercise.reason === 'string') {
    const board = parseTentsBoard(exercise.board)
    if (exercise.state.length !== board.size ** 2 || !exercise.state.every(isTentsMark)
      || board.trees.some(cell => exercise.state[cell] !== 0)) throw Error(`Invalid lesson state: ${exercise.id}`)
    return { ...common, kind: 'tents', board, state: exercise.state, answers: exercise.answers, reason: exercise.reason }
  }
  throw Error(`Unknown lesson: ${exercise.id}`)
}).concat(advancedTents.map((exercise, index): GridLesson => {
  const board = parseTentsBoard(exercise.board)
  if (exercise.state.length !== board.size ** 2 || !exercise.state.every(isTentsMark)
    || board.trees.some(cell => exercise.state[cell] !== 0)) throw Error(`Invalid lesson state: ${exercise.id}`)
  return { kind: 'tents', id: exercise.id, source: exercise.source, board, state: exercise.state,
    technique: exercise.technique, value: 2, axis: exercise.axis, line: exercise.line,
    answers: exercise.answers, prompt: exercise.prompt, reason: exercise.reason,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})).concat(tentsMatching.map((exercise, index): GridLesson => {
  const board = parseTentsBoard(exercise.board)
  if ((exercise.value !== 1 && exercise.value !== 2) || exercise.state.length !== board.size ** 2 || !exercise.state.every(isTentsMark)
    || board.trees.some(cell => exercise.state[cell] !== 0)) throw Error(`Invalid lesson state: ${exercise.id}`)
  return { kind: 'tents', id: exercise.id, source: board.id, board, state: exercise.state,
    technique: exercise.technique, value: exercise.value, axis: exercise.axis, line: exercise.line,
    answers: exercise.answers, prompt: exercise.prompt, reason: exercise.reason,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})).concat(advancedNurikabe.map((exercise, index): GridLesson => {
  const board: NurikabeBoard = exercise.board
  if (!isNurikabeGame(board, exercise.state)) throw Error(`Invalid lesson state: ${exercise.id}`)
  return { kind: 'nurikabe', id: exercise.id, source: exercise.source, board, state: exercise.state,
    technique: exercise.technique, value: 2, axis: exercise.axis, line: exercise.line,
    answers: exercise.answers, prompt: exercise.prompt, reason: exercise.reason,
    exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})).concat([...tracksLessons, ...advancedTracks].map((exercise, index): GridLesson => {
  const raw = exercise.board
  const board = new TrackGrid(raw.width, raw.height, raw.rowClues, raw.colClues, raw.givens)
  if (exercise.pieces.length !== board.cellCount || exercise.pieces.some((piece, cell) => !Number.isInteger(piece) || piece < 0 || piece > MAYBE || (board.givens[cell] !== 0 && piece !== board.givens[cell]))) throw Error(`Invalid lesson state: ${exercise.id}`)
  return { kind: 'train-tracks', id: exercise.id, source: exercise.source, board, state: { grid: board, pieces: exercise.pieces },
    technique: exercise.technique, value: 1, axis: 'row', line: 0, answers: exercise.answers,
    prompt: exercise.prompt, reason: exercise.reason, exerciseNumber: index % 3 + 1, guidance: index % 3 === 0 ? 'guided' : 'practice' }
})))
