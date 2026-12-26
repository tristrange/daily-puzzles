"""Parallel replay must preserve failures, ordering and archive-wide checks."""

import json
from dataclasses import replace
from pathlib import Path

import pytest
from tools import verify

from queens_engine import (
    GenerationConfig,
    Puzzle,
    PuzzleType,
    dumps_puzzle,
    generate_puzzle,
    rulebook_for,
)


@pytest.mark.parametrize("broken", [False, True])
@pytest.mark.parametrize("jobs", [2, 4])
def test_parallel_verification_matches_serial_output(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], broken: bool, jobs: int
) -> None:
    queen = generate_puzzle(seed=1, puzzle_id="2026-05-11", config=GenerationConfig(size=5))
    raw = dumps_puzzle(queen)
    (tmp_path / "2026-05-11.json").write_text(
        json.dumps(json.loads(raw), indent=2) if broken else raw, encoding="utf-8"
    )
    for day, seed in (("2026-05-12-star", 2), ("2026-05-13-star", 2 if broken else 18)):
        puzzle = rulebook_for(PuzzleType.STAR_BATTLE).generate(seed=seed, puzzle_id=day)
        (tmp_path / f"{day}.json").write_text(dumps_puzzle(puzzle), encoding="utf-8")
    # A non-date JSON file must be skipped without parsing its contents.
    (tmp_path / "notes.json").write_text("not a puzzle", encoding="utf-8")
    if broken:
        (tmp_path / "2026-05-14.json").write_text("{invalid", encoding="utf-8")
        (tmp_path / "2026-05-15.json").write_text(raw, encoding="utf-8")
        (tmp_path / "2026-05-16-star.json").write_text(
            dumps_puzzle(replace(queen, id="2026-05-16-star")), encoding="utf-8"
        )
        (tmp_path / "2026-05-17.json").write_text(
            dumps_puzzle(replace(queen, id="2026-05-17", seed=2)), encoding="utf-8"
        )
        (tmp_path / "2026-10-12.json").write_text(
            dumps_puzzle(replace(queen, id="2026-10-12")), encoding="utf-8"
        )

    serial = verify.main(["--dir", str(tmp_path)])
    serial_output = capsys.readouterr()
    parallel = verify.main(["--dir", str(tmp_path), "--jobs", str(jobs)])
    parallel_output = capsys.readouterr()

    assert serial == parallel == int(broken)
    assert parallel_output == serial_output
    assert "skip notes.json" in parallel_output.out
    if broken:
        assert "7 of 8 puzzles FAILED" in parallel_output.err
        for problem in (
            "not in canonical form",
            "repeats the solution layout",
            "filename",
            "file declares queens",
            "replay mismatch",
            "RAMP MISMATCH",
        ):
            assert problem in parallel_output.err
    else:
        assert "3 puzzles verified" in parallel_output.out


@pytest.mark.parametrize("jobs", [2, 4])
def test_parallel_worker_io_errors_fail_the_run(tmp_path: Path, jobs: int) -> None:
    (tmp_path / "2026-05-11.json").mkdir()
    with pytest.raises(IsADirectoryError):
        verify.main(["--dir", str(tmp_path), "--jobs", str(jobs)])


def test_search_budget_error_fails_one_file_not_the_run(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A RuntimeError from a replay (search limit, watchdog) is a per-file FAILED."""
    queen = generate_puzzle(seed=1, puzzle_id="2026-05-11", config=GenerationConfig(size=5))
    other = generate_puzzle(seed=2, puzzle_id="2026-05-12", config=GenerationConfig(size=5))
    (tmp_path / "2026-05-11.json").write_text(dumps_puzzle(queen), encoding="utf-8")
    (tmp_path / "2026-05-12.json").write_text(dumps_puzzle(other), encoding="utf-8")

    real_replay = verify.verify_replay

    def flaky(puzzle: object) -> None:
        if getattr(puzzle, "id", None) == "2026-05-11":
            raise RuntimeError("search budget exhausted")
        real_replay(puzzle)  # type: ignore[arg-type]

    monkeypatch.setattr(verify, "verify_replay", flaky)
    assert verify.main(["--dir", str(tmp_path)]) == 1
    output = capsys.readouterr()
    assert "2026-05-11.json: FAILED (search budget exhausted)" in output.out
    assert "2026-05-12.json: ok" in output.out
    assert "1 of 2 puzzles FAILED" in output.err


def test_repeat_check_budget_error_fails_one_file_not_the_run(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    nurikabe = rulebook_for(PuzzleType.NURIKABE).generate(seed=1, puzzle_id="2026-10-12-nurikabe")
    (tmp_path / "2026-10-12-nurikabe.json").write_text(dumps_puzzle(nurikabe), encoding="utf-8")
    queen = generate_puzzle(seed=1, puzzle_id="2026-05-11", config=GenerationConfig(size=5))
    (tmp_path / "2026-05-11.json").write_text(dumps_puzzle(queen), encoding="utf-8")

    def exhausted(_board: object) -> None:
        raise RuntimeError("nurikabe search limit")

    monkeypatch.setattr(verify, "solve_nurikabe", exhausted)
    assert verify.main(["--dir", str(tmp_path)]) == 1
    output = capsys.readouterr()
    assert (
        "2026-10-12-nurikabe.json: FAILED (search budget exhausted during repeat check"
        in output.out
    )
    assert "2026-05-11.json: ok" in output.out


def test_rejects_zero_workers(tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="2"):
        verify.main(["--dir", str(tmp_path), "--jobs", "0"])


def test_shards_replay_each_date_once_and_keep_cross_date_checks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    seen: list[str] = []

    def record(puzzle: Puzzle) -> None:
        seen.append(puzzle.id)

    monkeypatch.setattr(verify, "verify_replay", record)
    ids = [f"2026-05-{day}-star" for day in range(11, 16)]
    for puzzle_id in ids:
        puzzle = rulebook_for(PuzzleType.STAR_BATTLE).generate(seed=2, puzzle_id=puzzle_id)
        (tmp_path / f"{puzzle_id}.json").write_text(dumps_puzzle(puzzle), encoding="utf-8")
    for index in range(1, 5):
        assert verify.main(["--dir", str(tmp_path), "--replay-shard", str(index), "4"]) == 1
        assert "repeats the solution layout" in capsys.readouterr().err
    assert sorted(seen) == ids


@pytest.mark.parametrize("index, count", [(0, 4), (5, 4), (1, 0)])
def test_invalid_replay_shard_is_rejected(index: int, count: int) -> None:
    with pytest.raises(SystemExit, match="2"):
        verify.main(["--replay-shard", str(index), str(count)])
