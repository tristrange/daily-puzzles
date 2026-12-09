# pyright: reportPrivateUsage=false
"""Regression tests for tools/benchmark.py (schema v2 correctness fixes).

Covers the review findings: explicit discovery failures, bounded classified
outcomes (timeout vs budget vs correctness vs unexpected error), full
configuration recording, correct median/percentile math, stratified sampling,
and the error-vs-unsupported distinction.
"""

from __future__ import annotations

import argparse
import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, cast

import pytest
from tools import benchmark
from tools.benchmark import (
    MEASUREMENT_SCHEMA_VERSION,
    _aggregate,
    _archive_inventory,
    _exact_metrics,
    _logical_metrics,
    _median,
    _percentile,
    _replay_metrics,
    _run_game,
    _stratified_sample,
)

from queens_engine.board import Board, Puzzle, PuzzleType
from queens_engine.generator import GenerationError
from queens_engine.rulebook import rulebook_for


def _args(**overrides: object) -> argparse.Namespace:
    base: dict[str, Any] = {
        "source": "archive",
        "sample": 4,
        "sample_mode": "stratified",
        "sample_seed": 7,
        "seed_start": 0,
        "seed_count": 5,
        "budget_ms": 5000,
        "timeout_s": 10.0,
        "solver_time_s": 15.0,
        "baseline": None,
    }
    base.update(overrides)
    return argparse.Namespace(**base)


def _puzzle(pid: str, size: int, difficulty: int | None = None) -> Puzzle:
    """A real (trivially valid) queens-shaped puzzle carrying a stratum identity."""
    # One region per row, capacity 1 each: the simplest valid queens-shaped board.
    board = Board(
        size=size,
        regions=tuple(row for row in range(size) for _ in range(size)),
        region_capacity=(1,) * size,
        puzzle_type=PuzzleType.QUEENS,
    )
    return Puzzle(
        id=pid,
        puzzle_type=PuzzleType.QUEENS,
        seed=1,
        generator_version=1,
        board=board,
        difficulty=difficulty,
    )


class _StubBook:
    """Minimal rulebook stand-in: only the operations the classifier tests call."""

    def __init__(
        self,
        *,
        count: Callable[[], int] | None = None,
        deduce_fn: Callable[[], object] | None = None,
    ) -> None:
        self._count = count
        self._deduce_fn = deduce_fn

    def count_solutions(self, board: object, *, limit: int = 2) -> int:
        assert self._count is not None
        return self._count()

    def deduce(self, board: object, *, allow_guesses: bool) -> object:
        assert self._deduce_fn is not None
        return self._deduce_fn()


class TestPercentiles:
    def test_median_odd(self) -> None:
        assert _median([1.0, 5.0, 9.0]) == 5.0

    def test_median_even_averages_two_middle_values(self) -> None:
        # The v1 bug: int(0.5 * n) picked only the upper middle value.
        assert _median([1.0, 2.0, 3.0, 10.0]) == 2.5

    def test_median_empty(self) -> None:
        assert _median([]) == 0.0

    def test_percentile_is_nearest_rank(self) -> None:
        values = [float(v) for v in range(1, 11)]  # 1..10
        assert _percentile(values, 0.95) == 10.0  # ceil(9.5) = 10 -> index 9
        assert _percentile(values, 0.5) == 5.0  # ceil(5.0) = 5 -> index 4
        assert _percentile(values, 0.01) == 1.0  # rank clamped to 1
        assert _percentile([], 0.95) == 0.0


