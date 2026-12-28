"""English Word Paths rules; not yet published daily.

Uniqueness is relative to the supplied vocabulary, never to all English words.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from functools import cache
from itertools import islice
from pathlib import Path
from typing import Final

from .solver import DEFAULT_LIMIT

MAX_DIMENSION: Final = 7
MIN_WORD_LENGTH: Final = 3
MAX_WORD_LENGTH: Final = 7
PILOT_VOCABULARY_PATH: Final = Path(__file__).with_name("data") / "word-paths-en-v1.txt"

# Versions that allow duplicate word lengths (multiset). V1-V3 require
# distinct lengths; V4+ allows repetitions for fully-covered boards.
MULTISET_VERSIONS: Final = frozenset({4})
MAX_WORD_LENGTHS_V4: Final = 12


class WordGridError(ValueError):
    """A grid, vocabulary or player path violates the word-path contract."""


@dataclass(frozen=True)
class WordGrid:
    width: int
    height: int
    letters: tuple[str | None, ...]
    word_lengths: tuple[int, ...]
    vocabulary_version: int = 1

    def __post_init__(self) -> None:
        if type(self.vocabulary_version) is not int or self.vocabulary_version not in (1, 2, 3, 4):
            raise WordGridError("unsupported vocabulary version")
        object.__setattr__(self, "letters", tuple(self.letters))
        object.__setattr__(self, "word_lengths", tuple(self.word_lengths))
        if any(
            type(n) is not int or not 1 <= n <= MAX_DIMENSION for n in (self.width, self.height)
        ):
            raise WordGridError("dimensions must be integers from 1 to 7")
        if len(self.letters) != self.cell_count:
            raise WordGridError("letter count must match the dimensions")
        if any(letter is not None and not _is_letter(letter) for letter in self.letters):
            raise WordGridError("cells must contain one A-Z letter or None for a blocker")
        if not self.word_lengths or any(
            type(n) is not int or not MIN_WORD_LENGTH <= n <= MAX_WORD_LENGTH
            for n in self.word_lengths
        ):
            raise WordGridError("word lengths must be integers from 3 to 7")
        if self.vocabulary_version in MULTISET_VERSIONS:
            if len(self.word_lengths) > MAX_WORD_LENGTHS_V4:
                raise WordGridError(
                    f"version {self.vocabulary_version} allows at most "
                    f"{MAX_WORD_LENGTHS_V4} word lengths"
                )
        elif len(set(self.word_lengths)) != len(self.word_lengths):
            raise WordGridError("the pilot requires distinct word lengths")
        if sum(self.word_lengths) != sum(letter is not None for letter in self.letters):
            raise WordGridError("word lengths must cover every letter exactly once")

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


def _is_letter(letter: object) -> bool:
    return isinstance(letter, str) and len(letter) == 1 and "A" <= letter <= "Z"


def spell_path(grid: WordGrid, cells: tuple[int, ...]) -> str:
    """Validate a player's geometry; dictionary and unused-slot checks are separate."""
    if not cells or len(set(cells)) != len(cells):
        raise WordGridError("a path must be nonempty and cannot reuse a cell")
    letters: list[str] = []
    for index, cell in enumerate(cells):
        if type(cell) is not int or not 0 <= cell < grid.cell_count:
            raise WordGridError("path cell is out of range")
        letter = grid.letters[cell]
        if letter is None:
            raise WordGridError("a path cannot enter a blocked cell")
        if index and cell not in grid.neighbours(cells[index - 1]):
            raise WordGridError("path steps must be orthogonally adjacent")
        letters.append(letter)
    return "".join(letters)


def validate_vocabulary(words: Collection[str]) -> None:
    if not words or len(set(words)) != len(words):
        raise WordGridError("vocabulary must be nonempty and contain no duplicates")
    if any(
        not MIN_WORD_LENGTH <= len(word) <= MAX_WORD_LENGTH
        or not (word.isascii() and word.isalpha() and word.isupper())
        for word in words
    ):
        raise WordGridError("vocabulary words must contain 3 to 7 A-Z letters")


def pilot_vocabulary() -> tuple[str, ...]:
    """Load the authored pilot list, with no external service or runtime downloads."""
    words = tuple(
        line.strip()
        for line in PILOT_VOCABULARY_PATH.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    )
    validate_vocabulary(words)
    return tuple(sorted(words))


def v1_vocabulary() -> tuple[str, ...]:
    """The immutable acceptance vocabulary bound to generator version 1."""
    words = pilot_vocabulary()
    digest = hashlib.sha256("\n".join(words).encode()).hexdigest()
    if digest != "e054967cc550e50a1f0d245fab7e18979870922f0c41e2d4cc7ff2010d93f0ce":
        raise WordGridError("version 1 vocabulary digest mismatch; introduce a new version")
    return words


