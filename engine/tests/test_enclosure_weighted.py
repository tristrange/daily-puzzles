import json
from itertools import combinations, product
from pathlib import Path

import pytest

from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate, toggle_wall
from queens_engine.enclosure_solution import make_solution
from queens_engine.enclosure_solver import (
    InconclusiveResult,
    InfeasibleResult,
    OptimalResult,
    solve_optimal,
)

CASES = Path(__file__).parents[2] / "conformance/enclosure-cases/weighted.json"


def test_shared_positions() -> None:
    for case in json.loads(CASES.read_text()):
        rules = case["mechanics"]
        mechanics = Mechanics(
            rules["version"], tuple(map(tuple, rules["tiles"])), tuple(rules["portal"])
        )
        grid = EnclosureGrid(
            case["size"],
            tuple(case["water"]),
            case["horse"],
            case["wallBudget"],
            mechanics=mechanics,
        )
        result = evaluate(grid, case["walls"])
        assert (result.escaped, list(result.reachable), result.score) == (
            case["escaped"],
            case["reachable"],
            case["score"],
        )
        for cell in mechanics.portal:
            assert toggle_wall(grid, (), cell) == ()
            with pytest.raises(ValueError):
                evaluate(grid, (cell,))


def oracle(land: set[int], rules: Mechanics, budget: int) -> dict[tuple[int, ...], int]:
    # Independent 5x5 enumeration. Merge undirected components by coordinates.
    scores: dict[tuple[int, ...], int] = {}
    candidates = sorted(land - {6} - set(rules.portal))
    for count in range(budget + 1):
        for walls in combinations(candidates, count):
            cells = land.difference(walls)
            groups = {c: {c} for c in cells}
            for a, b in combinations(sorted(cells), 2):
                distance = abs(a // 5 - b // 5) + abs(a % 5 - b % 5)
                if distance == 1 or (a, b) == rules.portal:
                    merged = groups[a] | groups[b]
                    for c in merged:
                        groups[c] = merged
            if groups[6] <= {6, 7, 8, 11, 12, 13, 16, 17, 18}:
                scores[walls] = sum(1 + dict(rules.tiles).get(c, 0) for c in groups[6])
    return scores


def test_signed_optima_against_independent_enumeration() -> None:
    for portal, penalty, prize, exits, budget in product(
        ((), (7, 17), (7, 24)), (-3, -5), (3, 5), ((), (1, 19)), range(3)
    ):
        land = {6, 7, 8, 17, 18, 24, *exits}
        rules = Mechanics(2, ((8, penalty), (18, prize)), portal)
        grid = EnclosureGrid(5, tuple(sorted(set(range(25)) - land)), 6, budget, mechanics=rules)
        scores = oracle(land, rules, budget)
        result = solve_optimal(grid)
        if scores:
            assert isinstance(result, OptimalResult)
            assert result.score == result.best_bound == scores[result.walls] == max(scores.values())
        else:
            assert isinstance(result, InfeasibleResult)


@pytest.mark.parametrize(("land", "expected"), [({6, 7}, -3), ({6, 7, 8, 13, 18}, 0)])
def test_forced_penalty(land: set[int], expected: int) -> None:
    grid = EnclosureGrid(
        5, tuple(sorted(set(range(25)) - land)), 6, 0, expected, Mechanics(2, ((7, -5),), ())
    )
    result = solve_optimal(grid)
    assert isinstance(result, OptimalResult)
    assert result.score == result.best_bound == expected
    assert isinstance(solve_optimal(grid, max_deterministic_time=0), InconclusiveResult)


@pytest.mark.parametrize(
    ("tiles", "portal"),
    [
        (((7, 4),), ()),
        (((7, 3), (7, -5)), ()),
        (((6, 3),), ()),
        (((1, 5),), ()),
        ((), (7, 8)),
        ((), (7, 17, 18)),
        (((17, 5),), (7, 17)),
        ((), (7, 25)),
    ],
)
def test_invalid_features(tiles: tuple[tuple[int, int], ...], portal: tuple[int, ...]) -> None:
    with pytest.raises(ValueError):
        EnclosureGrid(5, (1,), 6, 1, mechanics=Mechanics(2, tiles, portal))


def test_tied_negative_optima_and_replay() -> None:
    # Each wall can exclude one of two equally costly arms.
    water = tuple(sorted(set(range(25)) - {6, 7, 11}))
    rules = Mechanics(2, ((7, -5), (11, -5)), ())
    grid = EnclosureGrid(5, water, 6, 1, mechanics=rules)
    scores = oracle({6, 7, 11}, rules, 1)
    assert scores == {(): -7, (7,): -3, (11,): -3}
    result = solve_optimal(grid)
    assert isinstance(result, OptimalResult)
    assert result.score == result.best_bound == scores[result.walls] == -3
    # CP-SAT's floating-point work counter can vary in its last bit.
    replay = solve_optimal(grid)
    assert isinstance(replay, OptimalResult)
    assert replay.score == replay.best_bound == result.score
    assert replay.walls == result.walls


def test_shared_weighted_witness() -> None:
    water = tuple(sorted(set(range(25)) - {6, 7, 8, 17, 18}))
    grid = EnclosureGrid(5, water, 6, 1, 9, Mechanics(2, ((8, -5), (18, 5)), (7, 17)))
    expected = json.loads(CASES.with_name("weighted-witness.json").read_text())
    assert make_solution("2000-02-01-enclosure", grid) == expected