class TestStratifiedSample:
    def test_balances_across_strata_and_is_deterministic(self) -> None:
        puzzles = {
            **{f"2026-01-0{i}": _puzzle(f"2026-01-0{i}", 7, 2) for i in range(1, 7)},
            **{f"2026-02-0{i}": _puzzle(f"2026-02-0{i}", 9, 4) for i in range(1, 3)},
        }
        book = rulebook_for(PuzzleType.QUEENS)
        ids = list(puzzles)
        chosen, strata = _stratified_sample(ids, puzzles, book, sample=4, seed=3)
        assert len(chosen) == 4
        assert set(chosen) <= set(ids)
        # Every nonempty stratum is represented when the sample covers them.
        assert strata == {"7x7/band-2": 3, "9x9/band-4": 1}
        again, _ = _stratified_sample(ids, puzzles, book, sample=4, seed=3)
        assert again == chosen

    def test_small_sample_covers_every_stratum_when_it_can(self) -> None:
        # Review regression: pure proportionality gave both slots of a sample
        # of 2 to the big stratum (65 vs 11), leaving the variant unmeasured.
        puzzles = {
            **{f"2026-01-{i:02d}": _puzzle(f"2026-01-{i:02d}", 9) for i in range(65)},
            **{f"2026-02-{i:02d}": _puzzle(f"2026-02-{i:02d}", 8) for i in range(11)},
        }
        chosen, strata = _stratified_sample(
            list(puzzles), puzzles, rulebook_for(PuzzleType.QUEENS), 2, 5
        )
        assert strata == {"9x9": 1, "8x8": 1}
        assert len(chosen) == 2

    def test_sample_larger_than_population_takes_all(self) -> None:
        puzzles = {f"2026-01-0{i}": _puzzle(f"2026-01-0{i}", 8) for i in range(1, 4)}
        chosen, strata = _stratified_sample(
            list(puzzles), puzzles, rulebook_for(PuzzleType.QUEENS), 10, 1
        )
        assert len(chosen) == 3
        assert strata == {"8x8": 3}

    def test_stratum_includes_id_suffix_variant(self) -> None:
        puzzles = {
            "2026-01-01-sudoku-easy": _puzzle("2026-01-01-sudoku-easy", 9),
            "2026-01-01-sudoku-hard": _puzzle("2026-01-01-sudoku-hard", 9),
        }
        chosen, strata = _stratified_sample(
            list(puzzles), puzzles, rulebook_for(PuzzleType.QUEENS), 2, 1
        )
        assert strata == {"9x9/sudoku-easy": 1, "9x9/sudoku-hard": 1}
        assert len(chosen) == 2


class TestArchiveInventory:
    def test_malformed_files_are_reported_by_id_not_skipped(self, tmp_path: Path) -> None:
        fixture = Path(__file__).parent / "fixtures" / "tracks-v3-seed7.json"
        (tmp_path / "2026-01-01-tracks.json").write_bytes(fixture.read_bytes())
        (tmp_path / "2026-01-02-tracks.json").write_text("not json{{", encoding="utf-8")
        (tmp_path / "2026-01-03.json").write_text("{}", encoding="utf-8")
        ids, failures, puzzles, total = _archive_inventory(PuzzleType.TRAIN_TRACKS, tmp_path)
        assert total == 3
        assert ids == ["2026-01-01-tracks"]
        assert [f["id"] for f in failures] == ["2026-01-02-tracks", "2026-01-03"]
        assert all(f["error"] for f in failures)
        assert set(puzzles) == {"2026-01-01-tracks"}


