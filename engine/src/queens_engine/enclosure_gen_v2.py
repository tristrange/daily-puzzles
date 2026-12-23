"""Experimental v2 generation: larger boards, richer terrain, strategic depth.

Based on owner feedback from enclose.horse reference boards: water forms small,
disconnected geometric shapes (2x2 blocks, single tiles, short bars, L-shapes,
T-shapes, crosses) scattered sparsely across the board, including near edges.
Formations sit on a rough grid with grass gaps between them. Wall budgets are
tight, forcing players to leverage water as free walls and fill only the gaps.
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

# Wall budget ranges per board size. Tight — players must leverage water
# formations as free walls and fill only the gaps between them.
BUDGET_RANGES: dict[int, tuple[int, int]] = {
    10: (6, 12),
    12: (8, 14),
}

# Minimum optimal score as a fraction of land cells, per board size.
MIN_SCORE_FRACTION: dict[int, float] = {
    10: 0.15,
    12: 0.15,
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


def _cells_of(shape: tuple[tuple[int, int], ...], row: int, col: int, size: int) -> set[int]:
    """Convert relative (dr, dc) offsets to absolute cell indices, clipped to board."""
    result: set[int] = set()
    for dr, dc in shape:
        r, c = row + dr, col + dc
        if 0 <= r < size and 0 <= c < size:
            result.add(r * size + c)
    return result


# Geometric water formations as relative (dr, dc) offsets.
SHAPE_SINGLE = ((0, 0),)
SHAPE_DOMINO_H = ((0, 0), (0, 1))
SHAPE_DOMINO_V = ((0, 0), (1, 0))
SHAPE_BLOCK_2x2 = ((0, 0), (0, 1), (1, 0), (1, 1))
SHAPE_BAR_H3 = ((0, 0), (0, 1), (0, 2))
SHAPE_BAR_V3 = ((0, 0), (1, 0), (2, 0))
SHAPE_BAR_H4 = ((0, 0), (0, 1), (0, 2), (0, 3))
SHAPE_BAR_V4 = ((0, 0), (1, 0), (2, 0), (3, 0))
SHAPE_BAR_H5 = ((0, 0), (0, 1), (0, 2), (0, 3), (0, 4))
SHAPE_BAR_V5 = ((0, 0), (1, 0), (2, 0), (3, 0), (4, 0))
SHAPE_L3 = ((0, 0), (1, 0), (1, 1))
SHAPE_L4 = ((0, 0), (1, 0), (2, 0), (2, 1))
SHAPE_T4 = ((0, 0), (0, 1), (0, 2), (1, 1))
SHAPE_CROSS = ((0, 1), (1, 0), (1, 1), (1, 2), (2, 1))
SHAPE_S4 = ((0, 1), (0, 2), (1, 0), (1, 1))


def _place_formations(  # noqa: PLR0912
    rng: Prng,
    size: int,
    shapes: list[tuple[tuple[int, int], ...]],
    *,
    grid_step: int,
    jitter: int,
    min_gap: int,
    edge_bias: float,
) -> set[int]:
    """Place geometric water formations on a coarse grid with jitter.

    Formations are placed at grid intervals with random jitter, ensuring at
    least `min_gap` cells of grass between any two formations. `edge_bias`
    (0.0-1.0) increases the probability of edge/corner placement.
    """
    water: set[int] = set()
    occupied: set[int] = set()  # cells within min_gap of any water

    # Generate candidate positions on a coarse grid
    positions: list[tuple[int, int]] = []
    for gr in range(0, size, grid_step):
        for gc in range(0, size, grid_step):
            r = min(size - 1, gr + rng.below(jitter + 1))
            c = min(size - 1, gc + rng.below(jitter + 1))
            # Edge bias: sometimes snap to edge
            if rng.below(100) < int(edge_bias * 100):
                edge = rng.below(4)
                match edge:
                    case 0:
                        r = 0
                    case 1:
                        r = size - 1
                    case 2:
                        c = 0
                    case _:
                        c = size - 1
            positions.append((r, c))

    # Shuffle positions for variety
    for i in range(len(positions) - 1, 0, -1):
        j = rng.below(i + 1)
        positions[i], positions[j] = positions[j], positions[i]

    for row, col in positions:
        shape = shapes[rng.below(len(shapes))]
        cells = _cells_of(shape, row, col, size)
        if not cells:
            continue
        # Check minimum gap from existing water
        ok = True
        for cell in cells:
            if cell in occupied:
                ok = False
                break
        if not ok:
            continue
        water |= cells
        # Mark this formation and its surroundings as occupied
        for cell in cells:
            occupied.add(cell)
            r, c = divmod(cell, size)
            for dr in range(-min_gap, min_gap + 1):
                for dc in range(-min_gap, min_gap + 1):
                    nr, nc = r + dr, c + dc
                    if 0 <= nr < size and 0 <= nc < size:
                        occupied.add(nr * size + nc)

    return water


def _pick_horse(rng: Prng, size: int, water: set[int]) -> int:
    """Pick a horse position on open grass, preferring areas with some space."""
    land = [c for c in range(size * size) if c not in water]
    if not land:
        return 0
    # Prefer cells that have at least 2 land neighbors (not too cramped)
    min_land_neighbors = 2
    spacious = [
        c
        for c in land
        if sum(1 for n in neighbours(size, c) if n not in water) >= min_land_neighbors
    ]
    pool = spacious if spacious else land
    return pool[rng.below(len(pool))]


def _strategy_scattered_blocks(rng: Prng, size: int) -> tuple[set[int], int]:
    """2x2 blocks and single tiles on a coarse grid — the sparsest style."""
    shapes = [SHAPE_BLOCK_2x2, SHAPE_BLOCK_2x2, SHAPE_SINGLE, SHAPE_DOMINO_H, SHAPE_DOMINO_V]
    water = _place_formations(
        rng,
        size,
        shapes,
        grid_step=3,
        jitter=1,
        min_gap=1,
        edge_bias=0.3,
    )
    return water, _pick_horse(rng, size, water)


def _strategy_scattered_bars(rng: Prng, size: int) -> tuple[set[int], int]:
    """Short horizontal and vertical bars spread across the board."""
    shapes = [SHAPE_BAR_H3, SHAPE_BAR_V3, SHAPE_BAR_H4, SHAPE_BAR_V4, SHAPE_BAR_H5, SHAPE_BAR_V5]
    water = _place_formations(
        rng,
        size,
        shapes,
        grid_step=3,
        jitter=1,
        min_gap=1,
        edge_bias=0.2,
    )
    return water, _pick_horse(rng, size, water)


def _strategy_scattered_mixed(rng: Prng, size: int) -> tuple[set[int], int]:
    """Mix of all formation types: blocks, bars, L-shapes, T-shapes, crosses."""
    shapes = [
        SHAPE_SINGLE,
        SHAPE_DOMINO_H,
        SHAPE_DOMINO_V,
        SHAPE_BLOCK_2x2,
        SHAPE_BLOCK_2x2,
        SHAPE_BAR_H3,
        SHAPE_BAR_V3,
        SHAPE_BAR_H4,
        SHAPE_BAR_V4,
        SHAPE_L3,
        SHAPE_L4,
        SHAPE_T4,
        SHAPE_CROSS,
        SHAPE_S4,
    ]
    water = _place_formations(
        rng,
        size,
        shapes,
        grid_step=3,
        jitter=1,
        min_gap=1,
        edge_bias=0.25,
    )
    return water, _pick_horse(rng, size, water)


def _strategy_edge_heavy(rng: Prng, size: int) -> tuple[set[int], int]:
    """Formations biased toward edges and corners, open center."""
    shapes = [
        SHAPE_BLOCK_2x2,
        SHAPE_BAR_H3,
        SHAPE_BAR_V3,
        SHAPE_BAR_H4,
        SHAPE_BAR_V4,
        SHAPE_L3,
        SHAPE_L4,
        SHAPE_SINGLE,
        SHAPE_DOMINO_H,
        SHAPE_DOMINO_V,
    ]
    water = _place_formations(
        rng,
        size,
        shapes,
        grid_step=2,
        jitter=1,
        min_gap=1,
        edge_bias=0.6,
    )
    return water, _pick_horse(rng, size, water)


def _strategy_dense_scattered(rng: Prng, size: int) -> tuple[set[int], int]:
    """Denser scattering with smaller gaps — more water coverage."""
    shapes = [
        SHAPE_SINGLE,
        SHAPE_DOMINO_H,
        SHAPE_DOMINO_V,
        SHAPE_BLOCK_2x2,
        SHAPE_BAR_H3,
        SHAPE_BAR_V3,
        SHAPE_L3,
        SHAPE_T4,
    ]
    water = _place_formations(
        rng,
        size,
        shapes,
        grid_step=2,
        jitter=1,
        min_gap=1,
        edge_bias=0.15,
    )
    return water, _pick_horse(rng, size, water)


STRATEGIES = {
    "scattered_blocks": _strategy_scattered_blocks,
    "scattered_bars": _strategy_scattered_bars,
    "scattered_mixed": _strategy_scattered_mixed,
    "edge_heavy": _strategy_edge_heavy,
    "dense_scattered": _strategy_dense_scattered,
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
    strategy: str = "scattered_mixed",
) -> EnclosureGrid:
    """Generate a certified v2 enclosure board."""
    return generate_v2_with_report(seed, size=size, strategy=strategy)[0]


def generate_v2_with_report(
    seed: int,
    *,
    size: int = _SIZE_10,
    strategy: str = "scattered_mixed",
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
