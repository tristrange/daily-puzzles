# pyright: reportPrivateUsage=false
"""Regression tests for tools/immutability.py — the base-branch guard.

The key case: replacing a historical puzzle with *another valid puzzle* must
be rejected. Validity is not identity; `verify.py` proves the first, only a
byte comparison against the base ref proves the second.
"""

from __future__ import annotations

from pathlib import Path

from tools.immutability import _head_snapshot, find_violations

from queens_engine import load_puzzle
from queens_engine.board import PuzzleType
from queens_engine.puzzle import dumps_puzzle
from queens_engine.rulebook import rulebook_for


def _puzzle_bytes(puzzle_id: str, seed: int) -> bytes:
    """Generate a real, certified puzzle and return its exact file bytes."""
    puzzle = rulebook_for(PuzzleType.QUEENS).generate(seed=seed, puzzle_id=puzzle_id)
    return (dumps_puzzle(puzzle) + "\n").encode("utf-8")


def test_replacing_a_historical_puzzle_with_another_valid_one_is_rejected(tmp_path: Path) -> None:
    pid = "2026-01-01"
    original = _puzzle_bytes(pid, seed=101)
    replacement = _puzzle_bytes(pid, seed=202)  # different board, still a valid unique puzzle
    assert original != replacement

    # Both snapshots are individually valid puzzles: each loads and replays.
    for raw in (original, replacement):
        path = tmp_path / f"{pid}.json"
        path.write_bytes(raw)
        assert load_puzzle(path).id == pid

    base = {f"app/public/puzzles/{pid}.json": original}
    head = {f"app/public/puzzles/{pid}.json": replacement}
    violations = find_violations(base, head)
    assert violations == [
        f"app/public/puzzles/{pid}.json: published file bytes changed relative to the base ref"
    ]


def test_unchanged_and_added_files_pass() -> None:
    base = {"app/public/puzzles/2026-01-01.json": b"same-bytes"}
    head = {
        "app/public/puzzles/2026-01-01.json": b"same-bytes",
        "app/public/puzzles/2026-01-02.json": b"new day",
    }
    assert find_violations(base, head) == []


def test_deleting_a_published_puzzle_is_rejected() -> None:
    base = {"app/public/puzzles/2026-01-01.json": b"bytes"}
    assert find_violations(base, {}) == [
        "app/public/puzzles/2026-01-01.json: published file deleted relative to the base ref"
    ]


def test_replacing_a_historical_enclosure_witness_is_rejected() -> None:
    # Horse Enclosure solution witnesses are published files too: players
    # download and cache them offline, so a base-ref witness must never change
    # bytes — the guard covers app/public/solutions exactly like the puzzles.
    rel = "app/public/solutions/enclosure/2026-10-21-enclosure.json"
    original = b'{"version":1,"id":"2026-10-21-enclosure","board":"b","walls":[3,10]}'
    replacement = b'{"version":1,"id":"2026-10-21-enclosure","board":"b","walls":[4,11]}'
    assert find_violations({rel: original}, {rel: replacement}) == [
        f"{rel}: published file bytes changed relative to the base ref"
    ]
    assert find_violations({rel: original}, {}) == [
        f"{rel}: published file deleted relative to the base ref"
    ]
    assert find_violations({rel: original}, {rel: original}) == []


def test_head_snapshot_walks_nested_directories_with_repo_relative_keys(tmp_path: Path) -> None:
    # The working-tree walk must be recursive: app/public/solutions nests its
    # witnesses under enclosure/, and a flat glob would report every nested
    # base-ref file as deleted.
    solutions = tmp_path / "app" / "public" / "solutions"
    nested = solutions / "enclosure"
    nested.mkdir(parents=True)
    (nested / "2026-10-21-enclosure.json").write_bytes(b"{}")
    (solutions / "top.json").write_bytes(b"{}")
    assert _head_snapshot(tmp_path, solutions) == {
        "app/public/solutions/enclosure/2026-10-21-enclosure.json": b"{}",
        "app/public/solutions/top.json": b"{}",
    }
