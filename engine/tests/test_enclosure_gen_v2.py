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
    first, report = generate_v2_with_report(0, size=10, strategy="scattered_mixed")
    second, _ = generate_v2_with_report(0, size=10, strategy="scattered_mixed")
    assert first == second
    assert first.size == 10
    assert first.optimal_score is not None and first.optimal_score >= 16
    assert evaluate(first, ()).escaped
    assert report.best_bound == first.optimal_score
    assert report.greedy_score <= first.optimal_score
    assert report.strategy == "scattered_mixed"
    assert report.size == 10


def test_v2_all_strategies_produce_certified_boards():
    for strategy in STRATEGIES:
        grid, report = generate_v2_with_report(0, size=10, strategy=strategy)
        assert grid.optimal_score is not None
        assert report.best_bound == grid.optimal_score
        assert report.strategy == strategy
        assert evaluate(grid, ()).escaped


def test_v2_rejects_invalid_size():
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v2_with_report(0, size=8, strategy="scattered_mixed")
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v2_with_report(0, size=14, strategy="scattered_mixed")


def test_v2_rejects_invalid_strategy():
    with pytest.raises(ValueError, match="strategy must be one of"):
        generate_v2_with_report(0, size=10, strategy="nonexistent")


@pytest.mark.parametrize("seed", [-1, 2**32, True, 1.5])
def test_v2_rejects_non_uint32_seeds(seed: object) -> None:
    with pytest.raises(ValueError, match="unsigned 32-bit"):
        generate_v2_with_report(seed, size=10, strategy="scattered_mixed")  # type: ignore[arg-type]


def test_v2_wall_budget_within_range():
    # 12x12 is not tested — the solver cannot certify scattered-formation
    # boards at that size within deterministic limits (see PR notes).
    min_b, max_b = 6, 12
    grid, _ = generate_v2_with_report(0, size=10, strategy="scattered_mixed")
    assert min_b <= grid.wall_budget <= max_b


def test_v2_solver_watchdog_aborts_generation(monkeypatch: pytest.MonkeyPatch) -> None:
    def timeout(_grid: EnclosureGrid) -> None:
        raise EnclosureSolverTimeoutError("watchdog")

    monkeypatch.setattr(enclosure_gen_v2, "solve_optimal", timeout)
    with pytest.raises(EnclosureSolverTimeoutError, match="watchdog"):
        generate_v2(0, size=10, strategy="scattered_mixed")


def test_v2_different_seeds_produce_different_boards():
    grid_a, _ = generate_v2_with_report(0, size=10, strategy="scattered_mixed")
    grid_b, _ = generate_v2_with_report(1, size=10, strategy="scattered_mixed")
    assert grid_a != grid_b


def test_v2_greedy_gap_is_nonnegative():
    for strategy in STRATEGIES:
        _, report = generate_v2_with_report(0, size=10, strategy=strategy)
        assert report.greedy_gap >= 0
        assert report.greedy_score + report.greedy_gap == report.best_bound


def test_v2_water_formations_are_disconnected():
    """V2 boards should have many disconnected water components."""
    for strategy in STRATEGIES:
        _, report = generate_v2_with_report(0, size=10, strategy=strategy)
        # Scattered geometric formations should produce multiple components
        assert report.water_components >= 3
