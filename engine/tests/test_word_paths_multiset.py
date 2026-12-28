"""Tests for the isolated multiset Word Paths solver and v4 generator.

These tests exercise only the new modules. No existing files are modified.
"""

from __future__ import annotations

import pytest

from queens_engine.word_paths import (
    SearchBudget,
    WordGridError,
    WordSearchLimitError,
    v1_vocabulary,
    v3_vocabulary,
)
from queens_engine.word_paths_gen_v4 import (
    DEFAULT_LENGTHS,
    generate_grid,
)
from queens_engine.word_paths_multiset import (
    MultiGrid,
    MultiGridError,
    count_unique_covers,
    enumerate_paths,
    iter_unique_covers,
)

# --- MultiGrid validation ---


def test_multigrid_allows_duplicate_lengths() -> None:
    grid = MultiGrid(6, 6, tuple(["A"] * 36), (5, 5, 5, 5, 5, 5, 6))
    assert grid.word_lengths == (5, 5, 5, 5, 5, 5, 6)


def test_multigrid_rejects_wrong_sum() -> None:
    with pytest.raises(MultiGridError, match="cover every letter"):
        MultiGrid(6, 6, tuple(["A"] * 36), (5, 5, 5, 5, 5, 5, 5))  # sums to 35


def test_multigrid_rejects_out_of_range_lengths() -> None:
    with pytest.raises(MultiGridError, match="3 to 7"):
        MultiGrid(2, 1, ("A", "B"), (2,))  # length 2 is too short


# --- Cover deduplication: the critical correctness property ---


def test_same_length_slots_are_indistinguishable() -> None:
    """Swapping two words between same-length slots is the SAME cover.

    This is the key difference from the existing solver, which would count
    these as two separate covers.
    """
    # 2x3 grid: A B C / D E F, lengths (3, 3)
    # Words: ABC (cells 0,1,2) and DEF (cells 3,4,5)
    # The cover {ABC@012, DEF@345} is unique regardless of slot order.
    grid = MultiGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3))
    vocab = ("ABC", "DEF")
    budget = SearchBudget(100_000)
    paths = enumerate_paths(grid, vocab, budget)
    assert len(paths) == 2
    all_mask = (1 << 6) - 1
    count = count_unique_covers(paths, (3, 3), all_mask, budget, limit=3)
    assert count == 1  # NOT 2 — slot swap is the same cover


def test_distinct_words_enforced() -> None:
    """The same word cannot appear twice in a cover."""
    # 2x3 grid: A B C / A B C, lengths (3, 3)
    # Only one distinct 3-letter word "ABC" exists but two slots need filling.
    grid = MultiGrid(3, 2, ("A", "B", "C", "A", "B", "C"), (3, 3))
    vocab = ("ABC",)
    budget = SearchBudget(100_000)
    paths = enumerate_paths(grid, vocab, budget)
    all_mask = (1 << 6) - 1
    count = count_unique_covers(paths, (3, 3), all_mask, budget, limit=3)
    assert count == 0  # Can't use ABC twice


def test_disjoint_cells_enforced() -> None:
    """Two paths cannot share a cell."""
    grid = MultiGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3))
    vocab = ("ABC", "BCD", "DEF")
    budget = SearchBudget(100_000)
    paths = enumerate_paths(grid, vocab, budget)
    all_mask = (1 << 6) - 1
    # ABC (0,1,2) + DEF (3,4,5) is the only disjoint pair covering all cells.
    # BCD shares cells with both.
    count = count_unique_covers(paths, (3, 3), all_mask, budget, limit=3)
    assert count == 1


def test_budget_exhaustion_raises() -> None:
    grid = MultiGrid(6, 6, tuple(["A"] * 36), (6, 6, 6, 6, 6, 6))
    vocab = v3_vocabulary()
    budget = SearchBudget(0)
    with pytest.raises(WordSearchLimitError):
        enumerate_paths(grid, vocab, budget)


def test_iter_unique_covers_returns_word_cells() -> None:
    grid = MultiGrid(3, 2, ("A", "B", "C", "D", "E", "F"), (3, 3))
    vocab = ("ABC", "DEF")
    budget = SearchBudget(100_000)
    covers = iter_unique_covers(grid, vocab, budget, limit=3)
    assert len(covers) == 1
    cover = covers[0]
    words = {word for word, _ in cover}
    assert words == {"ABC", "DEF"}


