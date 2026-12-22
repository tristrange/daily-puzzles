"""Check a generated marks puzzle with the app's actual hint engine."""

from __future__ import annotations

import subprocess
from pathlib import Path

from queens_engine import Puzzle, dumps_puzzle

_CHECKER = Path(__file__).resolve().parents[2] / "app" / "scripts" / "verify-star-hints.mjs"
_TIMEOUT_SECONDS = 120


def star_hints_solve(puzzle: Puzzle) -> bool:
    """Return false for a stalled board; fail closed on checker errors or timeouts."""
    family = "Queens" if puzzle.puzzle_type.value == "queens" else "Star Battle"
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
        raise RuntimeError(f"{family} hint check could not run: {error}") from error
    if result.returncode == 0 and result.stdout.strip() == "solved":
        return True
    if result.returncode == 1 and result.stdout.strip() == "stalled":
        return False
    detail = result.stderr.strip() or f"exit code {result.returncode}"
    raise RuntimeError(f"{family} hint check failed: {detail}")
