"""Multiset-aware Word Paths solver: duplicate word lengths on a fully-covered board.

Isolated prototype for a prospective vNext contract. Not registered in the
rulebook, not in the schema, not activated. Existing v1/v2/v3 solvers and
files are untouched.

## Why a separate module

The existing `word_paths.py` solver assumes distinct word lengths: its
`iter_solutions` groups candidate paths by length into a dict, so duplicate
lengths would collapse into one entry and the cover search would not
distinguish slots. The `WordGrid` dataclass also rejects duplicate lengths.

This module provides multiset-aware equivalents without modifying the
existing code. A future schema extension would need corresponding changes
to the shared solver, gated behind a new generator version.

## Cover semantics for duplicate lengths

A cover is a **set** of (word, cell-mask) pairs, not an assignment to
numbered slots. Two same-length slots are indistinguishable: swapping two
words between them produces the same cover. The existing solver overcounts
in this case because it treats slots as ordered. `count_unique_covers`
deduplicates by collecting frozensets of (word, mask) pairs.

## Feasibility evidence (bounded experiments, 2026-12-28)

Fully-covered 6x6 boards (36 letters, 0 blockers) with multiset lengths
from the frozen v3 answer pool (1,176 familiar words) against the full v3
acceptance vocabulary (28,453 words):

| Lengths              | Words | Success | Avg paths | Avg time | v1 familiar |
|----------------------|-------|---------|-----------|----------|-------------|
| (6,6,6,6,6,6)        | 6     | 20/20   | 12.6      | 0.004s   | 100%        |
| (5,5,5,5,5,5,6)      | 7     | 20/20   | 24.5      | 0.020s   | 100%        |
| (4,4,5,5,6,6,6)      | 7     | 20/20   | 46.9      | 0.605s   | 100%        |
| (4,4,4,4,4,4,4,4,4)  | 9     | 19/20   | 26.9      | 0.077s   | 100%        |
| (3,3,3,3,3,3,6,6,6)  | 9     | 15/20   | 38.7      | 2.144s   | 100%        |

Without cover deduplication, every board appears ambiguous (3+ covers)
because same-length slot permutations are overcounted. With deduplication,
unique solutions are common.

All solution words are drawn from the v1 familiar vocabulary (748 words);
no rare-letter forcing is used.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Final

from .word_paths import SearchBudget

MIN_WORD_LENGTH: Final = 3
MAX_WORD_LENGTH: Final = 7
MAX_DIMENSION: Final = 7


class MultiGridError(ValueError):
    """A multiset grid or vocabulary violates the multiset contract."""


@dataclass(frozen=True)
class MultiGrid:
    """Word grid allowing duplicate word lengths (a multiset, not a set).

    Unlike `WordGrid`, `word_lengths` may contain repeated values. The sum
    of lengths must still equal the number of non-blocker cells.
    """

    width: int
    height: int
    letters: tuple[str | None, ...]
    word_lengths: tuple[int, ...]

    def __post_init__(self) -> None:
        object.__setattr__(self, "letters", tuple(self.letters))
        object.__setattr__(self, "word_lengths", tuple(self.word_lengths))
        if not (1 <= self.width <= MAX_DIMENSION and 1 <= self.height <= MAX_DIMENSION):
            raise MultiGridError("dimensions must be integers from 1 to 7")
        if len(self.letters) != self.cell_count:
            raise MultiGridError("letter count must match dimensions")
        if any(
            letter is not None and not (len(letter) == 1 and "A" <= letter <= "Z")
            for letter in self.letters
        ):
            raise MultiGridError("cells must contain one A-Z letter or None")
        if not self.word_lengths:
            raise MultiGridError("word lengths must be nonempty")
        if any(not MIN_WORD_LENGTH <= n <= MAX_WORD_LENGTH for n in self.word_lengths):
            raise MultiGridError("word lengths must be integers from 3 to 7")
        if sum(self.word_lengths) != sum(letter is not None for letter in self.letters):
            raise MultiGridError("word lengths must cover every letter exactly once")

    @property
    def cell_count(self) -> int:
        return self.width * self.height

    def neighbours(self, cell: int) -> tuple[int, ...]:
        row, col = divmod(cell, self.width)
        return tuple(
            r * self.width + c
            for r, c in ((row - 1, col), (row, col + 1), (row + 1, col), (row, col - 1))
            if 0 <= r < self.height and 0 <= c < self.width
        )


@dataclass(frozen=True)
class MultiPath:
    """A word traced along adjacent cells. Same semantics as `WordPath`."""

    word: str
    cells: tuple[int, ...]

    @property
    def mask(self) -> int:
        return sum(1 << cell for cell in self.cells)


def enumerate_paths(
    grid: MultiGrid,
    vocabulary: tuple[str, ...],
    budget: SearchBudget,
) -> tuple[MultiPath, ...]:
    """Enumerate all legal word paths. Same algorithm as `vocabulary_paths`."""
    allowed = {word for word in vocabulary if len(word) in grid.word_lengths}
    prefixes = {word[:length] for word in allowed for length in range(1, len(word) + 1)}
    found: dict[tuple[str, int], tuple[int, ...]] = {}
    max_len = max(grid.word_lengths)

    def walk(cell: int, prefix: str, path: tuple[int, ...], used: int) -> None:
        budget.step()
        letter = grid.letters[cell]
        if letter is None:
            return
        word = prefix + letter
        if word not in prefixes:
            return
        path = (*path, cell)
        used |= 1 << cell
        if word in allowed:
            key = (word, used)
            if key not in found or path < found[key]:
                found[key] = path
        if len(word) < max_len:
            for other in grid.neighbours(cell):
                if not used & (1 << other) and grid.letters[other] is not None:
                    walk(other, word, path, used)

    for cell, letter in enumerate(grid.letters):
        if letter is not None:
            walk(cell, "", (), 0)
    return tuple(
        sorted(
            (MultiPath(word, cells) for (word, _), cells in found.items()),
            key=lambda p: (len(p.word), p.word, p.cells),
        )
    )


def count_unique_covers(
    paths: tuple[MultiPath, ...],
    word_lengths: tuple[int, ...],
    all_letters_mask: int,
    budget: SearchBudget,
    limit: int = 2,
) -> int:
    """Count DISTINCT exact covers, deduplicating same-length slot permutations.

    A cover is a frozenset of (word, mask) pairs. For each length L appearing
    k times in the multiset, we pick k disjoint paths of length L with
    distinct words, using combination ordering (increasing candidate index)
    so each set is generated exactly once.

    Returns min(count, limit). Budget exhaustion raises WordSearchLimitError.
    """
    by_length: dict[int, list[MultiPath]] = {}
    for p in paths:
        by_length.setdefault(len(p.word), []).append(p)

    length_counts = Counter(word_lengths)
    sorted_lengths = sorted(length_counts.keys(), key=lambda n: len(by_length.get(n, [])))
    found_covers: set[frozenset[tuple[str, int]]] = set()

    def search(
        length_idx: int,
        used_mask: int,
        used_words: frozenset[str],
        chosen: frozenset[tuple[str, int]],
    ) -> None:
        budget.step()
        if len(found_covers) >= limit:
            return
        if length_idx == len(sorted_lengths):
            if used_mask == all_letters_mask:
                found_covers.add(chosen)
            return

        length = sorted_lengths[length_idx]
        needed = length_counts[length]
        candidates = by_length.get(length, [])

        def pick(
            start_idx: int,
            picked: list[MultiPath],
            mask: int,
            words: frozenset[str],
        ) -> None:
            budget.step()
            if len(found_covers) >= limit:
                return
            if len(picked) == needed:
                search(
                    length_idx + 1,
                    used_mask | mask,
                    words,
                    chosen | frozenset((p.word, p.mask) for p in picked),
                )
                return
            remaining = needed - len(picked)
            for i in range(start_idx, len(candidates) - remaining + 1):
                p = candidates[i]
                if p.word in words or mask & p.mask:
                    continue
                pick(i + 1, [*picked, p], mask | p.mask, words | {p.word})
                if len(found_covers) >= limit:
                    return

        pick(0, [], 0, used_words)

    search(0, 0, frozenset(), frozenset())
    return len(found_covers)


def iter_unique_covers(
    grid: MultiGrid,
    vocabulary: tuple[str, ...],
    budget: SearchBudget,
    limit: int = 2,
) -> list[frozenset[tuple[str, tuple[int, ...]]]]:
    """Enumerate distinct covers as sets of (word, cells) pairs."""
    paths = enumerate_paths(grid, vocabulary, budget)
    all_mask = sum(1 << cell for cell, letter in enumerate(grid.letters) if letter is not None)
    by_length: dict[int, list[MultiPath]] = {}
    for p in paths:
        by_length.setdefault(len(p.word), []).append(p)

    length_counts = Counter(grid.word_lengths)
    sorted_lengths = sorted(length_counts.keys(), key=lambda n: len(by_length.get(n, [])))
    results: list[frozenset[tuple[str, tuple[int, ...]]]] = []

    def search(
        length_idx: int,
        used_mask: int,
        used_words: frozenset[str],
        chosen: frozenset[tuple[str, tuple[int, ...]]],
    ) -> None:
        budget.step()
        if len(results) >= limit:
            return
        if length_idx == len(sorted_lengths):
            if used_mask == all_mask:
                results.append(chosen)
            return

        length = sorted_lengths[length_idx]
        needed = length_counts[length]
        candidates = by_length.get(length, [])

        def pick(
            start_idx: int,
            picked: list[MultiPath],
            mask: int,
            words: frozenset[str],
        ) -> None:
            budget.step()
            if len(results) >= limit:
                return
            if len(picked) == needed:
                search(
                    length_idx + 1,
                    used_mask | mask,
                    words,
                    chosen | frozenset((p.word, p.cells) for p in picked),
                )
                return
            remaining = needed - len(picked)
            for i in range(start_idx, len(candidates) - remaining + 1):
                p = candidates[i]
                if p.word in words or mask & p.mask:
                    continue
                pick(i + 1, [*picked, p], mask | p.mask, words | {p.word})
                if len(results) >= limit:
                    return

        pick(0, [], 0, used_words)

    search(0, 0, frozenset(), frozenset())
    return results
