// Numeric links belong to the original V3 picker. Experimental IDs never name a daily puzzle.
export const experimentalWordBoards = {
  'v4-sixes': 'All sixes',
  'v4-pairs': 'Long pairs',
  'v4-shorts': 'Short words',
  'v4-mix': 'Mixed lengths',
}

export type WordPreviewBoard = number | keyof typeof experimentalWordBoards

export function isExperimentalWordBoard(id: string): id is keyof typeof experimentalWordBoards {
  return Object.hasOwn(experimentalWordBoards, id)
}
