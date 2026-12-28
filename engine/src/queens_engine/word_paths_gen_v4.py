"""Isolated version 4 construction: v3 board shape with rarity-guided word selection.

Not registered in the rulebook, not in the schema, not activated for daily
publication. This module exists to prove a quality hypothesis with bounded
experiments; activating it requires a schema enum extension, rulebook
registration, and a new conformance batch.

## Feasibility findings (bounded experiments, 2026-12-28)

**A 6x6 board with fewer than 11 blockers is mathematically impossible under
the current schema.** The schema caps `wordLengths` at 5 distinct values from
{3,4,5,6,7}, so the maximum letter count is 3+4+5+6+7 = 25. On a 6x6 = 36
cell board that forces at least 36 - 25 = 11 blockers. Reducing blockers
further requires a schema change (more lengths, duplicate lengths, or a
wider length range), which would alter the shared contract.

**A 5x5 full board (0 blockers) with lengths (3,4,5,6,7) = 25 is feasible**
but produced more alternative paths (avg 40.9) than v3 6x6 (avg 29.8) with
naive random word selection, because zero blockers means more contiguous
letter sequences form accidental words.

**Rarity-guided word selection improves both formats substantially.**
Prefers words containing rare letters (Q, X, Z, J, K, V, W, Y, F, B) which
are less likely to participate in alternative vocabulary paths. With this:

| Format              | Selection | Avg paths | Min | Max | Success | Avg time |
|---------------------|-----------|-----------|-----|-----|---------|----------|
| 6x6 (11 blockers)   | random    | 29.8      | 15  | 45  | 15/15   | 0.069s   |
| 6x6 (11 blockers)   | rarity    | 20.2      | 8   | 25  | 15/15   | 0.104s   |
| 5x5 full (0 block.) | random    | 40.9      | 32  | 50  | 15/15   | 0.398s   |
| 5x5 full (0 block.) | rarity    | 22.5      | 13  | 25  | 15/15   | 0.457s   |

This v4 keeps the v3 6x6 shape (no schema change needed) and applies
rarity-guided selection with best-of-N candidate filtering per route.

## Algorithm

1. Draw a random self-avoiding walk covering `sum(WORD_LENGTHS)` cells.
2. For each of several word-assignment attempts on that route:
   a. Order lengths randomly, pick each word from the top-N rarest
      candidates of its length (deterministic under the seeded PRNG).
   b. Reject if total legal paths exceed `MAX_LEGAL_PATHS`.
   c. Reject unless exactly one exact cover exists against the full
      v3 acceptance vocabulary.
3. Return the candidate with the fewest total paths across all attempts.

Keep this recipe unchanged for replay; editorial changes need a new version.
"""

from __future__ import annotations

from typing import Final

from .generator import MAX_SEED
from .prng import Prng
from .word_paths import (
    SearchBudget,
    WordGrid,
    WordGridError,
    count_solutions,
    v3_answer_vocabulary,
    v3_vocabulary,
    validate_vocabulary,
    vocabulary_paths,
)

SIDE: Final = 6
WORD_LENGTHS: Final = (3, 4, 5, 6, 7)
MAX_LEGAL_PATHS: Final = 50
MAX_ATTEMPTS: Final = 20
WORD_COMBOS_PER_ROUTE: Final = 5
"""How many distinct word assignments to try on each route before moving on."""
TOP_RARITY_CANDIDATES: Final = 20
"""Pick each word from the top-N rarest of its length pool."""
TARGET_PATH_COUNT: Final = 25
"""Stop early when a candidate at or below this path count is found."""

# Letters that rarely appear in alternative vocabulary paths. Words rich in
# these letters constrain the board more tightly, reducing false-word noise.
_RARITY_WEIGHTS: Final = {
    "Q": 10,
    "X": 10,
    "Z": 10,
    "J": 8,
    "K": 8,
    "V": 6,
    "W": 6,
    "Y": 5,
    "F": 4,
    "B": 4,
    "P": 3,
    "G": 3,
}


