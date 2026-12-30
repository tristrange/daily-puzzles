"""Opt-in paired Killer hard study. See docs/killer45-qualification.md."""

from __future__ import annotations

import argparse
import hashlib
import json
import signal
import subprocess
import sys
from collections import Counter
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from functools import cache
from itertools import permutations, product
from pathlib import Path
from time import perf_counter
from typing import Any

from ortools.sat.python import cp_model
from tools.killer45_benchmark import ROOT, SOLVE_NODES, cage_layout

from queens_engine.killer_forty_five import FortyFiveMove, forty_five_moves
from queens_engine.killer_sudoku import Cage, KillerGrid, is_solution, solve
from queens_engine.prng import Prng
from queens_engine.sudoku import (
    BOXES,
    CELL_COUNT,
    COLUMNS,
    PEERS,
    ROWS,
    SIDE,
    UNITS,
    SudokuSearchLimitError,
)

COHORTS = {"fixed": range(10000, 10128), "holdout": range(50000, 50256)}
MAX_GIVENS = 8
MIN_UNITS = 2
BATCH_SIZE = 32
WALL_SECONDS = 600
type Record = dict[str, Any]
type Walker = Callable[[KillerGrid], Record]


def board(grid: KillerGrid) -> Record:
    return {
        "id": "killer-study",
        "level": "hard",
        "givens": grid.givens,
        "cages": [{"sum": c.total, "cells": c.cells} for c in grid.cages],
    }


