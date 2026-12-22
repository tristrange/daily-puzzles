import json
from dataclasses import replace
from unittest.mock import patch

import pytest
from tools import generate
from tools.publish import _generate  # pyright: ignore[reportPrivateUsage]
from tools.queens_lab import SAMPLES
from tools.verify import _ramp_check  # pyright: ignore[reportPrivateUsage]

from queens_engine import Board, GenerationError, PuzzleType, load_puzzle, verify_replay
from queens_engine.puzzle import CONFORMANCE_DIR
from queens_engine.queens_pressure import qualifies

FIXTURE = CONFORMANCE_DIR / "schema-cases/queens-v4.accept.json"


@pytest.mark.parametrize(("number", "expected"), [(15, True), (16, False), (17, True), (19, True)])
def test_owner_examples(number: int, expected: bool):
    sample = json.loads(SAMPLES.read_text())[number - 1]
    n = sample["size"]
    board = Board(
        size=n,
        regions=tuple(sample["regions"]),
        region_capacity=(1,) * n,
        puzzle_type=PuzzleType.QUEENS,
    )
    assert qualifies(board) is expected


def test_cutover_and_winning_seed_replay():
    puzzle = load_puzzle(FIXTURE)
    with patch.object(generate, "star_hints_solve", return_value=True) as check:
        assert _generate(PuzzleType.QUEENS, puzzle.id, puzzle.seed) == (puzzle, None)
        check.assert_called_once_with(puzzle)
    assert verify_replay(puzzle) == puzzle
    assert not _ramp_check(puzzle.id, puzzle.puzzle_type, puzzle).problem
    assert _ramp_check("2026-12-25", puzzle.puzzle_type, puzzle).problem
    assert _ramp_check(puzzle.id, puzzle.puzzle_type, replace(puzzle, generator_version=3)).problem
    with pytest.raises(GenerationError):
        verify_replay(replace(puzzle, difficulty=4))
    with pytest.raises(GenerationError):
        verify_replay(replace(puzzle, seed=puzzle.seed + 1))


def test_no_fallback_on_exhaustion_or_failed_checker():
    puzzle = load_puzzle(FIXTURE)
    with patch.object(generate.queens_pressure, "candidate", return_value=puzzle) as candidate:
        with (
            patch.object(generate, "star_hints_solve", return_value=False),
            pytest.raises(RuntimeError, match="2 attempts"),
        ):
            generate.daily_queens(puzzle.id, puzzle.seed, budget=2)
        assert candidate.call_count == 2
        with (
            patch.object(generate, "star_hints_solve", side_effect=RuntimeError("checker failed")),
            pytest.raises(RuntimeError, match="checker failed"),
        ):
            generate.daily_queens(puzzle.id, puzzle.seed)
