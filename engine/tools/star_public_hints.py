"""Check a generated Star Battle puzzle with the app's public-only hint engine.

This is the transport half of the prospective Star Battle public-logic gate. It
mirrors `star_hints.py` but targets `verify-star-public-hints.mjs`, which walks
the board from empty using only the app's solution-free `publicHint` — visible
conflict checks, direct named deduction rules, and bounded what-if trial
refutations that try both assumptions per candidate cell in deterministic board
order. The exact solver is consulted only after the walk completes, to
independently confirm the walked board is legal and matches the certified unique
solution. An honest stall returns False; checker errors and timeouts fail closed.

The existing `star_hints.py` / `verify-star-hints.mjs` pair is untouched: it
uses the answer-dependent `checkedHint` and preserves the historical
generation/replay contract. This transport exists only for the prospective
gate.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from queens_engine import Puzzle, dumps_puzzle

_CHECKER = Path(__file__).resolve().parents[2] / "app" / "scripts" / "verify-star-public-hints.mjs"
_TIMEOUT_SECONDS = 120


def star_public_hints_solve(puzzle: Puzzle) -> bool:
    """Return false for a stalled board; fail closed on checker errors or timeouts."""
    try:
        result = subprocess.run(
            ["node", str(_CHECKER)],
            input=dumps_puzzle(puzzle),
            capture_output=True,
            text=True,
            timeout=_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError(f"Star Battle public hint check could not run: {error}") from error
    if result.returncode == 0 and result.stdout.strip() == "solved":
        return True
    if result.returncode == 1 and result.stdout.strip() == "stalled":
        return False
    detail = result.stderr.strip() or f"exit code {result.returncode}"
    raise RuntimeError(f"Star Battle public hint check failed: {detail}")
