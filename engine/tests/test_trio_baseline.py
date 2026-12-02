"""The trio baseline is enforced, and the checker is known to work.

Mirrors `test_hint_baseline`: the committed corpus must be current, must cover
every committed trio puzzle, and a deliberately altered file must fail rather
than pass — a golden-file test that compares nothing is worse than none.
"""

from __future__ import annotations

import copy
import io
import json
from collections.abc import Generator
from contextlib import contextmanager, redirect_stderr
from pathlib import Path
from typing import Any, cast

import pytest
from tools.trio_baseline import ARCHIVE, BASELINE_PATH, build_baseline, differences, main

from queens_engine import JsonValue, PuzzleType, canonical_dumps, load_puzzle


@pytest.fixture(scope="module")
def baseline() -> dict[str, JsonValue]:
    return build_baseline()


@pytest.fixture(autouse=True)
def reuse_generated_deductions(
    monkeypatch: pytest.MonkeyPatch, baseline: dict[str, JsonValue]
) -> None:
    # Build the real corpus once; CLI/error cases only exercise comparison and reporting.
    monkeypatch.setattr("tools.trio_baseline.build_baseline", lambda: copy.deepcopy(baseline))


@contextmanager
def _capture_stderr() -> Generator[io.StringIO]:
    buffer = io.StringIO()
    with redirect_stderr(buffer):
        yield buffer


def test_every_prefix_matches_the_committed_baseline() -> None:
    assert main([]) == 0, "tools.trio_baseline reported a changed deduction"


def test_the_baseline_covers_every_committed_trio_puzzle() -> None:
    """A published puzzle without a regenerated baseline must not pass silently."""
    committed = cast("dict[str, Any]", json.loads(BASELINE_PATH.read_text(encoding="utf-8")))
    on_disk: set[str] = set()
    for path in ARCHIVE.glob("*.json"):
        if load_puzzle(path).puzzle_type is PuzzleType.TRIO:
            on_disk.add(path.stem)
    assert set(committed) == on_disk


def test_every_prefix_records_a_deduction_or_a_contradiction(
    baseline: dict[str, JsonValue],
) -> None:
    """A generator that stopped emitting rows would shrink the corpus and pass on what was left."""
    for key, rows in baseline.items():
        rows = cast("list[list[Any]]", rows)
        assert len(rows) == 82, f"{key}: expected 82 prefixes, found {len(rows)}"
        for row in rows:
            assert len(row) == 3, f"{key}: malformed prefix row {row}"
            placed, candidates, steps = cast("tuple[int, str | None, list[list[Any]] | None]", row)
            assert isinstance(placed, int) and 0 <= placed <= 81
            if candidates is None:
                assert steps is None, f"{key}: contradiction row carries steps"
            else:
                assert isinstance(candidates, str) and len(candidates) == 81
                assert all(digit in "01234567" for digit in candidates)
                assert isinstance(steps, list)
                for step in steps:
                    assert len(step) == 4, f"{key}: malformed step {step}"
                    cell, before, after, rule = cast("tuple[int, int, int, str]", step)
                    assert isinstance(cell, int) and 0 <= cell < 81
                    assert isinstance(before, int) and isinstance(after, int)
                    assert after == before & after and after != 0
                    assert rule in ("row-count", "column-count", "no-three", "same", "different")


def test_a_changed_step_is_reported_with_its_prefix(baseline: dict[str, JsonValue]) -> None:
    expected = baseline
    altered = copy.deepcopy(expected)
    key = next(iter(altered))
    rows = cast("list[list[Any]]", altered[key])
    changed = next(i for i, row in enumerate(rows) if row[2])
    rows[changed][2][0][3] = "no-three"

    lines = differences(expected, altered)
    assert len(lines) == 1
    assert key in lines[0]
    assert f"prefixes [{changed}]" in lines[0]


def test_a_dropped_prefix_is_reported(baseline: dict[str, JsonValue]) -> None:
    expected = baseline
    altered = copy.deepcopy(expected)
    key = next(iter(altered))
    cast("list[Any]", altered[key]).pop()

    lines = differences(expected, altered)
    assert len(lines) == 1
    assert "82 prefixes in the baseline, 81 this run" in lines[0]


def test_a_non_list_entry_is_a_difference_not_a_match(baseline: dict[str, JsonValue]) -> None:
    """A puzzle pinned as `null` is unpinned and must not report as matching."""
    expected = baseline
    altered = copy.deepcopy(expected)
    key = next(iter(expected))
    altered[key] = None

    lines = differences(expected, altered)
    assert len(lines) == 1
    assert key in lines[0]
    assert "not a list" in lines[0]


def test_main_rejects_a_non_object_baseline(tmp_path: Path) -> None:
    baseline = tmp_path / "baseline.json"
    baseline.write_text("[]\n", encoding="utf-8")

    with _capture_stderr() as captured:
        result = main(["--baseline", str(baseline)])

    assert result == 1
    assert "not a JSON object" in captured.getvalue()


def test_main_rejects_a_malformed_baseline(tmp_path: Path, baseline: dict[str, JsonValue]) -> None:
    expected = copy.deepcopy(baseline)
    key = next(iter(expected))
    expected[key] = None
    baseline_path = tmp_path / "baseline.json"
    baseline_path.write_text(canonical_dumps(expected), encoding="utf-8")

    with _capture_stderr() as captured:
        result = main(["--baseline", str(baseline_path)])

    assert result == 1
    assert "is malformed" in captured.getvalue()


def test_a_missing_baseline_says_how_to_make_one(tmp_path: Path) -> None:
    with _capture_stderr() as captured:
        result = main(["--baseline", str(tmp_path / "absent.json")])
    assert result == 1
    assert "--write" in captured.getvalue() or "missing" in captured.getvalue()
