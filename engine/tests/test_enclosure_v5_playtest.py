"""Re-certify the actual playtest bytes. No generation or seed replay."""

import json
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from ortools.sat.python import cp_model

from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate, neighbours
from queens_engine.enclosure_solution import validate_solution
from queens_engine.enclosure_solver import OptimalResult, solve_optimal

ROOT = Path(__file__).parents[2]
FIXTURE = ROOT / "conformance/enclosure-cases/v5-playtest.json"
BOARDS: list[dict[str, Any]] = json.loads(FIXTURE.read_text())["boards"]


def study_row(log: str, line: int) -> dict[str, Any]:
    path = ROOT / f"docs/measurements/enclosure-v5-{log}.jsonl"
    return json.loads(path.read_text().splitlines()[line - 1])


def exact(grid: EnclosureGrid) -> int:
    result = solve_optimal(replace(grid, optimal_score=None))
    assert isinstance(result, OptimalResult) and result.score == result.best_bound
    return result.score


def exclude_higher_score(grid: EnclosureGrid, score: int) -> None:
    """Independent of the optimizer's flow formulation. Any legal enclosure
    admits a spanning tree whose depths decrease towards the horse."""
    assert grid.mechanics
    model = cp_model.CpModel()
    land = set(range(grid.cell_count)) - set(grid.water)
    reached = {c: model.new_bool_var("") for c in land}
    wall = {c: model.new_bool_var("") for c in land}
    depth = {c: model.new_int_var(0, len(land), "") for c in land}
    model.add(sum(wall.values()) <= grid.wall_budget)
    model.add(reached[grid.horse] == 1)
    for cell in land:
        model.add(reached[cell] + wall[cell] <= 1)
        if cell in grid.portal:
            model.add(wall[cell] == 0)
        if any(i in (0, grid.size - 1) for i in divmod(cell, grid.size)):
            model.add(reached[cell] == 0)
        parents: list[cp_model.IntVar] = []
        for other in grid.adjacent(cell):
            if other not in land:
                continue
            model.add_bool_or(~reached[cell], reached[other], wall[other])
            parent = model.new_bool_var("")
            model.add_implication(parent, reached[other])
            model.add(depth[other] < depth[cell]).only_enforce_if(parent)  # pyright: ignore[reportUnknownMemberType]
            parents.append(parent)
        if cell != grid.horse:
            model.add_bool_or(~reached[cell], *parents)
    bonus = sum(delta * reached[c] for c, delta in grid.mechanics.tiles)
    model.add(sum(reached.values()) + bonus > score)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_deterministic_time = 5
    solver.parameters.max_time_in_seconds = 30
    assert solver.solve(model) == cp_model.INFEASIBLE


def assert_winding(grid: EnclosureGrid) -> None:
    # A continuous four-neighbour water crossing, with no straight crossing on either axis.
    water = set(grid.water)
    size = grid.size
    spans = False
    for stride in (1, size):
        first = set(range(0, size * stride, stride))
        last = {grid.cell_count - 1 - c for c in first}
        for cell in first:
            assert not all(cell + i * (size // stride) in water for i in range(size))
        seen = first & water
        queue = list(seen)
        while queue:
            for other in neighbours(size, queue.pop()):
                if other in water and other not in seen:
                    seen.add(other)
                    queue.append(other)
        spans |= bool(seen & last)
    assert spans


@pytest.mark.parametrize("board", BOARDS, ids=[b["key"] for b in BOARDS])
def test_playtest_certificate(board: dict[str, Any]) -> None:
    source = board["source"]
    terrain = study_row("screen", source["line"])
    draw = study_row("four", source["line"])
    assert terrain["seed"] == draw["seed"] == source["seed"]
    assert terrain["variant"] == draw["variant"] == source["variant"] == "both"
    assert terrain["attempts"] == source["attempt"]
    assert draw["status"] == source["status"] == "weak_tile"
    assert terrain["status"] == "ok"
    for field in ("size", "horse", "water"):
        assert board[field] == terrain[field]
    assert board["wallBudget"] == terrain["budget"]
    assert board["mechanics"] == {"version": 2, "tiles": draw["tiles"], "portal": terrain["portal"]}
    tiles = tuple((c, d) for c, d in draw["tiles"])
    rules = Mechanics(2, tiles, tuple(terrain["portal"]))
    grid = EnclosureGrid(
        board["size"],
        tuple(board["water"]),
        board["horse"],
        board["wallBudget"],
        board["optimalScore"],
        rules,
    )
    solution = board["solution"]
    validate_solution(solution, solution["id"], grid)
    result = evaluate(grid, solution["walls"])
    assert not result.escaped and result.score == draw["score"] == exact(grid)
    exclude_higher_score(grid, result.score)

    assert sorted(d for _, d in tiles) == [-5, -5, 5, 5]
    assert_winding(grid)
    assert evaluate(grid, ()).escaped
    assert len(grid.portal) == 2 and set(grid.portal) <= set(result.reachable)
    plain = replace(grid, mechanics=replace(rules, portal=()), optimal_score=None)
    shore = set(evaluate(plain, ()).reachable)
    assert len(shore.intersection(grid.portal)) == 1
    far = set(result.reachable) - shore
    assert len(far) >= 4
    near_walls = [w for w in solution["walls"] if not far.intersection(grid.adjacent(w))]
    assert evaluate(grid, near_walls).escaped
    assert result.score - exact(plain) == draw["gain"] >= 4
    for tile, without in zip(tiles, draw["without"], strict=True):
        assert (tile[0] in result.reachable) == (tile[1] > 0)
        remaining = replace(rules, tiles=tuple(t for t in tiles if t != tile))
        assert exact(replace(grid, mechanics=remaining, optimal_score=None)) == without
