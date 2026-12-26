from dataclasses import replace
from datetime import date
from itertools import combinations
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from tools import publish

from queens_engine import (
    PuzzleParseError,
    PuzzleType,
    parse_puzzle,
    rulebook,
    rulebook_for,
    verify_replay,
)
from queens_engine import enclosure_gen_v4 as recipe
from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_solution import make_solution
from queens_engine.enclosure_solver import (
    EnclosureSolverTimeoutError,
    InconclusiveResult,
    InfeasibleResult,
    OptimalResult,
    solve_optimal,
)
from queens_engine.puzzle import load_puzzle, puzzle_to_dict

SEED = 3147769262
DAY = "2027-01-01-enclosure"


def test_activation_is_explicit_and_replay_ignores_schedule(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    assert date(2027, 1, 2) == rulebook.ENCLOSURE_V4_START
    monkeypatch.setattr(rulebook, "ENCLOSURE_V4_START", None)
    book = rulebook_for(PuzzleType.ENCLOSURE)
    classic = book.generate(seed=SEED, puzzle_id=DAY)
    assert classic.generator_version == 1
    with monkeypatch.context() as patch:
        patch.setattr(rulebook, "ENCLOSURE_V4_START", date(2027, 1, 1))
        assert verify_replay(classic) == classic
        assert book.generate(seed=SEED, puzzle_id="2026-12-31-enclosure").generator_version == 1
        patch.setattr(publish, "rulebooks", lambda: (book,))
        lead = (date(2027, 1, 1) - date.today()).days
        args = ["--start", DAY[:10], "--lead", str(lead), "--out", str(tmp_path)]
        assert publish.main(args) == 0
        path = tmp_path / f"{DAY}.json"
        daily = load_puzzle(path)
        # Re-running with a different schedule must skip an already published ID.
        before = path.read_bytes()
    monkeypatch.setattr(publish, "rulebooks", lambda: (book,))
    assert publish.main(args) == 0
    assert path.read_bytes() == before
    assert daily.generator_version == 4
    assert isinstance(daily.board, EnclosureGrid)
    assert daily.board.optimal_score == 57
    assert daily.board.mechanics and daily.board.mechanics.tiles == ((16, -5),)
    make_solution(DAY, daily.board)
    data = puzzle_to_dict(daily)
    assert verify_replay(parse_puzzle(data)) == daily
    board = data["board"]
    assert isinstance(board, dict)
    assert "optimalScore" not in board and board["optimalWeightedScore"] == 57
    with pytest.raises(PuzzleParseError):
        parse_puzzle({**data, "generatorVersion": 1})
    with pytest.raises(PuzzleParseError):
        parse_puzzle({**data, "board": {**board, "optimalScore": 57}})


def test_diagnostics_price_the_tile_against_the_best_neutral_strategy() -> None:
    report = recipe.generate_with_report(SEED)
    grid = report.grid
    assert grid.mechanics
    neutral = replace(grid, mechanics=None, optimal_score=None)
    best = solve_optimal(neutral)
    assert isinstance(best, OptimalResult)
    assert best.score == 59
    assert report.tile_regret == 3
    assert evaluate(grid, best.walls).score == 54
    assert report.result.score - max(report.beam, report.greedy, report.reverse) >= 5
    assert report.changed_cells == 10


def test_watchdog_aborts_and_unproved_candidates_cannot_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def interrupted(*args: object, **kwargs: object) -> None:
        raise EnclosureSolverTimeoutError

    monkeypatch.setattr(recipe, "solve_optimal", interrupted)
    with pytest.raises(EnclosureSolverTimeoutError):
        recipe.generate_with_report(SEED)

    def limited(*args: object, **kwargs: object) -> InconclusiveResult:
        return InconclusiveResult(0.18)

    monkeypatch.setattr(recipe, "solve_optimal", limited)
    with pytest.raises(recipe.EnclosureGenerationError) as error:
        recipe.generate_with_report(SEED)
    assert error.value.rejections["base_unproved"] > 0
    assert sum(error.value.rejections.values()) == recipe.MAX_ATTEMPTS


@settings(max_examples=80, deadline=None, derandomize=True)
@given(
    water=st.sets(st.sampled_from([0, 1, 2, 3, 4, 8, 11, 12, 13, 14, 15])),
    delta=st.sampled_from([-5, -3, 3, 5]),
    budget=st.integers(0, 3),
)
def test_influence_certificate_covers_every_tied_optimum(
    water: set[int], delta: int, budget: int
) -> None:
    neutral = EnclosureGrid(4, tuple(sorted(water)), 5, budget, mechanics=Mechanics(2, (), (6, 9)))
    weighted = replace(neutral, mechanics=Mechanics(2, ((10, delta),), (6, 9)))
    land = [c for c in range(16) if neutral.wall_allowed(c)]
    pairs = [
        (result.score, evaluate(weighted, walls).score)
        for k in range(budget + 1)
        for walls in combinations(land, k)
        if not (result := evaluate(neutral, walls)).escaped
    ]
    proof = solve_optimal(weighted)
    if not pairs:
        assert isinstance(proof, InfeasibleResult)
        return
    original = max(a for a, _ in pairs)
    optimum = max(b for _, b in pairs)
    assert isinstance(proof, OptimalResult) and proof.score == optimum
    regret = optimum - original - min(delta, 0)
    if 0 < regret < abs(delta):
        assert {optimum - b for a, b in pairs if a == original} == {regret}
        assert all(a < original for a, b in pairs if b == optimum)
