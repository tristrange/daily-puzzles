"""Tests for version-gated multiset Word Paths support (V4).

Verifies that:
- V1-V3 semantics are preserved exactly (distinct lengths required)
- V4 allows duplicate lengths (multiset)
- V4 solver deduplicates same-length slot permutations
- V4 generator produces unique fully-covered boards
- Old boards replay correctly
"""

from __future__ import annotations

import json
import os
import subprocess
from unittest.mock import patch

import pytest
from tools import word_paths_previews
from tools.benchmark_word_paths_v4 import audit, shape, trace

from queens_engine import (
    GenerationError,
    PuzzleParseError,
    dumps_puzzle,
    parse_puzzle,
    rulebook_for,
)
from queens_engine.board import PuzzleType
from queens_engine.puzzle import CONFORMANCE_DIR
from queens_engine.rulebook import WordPathRulebook, verify_replay
from queens_engine.word_paths import (
    SearchBudget,
    WordGrid,
    WordGridError,
    WordPath,
    WordSearchLimitError,
    count_solutions,
    iter_solutions,
    v1_vocabulary,
    v3_vocabulary,
    vocabulary_for_version,
    vocabulary_paths,
)
from queens_engine.word_paths_gen_v4 import (
    DEFAULT_LENGTHS,
    construct_unique_grid,
)
from test_word_paths import reference_covers

# --- Version-gated WordGrid validation ---


@pytest.mark.parametrize("version", [1, 2, 3])
def test_legacy_rejects_duplicate_lengths(version: int) -> None:
    with pytest.raises(WordGridError, match="distinct"):
        WordGrid(3, 2, tuple("ABCDEF"), (3, 3), version)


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


def test_vocabulary_for_version_4_uses_v3() -> None:
    assert vocabulary_for_version(4) == v3_vocabulary()


def test_v4_requires_distinct_spellings_and_counts_unordered_covers() -> None:
    grid = WordGrid(3, 2, tuple("ABCDEF"), (3, 3), 4)
    assert count_solutions(grid, ("ABC", "DEF"), limit=10) == 1
    duplicate = WordGrid(3, 2, tuple("ABCABC"), (3, 3), 4)
    assert count_solutions(duplicate, ("ABC",)) == 0


CASES = CONFORMANCE_DIR / "word-paths" / "v4"
SAMPLE = CASES / "2026-09-26-words.json"


def test_v4_independent_cover_and_shared_contract() -> None:
    raw = json.loads(SAMPLE.read_text())
    puzzle = parse_puzzle(raw)
    grid = puzzle.board
    assert isinstance(grid, WordGrid)
    assert dumps_puzzle(puzzle) == SAMPLE.read_text()
    assert grid == construct_unique_grid(seed=0, budget=SearchBudget(500_000))
    assert grid.word_lengths == DEFAULT_LENGTHS
    assert (grid.width, grid.height) == (6, 6)
    assert None not in grid.letters
    expected = reference_covers(grid, v3_vocabulary())
    assert len(expected) == 1
    actual = {
        tuple(sorted((p.word, p.cells) for p in cover))
        for cover in iter_solutions(grid, v3_vocabulary(), budget=SearchBudget(500_000))
    }
    assert actual == expected
    assert {word for word, _ in next(iter(actual))} <= set(v1_vocabulary())
    for version in (1, 2, 3, 5):
        with pytest.raises(PuzzleParseError):
            parse_puzzle({**raw, "generatorVersion": version})


def test_v4_ambiguous_distinct_covers_and_cross_length_overlap() -> None:
    grid = WordGrid(5, 2, tuple("ABCDEFGHIJ"), (3, 4, 3), 4)
    assert count_solutions(grid, ("ABC", "DEJ", "FGHI", "CBA")) == 2
    assert count_solutions(grid, ("ABC", "DEJ", "GHIJ")) == 0
    assert count_solutions(grid, ("ABC", "DEJ", "FGHI"), limit=10) == 1


@pytest.mark.skipif(
    not os.environ.get("CI") and not (CONFORMANCE_DIR.parent / "app/node_modules/vite").exists(),
    reason="real app proof requires app node_modules",
)
def test_candidate_only_rulebook_proves_and_replays_but_rejects_unique_stall() -> None:
    book = rulebook_for(PuzzleType.WORD_PATHS)
    assert isinstance(book, WordPathRulebook)
    candidate = book.generate_v4_candidate(seed=0, puzzle_id=SAMPLE.stem)
    assert dumps_puzzle(candidate) == SAMPLE.read_text()
    assert verify_replay(candidate) == candidate
    assert book.generate(seed=0, puzzle_id=SAMPLE.stem).generator_version == 3
    stalled = json.loads((CASES / "stall.json").read_text())
    grid = construct_unique_grid(seed=stalled["seed"], budget=SearchBudget(500_000))
    assert book.board_to_dict(grid) == stalled["board"]
    assert book.count_solutions(grid) == 1
    with pytest.raises(GenerationError, match="proof incomplete"):
        book.generate_v4_candidate(seed=stalled["seed"], puzzle_id=SAMPLE.stem)


