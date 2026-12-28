"""Tests for the prospective Nurikabe publication gate policy.

The gate is explicitly unactivated: GATE_ACTIVE is False, GATE_ACTIVATION_DAY
is None, and generate_gated is a zero-behavior-change wrapper around the
rulebook's own generate. These tests pin that inactivity, the versioned policy
shape, exact new-date replay, and seed-bump behavior under a simulated active
policy — all using actual daily IDs, without touching the live publish path.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest
from tools import nurikabe_gate
from tools.nurikabe_gate import (
    GATE_ACTIVATION_DAY,
    GATE_ACTIVE,
    GATE_POLICY_VERSION,
    NurikabeGatePolicy,
    check_candidate,
    gate_policy,
    generate_gated,
)

from queens_engine import Puzzle, PuzzleType, load_puzzle, rulebook_for
from queens_engine.nurikabe import NurikabeGrid

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "app" / "public" / "puzzles"

# Actual daily IDs from the committed archive.
COMPLETING_ID = "2026-10-12-nurikabe"
STALLED_ID = "2026-10-25-nurikabe"


def _active_policy(activation_day: date) -> NurikabeGatePolicy:
    """A simulated active policy for testing the gate path in isolation."""
    return NurikabeGatePolicy(
        version=GATE_POLICY_VERSION,
        active=True,
        activation_day=activation_day,
        max_seed_bumps=4,
    )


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
    assert not policy.applies_to(date(2026, 10, 12))
    assert not policy.applies_to(date(2099, 12, 31))


def test_active_policy_without_activation_day_never_applies() -> None:
    policy = NurikabeGatePolicy(version=1, active=True, activation_day=None, max_seed_bumps=4)
    assert not policy.applies_to(date(2026, 10, 12))


def test_active_policy_applies_only_on_or_after_activation_day() -> None:
    policy = _active_policy(date(2026, 11, 1))
    assert not policy.applies_to(date(2026, 10, 31))
    assert policy.applies_to(date(2026, 11, 1))
    assert policy.applies_to(date(2026, 11, 2))


def test_generate_gated_inactive_replays_exactly(completing_puzzle: Puzzle) -> None:
    """Inactive gate: same seed + same daily ID reproduces the same board."""
    book = rulebook_for(PuzzleType.NURIKABE)
    direct = book.generate(seed=completing_puzzle.seed, puzzle_id=completing_puzzle.id)
    gated = generate_gated(completing_puzzle.id, completing_puzzle.seed)
    assert gated == direct
    assert gated.seed == completing_puzzle.seed
    assert isinstance(gated.board, NurikabeGrid)
    assert isinstance(completing_puzzle.board, NurikabeGrid)
    assert gated.board.clues == completing_puzzle.board.clues


def test_generate_gated_inactive_does_not_call_the_hint_checker(completing_puzzle: Puzzle) -> None:
    with patch.object(nurikabe_gate, "nurikabe_hints_solve") as check:
        generate_gated(completing_puzzle.id, completing_puzzle.seed)
    check.assert_not_called()


def test_generate_gated_active_accepts_first_passing_candidate(completing_puzzle: Puzzle) -> None:
    """Active gate: a candidate that passes the hint walk is accepted as-is."""
    policy = _active_policy(date(2026, 1, 1))
    with patch.object(nurikabe_gate, "nurikabe_hints_solve", return_value=True) as check:
        result = generate_gated(completing_puzzle.id, completing_puzzle.seed, policy=policy)
    assert result.seed == completing_puzzle.seed
    assert check.call_count == 1


def test_generate_gated_active_bumps_seed_on_stall(completing_puzzle: Puzzle) -> None:
    """Active gate: a stalled candidate is rejected and the seed bumps by one."""
    book = rulebook_for(PuzzleType.NURIKABE)
    policy = _active_policy(date(2026, 1, 1))
    first = book.generate(seed=completing_puzzle.seed, puzzle_id=completing_puzzle.id)
    next_seed = (completing_puzzle.seed + 1) % (2**32)
    second = book.generate(seed=next_seed, puzzle_id=completing_puzzle.id)
    assert isinstance(first.board, NurikabeGrid)
    assert isinstance(second.board, NurikabeGrid)
    assert first.board.clues != second.board.clues  # distinct boards per seed
    with patch.object(nurikabe_gate, "nurikabe_hints_solve", side_effect=[False, True]) as check:
        result = generate_gated(completing_puzzle.id, completing_puzzle.seed, policy=policy)
    assert result.seed == next_seed
    assert check.call_count == 2


def test_generate_gated_active_fails_loudly_after_max_bumps(completing_puzzle: Puzzle) -> None:
    policy = _active_policy(date(2026, 1, 1))
    with (
        patch.object(nurikabe_gate, "nurikabe_hints_solve", return_value=False) as check,
        pytest.raises(RuntimeError, match="no nurikabe board passed"),
    ):
        generate_gated(completing_puzzle.id, completing_puzzle.seed, policy=policy)
    assert check.call_count == policy.max_seed_bumps


def test_generate_gated_active_skips_days_before_activation(completing_puzzle: Puzzle) -> None:
    """A day before the activation date bypasses the gate entirely."""
    policy = _active_policy(date(2099, 1, 1))
    with patch.object(nurikabe_gate, "nurikabe_hints_solve") as check:
        result = generate_gated(completing_puzzle.id, completing_puzzle.seed, policy=policy)
    assert result.seed == completing_puzzle.seed
    check.assert_not_called()


def test_check_candidate_rejects_non_nurikabe(completing_puzzle: Puzzle) -> None:
    wrong = replace(completing_puzzle, puzzle_type=PuzzleType.TRAIN_TRACKS)
    with pytest.raises(ValueError, match="only applies to nurikabe"):
        check_candidate(wrong)


@pytest.fixture
def completing_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")


def _node_deps_available() -> bool:
    return (ROOT / "app" / "node_modules" / "vite").exists()


@pytest.mark.skipif(not _node_deps_available(), reason="app node_modules not installed")
def test_real_gate_accepts_completing_board_and_rejects_stalled_board() -> None:
    """Integration: the real transport accepts a completer, rejects a staller."""
    completing = load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")
    stalled = load_puzzle(ARCHIVE / f"{STALLED_ID}.json")
    assert check_candidate(completing) is True
    assert check_candidate(stalled) is False
