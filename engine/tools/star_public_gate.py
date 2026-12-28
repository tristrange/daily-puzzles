"""Prospective Star Battle public-logic publication gate — unactivated, versioned policy.

This module is the policy half of the prospective Star Battle public-logic
admission gate. It is deliberately NOT activated: `GATE_ACTIVE` is False and
`GATE_ACTIVATION_DAY` is None, so the publisher code path is a no-op and daily
publishing is completely unaffected. There is no automatic date-based cutover —
activation requires a deliberate manual change to both constants in one
auditable commit, after review of the benchmark data.

The gate reuses the app's actual public-only hint engine via the transport in
`tools.star_public_hints` (Python subprocess → Node → Vite `ssrLoadModule` over
the same TypeScript domain modules the app ships). A candidate board is accepted
only when:

1. The public hint walk completes from the empty board using only
   `publicHint` (via `publicMarksHintFor`) — direct named deduction rules
   (singles, fill, intersection, subset, arrangement, joint-pair, triple-joint)
   and bounded what-if trial refutations that try both assumptions per
   candidate cell in deterministic board order. No answer-key-directed
   selection, no recursive completion branch search, no exact solver during
   the walk.
2. After the walk, the finished board is independently confirmed as a legal
   Star Battle solution (`isSolved`) and matches the exact solver's certified
   unique solution (`solveMarks`). The exact solver runs only after the walk;
   it never directed any walk decision.

An honest stall (`publicHint` returns `none` while unsolved) rejects the
candidate and bumps the seed, exactly like the existing Train Tracks / Star
Battle hint gates in `tools.publish`. Checker errors and timeouts fail closed.

The existing `star_hints.py` / `verify-star-hints.mjs` pair (answer-dependent
`checkedHint`) is untouched and continues to serve the historical
generation/replay contract.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from tools.star_public_hints import star_public_hints_solve

from queens_engine import Puzzle, PuzzleType, split_puzzle_id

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
class StarPublicGatePolicy:
    """The versioned cutover policy for the prospective Star Battle public-logic gate."""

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


def gate_policy() -> StarPublicGatePolicy:
    """The current gate policy. Inactive by default; no automatic cutover."""
    return StarPublicGatePolicy(
        version=GATE_POLICY_VERSION,
        active=GATE_ACTIVE,
        activation_day=GATE_ACTIVATION_DAY,
    )


def gate_applies_to(puzzle_id: str) -> bool:
    """Whether the gate policy applies to a given daily puzzle ID.

    Used by `tools.publish._generate` to decide whether to run the public hint
    check for a Star Battle candidate. Returns False for any non-Star-Battle ID
    (parsed via the canonical `split_puzzle_id`) and for all IDs while the
    policy is inactive.
    """
    split = split_puzzle_id(puzzle_id)
    if split is None or split[1] is not PuzzleType.STAR_BATTLE:
        return False
    day, _ = split
    return gate_policy().applies_to(day)


def check_candidate(puzzle: Puzzle) -> bool:
    """Run the public-only hint gate on one candidate. True = accept.

    This is the raw gate check, independent of policy activation. It always
    runs the full transport: public hint walk from empty + independent
    legal-board check + exact unique-solution comparison. Raises RuntimeError
    on checker errors or timeouts (fail closed).
    """
    if puzzle.puzzle_type is not PuzzleType.STAR_BATTLE:
        raise ValueError(f"gate only applies to star-battle, got {puzzle.puzzle_type.value}")
    return star_public_hints_solve(puzzle)