class TestOutcomeClassification:
    def test_exact_verdicts(self) -> None:
        puzzle = _puzzle("p", 8)
        assert _exact_metrics(_StubBook(count=lambda: 1), puzzle, 5000, 5)["verdict"] == "unique"
        assert _exact_metrics(_StubBook(count=lambda: 0), puzzle, 5000, 5)["verdict"] == "none"
        assert _exact_metrics(_StubBook(count=lambda: 2), puzzle, 5000, 5)["verdict"] == "multiple"

    def test_exact_limit_is_search_budget_not_error(self) -> None:
        def boom() -> int:
            raise RuntimeError("search budget exhausted")

        out = _exact_metrics(_StubBook(count=boom), _puzzle("p", 8), 5000, 5)
        assert out["verdict"] == "limit"
        assert "search budget" in out["detail"]

    def test_unsupported_is_not_an_unexpected_error(self) -> None:
        def boom() -> int:
            raise NotImplementedError("counting unsupported")

        out = _exact_metrics(_StubBook(count=boom), _puzzle("p", 8), 5000, 5)
        assert out["verdict"] == "unsupported"
        assert "NotImplementedError" in out["detail"]

    def test_unexpected_exception_is_error_with_class(self) -> None:
        def boom() -> int:
            raise ValueError("kaboom")

        out = _exact_metrics(_StubBook(count=boom), _puzzle("p", 8), 5000, 5)
        assert out["verdict"] == "error"
        assert out["detail"] == "ValueError: kaboom"

    def test_exact_timeout(self) -> None:
        def slow() -> int:
            time.sleep(3)
            return 1

        out = _exact_metrics(_StubBook(count=slow), _puzzle("p", 8), 5000, 0.2)
        assert out["verdict"] == "timeout"

    def test_logical_unexpected_error_is_recorded_not_raised(self) -> None:
        def boom() -> None:
            raise ValueError("engine bug")

        out = _logical_metrics(_StubBook(deduce_fn=boom), _puzzle("p", 8), 5000, 5)
        assert out["pure"]["outcome"] == "error"
        assert "ValueError" in out["pure"]["detail"]
        assert out["full"]["outcome"] == "error"

    def test_replay_outcomes(self, monkeypatch: pytest.MonkeyPatch) -> None:
        puzzle = _puzzle("p", 8)

        def ok(p: Puzzle) -> Puzzle:
            return p

        monkeypatch.setattr(benchmark, "verify_replay", ok)
        assert _replay_metrics(puzzle, 5)["outcome"] == "match"

        def mismatch(p: Puzzle) -> Puzzle:
            raise GenerationError("replay mismatch for p")

        monkeypatch.setattr(benchmark, "verify_replay", mismatch)
        out = _replay_metrics(puzzle, 5)
        assert out["outcome"] == "mismatch"
        assert "replay mismatch" in out["error"]

        def broken(p: Puzzle) -> Puzzle:
            raise KeyError("surprise")

        monkeypatch.setattr(benchmark, "verify_replay", broken)
        out = _replay_metrics(puzzle, 5)
        assert out["outcome"] == "error"
        assert "KeyError" in out["error"]


class TestGenerationBounding:
    def test_generation_verdicts_distinguish_rejected_timeout_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        class StubBook:
            def daily_ids(self, day: object) -> tuple[str, ...]:
                return ("slot",)

            def generate(self, *, seed: int, puzzle_id: str) -> Puzzle:
                if seed == 0:
                    return _puzzle("slot", 8)
                if seed == 1:
                    raise GenerationError("no unique board in budget")
                if seed == 2:
                    time.sleep(3)
                    return _puzzle("slot", 8)  # unreachable: the timeout fires
                raise ValueError("unexpected")

            def dimensions(self, puzzle: Puzzle) -> tuple[int, int]:
                return (8, 8)

            def board_to_dict(self, board: object) -> dict[str, object]:
                return {"size": 8}

            def count_solutions(self, board: object, *, limit: int = 2) -> int:
                return 1

            def deduce(self, board: object, *, allow_guesses: bool) -> None:
                return None

        def book_for(_game: PuzzleType) -> StubBook:
            return StubBook()

        monkeypatch.setattr(benchmark, "rulebook_for", book_for)
        args = _args(source="generated", sample=4, seed_start=0, seed_count=4, timeout_s=0.5)
        run = _run_game(PuzzleType.QUEENS, args)
        verdicts = {g["seed"]: g["verdict"] for g in run["generation_attempts"]}
        assert verdicts == {0: "accepted", 1: "rejected", 2: "timeout", 3: "error"}
        gen = run["aggregates"]["generation"]
        assert gen["accepted"] == 1 and gen["rejected"] == 1
        assert gen["timeouts"] == 1 and gen["errors"] == 1
        # Only the accepted puzzle is measured.
        assert run["meta"]["sample_requested"] == 4
        assert run["meta"]["sample"] == 1


