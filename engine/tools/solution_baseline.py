"""Pin every committed puzzle's solution as a hash the app can reproduce.

Usage:
    python -m tools.solution_baseline            # compare against the committed baseline
    python -m tools.solution_baseline --write    # refresh it after a deliberate change

The app's Check buttons answer "is this entry right?" by solving the puzzle
independently (`solveMarks`, `solveTracks`, `solveTrio`, ...). An ad-hoc
differential once found the app and the engine agree on all committed puzzles,
but nothing in CI asserted it: a solver port that diverged on some board would
ship silently. So this records, for every committed puzzle the app can solve,
the SHA-256 of the canonical solution payload, and the app asserts it computes
the same hash from its own solvers.

The payload is a flat list of ints in a family-specific but cross-language
canonical form, serialized exactly as `JSON.stringify` does it in the app:

- queens / star battle: sorted piece cells
- train tracks: one piece number per cell, in cell order
- trio, sudoku, killer sudoku: the 81 cell values in cell order
- tents: sorted tent cells
- nurikabe: one bit per cell, 1 for sea (the engine's own solver answers in
  land bits, so they are flipped here to match the app's sea marks)
- enclosure: the certified optimal score (several wall sets can reach it, so
  the walls are not a stable hash input; the app validates its published
  solution achieves the same score)

Word Paths is the one family left out: the app has no exact cover solver (its
uniqueness claim is pinned separately by `conformance/word-paths/`, asserted
from both sides), so there is no app-side hash to compare against.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Final, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine import Board, load_puzzle
from queens_engine.enclosure import EnclosureGrid, evaluate
from queens_engine.enclosure_solution import make_solution
from queens_engine.galaxies import GalaxyGrid
from queens_engine.killer_sudoku import KillerGrid
from queens_engine.killer_sudoku import solve as solve_killer
from queens_engine.nurikabe import LAND, NurikabeGrid
from queens_engine.nurikabe import solve as solve_nurikabe
from queens_engine.puzzle import JsonValue, canonical_dumps
from queens_engine.solver import iter_solutions
from queens_engine.sudoku import SudokuGrid
from queens_engine.sudoku import solve as solve_sudoku
from queens_engine.tents import TentsGrid
from queens_engine.tents import solutions as tents_solutions
from queens_engine.tracks import TrackGrid
from queens_engine.tracks import iter_solutions as track_solutions
from queens_engine.trio import TrioGrid
from queens_engine.trio import solve as solve_trio
from queens_engine.word_paths import WordGrid

ARCHIVE: Final[Path] = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
BASELINE_PATH: Final[Path] = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "solution-hashes.json"
)


def _one(stem: str, solutions: list[Any], what: str) -> Any:
    if len(solutions) != 1:
        raise ValueError(f"{stem}: expected exactly one {what}, found {len(solutions)}")
    return solutions[0]


def _payload(stem: str, puzzle_board: Any) -> list[int]:
    """The puzzle's unique solution as the canonical int list both sides hash."""
    if isinstance(puzzle_board, Board):
        payload = sorted(_one(stem, list(iter_solutions(puzzle_board)), "marks solution"))
    elif isinstance(puzzle_board, TrackGrid):
        payload = list(_one(stem, list(track_solutions(puzzle_board)), "track solution"))
    elif isinstance(puzzle_board, TrioGrid):
        payload = list(_one(stem, list(solve_trio(puzzle_board).solutions), "trio solution"))
    elif isinstance(puzzle_board, TentsGrid):
        payload = sorted(_one(stem, tents_solutions(puzzle_board, limit=2), "tents solution"))
    elif isinstance(puzzle_board, SudokuGrid):
        payload = list(_one(stem, list(solve_sudoku(puzzle_board).solutions), "sudoku solution"))
    elif isinstance(puzzle_board, KillerGrid):
        payload = list(_one(stem, list(solve_killer(puzzle_board).solutions), "killer solution"))
    elif isinstance(puzzle_board, NurikabeGrid):
        # The engine answers in land bits (LAND = 1); the app marks sea with 1.
        answer = _one(stem, list(solve_nurikabe(puzzle_board).solutions), "nurikabe solution")
        payload = [0 if value == LAND else 1 for value in answer]
    elif isinstance(puzzle_board, GalaxyGrid):
        payload = list(puzzle_board.answer())
    elif isinstance(puzzle_board, EnclosureGrid):
        # Several wall sets can reach the optimum, so the walls themselves are
        # not a stable parity target; the certified optimal score is. The app
        # pins the same number from its published solution file.
        solution = make_solution(stem, puzzle_board)
        payload = [evaluate(puzzle_board, solution["walls"]).score]
    elif isinstance(puzzle_board, WordGrid):
        raise ValueError(f"{stem}: word paths has no app-side solver to pin against")
    else:
        raise ValueError(f"{stem}: no solution pin registered for {type(puzzle_board).__name__}")
    return payload


def hash_payload(payload: list[int]) -> str:
    # `separators` matches JSON.stringify exactly, so the app hashes the same bytes.
    digest = hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    return digest.hexdigest()


def build_baseline() -> dict[str, str]:
    """stem -> solution hash for every committed puzzle except Word Paths."""
    baseline: dict[str, str] = {}
    for path in sorted(ARCHIVE.glob("*.json")):
        puzzle = load_puzzle(path)
        if isinstance(puzzle.board, WordGrid):
            continue
        baseline[path.stem] = hash_payload(_payload(path.stem, puzzle.board))
    return baseline


def differences(expected: dict[str, str], actual: dict[str, str]) -> list[str]:
    lines: list[str] = []
    lines.extend(f"{key}: absent from the new run" for key in expected if key not in actual)
    lines.extend(f"{key}: not in the baseline" for key in actual if key not in expected)
    lines.extend(
        f"{key}: hash changed" for key in expected if key in actual and expected[key] != actual[key]
    )
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.solution_baseline")
    parser.add_argument(
        "--write",
        action="store_true",
        help="rewrite the checked-in baseline instead of comparing against it",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        default=BASELINE_PATH,
        help="baseline to compare against, or to write when --write is given",
    )
    args = parser.parse_args(argv)

    found = build_baseline()
    if args.write:
        payload = cast("dict[str, JsonValue]", found)
        args.baseline.write_text(canonical_dumps(payload), encoding="utf-8")
        print(f"wrote solution hashes for {len(found)} puzzles.")
        return 0

    if not args.baseline.exists():
        print(
            f"{args.baseline.name} is missing. Run: python -m tools.solution_baseline --write",
            file=sys.stderr,
        )
        return 1
    loaded: Any = json.loads(args.baseline.read_text(encoding="utf-8"))
    if not isinstance(loaded, dict):
        print(f"{args.baseline} is not a JSON object", file=sys.stderr)
        return 1
    entries = cast("dict[str, Any]", loaded)
    if any(not isinstance(value, str) for value in entries.values()):
        print(f"{args.baseline} is malformed: expected an object of stem to hash", file=sys.stderr)
        return 1

    lines = differences(cast("dict[str, str]", entries), found)
    if lines:
        print(f"{len(lines)} differences over {len(found)} puzzles:", file=sys.stderr)
        for line in lines[:20]:
            print(f"  {line}", file=sys.stderr)
        print("Run: python -m tools.solution_baseline --write", file=sys.stderr)
        return 1
    print(f"solution hashes for {len(found)} puzzles match the baseline.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