@pytest.mark.parametrize(
    "failure",
    [subprocess.TimeoutExpired("node", 15), OSError("no node")],
)
def test_candidate_checker_fails_closed(failure: Exception) -> None:
    book = WordPathRulebook()
    with patch("queens_engine.word_paths_gen_v4.subprocess.run", side_effect=failure):
        with pytest.raises(GenerationError, match="checker unavailable"):
            book.generate_v4_candidate(seed=0, puzzle_id=SAMPLE.stem)
        assert book.generate(seed=0, puzzle_id=SAMPLE.stem).generator_version == 3


def test_v4_generator_rejects_wrong_length_sum() -> None:
    with pytest.raises(WordGridError, match="expected 36"):
        construct_unique_grid(
            seed=0,
            budget=SearchBudget(100_000),
            lengths=(5, 5, 5, 5, 5, 5, 5),
        )


def test_v4_generator_rejects_invalid_seed() -> None:
    with pytest.raises(WordGridError, match="unsigned"):
        construct_unique_grid(seed=-1, budget=SearchBudget(100_000))


def test_v4_generator_rejects_invalid_attempts() -> None:
    with pytest.raises(WordGridError, match="positive"):
        construct_unique_grid(seed=0, budget=SearchBudget(100_000), max_attempts=0)


def test_v4_generator_budget_exhaustion_raises() -> None:
    with pytest.raises(WordSearchLimitError):
        construct_unique_grid(seed=0, budget=SearchBudget(0))


def test_bounded_raw_candidates_are_varied_unique_and_familiar() -> None:
    fingerprints: set[tuple[str | None, ...]] = set()
    shapes: set[tuple[int, ...]] = set()
    for seed in range(5):
        grid = construct_unique_grid(seed=seed, budget=SearchBudget(500_000))
        fingerprints.add(grid.letters)
        solutions = list(iter_solutions(grid, v3_vocabulary(), budget=SearchBudget(500_000)))
        assert len(solutions) == 1
        shapes.update(shape(p) for p in solutions[0])
        words = {path.word for path in solutions[0]}
        assert len(words) == len(DEFAULT_LENGTHS)
        assert words <= set(v1_vocabulary())
    assert len(fingerprints) == 5
    # The entire original 20-board sample had only ten canonical shapes.
    assert len(shapes) > 10
    assert any(sum(turn != 0 for turn in turns) >= 3 for turns in shapes)


def test_shape_ignores_rigid_transforms_and_reversal_but_distinguishes_bends() -> None:
    hook = shape(WordPath("WORD", (0, 1, 7, 6)))
    assert shape(WordPath("WORD", (35, 29, 28, 34))) == hook
    assert shape(WordPath("WORD", (6, 7, 1, 0))) == hook
    assert shape(WordPath("WORD", (0, 1, 7, 8))) != hook


@pytest.mark.skipif(
    not os.environ.get("CI") and not (CONFORMANCE_DIR.parent / "app/node_modules/vite").exists(),
    reason="real app proof requires app node_modules",
)
def test_audit_rejects_correct_answer_with_false_witness() -> None:
    grid = construct_unique_grid(seed=0, budget=SearchBudget(500_000))
    proof = trace(grid)
    paths = vocabulary_paths(grid, v3_vocabulary(), budget=SearchBudget(500_000))
    (cover,) = iter_solutions(grid, v3_vocabulary(), budget=SearchBudget(500_000))
    audit(grid, proof, paths, cover)
    move = next(step for step in proof["steps"] if step["rule"] == "cell-overlap")
    move["witness"] = move["target"]
    with pytest.raises(ValueError, match="cell-overlap evidence"):
        audit(grid, proof, paths, cover)


def test_preview_covers_are_independently_unique_and_varied() -> None:
    boards = json.loads(word_paths_previews.OUTPUT.read_text())
    assert [b["id"] for b in boards] == list(word_paths_previews.BOARDS)
    shapes: set[tuple[int, ...]] = set()
    words: set[str] = set()
    for b in boards:
        grid = WordGrid(b["width"], b["height"], tuple(b["letters"]), tuple(b["wordLengths"]), 4)
        assert grid.width == grid.height == 6 and None not in grid.letters
        assert len(set(grid.word_lengths)) < len(grid.word_lengths)
        (cover,) = reference_covers(grid, v3_vocabulary())
        assert not words.intersection(word for word, _ in cover)
        words.update(word for word, _ in cover)
        routes = {shape(WordPath(word, path)) for word, path in cover}
        assert len(routes) >= 4
        shapes.update(routes)
    assert len(shapes) >= 15


@pytest.mark.skipif(
    not os.environ.get("CI") and not (CONFORMANCE_DIR.parent / "app/node_modules/vite").exists(),
    reason="real app proof requires app node_modules",
)
def test_frozen_previews_replay_every_public_deduction() -> None:
    assert word_paths_previews.generate() == word_paths_previews.OUTPUT.read_text()
    with (
        patch.dict(word_paths_previews.BOARDS, {"v4-stall": (1000, DEFAULT_LENGTHS)}, clear=True),
        pytest.raises(ValueError, match="incomplete public proof"),
    ):
        word_paths_previews.generate()
