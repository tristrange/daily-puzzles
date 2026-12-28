"""Isolated v4 generator: fully-covered 6x6 board with multiset word lengths.

Not registered in the rulebook, not in the schema, not activated. Uses the
multiset-aware solver from `word_paths_multiset.py` and the frozen v3
vocabularies. No existing files are modified.

## Design

- **Board**: 6x6, fully covered (36 letters, 0 blockers)
- **Lengths**: multiset with repetitions, e.g. (5,5,5,5,5,5,6) or (6,6,6,6,6,6)
- **Vocabulary**: frozen v3 answer pool (1,176 familiar words) for construction,
  full v3 acceptance (28,453 words) for uniqueness proof
- **Route**: boustrophedon (snake) Hamiltonian path with random dihedral
  transformation and optional reversal — guarantees full coverage instantly
- **Words**: distinct, drawn randomly from the answer pool per length
- **Uniqueness**: proven against the full acceptance vocabulary using
  `count_unique_covers` (deduplicates same-length slot permutations)

## Feasibility (20 seeds per multiset)

| Lengths              | Success | Avg paths | Avg time |
|----------------------|---------|-----------|----------|
| (6,6,6,6,6,6)        | 20/20   | 12.6      | 0.004s   |
| (5,5,5,5,5,5,6)      | 20/20   | 24.5      | 0.020s   |
| (4,4,5,5,6,6,6)      | 20/20   | 46.9      | 0.605s   |

All solution words are from the v1 familiar vocabulary (100%).

## vNext schema contract (prospective)

The current schema constrains `wordLengths` to `uniqueItems: true,
maxItems: 5`. A vNext version would need a conditional schema branch:

```json
{
  "if": {
    "properties": { "type": { "const": "word-paths" },
                    "generatorVersion": { "const": 4 } },
    "required": ["type", "generatorVersion"]
  },
  "then": {
    "properties": {
      "board": {
        "properties": {
          "wordLengths": {
            "type": "array", "minItems": 1, "maxItems": 12,
            "uniqueItems": false,
            "items": { "type": "integer", "minimum": 3, "maximum": 7 }
          }
        }
      }
    }
  }
}
```

Old versions (1, 2, 3) keep their existing constraints unchanged. The
`WordGrid` dataclass and TypeScript equivalent would need version-gated
relaxation of the distinct-lengths constraint.

## Known gaps

- **Teaching hints**: the TypeScript `findWordTeachHint` assumes distinct
  lengths (filters remaining slots by length identity). Duplicate lengths
  would require updates to slot tracking and candidate enumeration.
- **App rendering**: the TypeScript `WordGrid` class enforces distinct
  lengths. Version-gated relaxation needed.
- **Solver integration**: the shared Python solver (`iter_solutions`)
  groups by length into a dict; multiset support requires the deduplication
  approach from `word_paths_multiset.py`.
"""

from __future__ import annotations

from typing import Final

from .generator import MAX_SEED
from .prng import Prng
from .word_paths import SearchBudget, WordGridError, v3_answer_vocabulary, v3_vocabulary
from .word_paths_multiset import (
    MultiGrid,
    MultiGridError,
    count_unique_covers,
    enumerate_paths,
)

SIDE: Final = 6
CELLS: Final = SIDE * SIDE

# Default multiset: six 5-letter words and one 6-letter word.
# Balances path count (avg 24.5), generation speed (avg 0.020s),
# and length variety. All 20/20 seeds produced unique solutions.
DEFAULT_LENGTHS: Final = (5, 5, 5, 5, 5, 5, 6)

MAX_ATTEMPTS: Final = 30
MAX_LEGAL_PATHS: Final = 80


class WordGenerationError(ValueError):
    """No proven unique board was constructed under the requested policy."""


def _snake_path(side: int) -> tuple[int, ...]:
    """Boustrophedon Hamiltonian path covering every cell."""
    path: list[int] = []
    for row in range(side):
        cols = range(side) if row % 2 == 0 else range(side - 1, -1, -1)
        path.extend(row * side + col for col in cols)
    return tuple(path)


def _transform_path(path: tuple[int, ...], side: int, transform: int) -> tuple[int, ...]:
    """Apply one of 8 dihedral transformations (rotations + reflections)."""
    result: list[int] = []
    for cell in path:
        row, col = divmod(cell, side)
        transforms = (
            (row, col),
            (col, side - 1 - row),
            (side - 1 - row, side - 1 - col),
            (side - 1 - col, row),
            (row, side - 1 - col),
            (side - 1 - row, col),
            (col, row),
            (side - 1 - col, side - 1 - row),
        )
        r, c = transforms[transform]
        result.append(r * side + c)
    return tuple(result)


def _random_hamiltonian_path(rng: Prng, side: int) -> tuple[int, ...]:
    """Snake path + random dihedral transform + optional reversal."""
    path = _transform_path(_snake_path(side), side, rng.below(8))
    if rng.below(2):
        path = tuple(reversed(path))
    return path


def generate_grid(
    *,
    seed: int,
    budget: SearchBudget,
    lengths: tuple[int, ...] = DEFAULT_LENGTHS,
    max_attempts: int = MAX_ATTEMPTS,
) -> MultiGrid:
    """Generate a fully-covered 6x6 board with multiset word lengths.

    Uses the frozen v3 answer pool for construction and the full v3
    acceptance vocabulary for uniqueness proof. Returns a `MultiGrid`
    (not a `WordGrid`) since lengths may contain duplicates.
    """
    if type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise WordGridError("seed must be an unsigned 32-bit integer")
    if type(max_attempts) is not int or max_attempts <= 0:
        raise WordGridError("max_attempts must be a positive integer")
    if sum(lengths) != CELLS:
        raise MultiGridError(f"lengths {lengths} sum to {sum(lengths)}, expected {CELLS}")

    answers = v3_answer_vocabulary()
    accepted = v3_vocabulary()

    by_length: dict[int, tuple[str, ...]] = {}
    for length in set(lengths):
        words = tuple(sorted(w for w in answers if len(w) == length))
        if not words:
            raise WordGenerationError(f"no {length}-letter answers in vocabulary")
        by_length[length] = words

    rng = Prng(seed)
    all_letters_mask = (1 << CELLS) - 1

    for _ in range(max_attempts):
        route = _random_hamiltonian_path(rng, SIDE)

        letters: list[str | None] = [None] * CELLS
        offset = 0
        used_words: set[str] = set()
        ok = True
        for slot_idx in rng.shuffled(list(range(len(lengths)))):
            length = lengths[slot_idx]
            options = [w for w in by_length[length] if w not in used_words]
            if not options:
                ok = False
                break
            word = options[rng.below(len(options))]
            used_words.add(word)
            for cell, letter in zip(route[offset : offset + length], word, strict=True):
                letters[cell] = letter
            offset += length
        if not ok:
            continue

        grid = MultiGrid(SIDE, SIDE, tuple(letters), lengths)

        paths = enumerate_paths(grid, accepted, budget)
        if len(paths) > MAX_LEGAL_PATHS:
            continue

        n_solutions = count_unique_covers(paths, lengths, all_letters_mask, budget, limit=2)
        if n_solutions == 1:
            return grid

    raise WordGenerationError(f"no unique board within {max_attempts} attempts")
