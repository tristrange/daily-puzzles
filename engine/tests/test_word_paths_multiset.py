"""Tests for version-gated multiset Word Paths support (V4).

Verifies that:
- V1-V3 semantics are preserved exactly (distinct lengths required)
- V4 allows duplicate lengths (multiset)
- V4 solver deduplicates same-length slot permutations
- V4 generator produces unique fully-covered boards
- Old boards replay correctly
"""

from __future__ import annotations

import pytest

from queens_engine.word_paths import (
    MULTISET_VERSIONS,
    SearchBudget,
    WordGrid,
    WordGridError,
    WordSearchLimitError,
    count_solutions,
    iter_solutions,
    v1_vocabulary,
    v3_vocabulary,
    vocabulary_for_version,
)
from queens_engine.word_paths_gen_v4 import (
    DEFAULT_LENGTHS,
    generate_grid,
)

# --- Version-gated WordGrid validation ---


def test_v1_rejects_duplicate_lengths() -> None:
    with pytest.raises(WordGridError, match="distinct"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=1)


def test_v2_rejects_duplicate_lengths() -> None:
    with pytest.raises(WordGridError, match="distinct"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=2)


def test_v3_rejects_duplicate_lengths() -> None:
    with pytest.raises(WordGridError, match="distinct"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=3)


def test_v4_allows_duplicate_lengths() -> None:
    grid = WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=4)
    assert grid.word_lengths == (3, 3)


def test_v4_rejects_too_many_lengths() -> None:
    with pytest.raises(WordGridError, match="at most 12"):
        WordGrid(
            7,
            7,
            tuple(["A"] * 49),
            (3,) * 13,  # 13 lengths exceeds max 12
            vocabulary_version=4,
        )


def test_v4_rejects_wrong_sum() -> None:
    with pytest.raises(WordGridError, match="cover every letter"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 4), vocabulary_version=4)


def test_v4_rejects_unsupported_version() -> None:
    with pytest.raises(WordGridError, match="unsupported"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=5)


def test_multiset_versions_constant() -> None:
    assert frozenset({4}) == MULTISET_VERSIONS


def test_vocabulary_for_version_4_uses_v3() -> None:
    assert vocabulary_for_version(4) == v3_vocabulary()


# --- Solver: same-length slots are indistinguishable for V4 ---


def test_v4_same_length_slots_deduplicated() -> None:
    """Swapping two words between same-length slots is the SAME cover.

    V1-V3 would count these as two covers (ordered slots).
    V4 counts them as one cover (unordered set).
    """
    grid = WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=4)
    vocab = ("ABC", "DEF")
    budget = SearchBudget(100_000)
    solutions = list(iter_solutions(grid, vocab, budget=budget))
    assert len(solutions) == 1  # NOT 2 — slot swap is the same cover


def test_v3_same_lengths_rejected_so_no_dedup_needed() -> None:
    """V3 rejects duplicate lengths at construction, so solver never sees them."""
    with pytest.raises(WordGridError, match="distinct"):
        WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=3)


def test_v4_distinct_words_enforced() -> None:
    """The same word cannot appear twice in a V4 cover."""
    grid = WordGrid(3, 2, ("A", "B", "C", "A", "B", "C"), (3, 3), vocabulary_version=4)
    vocab = ("ABC",)
    budget = SearchBudget(100_000)
    solutions = list(iter_solutions(grid, vocab, budget=budget))
    assert len(solutions) == 0  # Can't use ABC twice


def test_v4_disjoint_cells_enforced() -> None:
    grid = WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=4)
    vocab = ("ABC", "BCD", "DEF")
    budget = SearchBudget(100_000)
    solutions = list(iter_solutions(grid, vocab, budget=budget))
    # ABC (0,1,2) + DEF (3,4,5) is the only disjoint pair covering all cells.
    assert len(solutions) == 1


def test_v4_count_solutions_matches_iter() -> None:
    grid = WordGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3), vocabulary_version=4)
    vocab = ("ABC", "DEF")
    budget = SearchBudget(100_000)
    assert count_solutions(grid, vocab, budget=budget) == 1


def test_v1_solver_unchanged_for_distinct_lengths() -> None:
    """V1 solver behavior is identical to before the V4 changes.

    A valid V1 board with distinct lengths solves the same way.
    """
    # Single 3-letter word on a 3x1 board.
    grid = WordGrid(3, 1, ("C", "A", "T"), (3,), vocabulary_version=1)
    vocab = ("CAT", "BAT", "RAT")
    budget = SearchBudget(100_000)
    # Only CAT matches the letters C-A-T in sequence.
    assert count_solutions(grid, vocab, budget=budget) == 1


