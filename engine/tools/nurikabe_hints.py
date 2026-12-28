"""Check a generated Nurikabe puzzle with the app's actual public-only hint engine.

This is the transport half of the prospective Nurikabe publication gate. It
mirrors `track_hints.py` / `star_hints.py`: the puzzle is serialized to the
Node checker over stdin, and the checker walks the board using only the app's
public-only `findNurikabeHint` — visible contradiction checks, direct deduction
rules, and bounded what-if trial proofs that try both values per cell in board
order. The exact solver is consulted only after the walk completes, to
independently confirm the walked grid is legal and matches the certified unique
solution. An honest stall returns False; checker errors and timeouts fail closed.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from queens_engine import Puzzle, dumps_puzzle

_CHECKER = Path(__file__).resolve().parents[2] / "app" / "scripts" / "verify-nurikabe-hints.mjs"
_TIMEOUT_SECONDS = 60


def nurikabe_hints_solve(puzzle: Puzzle) -> bool:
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
        raise RuntimeError(f"Nurikabe hint check could not run: {error}") from error
    if result.returncode == 0 and result.stdout.strip() == "solved":
        return True
    if result.returncode == 1 and result.stdout.strip() == "stalled":
        return False
    detail = result.stderr.strip() or f"exit code {result.returncode}"
    raise RuntimeError(f"Nurikabe hint check failed: {detail}")
