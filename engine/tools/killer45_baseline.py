"""Record the bounded Rule-of-45 prototype's moves over every walkable position.

Usage:
    python -m tools.killer45_baseline            # compare against the committed baseline
    python -m tools.killer45_baseline --write    # refresh it after a deliberate change

The parity corpus for `queens_engine.killer_forty_five` and its TypeScript port
`app/src/domain/killerFortyFiveHints.ts`. For every Killer Sudoku board in the
snapshot — dailies through 2027-01-01, the three previews and the four 45-rule lesson
boards — the tool solves the board exhaustively (uniqueness re-certified), then
walks solution prefixes: position `k` fills the first `k` open cells, in
ascending cell order, with the certified solution's digits. At each position it
records the first 45-rule move in scan order and the first `place` move, exactly
as both implementations must produce them.

Each board key holds the certified solution (so both sides reconstruct
identical states without trusting each other's solver) and the position rows
`[k, firstMove, firstPlaceMove]`. A move is the compact tuple
`[kind, unitKind, unitIndex, side, cageIndexes, targetCells, combinedTotal,
targetTotal, insideTotal, touchingTotal, cell, before, after]`; null means no
move of that kind exists at the position, which pins the "no hint" answer too.

The engine test replays this file and re-verifies soundness (every recorded
placement matches the certified solution); the app test asserts its port
produces the identical move at every position.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Final

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine.killer_forty_five import FortyFiveMove, forty_five_moves
from queens_engine.killer_sudoku import Cage, KillerGrid, solve
from queens_engine.puzzle import canonical_dumps
from queens_engine.sudoku import SudokuSearchLimitError

ROOT: Final[Path] = Path(__file__).resolve().parents[2]
ARCHIVE: Final[Path] = ROOT / "app" / "public" / "puzzles"
DATA: Final[Path] = ROOT / "app" / "src" / "data"
BASELINE_PATH: Final[Path] = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "killer45-baseline.json"
)

# This fixture pins a reviewed snapshot. Publishing another day must not
# require updating a multi-megabyte test file or changing a generator.
SNAPSHOT_END: Final[str] = "2027-01-01"
SOLVE_NODES: Final[int] = 200_000
MOVE_FIELDS: Final[tuple[str, ...]] = (
    "kind",
    "unitKind",
    "unitIndex",
    "side",
    "cageIndexes",
    "targetCells",
    "combinedTotal",
    "targetTotal",
    "insideTotal",
    "touchingTotal",
    "cell",
    "before",
    "after",
)


def load_boards() -> list[tuple[str, tuple[Cage, ...], tuple[int, ...]]]:
    """Every Killer Sudoku board in the parity snapshot, keyed by puzzle id."""
    boards: list[tuple[str, tuple[Cage, ...], tuple[int, ...]]] = []
    for path in sorted(ARCHIVE.glob("*killer-sudoku-*.json")):
        if path.name[:10] > SNAPSHOT_END:
            continue
        raw: Any = json.loads(path.read_text(encoding="utf-8"))
        board = raw["board"]
        boards.append((raw["id"], _cages(board), tuple(board["givens"])))
    for name in ("killer-sudoku-previews.json", "killer-forty-five-lessons.json"):
        boards.extend(
            (item["id"], _cages(item), tuple(item["givens"]))
            for item in json.loads((DATA / name).read_text(encoding="utf-8"))
        )
    return boards


def _cages(board: dict[str, Any]) -> tuple[Cage, ...]:
    return tuple(Cage(cage["sum"], tuple(cage["cells"])) for cage in board["cages"])


def move_tuple(move: FortyFiveMove) -> list[Any]:
    return [
        move.kind,
        move.unit_kind,
        move.unit_index,
        move.side,
        list(move.cage_indexes),
        list(move.target_cells),
        move.combined_total,
        move.target_total,
        move.inside_total,
        move.touching_total,
        move.cell,
        move.before,
        move.after,
    ]


def prefix_state(
    givens: tuple[int, ...], solution: tuple[int, ...], open_cells: list[int], k: int
) -> tuple[int, ...]:
    """Position `k`: the first `k` open cells (ascending) filled from the solution."""
    cells = list(givens)
    for cell in open_cells[:k]:
        cells[cell] = solution[cell]
    return tuple(cells)


def build_baseline(stride: int) -> dict[str, Any]:
    baseline: dict[str, Any] = {
        "meta": {"tool": "tools.killer45_baseline", "stride": stride, "move": list(MOVE_FIELDS)},
    }
    skipped: list[str] = []
    for board_id, cages, givens in load_boards():
        grid = KillerGrid(givens, cages, "hard")
        try:
            result = solve(grid, max_nodes=SOLVE_NODES)
        except SudokuSearchLimitError:
            skipped.append(board_id)
            continue
        if len(result.solutions) != 1:
            skipped.append(board_id)
            continue
        solution = result.solutions[0]
        open_cells = [cell for cell in range(81) if not givens[cell]]
        ks = list(range(0, len(open_cells) + 1, stride))
        if ks[-1] != len(open_cells):
            ks.append(len(open_cells))
        positions: list[Any] = []
        for k in ks:
            moves = forty_five_moves(cages, prefix_state(givens, solution, open_cells, k))
            first = move_tuple(moves[0]) if moves else None
            place = next((move for move in moves if move.kind == "place"), None)
            positions.append([k, first, move_tuple(place) if place else None])
        baseline[board_id] = {
            "solution": "".join(str(digit) for digit in solution),
            "positions": positions,
        }
    if skipped:
        print(
            f"skipped {len(skipped)} boards without a certified unique solution: {skipped}",
            file=sys.stderr,
        )
    return baseline


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.killer45_baseline")
    parser.add_argument(
        "--write",
        action="store_true",
        help="rewrite the checked-in baseline instead of comparing against it",
    )
    parser.add_argument(
        "--stride",
        type=int,
        default=1,
        help="walk every stride-th solution prefix (the final position is always included)",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        default=BASELINE_PATH,
        help="baseline to compare against, or to write when --write is given",
    )
    args = parser.parse_args(argv)

    found = build_baseline(args.stride)
    total = sum(len(board["positions"]) for key, board in found.items() if key != "meta")
    if args.write:
        args.baseline.write_text(canonical_dumps(found), encoding="utf-8")
        print(f"wrote {total} positions across {len(found) - 1} boards.")
        return 0

    if not args.baseline.exists():
        print(
            f"{args.baseline.name} is missing. Run: python -m tools.killer45_baseline --write",
            file=sys.stderr,
        )
        return 1
    expected = args.baseline.read_text(encoding="utf-8")
    if canonical_dumps(found) != expected:
        print(
            f"{args.baseline.name} is stale. Run: python -m tools.killer45_baseline --write",
            file=sys.stderr,
        )
        return 1
    print(f"{total} positions across {len(found) - 1} boards match the committed baseline.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
