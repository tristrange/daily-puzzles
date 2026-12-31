"""Rebuild and certify the immutable v1 playtest boards, outside publication."""

from __future__ import annotations

import argparse
import json
from typing import Any

from tools import killer45_qualification as killer
from tools import nurikabe_study as nuri

from queens_engine.killer_sudoku import KillerGrid
from queens_engine.nurikabe import NurikabeGrid, is_solution, solve

DATA = nuri.ROOT / "app/src/data"
# Adaptive holdout's final clue positions. Never add clues to rescue a stalled walk.
KILLER = {50014: [64, 57], 50025: [22, 19, 12, 24, 60], 50027: [30, 9, 50, 53]}
NURIKABE = (50014, 50026, 50035)
BATCH_DIGEST = "8fc0bfdfbef3ba8cc37e65c106c00b494dfa2e30e77fcd6f52d509ebbeb85114"
CROSSING_PAIR = 2
type Record = dict[str, Any]


def killer_boards() -> list[Record]:
    boards: list[Record] = []
    with killer.app_worker() as walk:
        for seed, clues in KILLER.items():
            answer, cages = killer.cage_layout(seed)
            grid = KillerGrid(
                tuple(d if i in clues else 0 for i, d in enumerate(answer)), cages, "hard"
            )
            proof = killer.audit(grid, walk(grid))
            if proof.quality != "primary" or not any(
                m["cages"] == CROSSING_PAIR and m["open"] > 1 for m in proof.advanced
            ):
                raise ValueError(f"{seed}: missing multi-unit or combined 45 solve")
            if (
                killer.certify(grid, answer)[0] != "unique"
                or killer.independent_solution(grid) != answer
            ):
                raise ValueError(f"{seed}: Killer uniqueness unproved")
            boards.append({**killer.board(grid), "id": f"killer-preview-v1-{seed}"})
    return boards


def connected(start: int, allowed: set[int], edges: list[set[int]]) -> set[int]:
    reached = {start}
    pending = [start]
    while pending:
        more = (edges[pending.pop()] & allowed) - reached
        pending.extend(more)
        reached.update(more)
    return reached


def proves_island_step(grid: NurikabeGrid, land: set[int], sea: set[int], step: Record) -> bool:
    """Independent witnesses for the direct rules used here. No solution input."""
    cells = set(range(len(grid.clues)))
    edges = [nuri.neighbours(grid.size, i) for i in range(len(grid.clues))]
    clues = {i for i in cells if grid.clues[i]}
    target: int = step["cell"]
    rule: str = step["rule"]
    support: set[int] = set(step["support"])
    if step["kind"] != "deduction" or target not in cells - land - sea:
        return False

    def rim(group: set[int]) -> set[int]:
        return {j for i in group for j in edges[i]} - group

    def forced_land() -> bool:
        if rule == "island-shape-land":
            return proves_shape()
        if rule == "sea-square":
            top = min(support | {target})
            return (
                support <= sea
                and support | {target} == nuri.square(grid.size, top)
                and top % grid.size < grid.size - 1
            )
        if rule == "island-expansion":
            island = support & land
            return (
                bool(island)
                and connected(min(island), land, edges) == island
                and rim(island) - sea == {target}
                and all(grid.clues[c] > len(island) for c in island & clues)
            )
        if rule == "island-reach-sea":
            (clue,) = support & clues
            others = {i for c in clues - {clue} for i in connected(c, land, edges)}
            available = cells - sea - others - rim(others) - {target}
            return len(connected(clue, available, edges)) < grid.clues[clue]
        return False

    def proves_shape() -> bool:
        # Grow each island independently. Every legal island survives this superset.
        # For unreachable, even a path within the clue budget would refute the claim.
        single = rule in {"island-shape-land", "island-halo"}
        owners = support & clues if single else clues
        if single and len(owners) != 1:
            return False
        for clue in owners:
            others = clues - {clue}
            forbidden = sea | others | rim(others)
            shapes = {frozenset({clue})}
            for _ in range(grid.clues[clue] - 1):
                if rule == "unreachable" and any(target in shape for shape in shapes):
                    return False
                shapes = {shape | {c} for shape in shapes for c in rim(set(shape)) - forbidden}
            if rule != "unreachable":
                shapes = {s for s in shapes if not rim(set(s)) & land}
            if single:
                if rule == "island-shape-land":
                    return bool(shapes) and all(target in shape for shape in shapes)
                return bool(shapes) and all(target in rim(set(shape)) for shape in shapes)
            if not shapes or any(target in shape for shape in shapes):
                return False
        return True

    def forced_sea() -> bool:
        if rule == "sea-connection":
            a, b = support & sea
            return b not in connected(a, cells - land - {target}, edges)
        if rule == "completed-island":
            (clue,) = support & clues
            return (
                connected(clue, land, edges) == support
                and len(support) == grid.clues[clue]
                and target in rim(support)
            )
        if rule == "separate-islands":
            return sum(target in rim(connected(c, land, edges)) for c in clues) > 1
        if rule not in {"unreachable", "island-shape-sea", "island-halo"}:
            return False
        return proves_shape()

    return (step["value"] == nuri.APP_LAND and forced_land()) or (
        step["value"] == nuri.APP_SEA and forced_sea()
    )


def check_nurikabe(grid: NurikabeGrid, row: Record) -> None:
    walk = row["current"]
    land = {i for i, clue in enumerate(grid.clues) if clue}
    sea: set[int] = set()
    for step in walk["steps"]:
        if not proves_island_step(grid, land, sea, step):
            raise ValueError(f"Unproved Nurikabe step {step}")
        (land if step["value"] == nuri.APP_LAND else sea).add(step["cell"])
    (answer,) = solve(grid).solutions
    exact = row["exact"]
    if (
        not is_solution(grid, answer)
        or exact["kind"] != "unique"
        or tuple(v - 1 for v in exact["cells"]) != answer
    ):
        raise ValueError("Nurikabe exact solvers disagree")
    proof = nuri.verify_walk(grid, answer, walk)
    if not proof["direct"] or not proof["connections"] or proof["shapes"] < nuri.MIN_INTERACTIONS:
        raise ValueError("Missing mixed direct Nurikabe solve")


def nurikabe_boards() -> list[Record]:
    grids = [nuri.generate(seed) for seed in NURIKABE]
    boards: list[Record] = []
    for seed, grid, row in zip(NURIKABE, grids, nuri.walks(grids), strict=True):
        check_nurikabe(grid, row)
        boards.append({"id": f"nurikabe-preview-v1-{seed}", "size": grid.size, "clues": grid.clues})
    return boards


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Export instead of checking the files")
    args = parser.parse_args()
    batches = {"killer-sudoku": killer_boards(), "nurikabe": nurikabe_boards()}
    if killer.digest(batches) != BATCH_DIGEST:
        raise ValueError("Frozen boards changed. Use new IDs and files for new boards.")
    for family, boards in batches.items():
        path = DATA / f"{family}-harder-v1.json"
        content = "[\n  " + ",\n  ".join(json.dumps(b) for b in boards) + "\n]\n"
        if args.write:
            path.write_text(content)
        elif path.read_text() != content:
            raise ValueError(f"{path}: preview drift")
        print(f"Certified {len(boards)} {family} previews")


if __name__ == "__main__":
    main()
