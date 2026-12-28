"""Prospective Nurikabe publication gate — unactivated, versioned policy.

This module is the policy half of the prospective Nurikabe logical-generator
gate (issue #294). It is deliberately NOT wired into `tools.publish`: the policy
is explicitly inactive, there is no automatic date-based cutover, and activating
it requires a deliberate manual change to `GATE_ACTIVE` plus a corresponding
`publish.py` integration. Until then, daily publishing is completely unaffected
and the committed archive is never replaced or regenerated.

The gate reuses the app's actual public-only hint engine via the transport in
`tools.nurikabe_hints` (Python subprocess → Node → Vite `ssrLoadModule` over the
same TypeScript domain modules the app ships). A candidate board is accepted
only when:

1. The public hint walk completes from the empty board using only
   `findNurikabeHint` + `applyNurikabeHint` — no answer-key-directed selection,
   no recursive completion branch search. The built-in trial fallback tries both
   values for every cell in board order, which is public-information-only.
2. After the walk, the finished grid is independently confirmed as a legal
   Nurikabe solution (`isNurikabeSolved`) and matches the exact solver's
   previously certified unique solution (`solveNurikabe`). The exact solver runs
   only after the walk; it never directed any walk decision.

An honest stall (`findNurikabeHint` returns `none` while unsolved) rejects the
candidate and bumps the seed, exactly like the existing Train Tracks / Star
Battle hint gates in `tools.publish`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from tools.nurikabe_hints import nurikabe_hints_solve

from queens_engine import Puzzle, PuzzleType, rulebook_for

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

#: Maximum seed bumps the gate will try before failing loudly, mirroring
#: LOGIC_ONLY_TRIES in tools.generate for the other hint-gated families.
GATE_MAX_SEED_BUMPS = 32


@dataclass(frozen=True)
class NurikabeGatePolicy:
    """The versioned cutover policy for the prospective Nurikabe hint gate."""

    version: int
    active: bool
    activation_day: date | None
    max_seed_bumps: int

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
        max_seed_bumps=GATE_MAX_SEED_BUMPS,
    )


def check_candidate(puzzle: Puzzle) -> bool:
    """Run the public-only hint gate on one candidate. True = accept.

    This is the raw gate check, independent of policy activation. It always
    runs the full transport: public hint walk + independent exact-solution
    comparison. Raises RuntimeError on checker errors or timeouts (fail closed).
    """
    if puzzle.puzzle_type is not PuzzleType.NURIKABE:
        raise ValueError(f"gate only applies to nurikabe, got {puzzle.puzzle_type.value}")
    return nurikabe_hints_solve(puzzle)


def generate_gated(
    puzzle_id: str,
    seed: int,
    *,
    policy: NurikabeGatePolicy | None = None,
) -> Puzzle:
    """Generate a Nurikabe puzzle, applying the gate policy to each candidate.

    When the policy is inactive (the default), this is a thin wrapper around the
    rulebook's own generate — zero behavior change. When active, each candidate
    that fails the public hint walk is rejected and the seed is bumped, up to
    `policy.max_seed_bumps` times, then fails loudly.

    This function is not called by tools.publish. It exists so the gate can be
    exercised, tested, and benchmarked without touching the live publishing
    path.
    """
    effective = policy if policy is not None else gate_policy()
    book = rulebook_for(PuzzleType.NURIKABE)
    day = date.fromisoformat(puzzle_id.removesuffix("-nurikabe"))
    if not effective.applies_to(day):
        return book.generate(seed=seed, puzzle_id=puzzle_id)
    current = seed
    for _ in range(effective.max_seed_bumps):
        puzzle = book.generate(seed=current, puzzle_id=puzzle_id)
        if check_candidate(puzzle):
            return puzzle
        current = (current + 1) % (2**32)
    raise RuntimeError(
        f"{puzzle_id}: no nurikabe board passed the public hint gate in "
        f"{effective.max_seed_bumps} seed bumps"
    )
