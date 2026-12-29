"""Prospective publisher policy. Only a reviewed future puzzle date enables it."""

from __future__ import annotations

from datetime import date
from time import monotonic

from tools.star_public_hints import star_public_hints_solve

from queens_engine import Puzzle, PuzzleType, split_puzzle_id

GATE_ACTIVATION_DAY: date | None = None
# Bound all retries for a single slot. Time never selects a different seed.
SLOT_SECONDS = 120


def gate_applies_to(puzzle_id: str) -> bool:
    split = split_puzzle_id(puzzle_id)
    return (
        GATE_ACTIVATION_DAY is not None
        and split is not None
        and split[1] is PuzzleType.STAR_BATTLE
        and split[0] >= GATE_ACTIVATION_DAY
    )


def remaining_seconds(deadline: float) -> float:
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise RuntimeError("Star Battle public proof exceeded its publication deadline")
    return remaining


def check_candidate(puzzle: Puzzle, *, deadline: float) -> bool:
    """Only an honest stall can return False. Never retry a timeout."""
    split = split_puzzle_id(puzzle.id)
    if (
        puzzle.puzzle_type is not PuzzleType.STAR_BATTLE
        or split is None
        or split[1] is not PuzzleType.STAR_BATTLE
    ):
        raise RuntimeError("Expected a canonical Star Battle candidate")
    return star_public_hints_solve(puzzle, timeout=remaining_seconds(deadline))
