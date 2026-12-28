# pyright: reportPrivateUsage=false
"""Tests for the prospective Galaxies logical-solvability publisher gate.

Covers:
- Acceptance: unique boards whose public-clue proof completes are admitted.
- Rejection: unique boards whose proof stalls are rejected (mocked transport).
- Rejection: non-unique boards are rejected before the proof engine runs.
- Fail-closed: infrastructure errors raise RuntimeError, never admit.
- Partition match: a proof completing with a wrong partition raises.
- Unactivated policy: GALAXIES_LOGIC_GATE_START=None disables the gate entirely.
- Exact boundary: day before cutover skips the gate; cutover day applies it.
- Seed bump: a rejected candidate bumps the seed and retries, no suppression.
- Post-boundary integration: real candidate through the actual Node transport.
- V1 immutability: all archived pre-cutover puzzles replay unchanged.
- TS/Python agreement: sampled boards produce identical verdicts in both runtimes.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from datetime import date, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from tools import publish as publish_module
from tools.galaxies import ROOT
from tools.galaxy_hints import galaxy_logic_gate, galaxy_logic_solve
from tools.publish import _galaxies_logic_gated, _generate

from queens_engine import Puzzle, PuzzleType, load_puzzle, rulebook_for
from queens_engine.galaxies import GalaxyGrid, solve
from queens_engine.galaxies_gen import generate
from queens_engine.galaxies_logic import replay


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


def galaxies_daily_id(day: date) -> str:
    """The canonical Galaxies puzzle ID for a date, from the actual rulebook."""
    book = rulebook_for(PuzzleType.GALAXIES)
    ids = book.daily_ids(day)
    assert len(ids) == 1, f"expected one Galaxies slot for {day}, got {ids}"
    return ids[0]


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


# --- Unactivated policy: None disables the gate entirely ---


def test_unactivated_policy_disables_gate():
    """GALAXIES_LOGIC_GATE_START=None means the gate never fires."""
    assert publish_module.GALAXIES_LOGIC_GATE_START is None

    board = generate(7, 26)
    puzzle = Puzzle(
        id=galaxies_daily_id(date(2027, 6, 1)),
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )
    with patch("tools.publish.galaxy_logic_gate") as mock_gate:
        result = _galaxies_logic_gated(PuzzleType.GALAXIES, puzzle.id, puzzle)
        assert result is False
        mock_gate.assert_not_called()


def test_unactivated_policy_generate_skips_gate():
    """With None policy, _generate never calls the gate for any date."""
    assert publish_module.GALAXIES_LOGIC_GATE_START is None

    day = date(2027, 6, 1)
    day_id = galaxies_daily_id(day)
    with patch("tools.publish.galaxy_logic_gate") as mock_gate:
        puzzle, _ = _generate(PuzzleType.GALAXIES, day_id, 26)
        assert isinstance(puzzle.board, GalaxyGrid)
        mock_gate.assert_not_called()


# --- Exact boundary: configured cutover date via mocks ---


def test_exact_boundary_day_before_skips_gate():
    """The day before the cutover must not invoke the gate."""
    cutover = date(2027, 6, 15)
    day_before = cutover - timedelta(days=1)
    day_id = galaxies_daily_id(day_before)

    board = generate(7, 26)
    puzzle = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )
    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch("tools.publish.galaxy_logic_gate") as mock_gate,
    ):
        result = _galaxies_logic_gated(PuzzleType.GALAXIES, day_id, puzzle)
        assert result is False
        mock_gate.assert_not_called()


def test_exact_boundary_cutover_day_applies_gate():
    """The cutover day itself must invoke the gate."""
    cutover = date(2027, 6, 15)
    day_id = galaxies_daily_id(cutover)

    board = generate(7, 26)
    puzzle = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )
    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch("tools.publish.galaxy_logic_gate", return_value=True) as mock_gate,
    ):
        result = _galaxies_logic_gated(PuzzleType.GALAXIES, day_id, puzzle)
        assert result is False  # gate passed (True), so not gated (not rejected)
        mock_gate.assert_called_once()


def test_exact_boundary_cutover_day_rejects_stalling_candidate():
    """On the cutover day, a stalling candidate is rejected by the gate."""
    cutover = date(2027, 6, 15)
    day_id = galaxies_daily_id(cutover)

    board = generate(7, 26)
    puzzle = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )
    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch("tools.publish.galaxy_logic_gate", return_value=False) as mock_gate,
    ):
        result = _galaxies_logic_gated(PuzzleType.GALAXIES, day_id, puzzle)
        assert result is True  # gate failed (False), so gated (rejected)
        mock_gate.assert_called_once()


def test_non_galaxies_type_never_gated():
    """Non-Galaxies puzzle types bypass the gate regardless of date."""
    cutover = date(2027, 6, 15)
    board = generate(7, 26)
    puzzle = Puzzle(
        id=galaxies_daily_id(cutover),
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )
    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch("tools.publish.galaxy_logic_gate") as mock_gate,
    ):
        result = _galaxies_logic_gated(PuzzleType.QUEENS, puzzle.id, puzzle)
        assert result is False
        mock_gate.assert_not_called()


# --- Seed bump on rejected candidate: controlled generator + gate ---


def test_seed_bump_on_rejected_candidate():
    """A rejected candidate bumps the seed and retries with the next seed.

    Uses a controlled generator (mocked book.generate) and controlled gate
    (mocked galaxy_logic_gate) to verify the exact seed-bump behavior.
    No exception suppression: any unexpected error fails the test.
    """
    cutover = date(2027, 6, 15)
    day_id = galaxies_daily_id(cutover)

    board_a = generate(7, 26)
    board_b = generate(7, 27)

    puzzle_a = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=26,
        generator_version=1,
        board=GalaxyGrid(7, board_a.centres),
    )
    puzzle_b = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=27,
        generator_version=1,
        board=GalaxyGrid(7, board_b.centres),
    )

    book = rulebook_for(PuzzleType.GALAXIES)
    generate_calls: list[int] = []

    def fake_generate(*, seed: int, puzzle_id: str, **kwargs: Any) -> Puzzle:
        generate_calls.append(seed)
        if seed == 26:
            return puzzle_a
        if seed == 27:
            return puzzle_b
        raise AssertionError(f"unexpected seed {seed}")

    gate_calls: list[tuple[int, Any]] = []

    def fake_gate(size: int, centres: Any) -> bool:
        gate_calls.append((size, centres))
        # Reject board A (seed 26), accept board B (seed 27).
        return centres != board_a.centres

    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch.object(book, "generate", side_effect=fake_generate),
        patch("tools.publish.rulebook_for", return_value=book),
        patch("tools.publish.galaxy_logic_gate", side_effect=fake_gate),
    ):
        result, _ = _generate(PuzzleType.GALAXIES, day_id, 26)

    # The generator was called for seed 26 (rejected) then seed 27 (accepted).
    assert generate_calls == [26, 27]
    # The gate was called for both candidates.
    assert len(gate_calls) == 2
    # The returned puzzle is the accepted one (seed 27).
    assert result.seed == 27
    assert isinstance(result.board, GalaxyGrid)
    assert result.board.centres == board_b.centres


def test_seed_bump_exhaustion_raises():
    """When all LOGIC_ONLY_TRIES candidates are rejected, RuntimeError is raised."""
    cutover = date(2027, 6, 15)
    day_id = galaxies_daily_id(cutover)

    board = generate(7, 26)
    puzzle = Puzzle(
        id=day_id,
        puzzle_type=PuzzleType.GALAXIES,
        seed=0,
        generator_version=1,
        board=GalaxyGrid(7, board.centres),
    )

    book = rulebook_for(PuzzleType.GALAXIES)

    with (
        patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover),
        patch.object(book, "generate", return_value=puzzle),
        patch("tools.publish.rulebook_for", return_value=book),
        patch("tools.publish.galaxy_logic_gate", return_value=False),
        pytest.raises(RuntimeError, match="seed bumps"),
    ):
        _generate(PuzzleType.GALAXIES, day_id, 0)


# --- Post-boundary integration: real candidate through actual transport ---


def test_post_boundary_integration_real_transport():
    """A real post-boundary candidate flows through the actual Node transport.

    Sets a past cutover date via mock, then calls _generate with a real date.
    The actual galaxy-traces.mjs Node subprocess runs (not mocked), the Python
    replay checker validates the trace, and the partition match is verified.
    """
    require_node()
    cutover = date(2026, 1, 1)  # Past date: gate is active for any real puzzle date.
    day = date(2027, 6, 15)
    day_id = galaxies_daily_id(day)

    with patch("tools.publish.GALAXIES_LOGIC_GATE_START", cutover):
        puzzle, _ = _generate(PuzzleType.GALAXIES, day_id, 26)

    assert isinstance(puzzle.board, GalaxyGrid)
    # Verify the accepted board independently: unique solution + complete proof.
    grid = puzzle.board
    proof = solve(grid.size, grid.centres, budget=2000)
    assert proof.status == "unique"
    assert galaxy_logic_gate(grid.size, grid.centres) is True


# --- V1 immutability: all archived pre-cutover puzzles replay unchanged ---


def test_v1_replay_unchanged_for_all_archived_boards():
    """Every archived Galaxies puzzle replays byte-for-byte under v1.

    No fixed count assumption: the archive grows over time. Verifies all
    archived boards regardless of how many exist.
    """
    book = rulebook_for(PuzzleType.GALAXIES)
    paths = sorted((ROOT / "app/public/puzzles").glob("*-galaxies.json"))
    assert paths, "expected at least one archived Galaxies puzzle"
    for path in paths:
        puzzle = load_puzzle(path)
        assert puzzle.generator_version == 1, (
            f"{path.stem}: expected v1, got {puzzle.generator_version}"
        )
        replayed = book.replay(puzzle)
        assert replayed.seed == puzzle.seed, f"{path.stem}: seed mismatch"
        assert isinstance(replayed.board, GalaxyGrid), f"{path.stem}: wrong board type"
        assert isinstance(puzzle.board, GalaxyGrid), f"{path.stem}: wrong board type"
        assert replayed.board.size == puzzle.board.size, f"{path.stem}: size mismatch"
        assert replayed.board.centres == puzzle.board.centres, f"{path.stem}: centres mismatch"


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
