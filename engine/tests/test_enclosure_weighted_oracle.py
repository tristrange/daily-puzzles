"""Exhaustive cross-language oracle coverage for weighted Horse Enclosure (M4.4).

The fixture in `conformance/enclosure-cases/weighted-oracle.json` enumerates
every legal wall subset for small boards, with signed tile scoring, portal
edges, escape and tied optima. This test re-derives every entry with an
independent label-propagation oracle that shares no code with production,
then asserts the production evaluator, the exhaustive optimum and the CP-SAT
solver all agree with the fixture. The browser asserts the same fixture in
`app/src/domain/enclosureWeightedOracle.test.ts`.
"""

import json
from itertools import combinations
from pathlib import Path
from typing import TypedDict

import pytest

from queens_engine.enclosure import (
    EnclosureGrid,
    Mechanics,
    evaluate,
    exhaustive_optimum,
    toggle_wall,
)
from queens_engine.enclosure_solver import InfeasibleResult, OptimalResult, solve_optimal

FIXTURE = Path(__file__).parents[2] / "conformance/enclosure-cases/weighted-oracle.json"


class Entry(TypedDict):
    walls: list[int]
    escaped: bool
    reachable: list[int]
    score: int


class MechanicsJson(TypedDict):
    version: int
    tiles: list[list[int]]
    portal: list[int]


class Optimum(TypedDict):
    score: int | None
    walls: list[list[int]]


class Board(TypedDict):
    name: str
    size: int
    water: list[int]
    horse: int
    wallBudget: int
    mechanics: MechanicsJson | None
    entries: list[Entry]
    optimum: Optimum


BOARDS: list[Board] = json.loads(FIXTURE.read_text(encoding="utf-8"))["boards"]


def by_name(name: str) -> Board:
    return next(board for board in BOARDS if board["name"] == name)


def grid_of(board: Board, *, with_portal: bool = True) -> EnclosureGrid:
    raw = board["mechanics"]
    mechanics = None
    if raw is not None:
        portal = tuple(raw["portal"]) if with_portal else ()
        mechanics = Mechanics(
            raw["version"], tuple((pair[0], pair[1]) for pair in raw["tiles"]), portal
        )
    return EnclosureGrid(
        board["size"],
        tuple(board["water"]),
        board["horse"],
        board["wallBudget"],
        board["optimum"]["score"],
        mechanics,
    )


def independent_entries(board: Board) -> list[Entry]:
    """Re-derive every wall subset by label propagation to a fixpoint.

    Deliberately unlike production: no breadth-first queue, no `adjacent`,
    no `evaluate`. Each open cell carries a label; repeated sweeps push the
    smallest label across orthogonal and portal edges until nothing changes,
    so each connected component ends up sharing its smallest cell as label.
    """
    size = board["size"]
    water = set(board["water"])
    horse = board["horse"]
    raw = board["mechanics"]
    tiles = {} if raw is None else {pair[0]: pair[1] for pair in raw["tiles"]}
    portal = () if raw is None else tuple(raw["portal"])
    land = [cell for cell in range(size * size) if cell not in water]
    candidates = sorted(cell for cell in land if cell != horse and cell not in portal)
    entries: list[Entry] = []
    for count in range(min(board["wallBudget"], len(candidates)) + 1):
        for walls in combinations(candidates, count):
            open_cells = {cell for cell in land if cell not in walls}
            label = {cell: cell for cell in open_cells}
            changed = True
            while changed:
                changed = False
                for cell in sorted(open_cells):
                    row, col = divmod(cell, size)
                    edge: list[int] = []
                    if row > 0:
                        edge.append(cell - size)
                    if row < size - 1:
                        edge.append(cell + size)
                    if col > 0:
                        edge.append(cell - 1)
                    if col < size - 1:
                        edge.append(cell + 1)
                    if cell in portal:
                        edge.append(portal[1 - portal.index(cell)])
                    for other in edge:
                        if other in open_cells and label[other] < label[cell]:
                            label[cell] = label[other]
                            changed = True
            root = label[horse]
            component = sorted(cell for cell in open_cells if label[cell] == root)
            escaped = any(
                cell // size in (0, size - 1) or cell % size in (0, size - 1) for cell in component
            )
            score = 0
            if not escaped:
                score = len(component) + sum(tiles.get(cell, 0) for cell in component)
            entries.append(
                {
                    "walls": list(walls),
                    "escaped": escaped,
                    "reachable": component,
                    "score": score,
                }
            )
    return entries


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_fixture_matches_independent_oracle(board: Board) -> None:
    assert independent_entries(board) == board["entries"]


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_production_evaluate_matches_every_subset(board: Board) -> None:
    grid = grid_of(board)
    for entry in board["entries"]:
        result = evaluate(grid, entry["walls"])
        assert (result.escaped, list(result.reachable), result.score) == (
            entry["escaped"],
            entry["reachable"],
            entry["score"],
        )


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_optimum_and_ties_are_internally_consistent(board: Board) -> None:
    open_entries = [entry for entry in board["entries"] if not entry["escaped"]]
    best = max((entry["score"] for entry in open_entries), default=None)
    assert board["optimum"]["score"] == best
    tied = sorted(entry["walls"] for entry in open_entries if entry["score"] == best)
    assert sorted(board["optimum"]["walls"]) == tied


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_exhaustive_optimum_matches_fixture(board: Board) -> None:
    result = exhaustive_optimum(grid_of(board))
    assert result.score == board["optimum"]["score"]
    if result.score is not None:
        assert list(result.walls) in board["optimum"]["walls"]


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_cp_sat_solver_matches_fixture(board: Board) -> None:
    grid = grid_of(board)
    result = solve_optimal(grid)
    expected = board["optimum"]["score"]
    if expected is None:
        assert isinstance(result, InfeasibleResult)
        return
    assert isinstance(result, OptimalResult)
    assert result.score == result.best_bound == expected
    assert list(result.walls) in board["optimum"]["walls"]
    # CP-SAT's floating-point work counter can vary in its last bit.
    replay = solve_optimal(grid)
    assert isinstance(replay, OptimalResult)
    assert replay.score == replay.best_bound == result.score
    assert replay.walls == result.walls