@cache
def v2_vocabulary() -> tuple[str, ...]:
    """Frozen SCOWL acceptance list, broader than the familiar answer pool."""
    words = tuple(
        line.strip()
        for line in PILOT_VOCABULARY_PATH.with_name("word-paths-en-v2.txt")
        .read_text(encoding="utf-8")
        .splitlines()
        if line.strip() and not line.startswith("#")
    )
    validate_vocabulary(words)
    digest = hashlib.sha256("\n".join(words).encode()).hexdigest()
    if digest != "b5ffd19f0acf8e99fe2d2160ec86329e72bf6eeb6fe75f3786f013fc47da689a":
        raise WordGridError("version 2 vocabulary digest mismatch; introduce a new version")
    return words


@cache
def v3_seven_letter_vocabulary() -> tuple[str, ...]:
    """The authored seven-letter answers added for version 3.

    Versions 1 and 2 stop at six letters, so a five-word board needs a longer
    answer pool. The three- to six-letter answers stay in `v1_vocabulary`;
    generation draws from both.
    """
    words = tuple(
        line.strip()
        for line in PILOT_VOCABULARY_PATH.with_name("word-paths-en-v3-seven.txt")
        .read_text(encoding="utf-8")
        .splitlines()
        if line.strip() and not line.startswith("#")
    )
    if not words or any(len(word) != MAX_WORD_LENGTH for word in words):
        raise WordGridError("version 3 answer additions must be seven-letter words")
    validate_vocabulary(words)
    digest = hashlib.sha256("\n".join(words).encode()).hexdigest()
    if digest != "00d8a6a540b234315bd883a9b114fbc32eb93cd1c5b2f16a8f8e969081860b74":
        raise WordGridError("version 3 answer digest mismatch; introduce a new version")
    return words


def v3_answer_vocabulary() -> tuple[str, ...]:
    """The familiar answer pool for version 3: v1 plus the seven-letter additions."""
    return tuple(sorted((*v1_vocabulary(), *v3_seven_letter_vocabulary())))


@cache
def v3_vocabulary() -> tuple[str, ...]:
    """Frozen SCOWL acceptance list for version 3, now including seven-letter words."""
    words = tuple(
        line.strip()
        for line in PILOT_VOCABULARY_PATH.with_name("word-paths-en-v3.txt")
        .read_text(encoding="utf-8")
        .splitlines()
        if line.strip() and not line.startswith("#")
    )
    validate_vocabulary(words)
    if not set(v1_vocabulary()) <= set(words):
        raise WordGridError("version 3 acceptance must contain every earlier answer")
    digest = hashlib.sha256("\n".join(words).encode()).hexdigest()
    if digest != "1fbbc6ebccabbf7a17457c6e83fb61b15ec78d49fcc9cf5a9ffec43974ba536c":
        raise WordGridError("version 3 vocabulary digest mismatch; introduce a new version")
    return words


def vocabulary_for_version(version: int) -> tuple[str, ...]:
    vocabularies = {1: v1_vocabulary, 2: v2_vocabulary, 3: v3_vocabulary, 4: v3_vocabulary}
    if type(version) is not int or version not in vocabularies:
        raise WordGridError("unsupported vocabulary version")
    return vocabularies[version]()


class WordSearchLimitError(RuntimeError):
    """The proof is incomplete; callers must not interpret it as a solution count."""


class SearchBudget:
    """A shared deterministic work limit for construction, paths and covers."""

    def __init__(self, max_states: int) -> None:
        if type(max_states) is not int or max_states < 0:
            raise WordGridError("max_states must be a nonnegative integer")
        self._max_states = max_states
        self._spent = 0

    @property
    def spent(self) -> int:
        return self._spent

    def step(self) -> None:
        if self._spent >= self._max_states:
            raise WordSearchLimitError(f"word-path search exhausted {self._max_states} states")
        self._spent += 1


@dataclass(frozen=True)
class WordPath:
    word: str
    cells: tuple[int, ...]

    @property
    def mask(self) -> int:
        return sum(1 << cell for cell in self.cells)


def vocabulary_paths(
    grid: WordGrid, vocabulary: Collection[str], *, budget: SearchBudget | None = None
) -> tuple[WordPath, ...]:
    """Enumerate all legal words, one path per (word, cell set).

    A word with repeated letters can often be traced several ways over the same
    cells; each traversal is the same choice in a cover, so counting them
    separately would count one cover several times. The smallest cell tuple is
    kept per (word, cell set), which also canonicalises palindromes.
    """
    validate_vocabulary(vocabulary)
    allowed = {word for word in vocabulary if len(word) in grid.word_lengths}
    prefixes = {word[:length] for word in allowed for length in range(1, len(word) + 1)}
    found: dict[tuple[str, int], tuple[int, ...]] = {}

    def walk(cell: int, prefix: str, path: tuple[int, ...], used: int) -> None:
        if budget is not None:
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
        if len(word) < max(grid.word_lengths):
            for other in grid.neighbours(cell):
                if not used & (1 << other) and grid.letters[other] is not None:
                    walk(other, word, path, used)

    for cell, letter in enumerate(grid.letters):
        if letter is not None:
            walk(cell, "", (), 0)
    return tuple(
        sorted(
            (WordPath(word, cells) for (word, _), cells in found.items()),
            key=lambda path: (len(path.word), path.word, path.cells),
        )
    )