# --- V4 generator tests ---


@pytest.mark.parametrize("seed", [0, 1, 2, 3, 4, 5, 7, 42, 99, 12345])
def test_v4_generator_produces_unique_fully_covered_boards(seed: int) -> None:
    grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
    assert grid.width == 6
    assert grid.height == 6
    assert grid.vocabulary_version == 4
    assert all(letter is not None for letter in grid.letters)  # 0 blockers
    assert sum(grid.word_lengths) == 36

    # Verify uniqueness against full acceptance vocabulary
    accepted = v3_vocabulary()
    assert count_solutions(grid, accepted, budget=SearchBudget(5_000_000)) == 1


@pytest.mark.parametrize("seed", range(20))
def test_v4_generator_success_rate_twenty_seeds(seed: int) -> None:
    grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
    assert all(letter is not None for letter in grid.letters)


def test_v4_generator_deterministic() -> None:
    first = generate_grid(seed=7, budget=SearchBudget(5_000_000))
    second = generate_grid(seed=7, budget=SearchBudget(5_000_000))
    assert first == second


def test_v4_generator_distinct_boards_across_seeds() -> None:
    fingerprints: set[tuple[str | None, ...]] = set()
    for seed in range(10):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        fingerprints.add(grid.letters)
    assert len(fingerprints) == 10


def test_v4_generator_rejects_wrong_length_sum() -> None:
    with pytest.raises(WordGridError, match="expected 36"):
        generate_grid(
            seed=0,
            budget=SearchBudget(100_000),
            lengths=(5, 5, 5, 5, 5, 5, 5),
        )


def test_v4_generator_rejects_invalid_seed() -> None:
    with pytest.raises(WordGridError, match="unsigned"):
        generate_grid(seed=-1, budget=SearchBudget(100_000))


def test_v4_generator_rejects_invalid_attempts() -> None:
    with pytest.raises(WordGridError, match="positive"):
        generate_grid(seed=0, budget=SearchBudget(100_000), max_attempts=0)


def test_v4_generator_budget_exhaustion_raises() -> None:
    with pytest.raises(WordSearchLimitError):
        generate_grid(seed=0, budget=SearchBudget(0))


def test_v4_alternative_multisets_work() -> None:
    for lengths in [
        (6, 6, 6, 6, 6, 6),
        (4, 4, 5, 5, 6, 6, 6),
        (4, 4, 4, 4, 4, 4, 4, 4, 4),
    ]:
        grid = generate_grid(seed=0, budget=SearchBudget(5_000_000), lengths=lengths)
        assert sum(grid.word_lengths) == 36
        assert all(letter is not None for letter in grid.letters)
        assert grid.vocabulary_version == 4


def test_v4_solution_words_are_familiar() -> None:
    """All solution words must be from the v1 familiar vocabulary."""
    v1_words = set(v1_vocabulary())
    for seed in range(5):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        accepted = v3_vocabulary()
        solutions = list(iter_solutions(grid, accepted, budget=SearchBudget(5_000_000)))
        assert len(solutions) == 1
        for path in solutions[0]:
            assert path.word in v1_words, f"seed={seed}: {path.word} not in v1 pool"


def test_v4_solution_words_are_distinct() -> None:
    for seed in range(5):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        accepted = v3_vocabulary()
        solutions = list(iter_solutions(grid, accepted, budget=SearchBudget(5_000_000)))
        assert len(solutions) == 1
        words = [path.word for path in solutions[0]]
        assert len(words) == len(set(words)), f"seed={seed}: duplicate words"


def test_v4_default_lengths_sum_to_36() -> None:
    assert sum(DEFAULT_LENGTHS) == 36


# --- Old board replay: V1-V3 semantics preserved ---


def test_v3_board_still_replays_with_distinct_lengths() -> None:
    """A V3 board with distinct lengths must solve identically."""
    # Use a known V3 board shape: 6x6, lengths (3,4,5,6,7), 11 blockers
    grid = WordGrid(
        6,
        6,
        (
            "D",
            "V",
            "E",
            "A",
            "L",
            None,
            "N",
            "S",
            "R",
            "B",
            "T",
            "A",
            "U",
            "O",
            None,
            None,
            None,
            "L",
            None,
            None,
            None,
            "R",
            None,
            "L",
            None,
            "T",
            "T",
            "E",
            None,
            "L",
            None,
            "A",
            "C",
            "S",
            "G",
            "O",
        ),
        (3, 4, 5, 6, 7),
        vocabulary_version=3,
    )
    accepted = v3_vocabulary()
    # This board is from the conformance archive and has a unique solution
    count = count_solutions(grid, accepted, budget=SearchBudget(500_000))
    assert count == 1
