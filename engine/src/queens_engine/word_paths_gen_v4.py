"""Inactive V4 recipe. Only the rulebook returns proof-certified candidates."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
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
CELLS: Final = SIDE * SIDE

DEFAULT_LENGTHS: Final = (4, 4, 5, 5, 6, 6, 6)

MAX_ATTEMPTS: Final = 30
MAX_LEGAL_PATHS: Final = 80
VOCABULARY_VERSION: Final = 4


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
    """Mix a full route with a fixed number of endpoint reconnections."""
    path = _transform_path(_snake_path(side), side, rng.below(8))
    for _ in range(2 * len(path)):
        if rng.below(2):
            path = path[::-1]
        row, col = divmod(path[0], side)
        # Join the endpoint to a nonconsecutive neighbour. Cutting the
        # edge just before that neighbour reverses one prefix, preserving
        # adjacency and visiting every cell once without a search.
        cuts = [
            i
            for i, cell in enumerate(path)
            if i > 1 and abs(row - cell // side) + abs(col - cell % side) == 1
        ]
        cut = cuts[rng.below(len(cuts))]
        path = path[:cut][::-1] + path[cut:]
    return path


def construct_unique_grid(
    *,
    seed: int,
    budget: SearchBudget,
    lengths: tuple[int, ...] = DEFAULT_LENGTHS,
    max_attempts: int = MAX_ATTEMPTS,
) -> WordGrid:
    """Generate a fully-covered 6x6 board with multiset word lengths.

    Returns a WordGrid with vocabulary_version=4 (multiset semantics).
    Uses the frozen v3 answer pool for construction and the full v3
    acceptance vocabulary for uniqueness proof.
    """
    if type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise WordGridError("seed must be an unsigned 32-bit integer")
    if type(max_attempts) is not int or max_attempts <= 0:
        raise WordGridError("max_attempts must be a positive integer")
    if sum(lengths) != CELLS:
        raise WordGridError(f"lengths {lengths} sum to {sum(lengths)}, expected {CELLS}")

    answers = v3_answer_vocabulary()
    accepted = v3_vocabulary()
    validate_vocabulary(answers)

    by_length: dict[int, tuple[str, ...]] = {}
    for length in set(lengths):
        words = tuple(sorted(w for w in answers if len(w) == length))
        if not words:
            raise WordGenerationError(f"no {length}-letter answers in vocabulary")
        by_length[length] = words

    rng = Prng(seed)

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

        grid = WordGrid(SIDE, SIDE, tuple(letters), lengths, vocabulary_version=VOCABULARY_VERSION)

        paths = vocabulary_paths(grid, accepted, budget=budget)
        if len(paths) > MAX_LEGAL_PATHS:
            continue

        if count_solutions(grid, accepted, limit=2, budget=budget) == 1:
            return grid

    raise WordGenerationError(f"no unique board within {max_attempts} attempts")


_CHECKER = Path(__file__).resolve().parents[3] / "app" / "scripts" / "verify-word-hints.mjs"


def public_proof_succeeds(grid: WordGrid) -> bool:
    """Send only public clues. A checker failure is never a certificate or a retry."""
    board = {
        "width": grid.width,
        "height": grid.height,
        "letters": grid.letters,
        "wordLengths": grid.word_lengths,
    }
    try:
        result = subprocess.run(
            ["node", str(_CHECKER)],
            input=json.dumps(board),
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise WordGenerationError(f"V4 proof checker unavailable: {error}") from error
    if result.returncode == 0 and result.stdout.strip() == "solved":
        return True
    if result.returncode == 1 and result.stdout.strip() == "stalled":
        return False
    raise WordGenerationError(f"V4 proof checker failed: {result.stderr.strip()}")


def generate_grid(*, seed: int, budget: SearchBudget) -> WordGrid:
    """Reject the seed if its first unique candidate lacks a complete public proof."""
    grid = construct_unique_grid(seed=seed, budget=budget)
    if not public_proof_succeeds(grid):
        raise WordGenerationError("V4 public hint proof incomplete")
    return grid
