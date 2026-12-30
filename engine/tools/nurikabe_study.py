"""Offline Nurikabe proof and selection study. Never invoked by the publisher."""

from __future__ import annotations

import argparse
import json
import subprocess
from collections import Counter
from pathlib import Path
from typing import Any

from queens_engine import load_puzzle
from queens_engine.nurikabe import NurikabeGrid, NurikabeSearchLimitError, is_solution, solve
from queens_engine.nurikabe_gen import (
    MAX_ISLAND,
    NurikabeGenerationError,
    canonical_layout,
    generate,
)
from queens_engine.prng import Prng

ROOT = Path(__file__).resolve().parents[2]
SPLITS = {"fixed": range(1000, 1048), "held-out": range(50000, 50048)}
PILOT_SIDE = 9
PILOT_MAX_ISLAND = 4
PILOT_ATTEMPTS = 256
MAX_COVERS = 6
APP_LAND = 2
APP_SEA = 1
SHAPE_RULES = {
    "island-shape-land",
    "island-shape-sea",
    "island-halo",
    "island-cross-land",
    "island-cross-sea",
    "island-reach-land",
    "island-reach-sea",
}
MIN_INTERACTIONS = 2


def neighbours(size: int, cell: int) -> set[int]:
    row, col = divmod(cell, size)
    return {
        r * size + c
        for r, c in ((row - 1, col), (row + 1, col), (row, col - 1), (row, col + 1))
        if 0 <= r < size and 0 <= c < size
    }


def square(size: int, top: int) -> set[int]:
    return {top, top + 1, top + size, top + size + 1}


def pilot(seed: int) -> NurikabeGrid | None:
    """One valid native 9x9 construction per seed, before any exact search."""
    size = PILOT_SIDE
    rng = Prng(seed)
    tops = [r * size + c for r in range(size - 1) for c in range(size - 1)]
    for _ in range(PILOT_ATTEMPTS):
        land: set[int] = set()
        for top in rng.shuffled(tops):
            block = square(size, top)
            if not land & block:
                land.add(sorted(block)[rng.below(len(block))])
        layout = tuple(int(c in land) for c in range(size**2))
        clues = [0] * len(layout)
        while land:
            group = [min(land)]
            land.remove(group[0])
            for c in group:
                more = neighbours(size, c) & land
                group.extend(sorted(more))
                land -= more
            if len(group) > PILOT_MAX_ISLAND:
                break
            clues[group[rng.below(len(group))]] = len(group)
        else:
            grid = NurikabeGrid(size, tuple(clues))
            if is_solution(grid, layout):
                return grid
    return None


def sample(split: str, failures: Counter[str]) -> dict[str, NurikabeGrid]:
    boards: dict[str, NurikabeGrid] = {}
    if split == "archive":
        for path in sorted((ROOT / "app/public/puzzles").glob("*-nurikabe.json")):
            puzzle = load_puzzle(path)
            if puzzle.id != path.stem or not isinstance(puzzle.board, NurikabeGrid):
                raise ValueError(f"Invalid archive record {path}")
            boards[path.stem] = puzzle.board
        if not boards:
            raise ValueError("Empty Nurikabe archive")
        return boards
    for seed in SPLITS[split]:
        try:
            boards[str(seed)] = generate(seed)
        except NurikabeGenerationError:
            failures["generation"] += 1
        large = pilot(seed)
        if large is None:
            failures["pilotConstruction"] += 1
        else:
            boards[f"pilot-{seed}"] = large
    return boards


