"""Tests for the prospective Star Battle public-logic gate policy and publisher wiring.

The gate is explicitly unactivated: GATE_ACTIVE is False, GATE_ACTIVATION_DAY
is None, and the publisher's `_generate` check is a no-op. These tests pin that
inactivity, the versioned policy shape, exact date-boundary behavior, the
publisher integration at the mocked policy boundary (active vs inactive),
seed-bump-on-stall through the real `_generate` code path, fail-closed behavior
on checker errors, and historical replay preservation — all using actual daily
IDs from the committed archive.
"""

from __future__ import annotations

import subprocess
from dataclasses import replace
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest
from tools import publish, star_public_gate, star_public_hints
from tools.generate import LOGIC_ONLY_TRIES
from tools.star_public_gate import (
    GATE_ACTIVATION_DAY,
    GATE_ACTIVE,
    GATE_POLICY_VERSION,
    StarPublicGatePolicy,
    check_candidate,
    gate_applies_to,
    gate_policy,
)

from queens_engine import Puzzle, PuzzleType, load_puzzle, rulebook_for

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "app" / "public" / "puzzles"

# Actual daily IDs from the committed archive. All 96 archived star boards
# complete under the public-only hint walk (verified by --archive), so the
# completing fixture is any real archived board.
COMPLETING_ID = "2026-09-26-star"
LATER_ID = "2026-12-30-star"


def _active_policy(activation_day: date) -> StarPublicGatePolicy:
    """A simulated active policy for testing the gate path in isolation."""
    return StarPublicGatePolicy(
        version=GATE_POLICY_VERSION,
        active=True,
        activation_day=activation_day,
    )


def _pub_generate(puzzle_id: str, seed: int, puzzle_type: PuzzleType = PuzzleType.STAR_BATTLE):
    """Thin wrapper around publish._generate to keep call sites under line length."""
    return publish._generate(puzzle_type, puzzle_id, seed)  # pyright: ignore[reportPrivateUsage]


@pytest.fixture
def completing_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")


# --- Policy shape and inactivity ---


def test_policy_is_explicitly_inactive_with_no_auto_date() -> None:
    assert GATE_ACTIVE is False
    assert GATE_ACTIVATION_DAY is None
    policy = gate_policy()
    assert policy.active is False
    assert policy.activation_day is None
    assert policy.version == GATE_POLICY_VERSION


def test_inactive_policy_never_applies_to_any_day() -> None:
    policy = gate_policy()
    assert not policy.applies_to(date(2026, 1, 1))
    assert not policy.applies_to(date(2026, 9, 26))
    assert not policy.applies_to(date(2099, 12, 31))


def test_active_policy_without_activation_day_never_applies() -> None:
    policy = StarPublicGatePolicy(version=1, active=True, activation_day=None)
    assert not policy.applies_to(date(2026, 9, 26))
    assert not policy.applies_to(date(2099, 12, 31))


# --- Exact boundary tests ---


def test_active_policy_boundary_day_before_not_covered() -> None:
    policy = _active_policy(date(2027, 1, 1))
    assert not policy.applies_to(date(2026, 12, 31))


def test_active_policy_boundary_activation_day_covered() -> None:
    policy = _active_policy(date(2027, 1, 1))
    assert policy.applies_to(date(2027, 1, 1))


def test_active_policy_boundary_day_after_covered() -> None:
    policy = _active_policy(date(2027, 1, 1))
    assert policy.applies_to(date(2027, 1, 2))


def test_gate_applies_to_canonical_star_id_only() -> None:
    """Canonical IDs: only *-star suffixes parse as Star Battle."""
    with patch.object(star_public_gate, "GATE_ACTIVE", True), patch.object(
        star_public_gate, "GATE_ACTIVATION_DAY", date(2026, 1, 1)
    ):
        assert gate_applies_to("2026-09-26-star") is True
        assert gate_applies_to("2026-09-26") is False  # queens, no suffix
        assert gate_applies_to("2026-09-26-nurikabe") is False
        assert gate_applies_to("2026-09-26-tracks") is False
        assert gate_applies_to("not-a-date-star") is False
        assert gate_applies_to("20260926-star") is False  # non-canonical date spellings


def test_gate_applies_to_inactive_policy_returns_false_for_star_id() -> None:
    assert gate_applies_to("2026-09-26-star") is False
    assert gate_applies_to("2099-12-31-star") is False


# --- Transport: fail-closed behavior ---


@pytest.mark.parametrize(
    ("returncode", "output", "expected"), [(0, "solved\n", True), (1, "stalled\n", False)]
)
def test_transport_reports_solved_or_stalled(
    completing_puzzle: Puzzle, returncode: int, output: str, expected: bool
) -> None:
    result = subprocess.CompletedProcess([], returncode, stdout=output, stderr="")
    with patch.object(star_public_hints.subprocess, "run", return_value=result):
        assert star_public_hints.star_public_hints_solve(completing_puzzle) is expected


def test_transport_errors_do_not_look_like_a_stalled_board(completing_puzzle: Puzzle) -> None:
    result = subprocess.CompletedProcess([], 2, stdout="", stderr="checker failed")
    with (
        patch.object(star_public_hints.subprocess, "run", return_value=result),
        pytest.raises(RuntimeError, match="checker failed"),
    ):
        star_public_hints.star_public_hints_solve(completing_puzzle)


