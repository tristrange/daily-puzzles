"""Offline v5 checks. No registration in the daily pipeline."""

import json
from dataclasses import replace
from itertools import combinations
from pathlib import Path

import pytest
from tools import v5_reliability as study

from queens_engine import GenerationError, Puzzle, PuzzleType, rulebook_for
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
    assert_same_run(mixed, again)
    assert_mixed_certificate(mixed)
    assert mixed.winding and mixed.grid.portal
    assert mixed.portal_gain is not None and mixed.portal_gain >= 4


def assert_same_run(first: recipe.V5Report, again: recipe.V5Report) -> None:
    # Search telemetry is not part of the board or the certificate.
    assert first.grid == again.grid
    assert first.attempts == again.attempts
    assert first.result.walls == again.result.walls
    assert first.tile_regrets == again.tile_regrets
    assert first.rejections == again.rejections


def assert_mixed_certificate(report: recipe.V5Report) -> None:
    grid = report.grid
    assert grid.mechanics and report.tile_set == "cherry_bee"
    assert sorted(d for _, d in grid.mechanics.tiles) == [-5, 5]
    check = evaluate(grid, report.result.walls)
    assert not check.escaped and check.score == report.result.score == report.result.best_bound
    assert report.changed_cells >= 6
    assert check.score - max(report.greedy, report.reverse) >= 8
    assert check.score - report.beam_score >= 5
    proof = study.certify(report)
    for (cell, delta), without, regret in zip(
        grid.mechanics.tiles, proof["without"], report.tile_regrets, strict=True
    ):
        assert (cell in check.reachable) == (delta > 0)
        assert regret == check.score - without - min(delta, 0)
        assert regret in (3, 4)


def test_daily_replay_rejects_even_certified_v5(mixed: recipe.V5Report) -> None:
    puzzle = Puzzle("2027-01-02-enclosure", PuzzleType.ENCLOSURE, SEED, recipe.VERSION, mixed.grid)
    with pytest.raises(GenerationError, match="unsupported enclosure generator version 5"):
        rulebook_for(PuzzleType.ENCLOSURE).replay(puzzle)


def fixed_board(
    name: str, tiles: tuple[tuple[int, int], ...]
) -> tuple[EnclosureGrid, tuple[int, ...]]:
    path = Path(__file__).parent / "fixtures" / "enclosure_v5" / "platform_cases.json"
    data = json.loads(path.read_text())[name]
    grid = EnclosureGrid(
        data["size"],
        tuple(data["water"]),
        data["horse"],
        data["wall_budget"],
        mechanics=Mechanics(2, tiles, tuple(data["portal"])),
    )
    return grid, tuple(data["walls"])


@pytest.mark.parametrize(
    ("name", "tiles", "score", "without", "regrets"),
    [
        ("portal", ((13, 5), (128, -5)), 53, (49, 55), (4, 3)),
        ("portal", ((13, 5), (126, -5)), 53, (49, 55), (4, 3)),
        ("staged_mac", ((15, -5), (61, 5)), 63, (65, 59), (3, 4)),
        ("staged_amd64", ((85, -5), (106, 5)), 65, (67, 62), (3, 3)),
    ],
)
def test_fixed_platform_boards_have_exact_certificates(
    name: str,
    tiles: tuple[tuple[int, int], ...],
    score: int,
    without: tuple[int, int],
    regrets: tuple[int, int],
) -> None:
    grid, walls = fixed_board(name, tiles)
    checked = evaluate(grid, walls)
    assert not checked.escaped and checked.score == score
    assert study.optimum(grid) == score
    for tile, expected, regret in zip(tiles, without, regrets, strict=True):
        other = tuple(t for t in tiles if t != tile)
        plain = replace(grid, mechanics=Mechanics(2, other, grid.portal))
        assert study.optimum(plain) == expected
        assert score - expected - min(0, tile[1]) == regret
    if grid.portal:
        assert score - study.optimum(replace(grid, mechanics=Mechanics(2, tiles, ()))) == 36


def test_tied_neutral_witnesses_change_the_cherry_pool() -> None:
    grid, _ = fixed_board("portal", ())
    proof = solve_optimal(grid, max_deterministic_time=recipe.SOLVER_WORK)
    assert isinstance(proof, OptimalResult) and proof.score == proof.best_bound == 51
    for walls, count in [
        ((3, 13, 17, 20, 33, 36, 61, 82, 109, 136, 138, 140), 7),
        ((13, 15, 20, 33, 36, 61, 82, 108, 133, 136, 138, 140), 6),
    ]:
        checked = evaluate(grid, walls)
        assert not checked.escaped and checked.score == 51
        witness = replace(proof, walls=walls)
        pool = recipe._tile_candidates(grid, witness, 5, set())  # pyright: ignore[reportPrivateUsage]
        assert len(pool) == count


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
    # Remove the cherry from this exact board, regardless of the tied cut chosen.
    grid = mixed.grid
    assert grid.mechanics
    bee = tuple(t for t in grid.mechanics.tiles if t[1] < 0)
    target = replace(grid, optimal_score=None, mechanics=replace(grid.mechanics, tiles=bee))
    hits = 0

    def limited(grid: EnclosureGrid, *, max_deterministic_time: float) -> object:
        nonlocal hits
        if grid == target:
            hits += 1
            return InconclusiveResult(max_deterministic_time)
        return solve_optimal(grid, max_deterministic_time=max_deterministic_time)

    monkeypatch.setattr(recipe, "solve_optimal", limited)
    monkeypatch.setattr(recipe, "MAX_ATTEMPTS", mixed.attempts)
    try:
        alternative = recipe.generate_v5_with_report(SEED)
    except EnclosureGenerationError as error:
        rejections = error.rejections
    else:
        # A later bee in the same attempt may have a complete proof.
        assert alternative.grid.mechanics != mixed.grid.mechanics
        assert_mixed_certificate(alternative)
        rejections = alternative.rejections
    assert hits == 1
    assert rejections["ablation_unproved"] > mixed.rejections.get("ablation_unproved", 0)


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
    assert_same_run(report, recipe.generate_staged(2997993934))
    assert 1 <= report.attempts <= recipe.OPEN_ATTEMPTS
    assert not report.winding and not report.grid.portal
    assert_mixed_certificate(report)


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