@pytest.mark.parametrize("board", BOARDS, ids=lambda board: board["name"])
def test_horse_portal_and_water_cells_reject_walls(board: Board) -> None:
    grid = grid_of(board)
    protected = {board["horse"], *grid.portal}
    for cell in sorted(protected | set(board["water"])):
        assert toggle_wall(grid, (), cell) == ()
        with pytest.raises(ValueError):
            evaluate(grid, (cell,))


def test_fixture_covers_signed_zero_and_missing_optima() -> None:
    scores = {board["optimum"]["score"] for board in BOARDS}
    assert None in scores
    assert 0 in scores
    assert any(score is not None and score < 0 for score in scores)
    assert any(score is not None and score > 0 for score in scores)


def test_fixture_covers_tied_optima_across_wall_sets_and_budget_sizes() -> None:
    assert len(by_name("signed-negative-tie")["optimum"]["walls"]) == 2
    assert len(by_name("three-way-signed-tie")["optimum"]["walls"]) == 3
    mixed = by_name("escape-budget-two-tie")
    assert len(mixed["optimum"]["walls"]) == 2
    assert len({len(walls) for walls in mixed["optimum"]["walls"]}) == 2
    grid = grid_of(mixed)
    for walls in mixed["optimum"]["walls"]:
        result = evaluate(grid, walls)
        assert not result.escaped
        assert result.score == mixed["optimum"]["score"]


def test_escaped_zero_scores_never_beat_a_negative_optimum() -> None:
    board = by_name("escape-excluded-negative")
    assert any(entry["escaped"] and entry["score"] == 0 for entry in board["entries"])
    assert board["optimum"]["score"] == -3
    grid = grid_of(board)
    for walls in board["optimum"]["walls"]:
        result = evaluate(grid, walls)
        assert not result.escaped
        assert result.score == -3


def test_portal_edge_alone_reaches_a_remote_prize() -> None:
    board = by_name("portal-prize")
    with_portal = evaluate(grid_of(board), [])
    without_portal = evaluate(grid_of(board, with_portal=False), [])
    assert list(without_portal.reachable) == [7, 12, 13]
    assert without_portal.score == 8
    assert list(with_portal.reachable) == [7, 12, 13, 16]
    assert with_portal.score == 9


def test_boundary_portal_endpoint_escapes_every_subset() -> None:
    board = by_name("portal-escape-all")
    assert board["optimum"]["score"] is None
    grid = grid_of(board)
    for entry in board["entries"]:
        assert entry["escaped"]
        assert evaluate(grid, entry["walls"]).escaped
