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
from time import perf_counter
from typing import Any

from tools.killer45_benchmark import ROOT, SOLVE_NODES, cage_layout

from queens_engine.killer_forty_five import FortyFiveMove, forty_five_moves
from queens_engine.killer_sudoku import Cage, KillerGrid, is_solution, solve
from queens_engine.prng import Prng
from queens_engine.sudoku import CELL_COUNT, PEERS, SIDE, UNITS, SudokuSearchLimitError

COHORTS = {"fixed": range(10000, 10128), "holdout": range(50000, 50256)}
MAX_GIVENS = 8
MIN_UNITS = 2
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
    # Pair whole contributions independently of the scans' complement lookup.
    parts = [
        {
            (sum(a[c] for c in move.target_cells if c in a), a.get(move.cell, 0))
            for a in assignments(grid.cages[i], cells)
        }
        for i in move.cage_indexes
    ]
    before = {d for part in parts for _, d in part if d}
    after = {
        sum(d for _, d in pair)
        for pair in product(*parts)
        if sum(s for s, _ in pair) == move.target_total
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cohort", choices=COHORTS)
    args = parser.parse_args()
    signal.alarm(WALL_SECONDS)
    start = perf_counter()
    with app_worker() as walk:
        print(f"Worker startup {perf_counter() - start:.3f}s", file=sys.stderr)
        for seed in COHORTS[args.cohort]:
            for arm in ("control", "adaptive"):
                print(json.dumps(attempt(seed, arm, walk)), flush=True)
    print(f"Total {perf_counter() - start:.3f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
