"""Bounded vNext measurement study: winding water + mixed signed tiles.

Tests the approved follow-up direction from enclosure-m44.md:
- Portal terrain beyond a straight water row/column (winding water)
- Multiple cherries and bees, including both signs on the same board

Method: place mechanics with heuristics guided by the base optimal solution,
solve the full board with CP-SAT, then compute per-mechanic ablations by
solving without each mechanic. Reports all metrics without rejecting on
influence thresholds — this is a feasibility measurement, not a filter.

Writes JSONL results for analysis. No publication, no schema changes.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path
from time import monotonic
from typing import Any, TypedDict

from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate, neighbours
from queens_engine.enclosure_gen import EnclosureGenerationError, structure_diagnostics
from queens_engine.enclosure_gen_v2 import GENERATORS
from queens_engine.enclosure_gen_v3 import V3_SIZES, weighted_greedy_diagnostics
from queens_engine.enclosure_gen_v4 import (
    MIN_APPROACH,
    MIN_COMPONENTS,
    _distance,  # pyright: ignore[reportPrivateUsage]
    _reverse,  # pyright: ignore[reportPrivateUsage]
    beam,
)
from queens_engine.enclosure_solver import OptimalResult, solve_optimal
from queens_engine.prng import Prng

# Experiment bounds
MAX_ATTEMPTS = 128
SOLVER_WORK = 0.18
POND_PERCENT = 10
TURN_PERCENT = 35


class Variant(TypedDict):
    winding: bool
    tiles: list[int]
    portal: bool


# Tile configuration for variants: list of deltas to place
VARIANTS: dict[str, Variant] = {
    "winding_portal": {"winding": True, "tiles": [], "portal": True},
    "dual_cherry": {"winding": False, "tiles": [5, 5], "portal": False},
    "dual_bee": {"winding": False, "tiles": [-5, -5], "portal": False},
    "cherry_bee": {"winding": False, "tiles": [5, -5], "portal": False},
    "triple_mixed": {"winding": False, "tiles": [5, -5, 3], "portal": False},
    "winding_cherry_bee": {"winding": True, "tiles": [5, -5], "portal": True},
    "winding_triple": {"winding": True, "tiles": [5, -5, -3], "portal": True},
}


@dataclass(frozen=True)
class VariantReport:
    variant: str
    seed: int
    seconds: float
    size: int
    score: int
    strategy: str
    attempts: int
    beam_score: int
    greedy: int | None
    reverse: int | None
    water_components: int
    tiles: tuple[tuple[int, int], ...]
    portal: tuple[int, ...]
    ablation: dict[str, Any]
    base_score: int
    solver_work: float
    walls_used: int
    wall_budget: int
    reachable_area: int
    land_area: int


def _winding_water(rng: Prng, n: int, axis: int) -> set[int]:
    """Generate a meandering water path separating the board along `axis`.

    axis=0: path runs top-to-bottom (separates left from right)
    axis=1: path runs left-to-right (separates top from bottom)
    """
    water: set[int] = set()
    start = 1 + rng.below(n - 2)
    pos = (0, start) if axis == 0 else (start, 0)
    water.add(pos[0] * n + pos[1])

    while True:
        row, col = pos
        primary = row if axis == 0 else col
        if primary >= n - 1:
            break
        if rng.below(100) < TURN_PERCENT:
            if axis == 0 and 0 < col < n - 1:
                dc = 1 if rng.below(2) == 0 else -1
                water.add(row * n + col + dc)
                col += dc
            elif axis == 1 and 0 < row < n - 1:
                dr = 1 if rng.below(2) == 0 else -1
                water.add((row + dr) * n + col)
                row += dr
        if axis == 0:
            row += 1
        else:
            col += 1
        pos = (row, col)
        water.add(row * n + col)

    return water


def _compute_sides(n: int, water: set[int], axis: int) -> dict[int, int] | None:
    """Map land cells to side (0/1) via flood fill from outer edges.

    Returns None if the two sides are connected (gap in the divide).
    Cells in isolated pockets are omitted from the mapping.
    """
    land = set(range(n * n)) - water
    if not land:
        return None

    def flood(start: int) -> set[int]:
        seen = {start}
        stack = [start]
        while stack:
            c = stack.pop()
            for nb in neighbours(n, c):
                if nb not in water and nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        return seen

    if axis == 0:
        edge_a = {r * n for r in range(n)} - water
        edge_b = {r * n + n - 1 for r in range(n)} - water
    else:
        edge_a = set(range(n)) - water
        edge_b = {(n - 1) * n + c for c in range(n)} - water

    if not edge_a or not edge_b:
        return None

    side_a: set[int] = set()
    for seed in edge_a:
        if seed not in side_a:
            side_a |= flood(seed)
    side_b: set[int] = set()
    for seed in edge_b:
        if seed not in side_b:
            side_b |= flood(seed)

    if side_a & side_b:
        return None

    result: dict[int, int] = {}
    for c in side_a:
        result[c] = 0
    for c in side_b:
        result[c] = 1
    return result


def _terrain(rng: Prng, n: int, portal: bool, strategy: str, winding: bool) -> EnclosureGrid | None:
    """Build terrain, optionally with winding water portal divide."""
    water = GENERATORS[strategy](rng, n, 26 + rng.below(11))
    if strategy == "scattered_bars":
        water.update(c for c in range(n * n) if rng.below(100) < POND_PERCENT)

    axis = rng.below(2)
    cut = n // 2 + rng.below(3) - 1
    pair: tuple[int, ...] = ()
    side_map: dict[int, int] | None = None

    if portal:
        if winding:
            water.update(_winding_water(rng, n, axis))
            side_map = _compute_sides(n, water, axis)
            if side_map is None:
                return None
        else:
            water.update(c for c in range(n * n) if divmod(c, n)[axis] == cut)

    interior = rng.shuffled(
        [c for c in range(n * n) if c not in water and all(1 < x < n - 2 for x in divmod(c, n))]
    )
    if side_map is not None:
        interior = [c for c in interior if c in side_map]
    if not interior:
        return None

    horse = interior[0]

    if portal:

        def side(c: int) -> int:
            if side_map is not None:
                return side_map[c]
            return int(divmod(c, n)[axis] < cut)

        a = next(
            (
                c
                for c in interior[1:]
                if side(c) == side(horse) and _distance(c, horse, n) >= MIN_APPROACH
            ),
            None,
        )
        if a is None:
            return None
        b = next(
            (c for c in interior if side(c) != side(horse) and _distance(c, a, n) >= n // 2),
            None,
        )
        if b is None:
            return None
        pair = tuple(sorted((a, b)))

    return EnclosureGrid(
        n, tuple(sorted(water)), horse, n - 3 + rng.below(5), mechanics=Mechanics(2, (), pair)
    )


def _solve(grid: EnclosureGrid) -> OptimalResult | None:
    result = solve_optimal(grid, max_deterministic_time=SOLVER_WORK)
    return result if isinstance(result, OptimalResult) else None


def _pick_tile_cells(
    grid: EnclosureGrid,
    base_result: OptimalResult,
    deltas: list[int],
    rng: Prng,
) -> list[tuple[int, int]] | None:
    """Pick tile cells using heuristics guided by the base optimal solution.

    Cherries (+): cells adjacent to but outside the base reachable region.
    Bees (-): cells inside the base reachable region, preferring high-degree.
    Returns None if not enough candidates exist.
    """
    base_eval = evaluate(grid, base_result.walls)
    reachable = set(base_eval.reachable)
    water = set(grid.water)
    portal_cells = set(grid.portal)
    used: set[int] = {grid.horse} | portal_cells
    tiles: list[tuple[int, int]] = []

    def interior(c: int) -> bool:
        row, col = divmod(c, grid.size)
        return 0 < row < grid.size - 1 and 0 < col < grid.size - 1

    for delta in deltas:
        if delta > 0:
            # Cherry: adjacent to reachable, not in reachable, not used
            candidates = [
                c
                for c in range(grid.cell_count)
                if c not in water
                and c not in reachable
                and c not in used
                and interior(c)
                and any(n in reachable for n in neighbours(grid.size, c))
            ]
        else:
            # Bee: inside reachable, not used, prefer cells with many reachable neighbors
            candidates = [
                c
                for c in sorted(reachable)
                if c not in used and interior(c) and grid.wall_allowed(c)
            ]
            # Sort by degree (descending) to pick influential cells
            candidates.sort(
                key=lambda c: -sum(1 for n in neighbours(grid.size, c) if n in reachable)
            )

        if not candidates:
            return None
        # Shuffle top candidates for variety, but bias toward earlier (better) ones
        pool = candidates[: min(len(candidates), 12)]
        cell = pool[rng.below(len(pool))]
        tiles.append((cell, delta))
        used.add(cell)

    return tiles


def _compute_ablation(grid: EnclosureGrid, result: OptimalResult) -> dict[str, Any]:
    """Compute per-mechanic ablation: solve without each mechanic."""
    ablation: dict[str, Any] = {"tiles": [], "portal": None}
    if not grid.mechanics:
        return ablation

    full_score = result.score
    full_reachable = set(evaluate(grid, result.walls).reachable)

    # Per-tile ablation
    for cell, delta in grid.mechanics.tiles:
        other_tiles = tuple(t for t in grid.mechanics.tiles if t != (cell, delta))
        if other_tiles or grid.portal:
            ab_grid = replace(grid, mechanics=Mechanics(2, other_tiles, grid.portal))
        else:
            ab_grid = replace(grid, mechanics=None)
        ab_result = _solve(ab_grid)
        if ab_result is None:
            ablation["tiles"].append({"cell": cell, "delta": delta, "error": "unproved"})
            continue
        ab_reachable = set(evaluate(ab_grid, ab_result.walls).reachable)
        # Replay ablation walls under full rules
        replayable = tuple(w for w in ab_result.walls if grid.wall_allowed(w))
        replay = evaluate(grid, replayable)
        ablation["tiles"].append(
            {
                "cell": cell,
                "delta": delta,
                "score_without": ab_result.score,
                "score_with": full_score,
                "delta_score": full_score - ab_result.score,
                "regret": full_score - replay.score if not replay.escaped else full_score,
                "reachable_without": len(ab_reachable),
                "reachable_with": len(full_reachable),
                "reachable_delta": len(full_reachable) - len(ab_reachable),
                "walls_changed": set(ab_result.walls) != set(result.walls),
            }
        )

    # Portal ablation
    if grid.portal:
        plain = replace(grid, mechanics=replace(grid.mechanics, portal=()))
        ab_result = _solve(plain)
        if ab_result is None:
            ablation["portal"] = {"error": "unproved"}
        else:
            ab_reachable = set(evaluate(plain, ab_result.walls).reachable)
            remote = full_reachable - ab_reachable
            ablation["portal"] = {
                "score_without": ab_result.score,
                "score_with": full_score,
                "gain": full_score - ab_result.score,
                "remote_cells": len(remote),
                "reachable_without": len(ab_reachable),
                "reachable_with": len(full_reachable),
            }

    return ablation


def generate_variant(seed: int, variant: str) -> VariantReport:  # noqa: PLR0915
    """Generate and measure one board for the given variant."""
    if variant not in VARIANTS:
        raise ValueError(f"unknown variant: {variant}")
    config = VARIANTS[variant]
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")

    start = monotonic()
    rng = Prng(seed)
    n = V3_SIZES[rng.below(len(V3_SIZES))]
    rejected: Counter[str] = Counter()

    for attempt in range(1, MAX_ATTEMPTS + 1):
        strategy = ("scattered_bars", "checkerboard")[rng.below(2)]
        grid = _terrain(rng, n, config["portal"], strategy, config["winding"])
        if grid is None:
            rejected["placement"] += 1
            continue

        initial = evaluate(grid, ())
        land = n * n - len(grid.water)
        if (
            not initial.escaped
            or len(initial.reachable) < 0.75 * land
            or structure_diagnostics(grid)[0] < MIN_COMPONENTS
        ):
            rejected["terrain"] += 1
            continue

        base = _solve(grid)
        if base is None:
            rejected["base_unproved"] += 1
            continue
        if not 0.2 * land <= base.score <= 0.8 * land:
            rejected["area"] += 1
            continue

        # Place tiles using heuristics
        tiles: list[tuple[int, int]] = []
        if config["tiles"]:
            picked = _pick_tile_cells(grid, base, config["tiles"], rng)
            if picked is None:
                rejected["no_tile_candidate"] += 1
                continue
            tiles = picked

        # Build final grid with all mechanics
        final_mechanics = Mechanics(2, tuple(sorted(tiles)), grid.portal)
        final_grid = replace(grid, mechanics=final_mechanics)

        # Solve the full board
        result = _solve(final_grid)
        if result is None:
            rejected["final_unproved"] += 1
            continue

        # Basic quality checks (not influence thresholds)
        area = len(evaluate(final_grid, result.walls).reachable)
        if not 0.2 * land <= area <= 0.8 * land:
            rejected["area"] += 1
            continue
        if len(result.walls) < 0.75 * final_grid.wall_budget:
            rejected["budget"] += 1
            continue

        # Heuristic diagnostics
        greedy = weighted_greedy_diagnostics(final_grid)[0]
        reverse = weighted_greedy_diagnostics(_reverse(final_grid))[0]
        beam_score = beam(final_grid)

        # Compute ablations
        ablation = _compute_ablation(final_grid, result)

        components = structure_diagnostics(final_grid)[0]
        elapsed = monotonic() - start

        return VariantReport(
            variant=variant,
            seed=seed,
            seconds=round(elapsed, 3),
            size=n,
            score=result.score,
            strategy=strategy,
            attempts=attempt,
            beam_score=beam_score,
            greedy=greedy,
            reverse=reverse,
            water_components=components,
            tiles=final_grid.mechanics.tiles if final_grid.mechanics else (),
            portal=final_grid.portal,
            ablation=ablation,
            base_score=base.score,
            solver_work=result.deterministic_time,
            walls_used=len(result.walls),
            wall_budget=final_grid.wall_budget,
            reachable_area=area,
            land_area=land,
        )

    raise EnclosureGenerationError(dict(rejected), MAX_ATTEMPTS)


def run_experiment(seeds: list[int], variants: list[str], output: str) -> None:
    """Run the bounded experiment across seeds and variants."""
    with Path(output).open("w") as f:
        for variant in variants:
            for seed in seeds:
                try:
                    r = generate_variant(seed, variant)
                    record = {
                        "variant": r.variant,
                        "seed": r.seed,
                        "seconds": r.seconds,
                        "size": r.size,
                        "score": r.score,
                        "base_score": r.base_score,
                        "strategy": r.strategy,
                        "attempts": r.attempts,
                        "beam": r.beam_score,
                        "greedy": r.greedy,
                        "reverse": r.reverse,
                        "water_components": r.water_components,
                        "tiles": [list(t) for t in r.tiles],
                        "portal": list(r.portal),
                        "ablation": r.ablation,
                        "solver_work": r.solver_work,
                        "walls_used": r.walls_used,
                        "wall_budget": r.wall_budget,
                        "reachable_area": r.reachable_area,
                        "land_area": r.land_area,
                        "greedy_gap": r.score - r.greedy if r.greedy is not None else None,
                        "beam_gap": r.score - r.beam_score,
                    }
                except EnclosureGenerationError as e:
                    record = {
                        "variant": variant,
                        "seed": seed,
                        "failed": True,
                        "rejections": e.rejections,
                    }
                f.write(json.dumps(record, separators=(",", ":")) + "\n")
                f.flush()
                status = "OK" if "failed" not in record else "FAIL"
                print(f"{status} {variant} seed={seed}", flush=True)


if __name__ == "__main__":
    import sys

    test_seeds = [3147769262, 2469274202, 1388818775, 445718731, 777777777]
    all_variants = list(VARIANTS.keys())
    out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/enclosure-vnext-experiment.jsonl"
    run_experiment(test_seeds, all_variants, out)
