"""Canonical, independently checked daily answers."""

import json
from pathlib import Path

from queens_engine import Puzzle
from queens_engine.galaxies import GalaxyGrid


def solution_asset(directory: Path, puzzle: Puzzle, *, write: bool = False) -> None:
    grid = puzzle.board
    if not isinstance(grid, GalaxyGrid):
        raise ValueError("Expected Galaxies")
    path = directory.parent / "solutions" / "galaxies" / f"{puzzle.id}.json"
    expected = (
        json.dumps(
            {
                "id": puzzle.id,
                "generatorVersion": puzzle.generator_version,
                "board": {"size": grid.size, "centres": grid.centres},
                "solution": grid.answer(),
            },
            separators=(",", ":"),
        )
        + "\n"
    ).encode()
    if path.is_file():
        if path.read_bytes() != expected:
            raise ValueError(f"Mismatched Galaxies answer for {puzzle.id}")
        return
    if not write:
        raise ValueError(f"Missing Galaxies answer for {puzzle.id}")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".json.tmp")
    # A failed write must never look like a published asset on restart.
    try:
        temporary.write_bytes(expected)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    if path.read_bytes() != expected:
        raise ValueError(f"Galaxies answer for {puzzle.id} changed during write")
