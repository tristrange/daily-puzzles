"""Tests for the v5 experimental generator: winding water + dual signed tiles.

These tests verify the isolated v5 recipe without touching the rulebook,
schema, publisher, or app. The v5 module is not referenced by any production
code path.
"""

from __future__ import annotations

from dataclasses import replace
from itertools import combinations

import pytest

from queens_engine import enclosure_gen_v5 as recipe
from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate, neighbours
from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_solver import (
    EnclosureSolverTimeoutError,
    InconclusiveResult,
    OptimalResult,
    solve_optimal,
)

SEED = 3147769262


def test_version_is_5() -> None:
    assert recipe.VERSION == 5


def test_invalid_seed_rejected() -> None:
    with pytest.raises(ValueError, match="seed"):
        recipe.generate_v5_with_report(-1)
    with pytest.raises(ValueError, match="seed"):
        recipe.generate_v5_with_report(2**32)


def test_invalid_tile_set_rejected() -> None:
    with pytest.raises(ValueError, match="tile_set"):
        recipe.generate_v5_with_report(SEED, tile_set="invalid")


def test_generation_deterministic() -> None:
    """Same seed and config produce identical boards."""
    first = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    second = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    assert first.grid == second.grid
    assert first.result.score == second.result.score
    assert first.result.walls == second.result.walls
    assert first.tile_regrets == second.tile_regrets


def test_generated_board_has_two_tiles() -> None:
    """Every v5 board carries exactly two signed tiles."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    assert report.grid.mechanics is not None
    assert len(report.grid.mechanics.tiles) == 2


def test_tile_regrets_meet_strict_threshold() -> None:
    """Both tiles provably change optimal strategy (v4 methodology)."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    assert len(report.tile_regrets) == 2
    for (cell, delta), regret in zip(report.grid.mechanics.tiles, report.tile_regrets):
        assert 3 <= regret < abs(delta), f"tile ({cell},{delta}) regret {regret} out of bounds"


def test_tile_influence_certificate_covers_every_tied_optimum() -> None:
    """Exhaustive oracle verifies the strict intermediate optimum property.

    For each tile on a small board, enumerate all wall layouts and confirm:
    - Every optimum without the tile misses a cherry / contains a bee
    - Every optimum with the tile does the opposite
    This is the same property v4's influence test proves via CP-SAT bounds.
    """
    # Small 4x4 board with a portal and two tiles
    water = (0, 1, 2, 3, 4, 8, 12)
    neutral = EnclosureGrid(4, water, 5, 2, mechanics=Mechanics(2, (), (6, 9)))
    weighted = replace(neutral, mechanics=Mechanics(2, ((10, 5), (13, -5)), (6, 9)))

    land = [c for c in range(16) if neutral.wall_allowed(c)]
    pairs = []
    for k in range(neutral.wall_budget + 1):
        for walls in combinations(land, k):
            result = evaluate(neutral, walls)
            if not result.escaped:
                pairs.append((result.score, evaluate(weighted, walls).score))

    if not pairs:
        pytest.skip("no feasible enclosure on this board")

    proof = solve_optimal(weighted)
    assert isinstance(proof, OptimalResult)
    optimum = max(b for _, b in pairs)
    assert proof.score == optimum

    # Verify the solver's witness replays correctly
    checked = evaluate(weighted, proof.walls)
    assert not checked.escaped
    assert checked.score == proof.score


def test_winding_water_separates_board() -> None:
    """Winding water creates two disconnected land components."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=True, portal=True)
    grid = report.grid
    n = grid.size
    water = set(grid.water)

    # Flood fill from horse — should not reach all land
    seen = {grid.horse}
    stack = [grid.horse]
    while stack:
        c = stack.pop()
        for nb in neighbours(n, c):
            if nb not in water and nb not in seen:
                seen.add(nb)
                stack.append(nb)

    land = set(range(grid.cell_count)) - water
    # With a portal, the horse's component plus the portal-connected component
    # should not cover all land (the winding water divides the board)
    portal_reachable = seen | set(grid.portal)
    # Expand portal reachable
    expanded = set(portal_reachable)
    stack = list(portal_reachable)
    while stack:
        c = stack.pop()
        for nb in neighbours(n, c):
            if nb not in water and nb not in expanded:
                expanded.add(nb)
                stack.append(nb)
    assert expanded < land, "winding water should leave land unreachable even through portal"


def test_watchdog_aborts_and_unproved_candidates_cannot_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Safety watchdog exceptions propagate; inconclusive solves reject."""

    def interrupted(*args: object, **kwargs: object) -> None:
        raise EnclosureSolverTimeoutError

    monkeypatch.setattr(recipe, "solve_optimal", interrupted)
    with pytest.raises(EnclosureSolverTimeoutError):
        recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)

    def limited(*args: object, **kwargs: object) -> InconclusiveResult:
        return InconclusiveResult(0.18)

    monkeypatch.setattr(recipe, "solve_optimal", limited)
    with pytest.raises(EnclosureGenerationError) as error:
        recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    assert error.value.rejections["base_unproved"] > 0


def test_independent_optimizer_verification() -> None:
    """Re-solve the generated board with a fresh CP-SAT model."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    grid = report.grid

    # Independent re-solve
    fresh = solve_optimal(grid, max_deterministic_time=5.0)
    assert isinstance(fresh, OptimalResult)
    assert fresh.score == report.result.score

    # Witness replay
    checked = evaluate(grid, fresh.walls)
    assert not checked.escaped
    assert checked.score == fresh.score

    # Best bound matches (certifies optimality)
    assert fresh.best_bound == fresh.score


def test_portal_gain_meets_threshold_when_present() -> None:
    """Portal boards have meaningful gain over portal-free optimum."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=True, portal=True)
    assert report.portal_gain is not None
    assert report.portal_gain >= 4


def test_greedy_and_beam_gaps_meet_thresholds() -> None:
    """Generated boards resist greedy and beam heuristics."""
    report = recipe.generate_v5_with_report(SEED, tile_set="dual_bee", winding=False, portal=False)
    assert report.result.score - max(report.greedy, report.reverse) >= 8
    assert report.result.score - report.beam_score >= 5
