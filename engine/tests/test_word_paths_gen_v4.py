"""Isolated v4 constructor: rarity-guided selection proves unique covers.

v4 is not registered in the rulebook or schema. These tests prove the
generator module in isolation against the frozen v3 vocabularies and an
independent reference cover solver.
"""

from __future__ import annotations

import pytest

from queens_engine import word_paths_gen_v4 as gen
from queens_engine.word_paths import (
    SearchBudget,
    WordGridError,
    WordSearchLimitError,
    count_solutions,
    v3_answer_vocabulary,
    v3_vocabulary,
    vocabulary_paths,
)
from queens_engine.word_paths_gen_v3 import generate_grid as generate_v3
from test_word_paths import reference_covers


@pytest.mark.parametrize("seed", [0, 1, 7, 42, 99, 12345])
def test_constructed_board_has_v3_shape_and_unique_cover(seed: int) -> None:
    grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
    assert (grid.width, grid.height) == (6, 6)
    assert grid.word_lengths == (3, 4, 5, 6, 7)
    assert grid.vocabulary_version == 3
    assert sum(letter is None for letter in grid.letters) == 11
    accepted = v3_vocabulary()
    assert count_solutions(grid, accepted) == 1
    assert len(reference_covers(grid, accepted)) == 1


@pytest.mark.parametrize("seed", [0, 1, 7, 42, 99])
def test_path_count_is_within_cap(seed: int) -> None:
    grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
    paths = vocabulary_paths(grid, v3_vocabulary())
    assert len(paths) <= gen.MAX_LEGAL_PATHS


def test_v4_produces_fewer_paths_than_v3_on_average() -> None:
    """The core quality hypothesis: rarity guidance reduces false-word noise.

    Compares aggregate path counts across a seed sample, since v4 and v3
    produce different boards for any given seed (different algorithms).
    """
    accepted = v3_vocabulary()
    v4_counts: list[int] = []
    v3_counts: list[int] = []
    for seed in range(15):
        v4_grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
        v3_grid = generate_v3(seed=seed, budget=SearchBudget(500_000))
        v4_counts.append(len(vocabulary_paths(v4_grid, accepted)))
        v3_counts.append(len(vocabulary_paths(v3_grid, accepted)))
    v4_avg = sum(v4_counts) / len(v4_counts)
    v3_avg = sum(v3_counts) / len(v3_counts)
    assert v4_avg < v3_avg, f"v4 avg {v4_avg:.1f} paths not below v3 avg {v3_avg:.1f}"
    assert max(v4_counts) <= gen.MAX_LEGAL_PATHS


def test_replay_is_deterministic() -> None:
    first = gen.generate_grid(seed=7, budget=SearchBudget(2_000_000))
    second = gen.generate_grid(seed=7, budget=SearchBudget(2_000_000))
    assert first == second


def test_different_seeds_produce_different_boards() -> None:
    fingerprints: set[tuple[str | None, ...]] = set()
    for seed in range(10):
        grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
        fingerprints.add(grid.letters)
    assert len(fingerprints) == 10


def test_exhausted_budget_never_returns_a_fallback_board() -> None:
    with pytest.raises(WordSearchLimitError):
        gen.generate_grid(seed=0, budget=SearchBudget(0))


@pytest.mark.parametrize("seed", [-1, 2**32, True])
def test_invalid_seed_is_rejected(seed: int) -> None:
    with pytest.raises(WordGridError, match="unsigned"):
        gen.generate_grid(seed=seed, budget=SearchBudget(100))


@pytest.mark.parametrize("attempts", [0, -1, True])
def test_invalid_attempt_limit_is_rejected(attempts: int) -> None:
    with pytest.raises(WordGridError, match="positive"):
        gen.generate_grid(seed=0, budget=SearchBudget(100), max_attempts=attempts)


def test_rarity_score_orders_rare_letters_first() -> None:
    assert gen.rarity_score("QUEEN") > gen.rarity_score("EAGLE")
    assert gen.rarity_score("JAZZ") > gen.rarity_score("APPLE")
    assert gen.rarity_score("CAT") == 0


def test_every_length_pool_has_rarity_sorted_candidates() -> None:
    """The answer vocabulary must have eligible words for every length."""
    answers = v3_answer_vocabulary()
    for length in gen.WORD_LENGTHS:
        words = [w for w in answers if len(w) == length]
        assert words, f"no {length}-letter answers in v3 answer vocabulary"


def test_solution_words_are_from_answer_vocabulary() -> None:
    """The unique cover must use only familiar (answer-pool) words."""
    answers = set(v3_answer_vocabulary())
    for seed in range(5):
        grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
        covers = reference_covers(grid, v3_vocabulary())
        assert len(covers) == 1
        cover = next(iter(covers))
        for word, _cells in cover:
            assert word in answers, f"seed={seed}: {word} not in answer pool"


def test_generation_succeeds_across_representative_seed_sample() -> None:
    """Bounded sweep: all seeds in a representative sample must succeed."""
    failures: list[tuple[int, str]] = []
    for seed in range(30):
        try:
            grid = gen.generate_grid(seed=seed, budget=SearchBudget(2_000_000))
            assert count_solutions(grid, v3_vocabulary()) == 1
        except Exception as error:
            failures.append((seed, str(error)))
    assert not failures, f"failed seeds: {failures}"
