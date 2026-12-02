"""Pin the app's Trio hint deductions against the engine's, over every solution prefix.

Usage:
    python -m tools.trio_baseline            # compare against the committed baseline
    python -m tools.trio_baseline --write    # refresh it after a deliberate change

`tools.hint_baseline` does this for the marks hint engine: every prefix of every
committed puzzle's solution, walking the position the way a player does. Trio is
the other family whose hints are a direct-rule port (`deduce` here vs
`deduceTrio` in the app), and until now nothing in CI asserted the port agrees —
the curated `conformance/hint-cases/` pins marks and a few sudoku positions only.

For each committed Trio puzzle and each prefix of its unique solution (givens
always kept, the first `placed` solution cells added in cell order), this
records the engine's candidate masks after the deduction fixed point and every
deduction step as `[cell, before, after, rule]`. A prefix that contradicts the
rules is recorded as null, so "contradiction" is pinned too rather than being
the untested default. The app asserts its `deduceTrio` produces the same
candidates and the same step sequence at every prefix.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Final, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine import PuzzleType, load_puzzle
from queens_engine.puzzle import JsonValue, canonical_dumps
from queens_engine.trio import (
    CELL_COUNT,
    TrioContradictionError,
    TrioGrid,
    deduce,
    solve,
)

ARCHIVE: Final[Path] = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
BASELINE_PATH: Final[Path] = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "trio-baseline.json"
)


def _solution(puzzle_stem: str, grid: TrioGrid) -> tuple[int, ...]:
    """The puzzle's unique solution, or an error naming the puzzle."""
    result = solve(grid)
    if len(result.solutions) != 1:
        raise ValueError(
            f"{puzzle_stem}: expected exactly one solution, found {len(result.solutions)}"
        )
    return result.solutions[0]


def _encode_candidates(candidates: tuple[int, ...]) -> str:
    """One base-8 digit per cell; compact enough to keep 82 prefixes per puzzle readable."""
    return "".join(str(mask) for mask in candidates)


def build_baseline() -> dict[str, JsonValue]:
    """Every solution prefix per committed Trio puzzle, with the engine's deduction.

    Each row is `[placed, candidates, steps]`: how many solution cells are placed,
    the candidate masks after the deduction fixed point as one base-8 digit per
    cell, and every deduction step as `[cell, before, after, rule]`. The
    placed cells themselves are not recorded — both sides rebuild them from the
    puzzle's solution, which `tools.solution_baseline` pins separately — so the
    corpus stays small enough to diff. A prefix that contradicts the rules is
    `[placed, null, null]`.
    """
    baseline: dict[str, JsonValue] = {}
    for path in sorted(ARCHIVE.glob("*.json")):
        puzzle = load_puzzle(path)
        if puzzle.puzzle_type is not PuzzleType.TRIO:
            continue
        grid = puzzle.board
        if not isinstance(grid, TrioGrid):
            raise ValueError(f"{path.stem}: trio puzzle does not carry a trio grid")
        solution = _solution(path.stem, grid)
        rows: list[JsonValue] = []
        for placed in range(CELL_COUNT + 1):
            # Givens always stay; the prefix adds the first `placed` solution
            # cells in cell order, which is how a player progresses. The app
            # rebuilds exactly these cells from its own solution and the board.
            cells = tuple(
                solution[cell] if cell < placed else grid.givens[cell] for cell in range(CELL_COUNT)
            )
            try:
                result = deduce(TrioGrid(cells, grid.relations))
                rows.append(
                    [
                        placed,
                        _encode_candidates(result.candidates),
                        # `group` is not recorded: cell and rule determine it (the
                        # line, the window or the relation edge), so it adds bytes
                        # without pinning anything the app could get wrong on its own.
                        [[step.cell, step.before, step.after, step.rule] for step in result.steps],
                    ]
                )
            except TrioContradictionError:
                rows.append([placed, None, None])
        baseline[path.stem] = rows
    return baseline


def differences(expected: dict[str, JsonValue], actual: dict[str, JsonValue]) -> list[str]:
    """One line per puzzle whose deductions moved, naming the prefixes that changed."""
    lines: list[str] = []
    lines.extend(f"{key}: absent from the new run" for key in expected if key not in actual)
    lines.extend(f"{key}: not in the baseline" for key in actual if key not in expected)
    for key, want in expected.items():
        if key not in actual:
            continue
        got = actual[key]
        if not isinstance(want, list) or not isinstance(got, list):
            lines.append(f"{key}: baseline entry is not a list of prefixes")
            continue
        if want == got:
            continue
        if len(want) != len(got):
            lines.append(f"{key}: {len(want)} prefixes in the baseline, {len(got)} this run")
            continue
        changed = [i for i, (a, b) in enumerate(zip(want, got, strict=False)) if a != b]
        lines.append(f"{key}: prefixes {changed[:8]} differ")
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.trio_baseline")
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
    total = sum(len(cast("list[Any]", value)) for value in found.values())
    if args.write:
        args.baseline.write_text(canonical_dumps(found), encoding="utf-8")
        print(f"wrote {total} prefixes across {len(found)} trio puzzles.")
        return 0

    if not args.baseline.exists():
        print(
            f"{args.baseline.name} is missing. Run: python -m tools.trio_baseline --write",
            file=sys.stderr,
        )
        return 1
    loaded: Any = json.loads(args.baseline.read_text(encoding="utf-8"))
    if not isinstance(loaded, dict):
        print(f"{args.baseline} is not a JSON object", file=sys.stderr)
        return 1
    entries = cast("dict[str, Any]", loaded)
    if any(not isinstance(value, list) for value in entries.values()):
        print(f"{args.baseline} is malformed: a puzzle has no prefix list", file=sys.stderr)
        return 1

    lines = differences(cast("dict[str, JsonValue]", entries), found)
    if lines:
        print(f"{len(lines)} differences over {len(found)} puzzles:", file=sys.stderr)
        for line in lines[:20]:
            print(f"  {line}", file=sys.stderr)
        print("Run: python -m tools.trio_baseline --write", file=sys.stderr)
        return 1
    print(f"{total} trio prefixes across {len(found)} puzzles match the baseline.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
