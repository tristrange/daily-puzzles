import pytest

from queens_engine import enclosure_gen_v2
from queens_engine.enclosure import EnclosureGrid, evaluate
from queens_engine.enclosure_gen_v2 import (
    STRATEGIES,
    generate_v2,
    generate_v2_with_report,
)
from queens_engine.enclosure_solver import EnclosureSolverTimeoutError


def test_v2_generation_is_deterministic_and_certified():
    first, report = generate_v2_with_report(0, size=10, strategy="river_valleys")
    second, _ = generate_v2_with_report(0, size=10, strategy="river_valleys")
    assert first == second
    assert first.size == 10
    assert first.optimal_score is not None and first.optimal_score >= 16
    assert evaluate(first, ()).escaped
    assert report.best_bound == first.optimal_score
    assert report.greedy_score <= first.optimal_score
    assert report.strategy == "river_valleys"
    assert report.size == 10


def test_v2_all_strategies_produce_certified_boards():
    for strategy in STRATEGIES:
        grid, report = generate_v2_with_report(0, size=10, strategy=strategy)
        assert grid.optimal_score is not None
        assert report.best_bound == grid.optimal_score
        assert report.strategy == strategy
        assert evaluate(grid, ()).escaped


def test_v2_12x12_boards_are_certified():
    grid, report = generate_v2_with_report(0, size=12, strategy="bottlenecks")
    assert grid.size == 12
    assert grid.optimal_score is not None and grid.optimal_score >= 24
    assert report.best_bound == grid.optimal_score


def test_v2_rejects_invalid_size():
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v2_with_report(0, size=8, strategy="river_valleys")
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v2_with_report(0, size=14, strategy="river_valleys")


def test_v2_rejects_invalid_strategy():
    with pytest.raises(ValueError, match="strategy must be one of"):
        generate_v2_with_report(0, size=10, strategy="nonexistent")


@pytest.mark.parametrize("seed", [-1, 2**32, True, 1.5])
def test_v2_rejects_non_uint32_seeds(seed: object) -> None:
    with pytest.raises(ValueError, match="unsigned 32-bit"):
        generate_v2_with_report(seed, size=10, strategy="river_valleys")  # type: ignore[arg-type]


def test_v2_wall_budget_within_range():
    for size, (min_b, max_b) in [(10, (10, 16)), (12, (14, 22))]:
        grid, _ = generate_v2_with_report(0, size=size, strategy="scattered_terrain")
        assert min_b <= grid.wall_budget <= max_b


def test_v2_solver_watchdog_aborts_generation(monkeypatch: pytest.MonkeyPatch) -> None:
    def timeout(_grid: EnclosureGrid) -> None:
        raise EnclosureSolverTimeoutError("watchdog")

    monkeypatch.setattr(enclosure_gen_v2, "solve_optimal", timeout)
    with pytest.raises(EnclosureSolverTimeoutError, match="watchdog"):
        generate_v2(0, size=10, strategy="river_valleys")


def test_v2_different_seeds_produce_different_boards():
    grid_a, _ = generate_v2_with_report(0, size=10, strategy="river_valleys")
    grid_b, _ = generate_v2_with_report(1, size=10, strategy="river_valleys")
    assert grid_a != grid_b


def test_v2_greedy_gap_is_nonnegative():
    for strategy in STRATEGIES:
        _, report = generate_v2_with_report(0, size=10, strategy=strategy)
        assert report.greedy_gap >= 0
        assert report.greedy_score + report.greedy_gap == report.best_bound
