"""Public proof policy, real transport and daily publication with an isolated cutover."""

from __future__ import annotations

import json
import subprocess
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import pytest
from tools import publish
from tools import star_public_gate as gate
from tools import star_public_hints as transport
from tools.generate import LOGIC_ONLY_TRIES
from tools.star_public_gate_benchmark import main as benchmark

from queens_engine import Board, Puzzle, PuzzleType, dumps_puzzle, load_puzzle, rulebook_for

APP = Path(__file__).resolve().parents[2] / "app"
ARCHIVE = APP / "public" / "puzzles"
STAR = PuzzleType.STAR_BATTLE
BOOK = rulebook_for(STAR)
CUTOVER = date(2099, 1, 1)
DAILY_ID = "2099-01-01-star"
needs_app = pytest.mark.skipif(not (APP / "node_modules/vite").exists(), reason="run npm ci in app")


@pytest.fixture
def candidate() -> Puzzle:
    return replace(load_puzzle(ARCHIVE / "2026-09-26-star.json"), id=DAILY_ID)


def generate(identifier: str, seed: int) -> Puzzle:
    return publish._generate(STAR, identifier, seed)[0]  # pyright: ignore[reportPrivateUsage]


def test_no_cutover_scheduled() -> None:
    assert gate.GATE_ACTIVATION_DAY is None
    assert not gate.gate_applies_to(DAILY_ID)


@pytest.mark.parametrize(
    "identifier",
    [
        "2099-01-01",
        "2099-01-01-tracks",
        "2099-01-01-nurikabe",
        "20990101-star",
        "2099-W02-1-star",
        "2099-02-29-star",
        "2099-01-01-star-star",
        "2099-01-01-star\n",
    ],
)
def test_only_canonical_daily_ids(identifier: str) -> None:
    with patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER):
        assert not gate.gate_applies_to(identifier)


@pytest.mark.parametrize("offset", [-1, 0, 1])
def test_date_selects_exactly_one_walk(candidate: Puzzle, offset: int) -> None:
    identifier = f"{CUTOVER + timedelta(days=offset)}-star"
    puzzle = replace(candidate, id=identifier)
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", return_value=puzzle),
        patch.object(gate, "check_candidate", return_value=True) as public,
        patch.object(publish, "star_hints_solve", return_value=True) as historical,
    ):
        assert generate(identifier, puzzle.seed) == puzzle
    assert public.call_count == int(offset >= 0)
    assert historical.call_count == int(offset < 0)


def test_wrong_slot_cannot_be_certified(candidate: Puzzle) -> None:
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", return_value=replace(candidate, id="2099-01-02-star")),
        pytest.raises(RuntimeError, match="wrong candidate id"),
    ):
        generate(DAILY_ID, 1)


@pytest.mark.parametrize(
    ("code", "output", "accepted"),
    [
        (0, "solved", True),
        (1, "stalled", False),
        (1, "solved", None),
        (0, "stalled", None),
        (2, "stalled", None),
        (-9, "", None),
        (0, "solved\nnoise", None),
    ],
)
def test_transport_protocol(
    candidate: Puzzle, code: int, output: str, accepted: bool | None
) -> None:
    result = subprocess.CompletedProcess(["node"], code, stdout=output, stderr="")
    with patch.object(subprocess, "run", return_value=result) as run:
        if accepted is None:
            with pytest.raises(RuntimeError, match="check failed"):
                transport.star_public_hints_solve(candidate)
        else:
            assert transport.star_public_hints_solve(candidate) is accepted
        assert run.call_args.kwargs["timeout"] == 30


def test_stall_and_repeat_bump_once_each_with_wraparound(candidate: Puzzle) -> None:
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(
            BOOK, "generate", side_effect=[replace(candidate, seed=i) for i in (2**32 - 1, 0, 1)]
        ) as draw,
        patch.object(gate, "check_candidate", side_effect=[False, True, True]),
        patch.object(publish, "star_layout", side_effect=[((0,),), ((1,),)]) as layout,
        patch.object(publish, "star_hints_solve", side_effect=AssertionError),
    ):
        puzzle, _ = publish._generate(STAR, DAILY_ID, 2**32 - 1, {((0,),)})  # pyright: ignore[reportPrivateUsage]
    assert puzzle.seed == 1
    assert [call.kwargs["seed"] for call in draw.call_args_list] == [2**32 - 1, 0, 1]
    assert layout.call_count == 2


def test_stalls_exhaust_the_retry_cap(candidate: Puzzle) -> None:
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", return_value=candidate),
        patch.object(gate, "check_candidate", return_value=False) as check,
        pytest.raises(RuntimeError, match="no star-battle board"),
    ):
        generate(DAILY_ID, 1)
    assert check.call_count == LOGIC_ONLY_TRIES