def verify_cover(grid: NurikabeGrid, marks: list[int], step: dict[str, Any]) -> None:
    """Reconstruct *all* square witnesses by independent depth-first growth."""
    n = grid.size
    top = step["top"]
    if not 0 <= top < n * (n - 1) or top % n == n - 1:
        raise ValueError("Invalid square")
    block = square(n, top)
    if any(marks[c] == APP_LAND for c in block):
        raise ValueError("Square already has land")
    sea = {i for i, v in enumerate(marks) if v == APP_SEA}
    land = {i for i, v in enumerate(marks) if v == APP_LAND}
    clues = {i for i, v in enumerate(grid.clues) if v}
    if max(grid.clues) > MAX_ISLAND:
        raise ValueError("Square certificate outside the study size bound")
    edges = [neighbours(n, i) for i in range(n * n)]
    expected: set[tuple[int, ...]] = set()
    for clue in clues:
        # No pruning by other clues' neighbours until the complete shape.
        pending = [frozenset({clue})]
        seen: set[frozenset[int]] = set()
        while pending:
            cells = pending.pop()
            if cells in seen:
                continue
            seen.add(cells)
            rim = {j for i in cells for j in edges[i] if j not in cells}
            if len(cells) < grid.clues[clue]:
                pending.extend(cells | {c} for c in rim - sea - clues)
            elif cells & block and not rim & land:
                expected.add(tuple(sorted(cells)))
    covers: list[list[int]] = step["covers"]
    if not 1 <= len(covers) <= MAX_COVERS or sorted(map(tuple, covers)) != sorted(expected):
        raise ValueError("Incomplete or invalid square coverage")
    cell: int = step["cell"]
    for shape in expected:
        inside = cell in shape
        on_edge = not inside and not edges[cell].isdisjoint(shape)
        if not ((inside and step["value"] == APP_LAND) or (on_edge and step["value"] == APP_SEA)):
            raise ValueError("Square shapes do not agree")


def verify_walk(
    grid: NurikabeGrid, answer: tuple[int, ...], walk: dict[str, Any]
) -> dict[str, Any]:
    """Check all explicit actions, including stalled prefixes, before normalization."""
    marks = [APP_LAND if clue else 0 for clue in grid.clues]
    counts: Counter[str] = Counter()
    longest = 0
    for step in walk["steps"]:
        cell, value, rule = step["cell"], step["value"], step["rule"]
        if not 0 <= cell < len(marks) or marks[cell] or value != answer[cell] + 1:
            raise ValueError("Repeated or incorrect hint")
        if step["kind"] != ("trial" if rule == "trial" else "deduction") or not step["reason"]:
            raise ValueError("Invalid public proof step")
        if rule == "square-cover":
            verify_cover(grid, marks, step)
        if rule == "trial":
            if not step["contradiction"] or any(not s["reason"] for s in step["chain"]):
                raise ValueError("Missing trial evidence")
            longest = max(longest, len(step["chain"]))
        counts[rule] += 1
        marks[cell] = value
    complete = tuple((mark or APP_LAND) - 1 for mark in marks) == answer
    if complete != walk["solved"]:
        raise ValueError("Walk completion disagrees with certified partition")
    return {
        "solved": complete,
        "direct": complete and not counts["trial"],
        "trials": counts["trial"],
        "longestChain": longest,
        "covers": counts["square-cover"],
        "connections": counts["sea-connection"],
        "shapes": sum(counts[rule] for rule in SHAPE_RULES),
        "techniques": sorted(counts),
    }


