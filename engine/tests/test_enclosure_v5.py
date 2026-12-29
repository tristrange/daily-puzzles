"""Offline v5 checks. No registration in the daily pipeline."""

import json
from dataclasses import replace
from itertools import combinations
from pathlib import Path

import pytest
from tools import v5_reliability as study

from queens_engine import enclosure_gen_v5 as recipe
from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_solver import (
    EnclosureSolverTimeoutError,
    InconclusiveResult,
    OptimalResult,
    solve_optimal,
)

SEED = 2469274202


def test_invalid_inputs_rejected() -> None:
    assert recipe.VERSION == 5
    for seed in (-1, 2**32, True):
        with pytest.raises(ValueError, match="seed"):
            recipe.generate_staged(seed)
    with pytest.raises(ValueError, match="tile_set"):
        recipe.generate_v5_with_report(SEED, tile_set="invalid")


@pytest.fixture(scope="module")
def mixed() -> recipe.V5Report:
    return recipe.generate_v5_with_report(SEED)


def test_mixed_portal_replays_without_repeating_proofs(
    mixed: recipe.V5Report, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: set[EnclosureGrid] = set()

    def counted(grid: EnclosureGrid, *, max_deterministic_time: float) -> object:
        assert grid not in seen
        assert max_deterministic_time == 0.18
        seen.add(grid)
        return solve_optimal(grid, max_deterministic_time=max_deterministic_time)

    monkeypatch.setattr(recipe, "solve_optimal", counted)
    again = recipe.generate_v5_with_report(SEED)
    assert again.grid == mixed.grid
    assert again.result.walls == mixed.result.walls
    assert again.tile_regrets == mixed.tile_regrets == (4, 3)
    assert mixed.grid.mechanics
    assert mixed.grid.mechanics.tiles == ((13, 5), (128, -5))
    assert mixed.result.score == mixed.result.best_bound == 53
    assert mixed.changed_cells >= 6
    assert mixed.result.score - max(mixed.greedy, mixed.reverse) >= 8
    assert mixed.result.score - mixed.beam_score >= 5
    proof = study.certify(mixed)
    assert proof["without"] == [49, 55]
    assert proof["gain"] == 36


def test_winding_water_separates_endpoints(mixed: recipe.V5Report) -> None:
    grid = mixed.grid
    assert mixed.winding and grid.portal
    shore = evaluate(replace(grid, mechanics=None, optimal_score=None), ()).reachable
    assert len(set(shore).intersection(grid.portal)) == 1
    assert set(grid.portal) <= set(evaluate(grid, mixed.result.walls).reachable)
    for i in range(1, grid.size - 1):
        assert any(i * grid.size + j not in grid.water for j in range(grid.size))
        assert any(j * grid.size + i not in grid.water for j in range(grid.size))


def test_exhaustive_mixed_ablation_across_all_layouts() -> None:
    # A small feasible example. Compare every legal layout under all three objectives.
    rows = ("..~~...", "~~~~.~~", "..~~~..", "....~~~", "~~.~..~", "~~..~~.", "~....~~")
    water = tuple(cell for cell, value in enumerate("".join(rows)) if value == "~")
    tiles = ((37, 5), (38, -5))
    grid = EnclosureGrid(7, water, 24, 3, mechanics=Mechanics(2, tiles, ()))
    land = [cell for cell in range(grid.cell_count) if grid.wall_allowed(cell)]
    regions = [
        result
        for k in range(grid.wall_budget + 1)
        for walls in combinations(land, k)
        if not (result := evaluate(grid, walls)).escaped
    ]
    full = solve_optimal(grid)
    assert isinstance(full, OptimalResult)
    assert full.score == max(r.score for r in regions) == 9
    for cell, delta in tiles:
        plain = replace(grid, mechanics=Mechanics(2, tuple(t for t in tiles if t[0] != cell), ()))
        without = solve_optimal(plain)
        assert isinstance(without, OptimalResult)
        scores = [r.score - delta * (cell in r.reachable) for r in regions]
        assert without.score == max(scores)
        assert full.score - without.score - min(0, delta) == 4
        for result, score in zip(regions, scores, strict=True):
            if score == without.score:
                assert (cell in result.reachable) == (delta < 0)
            if result.score == full.score:
                assert (cell in result.reachable) == (delta > 0)


@pytest.mark.parametrize(
    "name", ["dual_bee_classic", "dual_bee_winding_portal", "cherry_bee_classic"]
)
def test_original_study_witnesses_still_certify(name: str) -> None:
    path = Path(__file__).parent / "fixtures" / "enclosure_v5" / f"{name}.json"
    data = json.loads(path.read_text())
    mechanics = Mechanics(2, tuple((c, d) for c, d in data["tiles"]), tuple(data["portal_cells"]))
    grid = EnclosureGrid(
        data["size"], tuple(data["water"]), data["horse"], data["wall_budget"], mechanics=mechanics
    )
    check = evaluate(grid, data["optimal_walls"])
    assert not check.escaped and check.score == data["optimal_score"] == study.optimum(grid)
    for tile in mechanics.tiles:
        other = tuple(t for t in mechanics.tiles if t != tile)
        without = study.optimum(replace(grid, mechanics=replace(mechanics, tiles=other)))
        assert 3 <= check.score - without - min(tile[1], 0) < 5


def test_stages_share_one_attempt_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    stages: list[tuple[bool, bool]] = []

    def reject(rng: object, n: int, portal: bool, strategy: str, winding: bool) -> None:
        stages.append((portal, winding))

    monkeypatch.setattr(recipe, "_terrain", reject)
    with pytest.raises(EnclosureGenerationError) as error:
        recipe.generate_staged(SEED)
    assert error.value.rejections == {"placement": 512}
    assert stages == [(False, False)] * 32 + [(True, True)] * 480


def test_watchdog_aborts_and_unproved_candidates_cannot_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def interrupted(*args: object, **kwargs: object) -> None:
        raise EnclosureSolverTimeoutError

    monkeypatch.setattr(recipe, "solve_optimal", interrupted)
    with pytest.raises(EnclosureSolverTimeoutError):
        recipe.generate_staged(SEED)

    def limited(*args: object, **kwargs: object) -> InconclusiveResult:
        return InconclusiveResult(0.18)

    monkeypatch.setattr(recipe, "solve_optimal", limited)
    with pytest.raises(EnclosureGenerationError) as error:
        recipe.generate_staged(SEED)
    assert error.value.rejections["base_unproved"] > 0
    assert sum(error.value.rejections.values()) == 512


def test_missing_reverse_ablation_rejects_candidate(
    monkeypatch: pytest.MonkeyPatch, mixed: recipe.V5Report
) -> None:
    def limited(grid: EnclosureGrid, *, max_deterministic_time: float) -> object:
        if grid.mechanics and grid.mechanics.tiles == ((128, -5),):
            return InconclusiveResult(0.18)
        return solve_optimal(grid, max_deterministic_time=max_deterministic_time)

    monkeypatch.setattr(recipe, "solve_optimal", limited)
    monkeypatch.setattr(recipe, "MAX_ATTEMPTS", mixed.attempts)
    with pytest.raises(EnclosureGenerationError) as error:
        recipe.generate_v5_with_report(SEED)
    assert error.value.rejections["ablation_unproved"] >= 1


def test_benchmark_rejects_inconclusive_ablation(
    monkeypatch: pytest.MonkeyPatch, mixed: recipe.V5Report
) -> None:
    def limited(*args: object, **kwargs: object) -> InconclusiveResult:
        return InconclusiveResult(0.18)

    monkeypatch.setattr(study, "solve_optimal", limited)
    with pytest.raises(ValueError, match="unproved ablation"):
        study.certify(mixed)


def test_staged_mixed_without_portal() -> None:
    report = recipe.generate_staged(2997993934)
    assert report.attempts == 20
    assert report.grid.mechanics and report.grid.mechanics.tiles == ((15, -5), (61, 5))
    assert not report.winding and not report.grid.portal
    assert report.tile_regrets == (3, 4)  # Cell order reverses placement order.
    assert study.certify(report)["without"] == [65, 59]


def test_staged_portal_only_after_both_mixed_windows(monkeypatch: pytest.MonkeyPatch) -> None:
    # Force the mixed stages to reject, while retaining the real portal-only search.
    calls = 0

    def reject_pair(*args: object, **kwargs: object) -> None:
        nonlocal calls
        calls += 1

    monkeypatch.setattr(recipe, "_place_two_tiles", reject_pair)
    report = recipe.generate_staged(SEED)
    assert calls > 0
    assert 128 < report.attempts <= 512
    assert report.winding and report.grid.portal and not report.tile_regrets
    assert report.grid.mechanics and report.grid.mechanics.tiles == ()
    assert study.certify(report)["gain"] >= 4
