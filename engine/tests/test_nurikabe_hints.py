"""Transport tests for the prospective Nurikabe public-only hint gate.

Covers the Python subprocess wrapper (tools.nurikabe_hints) and the Node
checker (app/scripts/verify-nurikabe-hints.mjs) against real archive boards:
one that the public hint walk completes and one that it honestly stalls on.
"""

from __future__ import annotations

import subprocess
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import pytest
from tools import nurikabe_hints
from tools.nurikabe_gate import check_candidate

from queens_engine import Puzzle, PuzzleType, load_puzzle

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "app" / "public" / "puzzles"

# A board the current public-only hint engine completes from empty.
COMPATIBLE_ID = "2026-10-12-nurikabe"
# One of the 11/96 historic boards where the public hint walk honestly stalls.
STALLED_ID = "2026-10-25-nurikabe"


@pytest.fixture
def completing_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{COMPATIBLE_ID}.json")


@pytest.fixture
def stalled_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{STALLED_ID}.json")


@pytest.mark.parametrize(
    ("returncode", "output", "expected"), [(0, "solved\n", True), (1, "stalled\n", False)]
)
def test_transport_reports_solved_or_stalled(
    completing_puzzle: Puzzle, returncode: int, output: str, expected: bool
) -> None:
    result = subprocess.CompletedProcess([], returncode, stdout=output, stderr="")
    with patch.object(nurikabe_hints.subprocess, "run", return_value=result):
        assert nurikabe_hints.nurikabe_hints_solve(completing_puzzle) is expected


def test_transport_errors_do_not_look_like_a_stalled_board(completing_puzzle: Puzzle) -> None:
    result = subprocess.CompletedProcess([], 2, stdout="", stderr="checker failed")
    with (
        patch.object(nurikabe_hints.subprocess, "run", return_value=result),
        pytest.raises(RuntimeError, match="checker failed"),
    ):
        nurikabe_hints.nurikabe_hints_solve(completing_puzzle)


def test_unexpected_exit_one_is_a_checker_error(completing_puzzle: Puzzle) -> None:
    result = subprocess.CompletedProcess([], 1, stdout="", stderr="module not found")
    with (
        patch.object(nurikabe_hints.subprocess, "run", return_value=result),
        pytest.raises(RuntimeError, match="module not found"),
    ):
        nurikabe_hints.nurikabe_hints_solve(completing_puzzle)


def test_transport_timeout_stops_the_gate(completing_puzzle: Puzzle) -> None:
    with (
        patch.object(
            nurikabe_hints.subprocess,
            "run",
            side_effect=subprocess.TimeoutExpired("node", 60),
        ),
        pytest.raises(RuntimeError, match="hint check could not run"),
    ):
        nurikabe_hints.nurikabe_hints_solve(completing_puzzle)


def test_non_nurikabe_puzzle_is_rejected_by_the_gate(completing_puzzle: Puzzle) -> None:
    wrong = replace(completing_puzzle, puzzle_type=PuzzleType.QUEENS)
    with pytest.raises(ValueError, match="only applies to nurikabe"):
        check_candidate(wrong)


def _node_deps_available() -> bool:
    return (ROOT / "app" / "node_modules" / "vite").exists()


requires_node = pytest.mark.skipif(
    not _node_deps_available(), reason="app node_modules not installed"
)


@requires_node
def test_real_checker_completes_a_compatible_archive_board(completing_puzzle: Puzzle) -> None:
    """Integration: the actual Node checker solves a board the hints complete."""
    assert nurikabe_hints.nurikabe_hints_solve(completing_puzzle) is True


@requires_node
def test_real_checker_reports_stall_on_a_stalled_archive_board(stalled_puzzle: Puzzle) -> None:
    """Integration: the actual Node checker honestly reports a stalled board."""
    assert nurikabe_hints.nurikabe_hints_solve(stalled_puzzle) is False
