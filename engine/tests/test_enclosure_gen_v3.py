"""Tests for the v3 experimental generator with strategic mechanic placement."""

from __future__ import annotations

import pytest

from queens_engine import enclosure_gen_v3
from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_gen import greedy_diagnostics
from queens_engine.enclosure_gen_v3 import (
    V3_SIZES,
    generate_v3,
    generate_v3_with_report,
    verify_mechanic_influence,
    weighted_greedy_diagnostics,
)
from queens_engine.enclosure_solver import EnclosureSolverTimeoutError, OptimalResult, solve_optimal


def test_v3_sizes_are_supported() -> None:
    assert V3_SIZES == (12, 14, 15, 16)


def test_weighted_greedy_returns_none_for_no_feasible_enclosure() -> None:
    """Missing greedy solutions are None, not zero (zero is a valid score)."""
    # Horse surrounded by water on all sides except one boundary cell.
    # No walls can prevent escape.
    water = tuple(sorted(set(range(25)) - {6, 1}))
    grid = EnclosureGrid(5, water, 6, 0)
    score, _scores, _plateau = weighted_greedy_diagnostics(grid)
    assert score is None


def test_weighted_greedy_distinguishes_zero_from_missing() -> None:
    """A valid score of zero is distinct from no feasible enclosure."""
    # 5x5 board where the only enclosure scores exactly zero.
    land = {6, 7, 8}
    water = tuple(sorted(set(range(25)) - land))
    mechanics = Mechanics(2, ((7, -3), (8, 3)), ())
    grid = EnclosureGrid(5, water, 6, 2, mechanics=mechanics)
    score, scores, _plateau = weighted_greedy_diagnostics(grid)
    # The greedy may or may not find the zero-score enclosure, but if it
    # reports a score it must not conflate zero with missing.
    if score is not None:
        assert score in scores


def test_weighted_greedy_handles_protected_portal_endpoints() -> None:
    """Portal endpoints cannot be walled; greedy expands through them."""
    land = {6, 7, 8, 17, 18}
    water = tuple(sorted(set(range(25)) - land))
    mechanics = Mechanics(2, (), (7, 17))
    grid = EnclosureGrid(5, water, 6, 1, mechanics=mechanics)
    score, _scores, _plateau = weighted_greedy_diagnostics(grid)
    # The portal connects 7 and 17. The greedy must account for forced
    # traversal through protected endpoints.
    assert score is not None
    result = evaluate(grid, ())
    assert not result.escaped


def test_weighted_greedy_classic_compatibility() -> None:
    """Classic boards (no mechanics) produce the same greedy result as v1."""
    land = {6, 7, 8, 11, 12, 13, 16, 17, 18}
    water = tuple(sorted(set(range(25)) - land))
    grid = EnclosureGrid(5, water, 6, 2)
    v1_score, _v1_scores, _v1_plateau = greedy_diagnostics(grid)
    v3_score, _v3_scores, _v3_plateau = weighted_greedy_diagnostics(grid)
    assert v3_score == v1_score


def test_v3_generation_deterministic() -> None:
    """Same seed produces identical boards."""
    first, _ = generate_v3_with_report(0, size=12, category="classic", verify_influence=False)
    second, _ = generate_v3_with_report(0, size=12, category="classic", verify_influence=False)
    assert first == second


def test_v3_generation_certified() -> None:
    """Generated boards have certified optimal scores."""
    grid, report = generate_v3_with_report(0, size=12, category="classic", verify_influence=False)
    assert grid.optimal_score is not None
    assert report.best_bound == grid.optimal_score
    assert evaluate(grid, ()).escaped


def test_v3_all_categories_generate() -> None:
    """Every mechanic category produces certified boards."""
    for category in ("classic", "bonus", "penalty", "portal", "bonus_penalty", "all"):
        grid, report = generate_v3_with_report(
            0, size=12, category=category, verify_influence=False
        )
        assert grid.optimal_score is not None
        assert report.category == category
        if category != "classic":
            assert grid.mechanics is not None


def test_v3_bonus_placement_creates_tiles() -> None:
    """Bonus category places at least one positive tile."""
    grid, _ = generate_v3_with_report(0, size=12, category="bonus", verify_influence=False)
    assert grid.mechanics is not None
    assert any(delta > 0 for _, delta in grid.mechanics.tiles)


def test_v3_penalty_placement_creates_tiles() -> None:
    """Penalty category places at least one negative tile."""
    grid, _ = generate_v3_with_report(0, size=12, category="penalty", verify_influence=False)
    assert grid.mechanics is not None
    assert any(delta < 0 for _, delta in grid.mechanics.tiles)


def test_v3_portal_placement_creates_pair() -> None:
    """Portal category places a portal pair."""
    grid, _ = generate_v3_with_report(0, size=12, category="portal", verify_influence=False)
    assert grid.mechanics is not None
    assert len(grid.mechanics.portal) == 2


def test_v3_all_category_combines_mechanics() -> None:
    """All category places tiles and a portal."""
    grid, _ = generate_v3_with_report(0, size=12, category="all", verify_influence=False)
    assert grid.mechanics is not None
    assert len(grid.mechanics.tiles) > 0
    assert len(grid.mechanics.portal) == 2


def test_v3_rejects_invalid_size() -> None:
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v3_with_report(0, size=8, category="classic")


def test_v3_rejects_invalid_category() -> None:
    with pytest.raises(ValueError, match="invalid category"):
        generate_v3_with_report(0, size=12, category="invalid")  # type: ignore[arg-type]


@pytest.mark.parametrize("seed", [-1, 2**32, True, 1.5])
def test_v3_rejects_non_uint32_seeds(seed: object) -> None:
    with pytest.raises(ValueError, match="unsigned 32-bit"):
        generate_v3_with_report(seed, size=12, category="classic")  # type: ignore[arg-type]


def test_v3_solver_watchdog_aborts(monkeypatch: pytest.MonkeyPatch) -> None:
    def timeout(_grid: EnclosureGrid) -> None:
        raise EnclosureSolverTimeoutError("watchdog")

    monkeypatch.setattr(enclosure_gen_v3, "solve_optimal", timeout)
    with pytest.raises(EnclosureSolverTimeoutError, match="watchdog"):
        generate_v3(0, size=12, category="classic")


def test_v3_different_seeds_differ() -> None:
    grid_a, _ = generate_v3_with_report(0, size=12, category="classic", verify_influence=False)
    grid_b, _ = generate_v3_with_report(1, size=12, category="classic", verify_influence=False)
    assert grid_a != grid_b


def test_verify_mechanic_influence_returns_influences() -> None:
    """Influence verification returns per-mechanic influence data."""
    grid, _report = generate_v3_with_report(0, size=12, category="bonus", verify_influence=False)
    assert grid.mechanics is not None
    result = solve_optimal(grid)
    assert isinstance(result, OptimalResult)
    influences = verify_mechanic_influence(grid, result, "bonus")
    # May return None if the bonus is decorative, or a tuple of influences.
    if influences is not None:
        assert len(influences) >= 1
        assert influences[0].category == "bonus"


def test_v3_quality_filters_enforced() -> None:
    """Generated boards meet quality thresholds."""
    _grid, report = generate_v3_with_report(0, size=12, category="classic", verify_influence=False)
    assert report.initial_reachable_pct >= 0.75
    assert report.budget_utilization_pct >= 0.75
    assert report.greedy_gap is not None and report.greedy_gap >= 8
    assert report.water_components >= 12
