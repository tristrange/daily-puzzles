"""Tests for the prospective Nurikabe publication gate policy and publisher wiring.

The gate is explicitly unactivated: GATE_ACTIVE is False, GATE_ACTIVATION_DAY
is None, and the publisher's `_generate` check is a no-op. These tests pin that
inactivity, the versioned policy shape, the publisher integration at the mocked
policy boundary (active vs inactive), seed-bump-on-stall through the real
`_generate` code path, and fail-closed behavior — all using actual daily IDs.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest
from tools import publish
from tools.generate import LOGIC_ONLY_TRIES
from tools.nurikabe_gate import (
    GATE_ACTIVATION_DAY,
    GATE_ACTIVE,
    GATE_POLICY_VERSION,
    NurikabeGatePolicy,
    check_candidate,
    gate_applies_to,
    gate_policy,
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
    )


def _pub_generate(puzzle_id: str, seed: int, puzzle_type: PuzzleType = PuzzleType.NURIKABE):
    """Thin wrapper around publish._generate to keep call sites under line length."""
    return publish._generate(puzzle_type, puzzle_id, seed)  # pyright: ignore[reportPrivateUsage]


@pytest.fixture
def completing_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")


@pytest.fixture
def stalled_puzzle() -> Puzzle:
    return load_puzzle(ARCHIVE / f"{STALLED_ID}.json")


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
    assert not policy.applies_to(date(2026, 10, 12))
    assert not policy.applies_to(date(2099, 12, 31))


def test_active_policy_without_activation_day_never_applies() -> None:
    policy = NurikabeGatePolicy(version=1, active=True, activation_day=None)
    assert not policy.applies_to(date(2026, 10, 12))


def test_active_policy_applies_only_on_or_after_activation_day() -> None:
    policy = _active_policy(date(2026, 11, 1))
    assert not policy.applies_to(date(2026, 10, 31))
    assert policy.applies_to(date(2026, 11, 1))
    assert policy.applies_to(date(2026, 11, 2))


def test_gate_applies_to_rejects_non_nurikabe_ids() -> None:
    assert not gate_applies_to("2026-10-12")
    assert not gate_applies_to("2026-10-12-tracks-small")
    assert not gate_applies_to("not-a-date-nurikabe")


def test_gate_applies_to_inactive_for_nurikabe_ids() -> None:
    # Policy is inactive, so even valid Nurikabe daily IDs return False.
    assert not gate_applies_to(COMPLETING_ID)
    assert not gate_applies_to("2099-12-31-nurikabe")


# --- Publisher integration: inactive policy is a no-op ---


def test_publisher_inactive_policy_never_calls_gate(completing_puzzle: Puzzle) -> None:
    """With the default inactive policy, _generate never invokes the hint check."""
    with patch.object(publish, "nurikabe_gate_check") as check:
        result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result.seed == completing_puzzle.seed
    check.assert_not_called()


def test_publisher_inactive_replays_exactly(completing_puzzle: Puzzle) -> None:
    """Inactive gate: same seed + same daily ID reproduces the same board."""
    book = rulebook_for(PuzzleType.NURIKABE)
    direct = book.generate(seed=completing_puzzle.seed, puzzle_id=completing_puzzle.id)
    result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result == direct
    assert isinstance(result.board, NurikabeGrid)
    assert isinstance(completing_puzzle.board, NurikabeGrid)
    assert result.board.clues == completing_puzzle.board.clues


# --- Publisher integration: mocked active-policy boundary ---


def test_publisher_active_accepts_first_passing(completing_puzzle: Puzzle) -> None:
    """Active policy + passing candidate: accepted at the original seed."""
    with (
        patch.object(publish, "nurikabe_gate_applies_to", return_value=True),
        patch.object(publish, "nurikabe_gate_check", return_value=True) as check,
    ):
        result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result.seed == completing_puzzle.seed
    assert check.call_count == 1


def test_publisher_active_bumps_seed_on_stall(completing_puzzle: Puzzle) -> None:
    """Active policy + stalled candidate: seed bumps by one, next accepted."""
    book = rulebook_for(PuzzleType.NURIKABE)
    next_seed = (completing_puzzle.seed + 1) % (2**32)
    first = book.generate(seed=completing_puzzle.seed, puzzle_id=completing_puzzle.id)
    second = book.generate(seed=next_seed, puzzle_id=completing_puzzle.id)
    assert isinstance(first.board, NurikabeGrid)
    assert isinstance(second.board, NurikabeGrid)
    assert first.board.clues != second.board.clues
    with (
        patch.object(publish, "nurikabe_gate_applies_to", return_value=True),
        patch.object(publish, "nurikabe_gate_check", side_effect=[False, True]) as check,
    ):
        result, _ = _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert result.seed == next_seed
    assert check.call_count == 2


def test_publisher_active_fails_closed_on_checker_error(completing_puzzle: Puzzle) -> None:
    """Active policy + checker error: RuntimeError propagates, nothing accepted."""
    with (
        patch.object(publish, "nurikabe_gate_applies_to", return_value=True),
        patch.object(publish, "nurikabe_gate_check", side_effect=RuntimeError("checker failed")),
        pytest.raises(RuntimeError, match="checker failed"),
    ):
        _pub_generate(completing_puzzle.id, completing_puzzle.seed)


def test_publisher_active_exhausts_seed_bumps(completing_puzzle: Puzzle) -> None:
    """Active policy + all candidates stall: fails loudly after LOGIC_ONLY_TRIES."""
    book = rulebook_for(PuzzleType.NURIKABE)
    # This tests the publisher's loop, not 32 expensive exact generations.
    # Return a certified fixture every time while the gate rejects each candidate.
    with (
        patch.object(type(book), "generate", return_value=completing_puzzle) as generate,
        patch.object(publish, "nurikabe_gate_applies_to", return_value=True),
        patch.object(publish, "nurikabe_gate_check", return_value=False) as check,
        pytest.raises(RuntimeError, match="no nurikabe board"),
    ):
        _pub_generate(completing_puzzle.id, completing_puzzle.seed)
    assert check.call_count == LOGIC_ONLY_TRIES
    assert [call.kwargs["seed"] for call in generate.call_args_list] == [
        (completing_puzzle.seed + bump) % (2**32) for bump in range(LOGIC_ONLY_TRIES)
    ]


def test_publisher_gate_skips_non_nurikabe(completing_puzzle: Puzzle) -> None:
    """The gate check only fires for Nurikabe; other types are unaffected."""
    book = rulebook_for(PuzzleType.TRAIN_TRACKS)
    tracks_puzzle = replace(
        completing_puzzle, puzzle_type=PuzzleType.TRAIN_TRACKS, id="2026-11-05-tracks-small"
    )
    with (
        patch.object(book, "generate", return_value=tracks_puzzle),
        patch.object(publish, "rulebook_for", return_value=book),
        patch.object(publish, "nurikabe_gate_applies_to", return_value=True),
        patch.object(publish, "nurikabe_gate_check") as check,
        patch.object(publish, "tracks_hints_solve", return_value=True),
    ):
        _pub_generate(tracks_puzzle.id, completing_puzzle.seed, PuzzleType.TRAIN_TRACKS)
    check.assert_not_called()


# --- Raw gate check ---


def test_check_candidate_rejects_non_nurikabe(completing_puzzle: Puzzle) -> None:
    wrong = replace(completing_puzzle, puzzle_type=PuzzleType.QUEENS)
    with pytest.raises(ValueError, match="only applies to nurikabe"):
        check_candidate(wrong)


# --- Real transport integration (skipped when app deps are absent) ---


def _node_deps_available() -> bool:
    return (ROOT / "app" / "node_modules" / "vite").exists()


@pytest.mark.skipif(not _node_deps_available(), reason="app node_modules not installed")
def test_real_gate_accepts_completing_board_and_rejects_stalled_board() -> None:
    """Integration: the real transport accepts a completer, rejects a staller."""
    completing = load_puzzle(ARCHIVE / f"{COMPLETING_ID}.json")
    stalled = load_puzzle(ARCHIVE / f"{STALLED_ID}.json")
    assert check_candidate(completing) is True
    assert check_candidate(stalled) is False