# --- Generator tests ---


@pytest.mark.parametrize("seed", [0, 1, 2, 3, 4, 5, 7, 42, 99, 12345])
def test_generator_produces_unique_fully_covered_boards(seed: int) -> None:
    grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
    assert grid.width == 6
    assert grid.height == 6
    assert all(letter is not None for letter in grid.letters)  # 0 blockers
    assert sum(grid.word_lengths) == 36

    # Verify uniqueness against full acceptance vocabulary
    accepted = v3_vocabulary()
    budget = SearchBudget(5_000_000)
    paths = enumerate_paths(grid, accepted, budget)
    all_mask = (1 << 36) - 1
    count = count_unique_covers(paths, grid.word_lengths, all_mask, budget, limit=2)
    assert count == 1


@pytest.mark.parametrize("seed", range(20))
def test_generator_success_rate_twenty_seeds(seed: int) -> None:
    """All 20 seeds must succeed with the default multiset."""
    grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
    assert all(letter is not None for letter in grid.letters)


def test_generator_deterministic() -> None:
    first = generate_grid(seed=7, budget=SearchBudget(5_000_000))
    second = generate_grid(seed=7, budget=SearchBudget(5_000_000))
    assert first == second


def test_generator_distinct_boards_across_seeds() -> None:
    fingerprints: set[tuple[str | None, ...]] = set()
    for seed in range(10):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        fingerprints.add(grid.letters)
    assert len(fingerprints) == 10


def test_generator_rejects_wrong_length_sum() -> None:
    with pytest.raises(MultiGridError, match="expected 36"):
        generate_grid(
            seed=0,
            budget=SearchBudget(100_000),
            lengths=(5, 5, 5, 5, 5, 5, 5),  # sums to 35
        )


def test_generator_rejects_invalid_seed() -> None:
    with pytest.raises(WordGridError, match="unsigned"):
        generate_grid(seed=-1, budget=SearchBudget(100_000))


def test_generator_rejects_invalid_attempts() -> None:
    with pytest.raises(WordGridError, match="positive"):
        generate_grid(seed=0, budget=SearchBudget(100_000), max_attempts=0)


def test_generator_budget_exhaustion_raises() -> None:
    with pytest.raises(WordSearchLimitError):
        generate_grid(seed=0, budget=SearchBudget(0))


def test_alternative_multisets_also_work() -> None:
    """Other validated multisets from the feasibility study."""
    for lengths in [
        (6, 6, 6, 6, 6, 6),
        (4, 4, 5, 5, 6, 6, 6),
        (4, 4, 4, 4, 4, 4, 4, 4, 4),
    ]:
        grid = generate_grid(seed=0, budget=SearchBudget(5_000_000), lengths=lengths)
        assert sum(grid.word_lengths) == 36
        assert all(letter is not None for letter in grid.letters)


def test_solution_words_are_familiar() -> None:
    """All solution words must be from the v1 familiar vocabulary."""
    v1_words = set(v1_vocabulary())
    for seed in range(5):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        accepted = v3_vocabulary()
        budget = SearchBudget(5_000_000)
        covers = iter_unique_covers(grid, accepted, budget, limit=2)
        assert len(covers) == 1
        for word, _cells in covers[0]:
            assert word in v1_words, f"seed={seed}: {word} not in v1 familiar pool"


def test_solution_words_are_distinct() -> None:
    """No word appears twice in a solution."""
    for seed in range(5):
        grid = generate_grid(seed=seed, budget=SearchBudget(5_000_000))
        accepted = v3_vocabulary()
        budget = SearchBudget(5_000_000)
        covers = iter_unique_covers(grid, accepted, budget, limit=2)
        assert len(covers) == 1
        words = [word for word, _ in covers[0]]
        assert len(words) == len(set(words)), f"seed={seed}: duplicate words {words}"


def test_default_lengths_sum_to_36() -> None:
    assert sum(DEFAULT_LENGTHS) == 36
