"""Benchmark the bounded Rule-of-45 prototype against the archive and harder boards.

Evidence for the implement/leave-inactive decision on teachable 45-rule hints.
Two corpora:

- Archive: every published Killer Sudoku daily, the three previews and the four
  45-rule lesson boards. Each board is solved exhaustively (uniqueness
  re-certified), then scanned at the givens state and along a stride of
  solution-prefix states. Every `place` move must match the certified solution
  and every `restrict` move must keep the solution digit; any violation is a
  soundness bug, not a statistic.
- Less-given hard samples: a *prototype* recipe (inactive; the shipped
  generator is untouched) that builds cage layouts the way
  `killer_sudoku_gen.candidate` does but accepts boards with 0-4 givens whenever
  the bounded exact search certifies a unique solution, including boards the
  direct cage-and-singles logic cannot finish. Each stalled board is replayed
  direct-first (the production hint order), applying a 45-rule placement only
  when direct logic has nothing left, and validated against the certified
  solution at every step.

Latency of every scan is recorded. Nothing here publishes, regenerates or
modifies any puzzle; the recipe lives only in this tool.

Usage:
    python -m tools.killer45_benchmark [--attempts 400] [--stride 4]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from time import perf_counter
from typing import Any, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine.killer_forty_five import FortyFiveMove, forty_five_moves
from queens_engine.killer_sudoku import Cage, KillerGrid, solve
from queens_engine.killer_sudoku_gen import MAX_CAGE_SIZE, deduce
from queens_engine.prng import Prng
from queens_engine.sudoku import SIDE, SudokuSearchLimitError

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "app" / "public" / "puzzles"
PREVIEWS = ROOT / "app" / "src" / "data" / "killer-sudoku-previews.json"
LESSONS = ROOT / "app" / "src" / "data" / "killer-forty-five-lessons.json"

SOLVE_NODES = 100_000
REPLAY_ROUNDS = 500
GIVEN_COUNTS = (0, 2, 4)


def load_archive() -> list[tuple[str, tuple[Cage, ...], tuple[int, ...]]]:
    boards: list[tuple[str, tuple[Cage, ...], tuple[int, ...]]] = []
    for path in sorted(ARCHIVE.glob("*killer-sudoku-*.json")):
        raw: Any = json.loads(path.read_text(encoding="utf-8"))
        board: dict[str, Any] = raw.get("board", raw)
        boards.append((path.stem, _cages(board), tuple(board["givens"])))
    for path in (PREVIEWS, LESSONS):
        items: Any = json.loads(path.read_text(encoding="utf-8"))
        for index, board in enumerate(items):
            boards.append((f"{path.stem}-{index + 1}", _cages(board), tuple(board["givens"])))
    return boards


def _cages(board: dict[str, Any]) -> tuple[Cage, ...]:
    return tuple(Cage(cage["sum"], tuple(cage["cells"])) for cage in board["cages"])


def cage_layout(seed: int) -> tuple[tuple[int, ...], tuple[Cage, ...]]:
    """Mirror `killer_sudoku_gen.candidate`'s layout half, without its acceptance.

    Copied rather than imported so the shipped generator stays byte-identical
    and historical boards keep reproducing; any change to `candidate` must be
    mirrored here deliberately.
    """
    rng = Prng(seed)
    rows = [band * 3 + row for band in rng.shuffled(range(3)) for row in rng.shuffled(range(3))]
    cols = [stack * 3 + col for stack in rng.shuffled(range(3)) for col in rng.shuffled(range(3))]
    digits = rng.shuffled(range(1, 10))
    solution = tuple(digits[(r * 3 + r // 3 + c) % 9] for r in rows for c in cols)
    remaining = set(range(81))
    groups: list[list[int]] = []
    while remaining:
        cell = rng.shuffled(sorted(remaining))[0]
        remaining.remove(cell)
        cells = [cell]
        wanted = rng.shuffled((2, 2, 2, 3, 3, 3, 4))[0]
        while len(cells) < wanted:
            options = [
                other
                for other in sorted(remaining)
                if solution[other] not in {solution[c] for c in cells}
                and any(_adjacent(other, c) for c in cells)
            ]
            if not options:
                break
            cell = rng.shuffled(options)[0]
            remaining.remove(cell)
            cells.append(cell)
        groups.append(cells)
    for cells in groups[:]:
        if len(cells) != 1:
            continue
        cell = cells[0]
        options = [
            other
            for other in groups
            if other is not cells
            and len(other) < MAX_CAGE_SIZE
            and solution[cell] not in {solution[c] for c in other}
            and any(_adjacent(cell, c) for c in other)
        ]
        if options:
            options[rng.shuffled(range(len(options)))[0]].append(cell)
            groups.remove(cells)
    cages = tuple(
        sorted(
            (Cage(sum(solution[c] for c in cells), tuple(sorted(cells))) for cells in groups),
            key=lambda cage: cage.cells[0],
        )
    )
    return solution, cages


def _adjacent(a: int, b: int) -> bool:
    return abs(a - b) == SIDE or (abs(a - b) == 1 and a // SIDE == b // SIDE)


def lenient_board(seed: int, given_count: int) -> tuple[KillerGrid, tuple[int, ...]]:
    """A unique-solution candidate with fewer givens than the shipped hard tier."""
    solution, cages = cage_layout(seed)
    rng = Prng((seed + 7919) % 2**32)
    givens = [0] * 81
    for cell in rng.shuffled(range(81))[:given_count]:
        givens[cell] = solution[cell]
    return KillerGrid(tuple(givens), cages, "hard"), solution


class ScanStats:
    def __init__(self) -> None:
        self.scans = 0
        self.with_moves = 0
        self.with_place = 0
        self.cross_cage = 0
        self.wrong_places = 0
        self.restrict_violations = 0
        self.times: list[float] = []

    def record(
        self,
        moves: tuple[FortyFiveMove, ...],
        solution: tuple[int, ...],
        elapsed: float,
    ) -> None:
        self.scans += 1
        self.times.append(elapsed)
        if moves:
            self.with_moves += 1
        if any(move.kind == "place" for move in moves):
            self.with_place += 1
        if any(len(move.cage_indexes) > 1 for move in moves):
            self.cross_cage += 1
        for move in moves:
            if move.kind == "place" and solution[move.cell] != move.digit:
                self.wrong_places += 1
            if move.kind == "restrict" and not move.after & (1 << (solution[move.cell] - 1)):
                self.restrict_violations += 1

    def latency(self) -> str:
        if not self.times:
            return "n/a"
        ordered = sorted(self.times)
        median = ordered[len(ordered) // 2]
        p95 = ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))]
        return f"median {median * 1000:.1f}ms p95 {p95 * 1000:.1f}ms max {ordered[-1] * 1000:.1f}ms"


def scan(
    cages: tuple[Cage, ...],
    cells: tuple[int, ...],
    solution: tuple[int, ...],
    stats: ScanStats,
) -> tuple[FortyFiveMove, ...]:
    start = perf_counter()
    moves = forty_five_moves(cages, cells)
    stats.record(moves, solution, perf_counter() - start)
    return moves


def benchmark_archive(stride: int) -> None:
    print("== Archive ==")
    boards = load_archive()
    stats = ScanStats()
    certified = inconclusive = 0
    direct_solves = 0
    for _name, cages, givens in boards:
        grid = KillerGrid(givens, cages, "hard")
        try:
            result = solve(grid, max_nodes=SOLVE_NODES)
        except SudokuSearchLimitError:
            inconclusive += 1
            continue
        if len(result.solutions) != 1:
            inconclusive += 1
            continue
        certified += 1
        solution = result.solutions[0]
        if deduce(grid).cells == solution:
            direct_solves += 1
        scan(cages, givens, solution, stats)
        open_cells = [cell for cell in range(81) if not givens[cell]]
        for prefix in range(stride, len(open_cells) + 1, stride):
            cells = list(givens)
            for cell in open_cells[:prefix]:
                cells[cell] = solution[cell]
            scan(cages, tuple(cells), solution, stats)
    print(f"boards: {len(boards)}, certified unique: {certified}, inconclusive: {inconclusive}")
    print(f"direct cage-and-singles logic solves from givens: {direct_solves}/{certified}")
    print(
        f"scans: {stats.scans}, with any 45 move: {stats.with_moves}, "
        f"with a place move: {stats.with_place}, cross-cage: {stats.cross_cage}"
    )
    print(
        f"soundness: wrong places {stats.wrong_places}, "
        f"restrict violations {stats.restrict_violations}"
    )
    print(f"latency: {stats.latency()}")


def replay(grid: KillerGrid, solution: tuple[int, ...], stats: ScanStats) -> tuple[str, int, int]:
    """Direct rules first; a 45 placement only when direct logic has nothing left.

    Returns (outcome, 45 placements applied, filled cells at the end). A stall
    is "restrict-only" when eliminations remain that a human could work from,
    and "stuck" when the scan finds nothing at all.
    """
    cells = list(grid.givens)
    places = 0
    for _ in range(REPLAY_ROUNDS):
        cells = list(deduce(KillerGrid(tuple(cells), grid.cages, "hard")).cells)
        if all(cells):
            return ("solved", places, sum(1 for cell in cells if cell))
        moves = scan(grid.cages, tuple(cells), solution, stats)
        place = next((move for move in moves if move.kind == "place"), None)
        if place is None:
            filled = sum(1 for cell in cells if cell)
            return ("restrict-only" if moves else "stuck", places, filled)
        if solution[place.cell] != place.digit:
            return ("wrong-place", places, place.cell)
        cells[place.cell] = place.digit
        places += 1
    return ("round-cap", places, 0)


class _Bucket(TypedDict):
    unique: int
    inconclusive: int
    multiple: int
    direct: int
    solved45: int
    restrict: int
    stuck: int
    wrong: int
    filled: list[int]


def benchmark_less_given(attempts: int) -> None:
    print("== Less-given hard samples (prototype recipe, inactive) ==")
    stats = ScanStats()
    counts: dict[int, _Bucket] = {
        count: _Bucket(
            unique=0,
            inconclusive=0,
            multiple=0,
            direct=0,
            solved45=0,
            restrict=0,
            stuck=0,
            wrong=0,
            filled=[],
        )
        for count in GIVEN_COUNTS
    }
    for seed in range(attempts):
        for given_count in GIVEN_COUNTS:
            grid, solution = lenient_board(seed, given_count)
            bucket = counts[given_count]
            try:
                result = solve(grid, max_nodes=SOLVE_NODES)
            except SudokuSearchLimitError:
                bucket["inconclusive"] += 1
                continue
            if len(result.solutions) > 1:
                bucket["multiple"] += 1
                continue
            if not result.solutions:
                bucket["inconclusive"] += 1
                continue
            bucket["unique"] += 1
            certified = result.solutions[0]
            if certified != solution:
                bucket["wrong"] += 1
                continue
            if deduce(grid).cells == certified:
                bucket["direct"] += 1
                continue
            outcome, _, filled = replay(grid, certified, stats)
            if outcome == "solved":
                bucket["solved45"] += 1
            elif outcome == "wrong-place":
                bucket["wrong"] += 1
            else:
                bucket["restrict" if outcome == "restrict-only" else "stuck"] += 1
                bucket["filled"].append(filled)
    header = (
        f"{'givens':>6} {'unique':>7} {'direct':>7} {'45solved':>9} "
        f"{'restrict':>9} {'stuck':>6} {'multi':>6} {'inconcl':>8} {'wrong':>6}"
    )
    print(header)
    for given_count in GIVEN_COUNTS:
        bucket = counts[given_count]
        print(
            f"{given_count:>6} {bucket['unique']:>7} {bucket['direct']:>7} "
            f"{bucket['solved45']:>9} {bucket['restrict']:>9} {bucket['stuck']:>6} "
            f"{bucket['multiple']:>6} {bucket['inconclusive']:>8} {bucket['wrong']:>6}"
        )
        if bucket["filled"]:
            average = sum(bucket["filled"]) / len(bucket["filled"])
            print(f"       stalled boards average {average:.0f}/81 cells filled")
    print(
        f"replay scans: {stats.scans}, with any 45 move: {stats.with_moves}, "
        f"with a place move: {stats.with_place}, cross-cage: {stats.cross_cage}"
    )
    print(
        f"soundness: wrong places {stats.wrong_places}, "
        f"restrict violations {stats.restrict_violations}"
    )
    print(f"latency: {stats.latency()}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--attempts", type=int, default=400, help="layout seeds for the less-given recipe"
    )
    parser.add_argument("--stride", type=int, default=4, help="archive prefix walk stride")
    args = parser.parse_args()
    started = perf_counter()
    benchmark_archive(args.stride)
    benchmark_less_given(args.attempts)
    print(f"total {perf_counter() - started:.1f}s")


if __name__ == "__main__":
    main()