def walks(grids: list[NurikabeGrid]) -> list[dict[str, Any]]:
    if not grids:
        return []
    run = subprocess.run(
        ["node", str(ROOT / "app/scripts/nurikabe-study.mjs")],
        input=json.dumps([{"size": g.size, "clues": g.clues} for g in grids]),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if run.returncode:
        raise RuntimeError(run.stderr or "Nurikabe checker failed")
    return json.loads(run.stdout)


def measure(
    boards: dict[str, NurikabeGrid],
    failures: Counter[str],
    seen: set[tuple[int, ...]],
    trace: bool = False,
) -> dict[str, Any]:
    eligible: dict[str, NurikabeGrid] = {}
    answers: dict[str, tuple[int, ...]] = {}
    for key, grid in boards.items():
        try:
            result = solve(grid)
        except NurikabeSearchLimitError:
            if grid.size != PILOT_SIDE:
                raise
            failures["pilotExactLimit"] += 1
            continue
        if len(result.solutions) != 1:
            if grid.size != PILOT_SIDE or not result.solutions:
                raise ValueError(f"{key}: expected a unique solution")
            failures["pilotMultiple"] += 1
            continue
        answer = result.solutions[0]
        if not is_solution(grid, answer):
            raise ValueError(f"{key}: illegal solution")
        eligible[key] = grid
        answers[key] = answer
    rows: dict[str, Any] = {}
    for (key, grid), data in zip(eligible.items(), walks(list(eligible.values())), strict=True):
        exact = data["exact"]
        if exact["kind"] == "limit" and grid.size == PILOT_SIDE:
            failures["pilotClientLimit"] += 1
            continue
        if exact["kind"] != "unique" or tuple(v - 1 for v in exact["cells"]) != answers[key]:
            raise ValueError(f"{key}: exact solvers disagree")
        current = verify_walk(grid, answers[key], data["current"])
        experiment = verify_walk(grid, answers[key], data["experiment"])
        layout = canonical_layout(grid.size, answers[key])
        fresh = layout not in seen
        seen.add(layout)
        # Keep a mixed proof, including a sea cut and repeated shape/area
        # reasoning. A stalled or trial-dependent experiment never qualifies.
        selected = (
            fresh
            and current["solved"]
            and experiment["direct"]
            and experiment["connections"] > 0
            and experiment["shapes"] + experiment["covers"] >= MIN_INTERACTIONS
        )
        rows[key] = {
            "current": current,
            "experiment": experiment,
            "fresh": fresh,
            "selected": selected,
            "size": grid.size,
        }
        if trace:
            rows[key].update(clues=grid.clues, proof=data["experiment"])
    return rows


def summarize(rows: dict[str, Any]) -> dict[str, Any]:
    summary: dict[str, Any] = {
        "n": len(rows),
        "repeatLayouts": sum(not r["fresh"] for r in rows.values()),
    }
    for mode in ("current", "experiment"):
        runs = [r[mode] for r in rows.values()]
        summary[mode] = {
            "stalls": [key for key, row in rows.items() if not row[mode]["solved"]],
            "direct": sum(r["direct"] for r in runs),
            "trials": sum(r["trials"] for r in runs),
            "maxChain": max((r["longestChain"] for r in runs), default=0),
            "covers": sum(r["covers"] for r in runs),
            "shapeSteps": sum(r["shapes"] for r in runs),
            "seaConnections": sum(r["connections"] for r in runs),
        }
    selected = {k: r for k, r in rows.items() if r["selected"]}
    summary["boardsWithMoreTrials"] = [
        k for k, r in rows.items() if r["experiment"]["trials"] > r["current"]["trials"]
    ]
    summary["selected"] = list(selected)
    summary["threeFamilies"] = [
        k for k, r in selected.items() if r["experiment"]["covers"] and r["experiment"]["shapes"]
    ]
    summary["distinctSelectedRuleSets"] = len(
        {tuple(r["experiment"]["techniques"]) for r in selected.values()}
    )
    summary["selectedRequiringCurrentTrials"] = sum(
        not r["current"]["direct"] for r in selected.values()
    )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=["archive", *SPLITS, "all"], default="all")
    parser.add_argument("--details", action="store_true", help="Include per-board metrics")
    parser.add_argument("--seed", type=int, help="Inspect a single v1 seed and its public proof")
    args = parser.parse_args()
    seen: set[tuple[int, ...]] = set()
    if args.seed is not None:
        print(
            json.dumps(
                measure({str(args.seed): generate(args.seed)}, Counter(), seen, trace=True),
                indent=2,
            )
        )
        return
    report: dict[str, Any] = {}
    for split in ("archive", *SPLITS):
        if split != "archive" and args.split not in (split, "all"):
            continue
        failures: Counter[str] = Counter()
        boards = sample(split, failures)
        rows = measure(boards, failures, seen)
        report[split] = {
            "failures": dict(failures),
            "daily": summarize({k: r for k, r in rows.items() if r["size"] != PILOT_SIDE}),
            "pilot": summarize({k: r for k, r in rows.items() if r["size"] == PILOT_SIDE}),
        }
        if args.details:
            report[split]["boards"] = rows
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