def test_generation_and_retries_share_a_deadline(candidate: Puzzle) -> None:
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", return_value=candidate) as draw,
        patch.object(publish, "monotonic", return_value=0),
        patch.object(gate, "monotonic", side_effect=[0, 115, 121]),
        patch.object(gate, "star_public_hints_solve", return_value=False) as walk,
        pytest.raises(RuntimeError, match="deadline"),
    ):
        generate(DAILY_ID, 1)
    walk.assert_called_once_with(candidate, timeout=5)
    assert draw.call_count == 1


def test_late_success_does_not_publish_or_choose_another_seed(candidate: Puzzle) -> None:
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", return_value=candidate) as draw,
        patch.object(publish, "monotonic", return_value=0),
        patch.object(gate, "monotonic", side_effect=[0, 115, 120]),
        patch.object(gate, "star_public_hints_solve", return_value=True),
        pytest.raises(RuntimeError, match="deadline"),
    ):
        generate(DAILY_ID, 1)
    assert draw.call_count == 1


@pytest.mark.parametrize("error", [subprocess.TimeoutExpired("node", 30), FileNotFoundError()])
def test_entrypoint_checker_failure_writes_nothing(
    tmp_path: Path, candidate: Puzzle, error: Exception
) -> None:
    today = date.today()
    with (
        patch.object(publish, "rulebooks", return_value=(BOOK,)),
        patch.object(gate, "GATE_ACTIVATION_DAY", today),
        patch.object(BOOK, "generate", return_value=replace(candidate, id=f"{today}-star")) as draw,
        patch.object(subprocess, "run", side_effect=error),
    ):
        assert publish.main(["--out", str(tmp_path), "--start", str(today), "--lead", "0"]) == 1
    assert not list(tmp_path.iterdir())
    assert draw.call_count == 1


@needs_app
def test_real_publication_and_idempotent_resume(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # A fixed calendar slot, real generation, real subprocess and atomic output.
    class Today(date):
        @classmethod
        def today(cls) -> Today:
            return cls(2099, 1, 1)

    args = ["--out", str(tmp_path), "--start", str(CUTOVER), "--lead", "0"]
    with (
        patch.object(publish, "date", Today),
        patch.object(publish, "rulebooks", return_value=(BOOK,)),
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(publish, "star_hints_solve", side_effect=AssertionError),
    ):
        assert publish.main(args) == 0
        assert "public proof verified" in capsys.readouterr().out
        path = tmp_path / f"{DAILY_ID}.json"
        data = path.read_bytes()
        puzzle = load_puzzle(path)
        assert puzzle == BOOK.generate(seed=puzzle.seed, puzzle_id=DAILY_ID)
        with patch.object(gate, "check_candidate", side_effect=AssertionError):
            assert publish.main(args) == 0
        assert path.read_bytes() == data


@needs_app
def test_node_rejects_mislabeled_puzzle(candidate: Puzzle) -> None:
    raw = json.loads(dumps_puzzle(candidate))
    raw["id"] = "2099-01-01"
    result = subprocess.run(
        ["node", str(transport.PUBLIC_CHECKER)],
        input=json.dumps(raw),
        text=True,
        capture_output=True,
        timeout=30,
        check=False,
    )
    assert result.returncode == 2
    assert "canonical Star Battle" in result.stderr


@needs_app
def test_real_archive_replay_keeps_historical_output() -> None:
    path = ARCHIVE / "2026-11-08-star.json"
    archived = load_puzzle(path)
    with patch.object(gate, "check_candidate", side_effect=AssertionError):
        assert dumps_puzzle(generate(archived.id, archived.seed)) == path.read_text()


def test_benchmark_rejects_crashed_checker_even_with_output() -> None:
    result = subprocess.CompletedProcess(["node"], 2, stdout='{"results":[]}', stderr="crash")
    with (
        patch.object(subprocess, "run", return_value=result),
        pytest.raises(RuntimeError, match="crash"),
    ):
        benchmark(["--seeds", "1"])


@needs_app
def test_real_stall_bumps_to_next_candidate(candidate: Puzzle) -> None:
    # A deliberately ambiguous striped control exercises real "none" + exit 1.
    # It is never a valid generator output and must never reach the layout check.
    stripes = Board(
        size=8,
        regions=tuple(i // 8 for i in range(64)),
        region_capacity=(2,) * 8,
        puzzle_type=STAR,
    )
    first = replace(candidate, seed=41, board=stripes)
    second = replace(candidate, seed=42)
    with (
        patch.object(gate, "GATE_ACTIVATION_DAY", CUTOVER),
        patch.object(BOOK, "generate", side_effect=[first, second]) as draw,
        patch.object(publish, "star_hints_solve", side_effect=AssertionError),
    ):
        assert generate(DAILY_ID, 41) == second
    assert [call.kwargs["seed"] for call in draw.call_args_list] == [41, 42]
