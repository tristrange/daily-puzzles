"""The solution-hash baseline is enforced, and the checker is known to work.

Every committed puzzle the app can solve gets one SHA-256 over its canonical
solution; the app recomputes the hash from its own solvers and must match. The
tests here pin the engine side: the committed file is current, covers every
committed non-Word-Paths puzzle, and a deliberately altered file fails.
"""

from __future__ import annotations

import copy
import hashlib
import io
import json
from collections.abc import Generator
from contextlib import contextmanager, redirect_stderr
from pathlib import Path
from typing import Any, cast

import pytest
from tools.solution_baseline import (
    ARCHIVE,
    BASELINE_PATH,
    build_baseline,
    differences,
    hash_payload,
    main,
)

from queens_engine import load_puzzle
from queens_engine.word_paths import WordGrid


@pytest.fixture(scope="module")
def baseline() -> dict[str, str]:
    return build_baseline()


@pytest.fixture(autouse=True)
def reuse_generated_hashes(monkeypatch: pytest.MonkeyPatch, baseline: dict[str, str]) -> None:
    # Solving every puzzle once is the expensive part; CLI/error cases only
    # exercise comparison and reporting.
    monkeypatch.setattr("tools.solution_baseline.build_baseline", lambda: copy.deepcopy(baseline))


@contextmanager
def _capture_stderr() -> Generator[io.StringIO]:
    buffer = io.StringIO()
    with redirect_stderr(buffer):
        yield buffer


def test_every_hash_matches_the_committed_baseline() -> None:
    assert main([]) == 0, "tools.solution_baseline reported a changed solution"


def test_the_baseline_covers_every_committed_solvable_puzzle() -> None:
    """A published puzzle without a regenerated baseline must not pass silently.

    Word Paths is excluded on both sides: the app has no exact cover solver, and
    `conformance/word-paths/` already pins that family from both languages.
    """
    committed = cast("dict[str, Any]", json.loads(BASELINE_PATH.read_text(encoding="utf-8")))
    on_disk: set[str] = set()
    for path in ARCHIVE.glob("*.json"):
        if not isinstance(load_puzzle(path).board, WordGrid):
            on_disk.add(path.stem)
    assert set(committed) == on_disk


def test_every_entry_is_a_sha256_hex_digest(baseline: dict[str, str]) -> None:
    for key, value in baseline.items():
        assert len(value) == 64 and all(c in "0123456789abcdef" for c in value), key


def test_a_changed_hash_is_reported(baseline: dict[str, str]) -> None:
    expected = baseline
    altered = copy.deepcopy(expected)
    key = next(iter(altered))
    altered[key] = "0" * 64

    lines = differences(expected, altered)
    assert lines == [f"{key}: hash changed"]


def test_a_dropped_puzzle_is_reported(baseline: dict[str, str]) -> None:
    expected = baseline
    altered = copy.deepcopy(expected)
    key = next(iter(altered))
    del altered[key]

    lines = differences(expected, altered)
    assert lines == [f"{key}: absent from the new run"]


def test_an_unknown_puzzle_is_reported(baseline: dict[str, str]) -> None:
    expected = baseline
    altered = copy.deepcopy(expected)
    altered["2026-01-01-queens"] = "0" * 64

    lines = differences(expected, altered)
    assert lines == ["2026-01-01-queens: not in the baseline"]


def test_main_rejects_a_malformed_baseline(tmp_path: Path, baseline: dict[str, str]) -> None:
    baseline_path = tmp_path / "hashes.json"
    baseline_path.write_text(json.dumps({"2026-01-01-queens": 7}), encoding="utf-8")

    with _capture_stderr() as captured:
        result = main(["--baseline", str(baseline_path)])

    assert result == 1
    assert "malformed" in captured.getvalue()


def test_a_missing_baseline_says_how_to_make_one(tmp_path: Path) -> None:
    with _capture_stderr() as captured:
        result = main(["--baseline", str(tmp_path / "absent.json")])
    assert result == 1
    assert "--write" in captured.getvalue() or "missing" in captured.getvalue()


def test_canonical_hash_matches_a_hand_computed_digest() -> None:
    """The hash input is exactly `json.dumps(payload, separators=(',', ':'))`.

    The app hashes `JSON.stringify(payload)`, so the two serializations must be
    byte-identical; pin that against a hand-computed digest rather than assuming.
    """
    assert hash_payload([3, 5, 12, 19, 21]) == hashlib.sha256(b"[3,5,12,19,21]").hexdigest()
