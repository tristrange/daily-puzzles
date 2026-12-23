"""Experimental v2 generation: larger boards, richer terrain, strategic depth.

Unlike v1's short random water channels on 8x8, v2 explores 10x10 and 12x12
boards with interconnected water formations, enclosed pockets, narrow
bottlenecks, and competing regions. Wall budgets scale with board size but
stay tight enough to force meaningful trade-offs. The solver, rules, and
certification contract are unchanged.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace

from .enclosure import EnclosureGrid, evaluate, neighbours
from .enclosure_gen import (
    EnclosureGenerationError,
    GenerationReport,
    greedy_diagnostics,
    structure_diagnostics,
)
from .enclosure_solver import InconclusiveResult, OptimalResult, solve_optimal
from .prng import Prng

GENERATOR_VERSION = 2
MAX_ATTEMPTS = 64
MIN_SCORE_10 = 16
MIN_SCORE_12 = 24
BOTTLENECK_DEGREE = 2

# Wall budget ranges per board size. Tight enough to force trade-offs,
# generous enough that enclosure is always feasible.
BUDGET_RANGES: dict[int, tuple[int, int]] = {
    10: (10, 16),
    12: (14, 22),
}

# Minimum optimal score as a fraction of land cells, per board size.
MIN_SCORE_FRACTION: dict[int, float] = {
    10: 0.20,
    12: 0.20,
}

_SIZE_10 = 10
_SIZE_12 = 12


class EnclosureV2GenerationError(EnclosureGenerationError):
    pass


@dataclass(frozen=True)
class V2GenerationReport(GenerationReport):
    strategy: str
    size: int
    water_cells: int
    water_components: int
    bottlenecks: int
    enclosed_pockets: int


def _random_walk_water(rng: Prng, size: int, horse: int, steps: int, start: int) -> set[int]:
    """A single connected water channel grown by random walk."""
    water: set[int] = set()
    cell = start
    for _ in range(steps):
        if cell != horse:
            water.add(cell)
        adjacent = neighbours(size, cell)
        cell = adjacent[rng.below(len(adjacent))]
    return water


def _pick_horse(
    rng: Prng,
    size: int,
    water: set[int],
    *,
    prefer_interior: bool = True,
    prefer_near_water: bool = False,
) -> int:
    """Pick a horse position on land with optional preferences."""
    land = [c for c in range(size * size) if c not in water]
    if not land:
        return 0
    if prefer_near_water:
        near = [c for c in land if any(n in water for n in neighbours(size, c))]
        if near and rng.below(2) == 0:
            return near[rng.below(len(near))]
    if prefer_interior:
        interior = [
            c for c in land if c // size not in (0, size - 1) and c % size not in (0, size - 1)
        ]
        if interior:
            return interior[rng.below(len(interior))]
    return land[rng.below(len(land))]


def _strategy_river_valleys(rng: Prng, size: int) -> tuple[set[int], int]:
    """Long interconnected water channels dividing the board into regions."""
    water: set[int] = set()
    river_count = 2 + rng.below(3)  # 2-4 rivers
    for _ in range(river_count):
        edge = rng.below(4)
        match edge:
            case 0:
                start = rng.below(size)
            case 1:
                start = rng.below(size) * size + size - 1
            case 2:
                start = (size - 1) * size + rng.below(size)
            case _:
                start = rng.below(size) * size
        length = size + rng.below(size)
        water |= _random_walk_water(rng, size, -1, length, start)
    horse = _pick_horse(rng, size, water, prefer_interior=True)
    return water, horse


def _strategy_lakes_and_pockets(rng: Prng, size: int) -> tuple[set[int], int]:
    """Enclosed water pockets and irregular lake formations."""
    water: set[int] = set()
    blob_count = 3 + rng.below(3)  # 3-5 blobs
    for _ in range(blob_count):
        start = rng.below(size * size)
        blob = {start}
        target_size = 4 + rng.below(8)  # 4-11 cells per blob
        frontier = set(neighbours(size, start))
        while len(blob) < target_size and frontier:
            cell = sorted(frontier)[rng.below(len(frontier))]
            frontier.discard(cell)
            blob.add(cell)
            for n in neighbours(size, cell):
                if n not in blob:
                    frontier.add(n)
        water |= blob
    horse = _pick_horse(rng, size, water, prefer_near_water=True)
    return water, horse


def _strategy_bottlenecks(rng: Prng, size: int) -> tuple[set[int], int]:
    """Narrow passages and strategic bottlenecks between water walls."""
    water: set[int] = set()
    orientation = rng.below(2)  # 0=horizontal, 1=vertical
    wall_count = 2 + rng.below(2)  # 2-3 walls
    for _ in range(wall_count):
        if orientation == 0:
            row = 2 + rng.below(size - 4)
            gap_pos = rng.below(size)
            gap_width = 1 + rng.below(2)  # 1-2 cell gap
            for col in range(size):
                if not (gap_pos <= col < gap_pos + gap_width):
                    water.add(row * size + col)
        else:
            col = 2 + rng.below(size - 4)
            gap_pos = rng.below(size)
            gap_width = 1 + rng.below(2)
            for row in range(size):
                if not (gap_pos <= row < gap_pos + gap_width):
                    water.add(row * size + col)
    for _ in range(1 + rng.below(3)):
        start = rng.below(size * size)
        water |= _random_walk_water(rng, size, -1, 3 + rng.below(5), start)
    horse = _pick_horse(rng, size, water, prefer_interior=True)
    return water, horse


def _strategy_competing_regions(rng: Prng, size: int) -> tuple[set[int], int]:
    """Multiple enclosed regions of comparable value."""
    water: set[int] = set()
    center = size // 2
    style = rng.below(3)
    if style == 0:
        for i in range(1, size - 1):
            water.add(center * size + i)
            water.add(i * size + center)
    elif style == 1:
        radius = 2 + rng.below(2)
        lo, hi = center - radius, center + radius
        for r in range(lo, hi + 1):
            for c in range(lo, hi + 1):
                if (r in (lo, hi) or c in (lo, hi)) and 0 <= r < size and 0 <= c < size:
                    water.add(r * size + c)
    else:
        for i in range(size):
            if i != center:
                water.add(i * size + i)
                water.add(i * size + (size - 1 - i))
    for _ in range(2 + rng.below(3)):
        start = rng.below(size * size)
        water |= _random_walk_water(rng, size, -1, 4 + rng.below(6), start)
    horse = _pick_horse(rng, size, water, prefer_interior=True)
    return water, horse


def _strategy_scattered_terrain(rng: Prng, size: int) -> tuple[set[int], int]:
    """Mixed terrain combining elements of all other strategies."""
    choice = rng.below(4)
    match choice:
        case 0:
            water, _ = _strategy_river_valleys(rng, size)
        case 1:
            water, _ = _strategy_lakes_and_pockets(rng, size)
        case 2:
            water, _ = _strategy_bottlenecks(rng, size)
        case _:
            water, _ = _strategy_competing_regions(rng, size)
    for _ in range(1 + rng.below(3)):
        start = rng.below(size * size)
        water |= _random_walk_water(rng, size, -1, 3 + rng.below(5), start)
    horse = _pick_horse(rng, size, water, prefer_interior=False)
    return water, horse


STRATEGIES = {
    "river_valleys": _strategy_river_valleys,
    "lakes_and_pockets": _strategy_lakes_and_pockets,
    "bottlenecks": _strategy_bottlenecks,
    "competing_regions": _strategy_competing_regions,
    "scattered_terrain": _strategy_scattered_terrain,
}


def _count_enclosed_pockets(grid: EnclosureGrid) -> int:
    """Count grass regions fully surrounded by water (no edge contact)."""
    water = set(grid.water)
    visited: set[int] = set()
    pockets = 0
    for cell in range(grid.cell_count):
        if cell in water or cell in visited:
            continue
        region: set[int] = set()
        stack = [cell]
        touches_edge = False
        while stack:
            c = stack.pop()
            if c in region or c in water:
                continue
            region.add(c)
            row, col = divmod(c, grid.size)
            if row in (0, grid.size - 1) or col in (0, grid.size - 1):
                touches_edge = True
            stack.extend(n for n in neighbours(grid.size, c) if n not in region and n not in water)
        visited |= region
        if not touches_edge and len(region) > 1:
            pockets += 1
    return pockets


def _candidate_v2(rng: Prng, size: int, strategy_name: str) -> EnclosureGrid:
    """Generate a single v2 candidate board."""
    strategy = STRATEGIES[strategy_name]
    water, horse = strategy(rng, size)
    if horse in water:
        land = [c for c in range(size * size) if c not in water]
        if not land:
            return EnclosureGrid(size, tuple(sorted(water)), 0, 1)
        horse = land[0]
    water.discard(horse)
    min_budget, max_budget = BUDGET_RANGES[size]
    budget = min_budget + rng.below(max_budget - min_budget + 1)
    return EnclosureGrid(size, tuple(sorted(water)), horse, budget)


def generate_v2(
    seed: int,
    *,
    size: int = _SIZE_10,
    strategy: str = "scattered_terrain",
) -> EnclosureGrid:
    """Generate a certified v2 enclosure board."""
    return generate_v2_with_report(seed, size=size, strategy=strategy)[0]


def generate_v2_with_report(
    seed: int,
    *,
    size: int = _SIZE_10,
    strategy: str = "scattered_terrain",
) -> tuple[EnclosureGrid, V2GenerationReport]:
    """Generate a v2 board with full quality diagnostics."""
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")
    if size not in BUDGET_RANGES:
        raise ValueError(f"size must be one of {sorted(BUDGET_RANGES)}")
    if strategy not in STRATEGIES:
        raise ValueError(f"strategy must be one of {sorted(STRATEGIES)}")

    rng = Prng(seed)
    rejected: Counter[str] = Counter()
    min_score = max(
        MIN_SCORE_10 if size == _SIZE_10 else MIN_SCORE_12,
        int(size * size * MIN_SCORE_FRACTION[size]),
    )

    for attempt in range(1, MAX_ATTEMPTS + 1):
        grid = _candidate_v2(rng, size, strategy)
        if not evaluate(grid, ()).escaped:
            rejected["initially_enclosed"] += 1
            continue
        result = solve_optimal(grid)
        if isinstance(result, InconclusiveResult):
            rejected["inconclusive"] += 1
            continue
        if not isinstance(result, OptimalResult):
            rejected["infeasible"] += 1
            continue
        if result.score < min_score:
            rejected["score_too_low"] += 1
            continue
        greedy, scores, plateau = greedy_diagnostics(grid)
        components, bottlenecks = structure_diagnostics(grid)
        pockets = _count_enclosed_pockets(grid)
        report = V2GenerationReport(
            attempts=attempt,
            rejections=dict(sorted(rejected.items())),
            best_bound=result.best_bound,
            greedy_score=greedy,
            greedy_gap=result.score - greedy,
            alternative_scores=scores,
            plateau=plateau,
            water_cells=len(grid.water),
            water_components=components,
            bottlenecks=bottlenecks,
            deterministic_time=result.deterministic_time,
            branches=result.branches,
            strategy=strategy,
            size=size,
            enclosed_pockets=pockets,
        )
        return replace(grid, optimal_score=result.score), report
    raise EnclosureV2GenerationError(dict(sorted(rejected.items())))


__all__ = [
    "GENERATOR_VERSION",
    "STRATEGIES",
    "EnclosureV2GenerationError",
    "V2GenerationReport",
    "generate_v2",
    "generate_v2_with_report",
]
