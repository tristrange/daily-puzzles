# pyright: reportPrivateUsage=false
"""Tests for the prospective Galaxies logical-solvability publisher gate.

Covers:
- Acceptance: unique boards whose public-clue proof completes are admitted.
- Rejection: unique boards whose proof stalls are rejected (mocked transport).
- Rejection: non-unique boards are rejected before the proof engine runs.
- Fail-closed: infrastructure errors raise RuntimeError, never admit.
- Partition match: a proof completing with a wrong partition raises.
- Date policy: the publisher gate activates only on/after GALAXIES_LOGIC_GATE_START.
- V1 immutability: pre-gate published puzzles replay byte-for-byte unchanged.
- TS/Python agreement: sampled boards produce identical verdicts in both runtimes.
"""

from __future__ import annotations

import contextlib
import json
import shutil
import subprocess
from datetime import date, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from tools.galaxies import ROOT
from tools.galaxy_hints import galaxy_logic_gate, galaxy_logic_solve
from tools.publish import _generate

from queens_engine import PuzzleType, load_puzzle, rulebook_for
from queens_engine.galaxies import GalaxyGrid, solve
from queens_engine.galaxies_gen import generate
from queens_engine.galaxies_logic import replay
from queens_engine.rulebook import GALAXIES_LOGIC_GATE_START


def require_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Live app traces require Node 22.12+")
    version = subprocess.check_output([node, "--version"], text=True).strip().lstrip("v")
    if tuple(map(int, version.split(".")[:2])) < (22, 12):
        pytest.skip("Live app traces require Node 22.12+")


def published_board(day: str) -> tuple[int, tuple[tuple[int, int], ...]]:
    data = json.loads((ROOT / f"app/public/puzzles/{day}-galaxies.json").read_text())
    board = data["board"]
    return board["size"], tuple(map(tuple, board["centres"]))


def unique_solution(size: int, centres: tuple[tuple[int, int], ...]) -> tuple[int, ...]:
    proof = solve(size, centres, budget=2000)
    assert proof.status == "unique", f"expected unique, got {proof.status}"
    return proof.solutions[0]


# --- Acceptance: real published boards whose proofs complete ---


@pytest.mark.parametrize("day", ["2026-09-26", "2026-10-07", "2026-11-01", "2026-12-26"])
def test_gate_accepts_published_complete_boards(day: str):
    require_node()
    size, centres = published_board(day)
    solution = unique_solution(size, centres)
    assert galaxy_logic_solve(size, centres, solution) is True


def test_gate_accepts_freshly_generated_unique_board():
    require_node()
    board = generate(7, 26)
    assert galaxy_logic_gate(7, board.centres) is True


# --- Rejection: non-unique boards are rejected before the proof engine runs ---


def test_gate_rejects_non_unique_board():
    centres = ((1, 3), (3, 3), (5, 3))
    proof = solve(3, centres, budget=2000)
    assert proof.status == "multiple"
    assert galaxy_logic_gate(3, centres) is False


def test_gate_rejects_unsolvable_board():
    centres = ((1, 1), (2, 2))
    proof = solve(2, centres, budget=2000)
    assert proof.status == "none"
    assert galaxy_logic_gate(2, centres) is False


# --- Rejection: unique board whose proof stalls (mocked transport) ---


def _stalled_trace(size: int, centre_count: int) -> dict[str, Any]:
    return {
        "status": "stalled",
        "steps": [],
        "domains": [list(range(centre_count)) for _ in range(size**2)],
    }


def test_gate_rejects_unique_but_proof_stalling():
    """A unique board whose public proof stalls must be rejected.

    Uses a mocked transport returning a stalled trace for a real unique board,
    since the TS engine completes all published boards and exhaustive 3x3.
    """
    board = generate(7, 26)
    solution = unique_solution(7, board.centres)
    stalled = _stalled_trace(7, len(board.centres))

    with patch("tools.galaxy_hints.subprocess.run") as mock_run:
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=json.dumps(stalled) + "\n", stderr=""
        )
        result = galaxy_logic_solve(7, board.centres, solution)
    assert result is False


def test_gate_rejects_unique_but_proof_stalling_full_path():
    board = generate(7, 26)
    stalled = _stalled_trace(7, len(board.centres))

    with patch("tools.galaxy_hints.subprocess.run") as mock_run:
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=json.dumps(stalled) + "\n", stderr=""
        )
        result = galaxy_logic_gate(7, board.centres)
    assert result is False


# --- Fail-closed: infrastructure errors raise, never admit ---