def iter_solutions(
    grid: WordGrid, vocabulary: Collection[str], *, budget: SearchBudget | None = None
) -> Iterator[tuple[WordPath, ...]]:
    """Exhaustive covers; an early yielded answer alone is not proof of uniqueness.

    For multiset versions (V4+), same-length slots are interchangeable: a
    cover is a set of (word, cell-mask) pairs, not an assignment to ordered
    slots. The search picks k disjoint paths per length using combination
    ordering (increasing candidate index) so each distinct cover is yielded
    exactly once. For V1-V3 (distinct lengths), the original ordered-slot
    search is used unchanged.
    """
    paths = vocabulary_paths(grid, vocabulary, budget=budget)
    all_letters = sum(1 << cell for cell, letter in enumerate(grid.letters) if letter is not None)

    if grid.vocabulary_version in MULTISET_VERSIONS:
        yield from _iter_multiset_covers(grid, paths, all_letters, budget)
    else:
        yield from _iter_distinct_covers(grid, paths, all_letters, budget)


def _iter_distinct_covers(
    grid: WordGrid,
    paths: tuple[WordPath, ...],
    all_letters: int,
    budget: SearchBudget | None,
) -> Iterator[tuple[WordPath, ...]]:
    """Original V1-V3 cover search: one slot per distinct length."""
    by_length = {
        length: tuple(path for path in paths if len(path.word) == length)
        for length in grid.word_lengths
    }
    lengths = sorted(grid.word_lengths, key=lambda length: (len(by_length[length]), length))

    def cover(
        index: int, used: int, chosen: tuple[WordPath, ...]
    ) -> Iterator[tuple[WordPath, ...]]:
        if budget is not None:
            budget.step()
        if index == len(lengths):
            if used == all_letters:
                yield tuple(sorted(chosen, key=lambda path: len(path.word)))
            return
        for path in by_length[lengths[index]]:
            mask = path.mask
            if not used & mask:
                yield from cover(index + 1, used | mask, (*chosen, path))

    yield from cover(0, 0, ())


def _iter_multiset_covers(
    grid: WordGrid,
    paths: tuple[WordPath, ...],
    all_letters: int,
    budget: SearchBudget | None,
) -> Iterator[tuple[WordPath, ...]]:
    """V4+ cover search: same-length slots are indistinguishable.

    Groups slots by length. For each length L appearing k times, picks k
    disjoint paths from L's candidates using combination ordering (increasing
    candidate index), so each distinct set of (word, mask) pairs is generated
    exactly once. Also enforces distinct words across the cover.
    """
    by_length: dict[int, list[WordPath]] = {}
    for p in paths:
        by_length.setdefault(len(p.word), []).append(p)

    length_counts = Counter(grid.word_lengths)
    sorted_lengths = sorted(length_counts.keys(), key=lambda n: len(by_length.get(n, [])))

    def search(
        length_idx: int,
        used_mask: int,
        used_words: frozenset[str],
        chosen: tuple[WordPath, ...],
    ) -> Iterator[tuple[WordPath, ...]]:
        if budget is not None:
            budget.step()
        if length_idx == len(sorted_lengths):
            if used_mask == all_letters:
                yield tuple(sorted(chosen, key=lambda p: (len(p.word), p.word)))
            return

        length = sorted_lengths[length_idx]
        needed = length_counts[length]
        candidates = by_length.get(length, [])

        def pick(
            start_idx: int,
            picked: list[WordPath],
            mask: int,
            words: frozenset[str],
        ) -> Iterator[tuple[WordPath, ...]]:
            if budget is not None:
                budget.step()
            if len(picked) == needed:
                yield from search(
                    length_idx + 1,
                    used_mask | mask,
                    words,
                    (*chosen, *picked),
                )
                return
            remaining = needed - len(picked)
            for i in range(start_idx, len(candidates) - remaining + 1):
                p = candidates[i]
                if p.word in words or mask & p.mask:
                    continue
                yield from pick(i + 1, [*picked, p], mask | p.mask, words | {p.word})

        yield from pick(0, [], 0, used_words)

    yield from search(0, 0, frozenset(), ())


def count_solutions(
    grid: WordGrid,
    vocabulary: Collection[str],
    *,
    limit: int = DEFAULT_LIMIT,
    budget: SearchBudget | None = None,
) -> int:
    """Count up to `limit`; limit=2 distinguishes impossible, unique and ambiguous."""
    if type(limit) is not int or limit <= 0:
        raise WordGridError("solution limit must be a positive integer")
    return sum(1 for _ in islice(iter_solutions(grid, vocabulary, budget=budget), limit))
