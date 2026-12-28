"""Check a generated Galaxies board with the app's actual public-clue proof engine.

The gate runs the TypeScript deduction engine (the same code the app uses for
teaching hints) over only the public clues — size and doubled centre
coordinates. The answer is never an input to the proof. The resulting trace is
then validated by the independent Python checker in
`queens_engine.galaxies_logic.replay`, which reconstructs every domain, cut and
dependency and flood-validates any completed partition. A candidate is admitted
only when the proof completes and the reconstructed partition matches the
exact solution certified by the bounded search in `queens_engine.galaxies`.

Follows the same fail-closed pattern as `tools.star_hints` and
`tools.track_hints`: returns False for a stalled proof, raises RuntimeError on
checker errors or timeouts.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from queens_engine.galaxies import Board, Partition, solve
from queens_engine.galaxies_logic import replay

_TRANSPORT = Path(__file__).resolve().parents[2] / "app" / "scripts" / "galaxy-traces.mjs"
_TIMEOUT_SECONDS = 120


def galaxy_logic_solve(size: int, centres: Board, solution: Partition) -> bool:
    """Return True when the public-clue proof completes and matches `solution`.

    Fail closed: a stalled proof returns False; checker errors, timeouts and
    trace validation failures raise RuntimeError so the publisher aborts
    rather than admitting an unverified board.
    """
    try:
        result = subprocess.run(
            ["node", "--experimental-strip-types", str(_TRANSPORT)],
            input=json.dumps({"size": size, "centres": centres}) + "\n",
            capture_output=True,
            text=True,
            timeout=_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError(f"Galaxies logic check could not run: {error}") from error
    if result.returncode != 0:
        detail = result.stderr.strip() or f"exit code {result.returncode}"
        raise RuntimeError(f"Galaxies logic check failed: {detail}")
    lines = result.stdout.strip().splitlines()
    if len(lines) != 1:
        raise RuntimeError(f"Galaxies logic check returned {len(lines)} traces, expected 1")
    trace = json.loads(lines[0])
    try:
        domains = replay(size, centres, trace)
    except ValueError as error:
        raise RuntimeError(f"Galaxies proof replay rejected trace: {error}") from error
    if trace["status"] != "complete":
        return False
    labels = tuple(next(iter(d)) for d in domains)
    if labels != solution:
        raise RuntimeError("Galaxies proof partition does not match certified solution")
    return True


def galaxy_logic_gate(size: int, centres: Board) -> bool:
    """Admission check: certify uniqueness, then require a complete public proof.

    Runs the bounded exact solver first (the answer is used only to confirm
    the proof's reconstructed partition matches, never to choose the proof).
    Returns False when the board is not uniquely solvable or the public-clue
    proof stalls. Raises RuntimeError on infrastructure failures.
    """
    proof = solve(size, centres, budget=2000)
    if proof.status != "unique":
        return False
    return galaxy_logic_solve(size, centres, proof.solutions[0])