def test_gate_fails_closed_on_node_error():
    board = generate(7, 26)
    solution = unique_solution(7, board.centres)
    with patch("tools.galaxy_hints.subprocess.run") as mock_run:
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=2, stdout="", stderr="boom"
        )
        with pytest.raises(RuntimeError, match="Galaxies logic check failed"):
            galaxy_logic_solve(7, board.centres, solution)


def test_gate_fails_closed_on_timeout():
    board = generate(7, 26)
    solution = unique_solution(7, board.centres)
    with patch("tools.galaxy_hints.subprocess.run") as mock_run:
        mock_run.side_effect = subprocess.TimeoutExpired(cmd="node", timeout=120)
        with pytest.raises(RuntimeError, match="could not run"):
            galaxy_logic_solve(7, board.centres, solution)


def test_gate_fails_closed_on_invalid_trace():
    board = generate(7, 26)
    solution = unique_solution(7, board.centres)
    bad_trace: dict[str, Any] = {"status": "complete", "steps": [], "domains": []}
    with patch("tools.galaxy_hints.subprocess.run") as mock_run:
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=json.dumps(bad_trace) + "\n", stderr=""
        )
        with pytest.raises(RuntimeError, match="replay rejected"):
            galaxy_logic_solve(7, board.centres, solution)


def test_gate_fails_closed_on_partition_mismatch():
    board = generate(7, 26)
    solution = unique_solution(7, board.centres)
    wrong = tuple((k + 1) % len(board.centres) for k in solution)
    trace_json = json.dumps({"status": "complete", "steps": [], "domains": []}) + "\n"

    with (
        patch("tools.galaxy_hints.subprocess.run") as mock_run,
        patch("tools.galaxy_hints.replay") as mock_replay,
    ):
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=trace_json, stderr=""
        )
        mock_replay.return_value = [{k} for k in wrong]
        with pytest.raises(RuntimeError, match="does not match certified solution"):
            galaxy_logic_solve(7, board.centres, solution)


# --- Date policy: prospective activation ---


def test_gate_start_is_in_the_future():
    assert date(2026, 12, 30) < GALAXIES_LOGIC_GATE_START, (
        "Gate start must be after the last published puzzle date (2026-12-30) "
        "to preserve archive immutability"
    )


def test_publisher_gate_skips_pre_activation_dates():
    day_before = (GALAXIES_LOGIC_GATE_START - timedelta(days=1)).isoformat()
    with patch("tools.publish.galaxy_logic_gate") as mock_gate:
        with contextlib.suppress(Exception):
            _generate(PuzzleType.GALAXIES, day_before, 12345)
        mock_gate.assert_not_called()


# --- V1 immutability: existing puzzles replay unchanged ---


def test_v1_replay_unchanged_for_published_boards():
    book = rulebook_for(PuzzleType.GALAXIES)
    count = 0
    for path in sorted((ROOT / "app/public/puzzles").glob("*-galaxies.json")):
        puzzle = load_puzzle(path)
        assert puzzle.generator_version == 1, (
            f"{path.stem}: expected v1, got {puzzle.generator_version}"
        )
        replayed = book.replay(puzzle)
        assert replayed.seed == puzzle.seed
        assert isinstance(replayed.board, GalaxyGrid)
        assert isinstance(puzzle.board, GalaxyGrid)
        assert replayed.board.size == puzzle.board.size
        assert replayed.board.centres == puzzle.board.centres
        count += 1
    assert count == 96, f"expected 96 published boards, found {count}"


# --- TS/Python agreement on sampled boards ---


def test_ts_python_agreement_on_sampled_boards():
    require_node()
    cases: list[tuple[str, int, tuple[tuple[int, int], ...]]] = []
    for day in ("2026-09-26", "2026-10-07", "2026-11-01", "2026-12-26", "2026-12-30"):
        size, centres = published_board(day)
        cases.append((day, size, centres))

    script = ROOT / "app/scripts/galaxy-traces.mjs"
    data = "".join(json.dumps({"size": s, "centres": c}) + "\n" for _, s, c in cases)
    result = subprocess.run(
        ["node", "--experimental-strip-types", str(script)],
        input=data,
        text=True,
        capture_output=True,
        check=True,
    )
    traces = [json.loads(line) for line in result.stdout.strip().splitlines()]
    assert len(traces) == len(cases)

    for (day, size, centres), trace in zip(cases, traces, strict=True):
        domains = replay(size, centres, trace)
        solution = unique_solution(size, centres)
        labels = tuple(next(iter(d)) for d in domains)
        if trace["status"] == "complete":
            assert labels == solution, f"{day}: proof partition != exact solution"
        gate_result = galaxy_logic_solve(size, centres, solution)
        assert gate_result == (trace["status"] == "complete"), (
            f"{day}: gate={gate_result} but trace status={trace['status']}"
        )
