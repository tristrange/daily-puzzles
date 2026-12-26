import pytest

from queens_engine import enclosure_gen_v2
from queens_engine.enclosure import EnclosureGrid
from queens_engine.enclosure_gen_v2 import (
    REFERENCE_GRIDS,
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


def test_v2_rejects_invalid_strategy():
    with pytest.raises(ValueError, match="strategy must be one of"):
        generate_v2_with_report(0, size=12, strategy="nonexistent")


def test_v2_rejects_invalid_size():
    with pytest.raises(ValueError, match="size must be one of"):
        generate_v2_with_report(0, size=8, strategy="fragmented_grid")


@pytest.mark.parametrize("seed", [-1, 2**32, True, 1.5])
def test_v2_rejects_non_uint32_seeds(seed: object) -> None:
    with pytest.raises(ValueError, match="unsigned 32-bit"):
        generate_v2_with_report(seed, size=12, strategy="fragmented_grid")  # type: ignore[arg-type]


def test_v2_solver_watchdog_aborts_generation(monkeypatch: pytest.MonkeyPatch) -> None:
    def timeout(_grid: EnclosureGrid) -> None:
        raise EnclosureSolverTimeoutError("watchdog")

    monkeypatch.setattr(enclosure_gen_v2, "solve_optimal", timeout)
    with pytest.raises(EnclosureSolverTimeoutError, match="watchdog"):
        generate_v2(0, size=12, strategy="fragmented_grid")