class TestAggregate:
    def _entry(self, **kwargs: object) -> dict[str, object]:
        entry: dict[str, object] = {
            "id": "x",
            "exact": {"verdict": "unique", "elapsed_ms": 1.0, "over_budget": False},
            "logical": {
                "pure": {"outcome": "solved", "elapsed_ms": 2.0, "rule_counts": {"fill": 3}},
                "full": {"outcome": "solved", "elapsed_ms": 4.0},
            },
            "replay": {"outcome": "match", "elapsed_ms": 5.0},
            "board_sha256": "abc",
            "stratum": "8x8/band-2",
        }
        entry.update(kwargs)
        return entry

    def test_meta_records_full_configuration(self) -> None:
        run = _aggregate(
            PuzzleType.QUEENS,
            _args(sample=2, timeout_s=7.5, solver_time_s=3.0, budget_ms=42),
            [self._entry(), self._entry(id="y")],
            [],
            discovery_failures=[{"id": "bad", "error": "PuzzleParseError: x"}],
            archive_files_total=1221,
            strata_counts={"8x8/band-2": 2},
        )
        meta = run["meta"]
        assert meta["schema_version"] == MEASUREMENT_SCHEMA_VERSION
        assert meta["timeout_s"] == 7.5
        assert meta["solver_time_s"] == 3.0
        assert meta["budget_ms"] == 42
        assert meta["sample_requested"] == 2 and meta["sample"] == 2
        assert meta["sample_mode"] == "stratified" and meta["sample_seed"] == 7
        assert meta["archive"]["files_total"] == 1221
        assert meta["archive"]["discovery_failures"] == [
            {"id": "bad", "error": "PuzzleParseError: x"}
        ]
        assert meta["percentile_method"]
        assert meta["baseline"] is None

    def test_aggregates_distinguish_error_unsupported_and_mismatch(self) -> None:
        entries = [
            self._entry(),
            self._entry(
                id="e",
                exact={"verdict": "error", "elapsed_ms": 1.0, "detail": "ValueError: x"},
            ),
            self._entry(
                id="u",
                logical={
                    "pure": {"outcome": "unsupported", "elapsed_ms": 1.0},
                    "full": {"outcome": "unsupported", "elapsed_ms": 1.0},
                },
            ),
            self._entry(
                id="m",
                replay={"outcome": "mismatch", "error": "replay mismatch", "elapsed_ms": 1.0},
            ),
        ]
        run = _aggregate(
            PuzzleType.QUEENS,
            _args(sample=4),
            entries,
            [],
            discovery_failures=[],
            archive_files_total=0,
            strata_counts=None,
        )
        agg = run["aggregates"]
        # One unexpected exact error; the replay mismatch is a correctness
        # failure, not an unexpected error, and is counted separately.
        assert agg["unexpected_errors"] == 1
        assert agg["replay_outcomes"] == {"match": 3, "mismatch": 1}
        assert agg["replay_mismatches"] == 1
        assert agg["unsupported_measurements"] == 2
        assert agg["sample_strata"] is None

    def test_median_in_aggregate_uses_two_middle_values(self) -> None:
        entries = [
            self._entry(
                id=f"e{i}",
                exact={"verdict": "unique", "elapsed_ms": float(i), "over_budget": False},
            )
            for i in (1, 2, 3, 10)
        ]
        run = _aggregate(
            PuzzleType.QUEENS,
            _args(sample=4),
            entries,
            [],
            discovery_failures=[],
            archive_files_total=0,
            strata_counts=None,
        )
        assert run["aggregates"]["exact_ms"]["median"] == 2.5
        assert run["aggregates"]["exact_ms"]["p95"] == 10.0
        assert run["aggregates"]["exact_ms"]["max"] == 10.0


class TestEndToEndArchiveRun:
    def test_main_stratified_archive_run(self, tmp_path: Path) -> None:
        out = tmp_path / "run.json"
        code = benchmark.main(
            [
                "--game",
                "queens",
                "--source",
                "archive",
                "--sample",
                "4",
                "--sample-seed",
                "3",
                # Generous cap: on a loaded CI runner a 9x9 replay can exceed a
                # tight alarm, and a timeout is a recorded outcome, not a failure.
                "--timeout-s",
                "120",
                "--out",
                str(out),
            ]
        )
        assert code == 0
        document = cast("dict[str, Any]", json.loads(out.read_text(encoding="utf-8")))
        assert document["meta"]["schema_version"] == 2
        assert document["meta"]["sample_mode"] == "stratified"
        assert document["meta"]["sample"] == 4
        # A stratified sample of queens spans more than one size/band variant.
        strata = {p["stratum"] for p in document["puzzles"]}
        assert len(strata) > 1
        # Every sampled puzzle has exactly one classified replay outcome; a
        # slow runner may legitimately record a timeout instead of a match.
        replay = document["aggregates"]["replay_outcomes"]
        assert sum(replay.values()) == 4
        assert set(replay) <= {"match", "mismatch", "timeout", "error"}
        assert document["aggregates"]["unexpected_errors"] == 0
        assert document["meta"]["archive"]["discovery_failures"] == []