class WordGenerationError(ValueError):
    """No proven unique board was constructed under the requested policy."""


def rarity_score(word: str) -> int:
    """Higher score = rarer letters = fewer alternative paths likely."""
    return sum(_RARITY_WEIGHTS.get(letter, 0) for letter in word)


def _route(rng: Prng, budget: SearchBudget) -> tuple[int, ...]:
    needed = sum(WORD_LENGTHS)

    def walk(path: tuple[int, ...]) -> tuple[int, ...] | None:
        budget.step()
        if len(path) == needed:
            return path
        row, col = divmod(path[-1], SIDE)
        neighbours = [
            r * SIDE + c
            for r, c in ((row - 1, col), (row, col + 1), (row + 1, col), (row, col - 1))
            if 0 <= r < SIDE and 0 <= c < SIDE and r * SIDE + c not in path
        ]
        for cell in rng.shuffled(neighbours):
            result = walk((*path, cell))
            if result is not None:
                return result
        return None

    route = walk((rng.below(SIDE * SIDE),))
    if route is None:
        raise WordGenerationError("no placement route found")
    return route


def _rarity_sorted_pools(
    answers: tuple[str, ...],
) -> dict[int, tuple[str, ...]]:
    """Sort each length pool by rarity (descending), then alphabetically."""
    pools: dict[int, tuple[str, ...]] = {}
    for length in WORD_LENGTHS:
        words = [w for w in answers if len(w) == length]
        if not words:
            raise WordGenerationError(f"vocabulary needs a word for length {length}")
        words.sort(key=lambda w: (-rarity_score(w), w))
        pools[length] = tuple(words)
    return pools


def _assign_words(rng: Prng, route: tuple[int, ...], pools: dict[int, tuple[str, ...]]) -> WordGrid:
    """Place rarity-guided words along the route, one per length slot."""
    letters: list[str | None] = [None] * (SIDE * SIDE)
    offset = 0
    for index in rng.shuffled(list(range(len(WORD_LENGTHS)))):
        length = WORD_LENGTHS[index]
        options = pools[length]
        pick_from = min(len(options), TOP_RARITY_CANDIDATES)
        word = options[rng.below(pick_from)]
        for cell, letter in zip(route[offset : offset + length], word, strict=True):
            letters[cell] = letter
        offset += length
    return WordGrid(SIDE, SIDE, tuple(letters), WORD_LENGTHS, vocabulary_version=3)


def generate_grid(*, seed: int, budget: SearchBudget, max_attempts: int = MAX_ATTEMPTS) -> WordGrid:
    """Generate a 6x6 board with rarity-guided word selection.

    Uses the frozen v3 answer and acceptance vocabularies. Returns a grid
    with `vocabulary_version=3` (same vocabulary as v3); the generator
    version is tracked separately by the caller.
    """
    if type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise WordGridError("seed must be an unsigned 32-bit integer")
    if type(max_attempts) is not int or max_attempts <= 0:
        raise WordGridError("max_attempts must be a positive integer")

    answers = v3_answer_vocabulary()
    accepted = v3_vocabulary()
    validate_vocabulary(answers)
    pools = _rarity_sorted_pools(answers)

    rng = Prng(seed)
    best_grid: WordGrid | None = None
    best_path_count = MAX_LEGAL_PATHS + 1

    for _ in range(max_attempts):
        try:
            route = _route(rng, budget)
        except WordGenerationError:
            continue

        for _ in range(WORD_COMBOS_PER_ROUTE):
            grid = _assign_words(rng, route, pools)
            paths = vocabulary_paths(grid, accepted, budget=budget)
            if len(paths) > MAX_LEGAL_PATHS:
                continue
            if count_solutions(grid, accepted, limit=2, budget=budget) != 1:
                continue
            if len(paths) < best_path_count:
                best_grid = grid
                best_path_count = len(paths)
                if best_path_count <= TARGET_PATH_COUNT:
                    return grid

    if best_grid is not None:
        return best_grid
    raise WordGenerationError(f"no unique board within {max_attempts} attempts")