def test_transport_unexpected_exit_one_is_a_checker_error(completing_puzzle: Puzzle) -> None:
    result = subprocess.CompletedProcess([], 1, stdout="", stderr="module not found")
    with (
        patch.object(star_public_hints.subprocess, "run", return_value=result),
        pytest.raises(RuntimeError, match="module not found"),
    ):
        star_public_hints.star_public_hints_solve(completing_puzzle)


def test_transport_timeout_stops_publication(completing_puzzle: Puzzle) -> None:
    with (
        patch.object(
            star_public_hints.subprocess,
            "run",
            side_effect=subprocess.TimeoutExpired("node", 120),
        ),
        pytest.raises(RuntimeError, match="public hint check could not run"),
    ):
        star_public_hints.star_public_hints_solve(completing_puzzle)


def test_check_candidate_rejects_non_star_battle(completing_puzzle: Puzzle) -> None:
    wrong = replace(completing_puzzle, puzzle_type=PuzzleType.QUEENS)
    with pytest.raises(ValueError, match="only applies to star-battle"):
        check_candidate(wrong)


# --- Publisher integration: inactive policy is a no-op ---


def test_publisher_inactive_gate_does_not_call_the_checker(completing_puzzle: Puzzle) -> None:
    """Inactive policy: _generate never invokes the public gate checker."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_check") as gate_check,
    ):
        _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    gate_check.assert_not_called()


def test_publisher_inactive_gate_replays_exactly(completing_puzzle: Puzzle) -> None:
    """Inactive gate: same seed + same daily ID reproduces the same board."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    direct = book.generate(seed=completing_puzzle.seed, puzzle_id=completing_puzzle.id)
    with patch.object(publish, "star_hints_solve", return_value=True):
        gated, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert gated == direct
    assert gated.seed == completing_puzzle.seed


# --- Publisher integration: simulated active policy ---


def test_publisher_active_gate_accepts_first_passing_candidate(completing_puzzle: Puzzle) -> None:
    """Active gate: a candidate that passes the public walk is accepted as-is."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_applies_to", return_value=True),
        patch.object(publish, "star_public_gate_check", return_value=True) as gate_check,
    ):
        result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result.seed == completing_puzzle.seed
    assert gate_check.call_count == 1


def test_publisher_active_gate_bumps_seed_on_stall(completing_puzzle: Puzzle) -> None:
    """Active gate: a stalled candidate is rejected and the seed bumps by one."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    rejected = replace(completing_puzzle, seed=41)
    accepted = replace(completing_puzzle, seed=42)
    with (
        patch.object(book, "generate", side_effect=[rejected, accepted]) as generate,
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_applies_to", return_value=True),
        patch.object(
            publish, "star_public_gate_check", side_effect=[False, True]
        ) as gate_check,
    ):
        result, _ = _pub_generate(completing_puzzle.id, 41)
    assert result.seed == 42
    assert [call.kwargs["seed"] for call in generate.call_args_list] == [41, 42]
    assert gate_check.call_count == 2


def test_publisher_active_gate_fails_loudly_after_max_bumps(completing_puzzle: Puzzle) -> None:
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_applies_to", return_value=True),
        patch.object(publish, "star_public_gate_check", return_value=False) as gate_check,
        pytest.raises(RuntimeError, match="no star-battle board"),
    ):
        _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert gate_check.call_count == LOGIC_ONLY_TRIES


def test_publisher_active_gate_skips_days_before_activation(completing_puzzle: Puzzle) -> None:
    """A day before the activation date bypasses the gate entirely."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_applies_to", return_value=False),
        patch.object(publish, "star_public_gate_check") as gate_check,
    ):
        result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result.seed == completing_puzzle.seed
    gate_check.assert_not_called()


def test_publisher_active_gate_checker_error_fails_closed(completing_puzzle: Puzzle) -> None:
    """A checker error aborts publication rather than accepting the candidate."""
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "star_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_applies_to", return_value=True),
        patch.object(
            publish, "star_public_gate_check", side_effect=RuntimeError("checker failed")
        ),
        pytest.raises(RuntimeError, match="checker failed"),
    ):
        _pub_generate(completing_puzzle.id, completing_puzzle.seed)


def test_publisher_gate_does_not_affect_other_types(completing_puzzle: Puzzle) -> None:
    """Non-Star-Battle types never invoke the gate, active or not."""
    book = rulebook_for(PuzzleType.TRAIN_TRACKS)
    with (
        patch.object(book, "generate", return_value=completing_puzzle),
        patch.object(publish, "tracks_hints_solve", return_value=True),
        patch.object(publish, "star_public_gate_check") as gate_check,
    ):
        _pub_generate("2026-09-26-tracks", 41, PuzzleType.TRAIN_TRACKS)
    gate_check.assert_not_called()


# --- Real transport integration (requires app node_modules) ---


def _node_deps_available() -> bool:
    return (ROOT / "app" / "node_modules" / "vite").exists()


@pytest.mark.skipif(not _node_deps_available(), reason="app node_modules not installed")
def test_real_gate_accepts_archived_board() -> None:
    """Integration: the real transport accepts a known-completing archived board."""
    puzzle = load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")
    assert check_candidate(puzzle) is True


@pytest.mark.skipif(not _node_deps_available(), reason="app node_modules not installed")
def test_real_gate_accepts_later_archived_board() -> None:
    """Integration: a second archived board at a different date also passes."""
    puzzle = load_puzzle(ARCHIVE / f"{LATER_ID}.json")
    assert check_candidate(puzzle) is True
