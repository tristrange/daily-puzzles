"""Keep independent solver-heavy cases together for one case per CI worker."""

from queens_engine.enclosure import evaluate
from queens_engine.enclosure_gen_v2 import STRATEGIES, generate_v2_with_report


def test_v2_generation_is_deterministic_and_certified():
    first, report = generate_v2_with_report(0, size=12, strategy="fragmented_grid")
    second, _ = generate_v2_with_report(0, size=12, strategy="fragmented_grid")
    assert first == second
    assert first.size == 12
    assert first.optimal_score is not None
    assert evaluate(first, ()).escaped
    assert report.best_bound == first.optimal_score
    assert report.greedy_score <= first.optimal_score
    assert report.strategy == "fragmented_grid"


def test_v2_all_strategies_produce_certified_boards():
    for strategy in STRATEGIES:
        grid, report = generate_v2_with_report(0, size=12, strategy=strategy)
        assert grid.optimal_score is not None
        assert report.best_bound == grid.optimal_score
        assert report.strategy == strategy
        assert evaluate(grid, ()).escaped


def test_v2_different_seeds_produce_different_boards():
    grid_a, _ = generate_v2_with_report(0, size=12, strategy="fragmented_grid")
    grid_b, _ = generate_v2_with_report(1, size=12, strategy="fragmented_grid")
    assert grid_a != grid_b


def test_v2_quality_filters_are_enforced():
    """Generated boards must meet quality thresholds derived from references."""
    for strategy in STRATEGIES:
        _, report = generate_v2_with_report(0, size=12, strategy=strategy)
        assert report.initial_reachable_pct >= 0.75
        assert report.budget_utilization_pct >= 0.75
        assert report.greedy_gap >= 8
        assert report.water_components >= 12
        assert 0.25 <= report.optimal_score_pct <= 0.75