@contextmanager
def app_worker() -> Generator[Walker]:
    """Reuse the app modules. Each request still creates a fresh game."""
    with subprocess.Popen(
        ["node", str(ROOT / "app/scripts/walk-killer45.mjs")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as worker:
        try:
            if worker.stdout is None or worker.stdout.readline().strip() != "ready":
                raise RuntimeError("Killer hint worker failed to start")

            def walk(grid: KillerGrid) -> Record:
                if worker.stdin is None or worker.stdout is None:
                    raise RuntimeError("Killer hint worker unavailable")
                worker.stdin.write(json.dumps(board(grid)) + "\n")
                worker.stdin.flush()
                return json.loads(worker.stdout.readline())

            yield walk
        finally:
            worker.terminate()


@cache
def combinations_in_order(size: int, total: int) -> tuple[tuple[int, ...], ...]:
    return tuple(p for p in permutations(range(1, 10), size) if sum(p) == total)


def assignments(cage: Cage, cells: list[int]) -> list[dict[int, int]]:
    """Independent whole-cage oracle, including committed digits in the sum."""
    allowed = [
        {cells[c]} if cells[c] else set(range(1, 10)).difference(cells[p] for p in PEERS[c])
        for c in cage.cells
    ]
    return [
        dict(zip(cage.cells, digits, strict=True))
        for digits in combinations_in_order(len(cage.cells), cage.total)
        if all(d in options for d, options in zip(digits, allowed, strict=True))
    ]


def check_split(grid: KillerGrid, cells: list[int], move: FortyFiveMove) -> None:
    # Derive the group again from the board. Both production scans use the
    # same algorithm, so agreement alone wouldn't catch a shared error.
    unit = set({"row": ROWS, "column": COLUMNS, "box": BOXES}[move.unit_kind][move.unit_index])
    touching = [i for i, cage in enumerate(grid.cages) if unit.intersection(cage.cells)]
    crossing = [i for i in touching if not unit.issuperset(grid.cages[i].cells)]
    group = {c for i in crossing for c in grid.cages[i].cells}
    outside = sum(grid.cages[i].total for i in touching) - sum(range(1, SIDE + 1))
    innie = move.cell in unit
    targets = group & unit if innie else group - unit
    total = sum(grid.cages[i].total for i in crossing) - outside if innie else outside
    if (
        tuple(crossing) != move.cage_indexes
        or move.side != ("innie" if innie else "outie")
        or {c for c in targets if not cells[c]} != set(move.target_cells)
        or total != move.combined_total
        or total - sum(cells[c] for c in targets) != move.target_total
    ):
        raise ValueError("invalid 45 geometry")
    # Keep placed digits in the Cartesian product of whole-cage contributions.
    parts = [
        {
            (sum(a[c] for c in targets if c in a), a.get(move.cell, 0))
            for a in assignments(grid.cages[i], cells)
        }
        for i in crossing
    ]
    before = {d for part in parts for _, d in part if d}
    after = {
        sum(d for _, d in pair) for pair in product(*parts) if sum(s for s, _ in pair) == total
    }
    if (
        after != {move.digit}
        or not after < before
        or sum(1 << (d - 1) for d in before) != move.before
    ):
        raise ValueError("unproved 45 placement")


def check_advanced(grid: KillerGrid, cells: list[int], step: Record) -> FortyFiveMove:
    moves = forty_five_moves(grid.cages, tuple(cells))
    first = next((m for m in moves if m.kind == "place"), None)
    if first is None or (first.cell, first.digit) != (step["cell"], step["digit"]):
        raise ValueError("45 placement disagreement")
    shown = next(
        m
        for m in moves
        if (m.unit_kind, m.unit_index, m.cell) == (first.unit_kind, first.unit_index, first.cell)
        and m.cell in m.target_cells
    )
    evidence = {
        "kind": shown.kind,
        "cell": shown.cell,
        "unitKind": shown.unit_kind,
        "unitIndex": shown.unit_index,
        "side": shown.side,
        "before": shown.before,
        "after": shown.after,
        "targetTotal": shown.target_total,
        "combinedTotal": shown.combined_total,
        "insideTotal": shown.inside_total,
        "touchingTotal": shown.touching_total,
        "support": list(shown.support),
        "targetCells": list(shown.target_cells),
        "cageIndexes": list(shown.cage_indexes),
    }
    if step["proof"] != evidence:
        raise ValueError("45 proof disagreement")
    check_split(grid, cells, shown)
    return shown


def direct_rule(grid: KillerGrid, cells: list[int], target: int, digit: int) -> str | None:
    """Check a cage single cheaply. Otherwise reconstruct all remaining domains."""
    owner = next(c for c in grid.cages if target in c.cells)
    choices = {a[target] for a in assignments(owner, cells)}
    if digit not in choices:
        raise ValueError("infeasible placement")
    if choices == {digit}:
        return "cage"
    possible: dict[int, set[int]] = {}
    for cage in grid.cages:
        options = assignments(cage, cells)
        for c in cage.cells:
            if not cells[c]:
                possible[c] = {a[c] for a in options}
                if len(possible[c]) <= 1:
                    raise ValueError("missed cage single or contradiction")
    for unit in UNITS:
        for value in range(1, 10):
            matches = [c for c in unit if not cells[c] and value in possible[c]]
            if len(matches) == 1:
                if (matches[0], value) != (target, digit):
                    raise ValueError("hidden single disagreement")
                return "hidden"
    return None


@dataclass(frozen=True)
class Audit:
    cage: int
    hidden: int
    advanced: list[Record]
    remaining: int
    quality: str


def audit(grid: KillerGrid, trace: Record) -> Audit:
    """Check final app steps from public facts alone. Never fill a stall."""
    cells = list(grid.givens)
    singles: Counter[str] = Counter()
    advanced: list[Record] = []
    units: set[tuple[str, int]] = set()
    for index, step in enumerate(trace["steps"]):
        cell, digit = step["cell"], step["digit"]
        if not 0 <= cell < CELL_COUNT or cells[cell] or not 1 <= digit <= SIDE:
            raise ValueError("invalid placement")
        direct = direct_rule(grid, cells, cell, digit)
        if direct:
            if step["proof"] is not None:
                raise ValueError("45 used before direct exhaustion")
            singles[direct] += 1
        else:
            move = check_advanced(grid, cells, step)
            units.add((move.unit_kind, move.unit_index))
            advanced.append(
                {
                    "step": index + 1,
                    "unit": move.unit_kind + str(move.unit_index + 1),
                    "side": move.side,
                    "open": len(move.target_cells),
                    "cages": len(move.cage_indexes),
                    "cell": cell,
                    "digit": digit,
                    "before": move.before.bit_count(),
                }
            )
        cells[cell] = digit
    stop = trace["stop"]
    remaining = cells.count(0)
    if stop == "solved":
        if not is_solution(grid, tuple(cells)):
            raise ValueError("incomplete or invalid walk")
        quality = "primary" if len(units) >= MIN_UNITS else "one-unit" if units else "direct"
    else:
        if not remaining or stop not in ("none", "45-notes", "cage-notes"):
            raise ValueError("invalid stall")
        quality = stop
    return Audit(singles["cage"], singles["hidden"], advanced, remaining, quality)


def certify(grid: KillerGrid, answer: tuple[int, ...], limit: int = SOLVE_NODES) -> tuple[str, int]:
    try:
        result = solve(grid, max_nodes=limit)
    except SudokuSearchLimitError:
        return "limit", limit
    if len(result.solutions) > 1:
        return "multiple", result.nodes
    if result.solutions != (answer,) or not is_solution(grid, answer):
        raise ValueError("invalid construction or exact disagreement")
    return "unique", result.nodes


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def attempt(seed: int, arm: str, walk: Walker) -> Record:
    started = perf_counter()
    answer, cages = cage_layout(seed)
    order = Prng(seed + 7919).shuffled(range(81))
    clues = order[:4] if arm == "control" else []
    history: list[Record] = []
    while True:
        grid = KillerGrid(
            tuple(v if i in clues else 0 for i, v in enumerate(answer)), cages, "hard"
        )
        trace = walk(grid)
        steps: list[Record] = trace["steps"]
        placed = {s["cell"] for s in steps}
        if any(answer[int(s["cell"])] != int(s["digit"]) for s in steps):
            raise ValueError("walk disagrees with construction")
        if trace["stop"] == "solved" or arm == "control" or len(clues) == MAX_GIVENS:
            break
        history.append({"stop": trace["stop"], "placed": len(placed), "trace": digest(trace)})
        clues.append(next(i for i in order if i not in placed and i not in clues))
    walked = perf_counter()
    proof = audit(grid, trace)
    audited = perf_counter()
    exact, nodes = certify(grid, answer)
    if exact == "multiple" and not proof.remaining:
        raise ValueError("completed walk on a nonunique board")
    return {
        "seed": seed,
        "arm": arm,
        "clues": clues,
        "history": history,
        "board": digest(board(grid)),
        "trace": digest(trace),
        **asdict(proof),
        "exact": exact,
        "nodes": nodes,
        "accepted": exact == "unique" and proof.quality == "primary",
        "seconds": [walked - started, audited - walked, perf_counter() - audited],
    }


def load_run(seeds: range, path: Path) -> list[Record]:
    expected = [(s, arm) for s in seeds for arm in ("control", "adaptive")]
    rows: list[Record] = [json.loads(line) for line in path.read_text().splitlines()]
    if [(r["seed"], r["arm"]) for r in rows] != expected:
        raise ValueError(f"incomplete or out-of-order cohort: {path}")
    return rows


def independent_solution(grid: KillerGrid) -> tuple[int, ...] | None:
    """Solve public constraints, then forbid the first witness. None means multiple."""
    model = cp_model.CpModel()
    cells = [model.new_int_var(1, SIDE, str(i)) for i in range(CELL_COUNT)]
    for cell, given in zip(cells, grid.givens, strict=True):
        if given:
            model.add(cell == given)
    for unit in UNITS:
        model.add_all_different([cells[i] for i in unit])
    for cage in grid.cages:
        group = [cells[i] for i in cage.cells]
        model.add_all_different(group)
        model.add(sum(group) == cage.total)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = 5
    if solver.solve(model) != cp_model.OPTIMAL:
        raise ValueError("independent search failed to establish a solution")
    witness = tuple(solver.value(c) for c in cells)
    model.add_forbidden_assignments(cells, [witness])
    status = solver.solve(model)
    if status == cp_model.INFEASIBLE:
        return witness
    if status == cp_model.OPTIMAL:
        return None
    raise ValueError("independent uniqueness search inconclusive")


def cross_check(seeds: range, path: Path) -> None:
    """Secondary research audit only. Never upgrade a rejected trial."""
    counts: Counter[tuple[str, str]] = Counter()
    for row in load_run(seeds, path):
        seed, arm = row["seed"], row["arm"]
        answer, cages = cage_layout(seed)
        givens = tuple(d if i in row["clues"] else 0 for i, d in enumerate(answer))
        grid = KillerGrid(givens, cages, "hard")
        if digest(board(grid)) != row["board"]:
            raise ValueError(f"{seed} {arm}: board drift")
        witness = independent_solution(grid)
        exact = "multiple" if witness is None else "unique"
        if witness not in (None, answer) or row["exact"] not in (exact, "limit"):
            raise ValueError(f"{seed} {arm}: independent solution disagreement")
        if row["exact"] == "limit":
            print(seed, arm, "remains rejected, secondary result", exact)
        counts[row["exact"], exact] += 1
    print("Engine and CP-SAT", counts)


def compare(seeds: range, first: Path, repeat: Path) -> None:
    """Reject partial runs and replay drift before tabulating the first run."""
    runs = [load_run(seeds, path) for path in (first, repeat)]
    records = [[{k: v for k, v in r.items() if k != "seconds"} for r in run] for run in runs]
    if records[0] != records[1]:
        raise ValueError("replay disagreement")
    print("Matching records", digest(records[0]))
    for arm in ("control", "adaptive"):
        trials = [r for r in runs[0] if r["arm"] == arm]
        passed = [r for r in trials if r["accepted"]]
        moves: list[Record] = [m for r in passed for m in r["advanced"]]
        print(arm, len(passed), "accepted of", len(trials))
        print("Final walks", Counter((r["exact"], r["quality"]) for r in trials))
        print("Restarts", Counter(h["stop"] for r in trials for h in r["history"]))
        print("Node limits", [r["seed"] for r in trials if r["exact"] == "limit"])
        print("Accepted givens", Counter(len(r["clues"]) for r in passed))
        print("Accepted singles", {k: sum(r[k] for r in passed) for k in ("cage", "hidden")})
        print(
            "Accepted 45s by side, crossings, open cells",
            Counter((m["side"], m["cages"], m["open"]) for m in moves),
        )
        for start in range(0, len(trials), BATCH_SIZE):
            batch = trials[start : start + BATCH_SIZE]
            count = next((i for i, r in enumerate(batch, 1) if r["accepted"]), None)
            elapsed = sum(sum(r["seconds"]) for r in batch[:count])
            print(batch[0]["seed"], "attempt", count, "seconds", round(elapsed, 3))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cohort", choices=COHORTS)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--compare", type=Path, nargs=2, metavar=("FIRST", "REPEAT"))
    mode.add_argument("--cross-check", type=Path, metavar="RUN")
    args = parser.parse_args()
    signal.alarm(WALL_SECONDS)
    if args.cross_check:
        cross_check(COHORTS[args.cohort], args.cross_check)
        return
    if args.compare:
        compare(COHORTS[args.cohort], *args.compare)
        return
    start = perf_counter()
    with app_worker() as walk:
        print(f"Worker startup {perf_counter() - start:.3f}s", file=sys.stderr)
        for seed in COHORTS[args.cohort]:
            for arm in ("control", "adaptive"):
                print(json.dumps(attempt(seed, arm, walk)), flush=True)
    print(f"Total {perf_counter() - start:.3f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
