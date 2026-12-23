import pytest

from queens_engine import enclosure_gen_v2
from queens_engine.enclosure import EnclosureGrid, evaluate
from queens_engine.enclosure_gen_v2 import (
    REFERENCE_GRIDS,
    STRATEGIES,
    generate_v2,
    generate_v2_with_report,
    parse_template,
)
from queens_engine.enclosure_solver import EnclosureSolverTimeoutError


def test_reference_templates_parse_correctly():
    """Verify the embedded reference grids parse to expected dimensions."""
    expected = [
        ("reference_1", 15, 84, 8),
        ("reference_2", 15, 96, 9),
        ("reference_3", 12, 41, 12),
        ("reference_4", 16, 116, 12),
    ]
    for (name, grid_lines, budget), (exp_name, exp_size, exp_water, exp_budget) in zip(
        REFERENCE_GRIDS, expected, strict=True
    ):
        assert name == exp_name
        size, water, _horse = parse_template(grid_lines)
        assert size == exp_size
        assert len(water) == exp_water
        assert budget == exp_budget


def test_v2_generation_is_deterministic_and_certified():
    first, report = generate_v2_with_report(0, size=12, strategy="light_mutation")
    second, _ = generate_v2_with_report(0, size=12, strategy="light_mutation")
    assert first == second
    assert first.size == 12
    assert first.optimal_score is not None
    assert evaluate(first, ()).escaped
    assert report.best_bound == first.optimal_score
    assert report.greedy_score <= first.optimal_score
    assert report.strategy == "light_mutation"


def test_v2_all_strategies_produce_certified_boards():
    for strategy in STRATEGIES:
        grid, report = generate_v2_with_report(0, size=12, strategy=strategy)
        assert grid.optimal_score is not None
        assert report.best_bound == grid.optimal_score
        assert report.strategy == strategy
        assert evaluate(grid, ()).escaped


def test_v2_rejects_invalid_strategy():
    with pytest.raises(ValueError, match="strategy must be one of"):
        generate_v2_with_report(0, size=12, strategy="nonexistent")


@pytest.mark.parametrize("seed", [-1, 2**32, True, 1.5])
def test_v2_rejects_non_uint32_seeds(seed: object) -> None:
    with pytest.raises(ValueError, match="unsigned 32-bit"):
        generate_v2_with_report(seed, size=12, strategy="light_mutation")  # type: ignore[arg-type]


def test_v2_solver_watchdog_aborts_generation(monkeypatch: pytest.MonkeyPatch) -> None:
    def timeout(_grid: EnclosureGrid) -> None:
        raise EnclosureSolverTimeoutError("watchdog")

    monkeypatch.setattr(enclosure_gen_v2, "solve_optimal", timeout)
    with pytest.raises(EnclosureSolverTimeoutError, match="watchdog"):
        generate_v2(0, size=12, strategy="light_mutation")


def test_v2_different_seeds_produce_different_boards():
    grid_a, _ = generate_v2_with_report(0, size=12, strategy="light_mutation")
    grid_b, _ = generate_v2_with_report(1, size=12, strategy="light_mutation")
    assert grid_a != grid_b


def test_v2_greedy_gap_is_nonnegative():
    for strategy in STRATEGIES:
        _, report = generate_v2_with_report(0, size=12, strategy=strategy)
        assert report.greedy_gap >= 0
        assert report.greedy_score + report.greedy_gap == report.best_bound


def test_v2_mutations_preserve_reference_character():
    """Mutations should have similar water density and component count to references."""
    for strategy in STRATEGIES:
        grid, report = generate_v2_with_report(0, size=12, strategy=strategy)
        density = len(grid.water) / (grid.size * grid.size)
        # Reference 3 has 28% density, 30 components on 12x12
        assert 0.15 <= density <= 0.50
        assert report.water_components >= 10
