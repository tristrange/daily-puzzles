"""Prospective Nurikabe publication gate — unactivated, versioned policy.

This module defines the policy half of the prospective Nurikabe logical-generator
gate (issue #294). The gate check itself lives in `tools.nurikabe_hints` (Python
subprocess → Node → Vite `ssrLoadModule` over the same TypeScript domain modules
the app ships) and is wired into `tools.publish._generate` behind the policy
flag defined here. The policy is explicitly inactive: `GATE_ACTIVE` is False and
`GATE_ACTIVATION_DAY` is None, so the publisher code path is a no-op and daily
publishing is completely unaffected. There is no automatic date-based cutover —
activation requires a deliberate manual change to both constants in one auditable
commit.

A candidate board is accepted only when:

1. The public hint walk reaches a legal sea-only completion from the empty board
   using only `findNurikabeHint` + `applyNurikabeHint` — no answer-key-directed
   selection, no recursive completion branch search. Land dots are optional
   working marks in Nurikabe, so `isNurikabeSolved` treating blank cells as land
   is the intended completion condition. The built-in trial fallback tries both
   values for every cell in board order, which is public-information-only.
2. After the walk, blank cells are normalized to land (a legal partition
   logically determines the remaining cells) and the result is compared against
   the exact solver's previously certified unique solution (`solveNurikabe`).
   The exact solver runs only after the walk; it never directed any walk decision.

An honest stall (`findNurikabeHint` returns `none` while unsolved) rejects the
candidate and bumps the seed, exactly like the existing Train Tracks / Star
Battle hint gates in `tools.publish`. Checker errors and timeouts fail closed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from tools.nurikabe_hints import nurikabe_hints_solve

from queens_engine import Puzzle, PuzzleType

#: Policy version. Bumped whenever the gate's acceptance criteria change.
GATE_POLICY_VERSION = 1

#: Whether the gate is active. Explicitly False — this is a prospective gate,
#: not a live one. Activation is a deliberate manual change, never automatic.
GATE_ACTIVE = False

#: The first day the gate would apply to. None means "no cutover scheduled" —
#: there is no arbitrary auto-date. When activation is eventually chosen, this
#: must be set to an explicit ISO date in the same change that sets
#: GATE_ACTIVE = True, so the cutover is auditable and reproducible.
GATE_ACTIVATION_DAY: date | None = None


@dataclass(frozen=True)
class NurikabeGatePolicy:
    """The versioned cutover policy for the prospective Nurikabe hint gate."""

    version: int
    active: bool
    activation_day: date | None

    def applies_to(self, day: date) -> bool:
        """Whether the gate applies to a given day. Inactive means never."""
        if not self.active:
            return False
        if self.activation_day is None:
            return False
        return day >= self.activation_day


def gate_policy() -> NurikabeGatePolicy:
    """The current gate policy. Inactive by default; no automatic cutover."""
    return NurikabeGatePolicy(
        version=GATE_POLICY_VERSION,
        active=GATE_ACTIVE,
        activation_day=GATE_ACTIVATION_DAY,
    )


def gate_applies_to(puzzle_id: str) -> bool:
    """Whether the gate policy applies to a given daily puzzle ID.

    Used by `tools.publish._generate` to decide whether to run the hint check
    for a Nurikabe candidate. Returns False for any non-Nurikabe ID and for all
    IDs while the policy is inactive.
    """
    if not puzzle_id.endswith("-nurikabe"):
        return False
    try:
        day = date.fromisoformat(puzzle_id.removesuffix("-nurikabe"))
    except ValueError:
        return False
    return gate_policy().applies_to(day)


def check_candidate(puzzle: Puzzle) -> bool:
    """Run the public-only hint gate on one candidate. True = accept.

    This is the raw gate check, independent of policy activation. It always
    runs the full transport: public hint walk to legal completion + blank-to-land
    normalization + independent exact-solution comparison. Raises RuntimeError
    on checker errors or timeouts (fail closed).
    """
    if puzzle.puzzle_type is not PuzzleType.NURIKABE:
        raise ValueError(f"gate only applies to nurikabe, got {puzzle.puzzle_type.value}")
    return nurikabe_hints_solve(puzzle)
