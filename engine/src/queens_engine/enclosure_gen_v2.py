"""Experimental v2 generation: quality-filtered maze boards.

Generates boards from scratch using a fragmented water pattern inspired by
enclose.horse reference boards, then applies strict quality filters derived
from analysis of those references:

Reference board metrics (from owner screenshots):
- Initial reachable: 56-100% of land cells
- Budget utilization: 89-100% (optimal uses most/all walls)
- Optimal score: 46-79% of land cells
- Greedy gap: 0-43
- Water components: 17-47
- Bottlenecks: 39-110

Acceptance filters ensure generated boards share these properties:
- Initial reachable >= 75% of land (horse can reach most grass)
- Budget utilization >= 75% (walls matter, water doesn't do the work)
- Greedy gap >= 8 (strategic depth)
- Water components >= 12 (fragmented, maze-like)
- Optimal score 25-75% of land (meaningful but not trivial)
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
MAX_ATTEMPTS = 128

# Quality filter thresholds (derived from reference board analysis).
MIN_INITIAL_REACHABLE_PCT = 0.75
MIN_BUDGET_UTILIZATION_PCT = 0.75
MIN_GREEDY_GAP = 8
MIN_WATER_COMPONENTS = 12
MIN_OPTIMAL_SCORE_PCT = 0.25
MAX_OPTIMAL_SCORE_PCT = 0.75

_SIZE_10 = 10
_SIZE_12 = 12

BUDGET_RANGES: dict[int, tuple[int, int]] = {
    10: (6, 10),
    12: (8, 12),
}


# Reference board templates extracted from owner screenshots.
# Used for testing and as the quality benchmark. Power-ups treated as grass.
REFERENCE_GRIDS: list[tuple[str, list[str], int]] = [
    (
        "reference_1",
        [
            ".~~~~.~........",
            "......~..~~~~..",
            ".....P~........",
            "~.~~~~~~.~~~.~.",
            "~......~.....~.",
            "~.~..~.~.~~~~~.",
            "~.~..~.........",
            "~.~..~.H.~~~.~.",
            ".....~...~...~.",
            "~~~~.~.~~~.~.~.",
            "..........?~...",
            "~.~~~~~~~~.~.~.",
            "~.....~......~.",
            "~.~~~.~.~~~~.~.",
            "~.....~........",
        ],
        8,
    ),
    (
        "reference_2",
        [
            "~~..~~.~~~~..~~",
            "~..~.......~..~",
            "..~..~~.~~..~..",
            "....~...~.~....",
            "~~.~..~~~..~.~~",
            "..~..~...~..~.~",
            "~...~..~..~.~..",
            "~~~.~.~H~.~..~~",
            "~~~.~...~.~.~.~",
            "..~..~~~..~.~.~",
            ".~.~.....~..~.~",
            "~...~~~~~..~..~",
            ".~........~..~.",
            "~.~...~..~.~~.~",
            "~~.~.~..~....~~",
        ],
        9,
    ),
    (
        "reference_3",
        [
            "~.~.~.~.~.~~",
            "...~.......~",
            "~..~........",
            "..~~~..~~~.~",
            "~H.~........",
            "...........~",
            "~...........",
            "..~.~....~.~",
            "~..~....~...",
            "..~.~..~P..~",
            "~...........",
            "~~.~.~.~.~.~",
        ],
        12,
    ),
    (
        "reference_4",
        [
            "~~~.~~~.~~.~.~~~",
            "~..P.......~...~",
            "~.~~~~.~.~.~.~..",
            "...~...~.~..~~.~",
            "~~.~.~~~.~~~.~.~",
            "~..~.........P..",
            "..~~~.~~.~~.~~.~",
            "~......~.~.....~",
            "~~.~~~..H..~~~..",
            ".......~.~.....~",
            "~.~~~.~~.~~.~~~~",
            "~..........P....",
            "..~.~~~~.~~~.~.~",
            "~.~~..P~.~..~~.~",
            "~....~.....~...~",
            "~~~~.~~~~.~~.~~~",
        ],
        12,
    ),
]


def parse_template(grid_lines: list[str]) -> tuple[int, set[int], int]:
    """Parse a grid string list into (size, water_cells, horse_cell)."""
    size = len(grid_lines)
    water: set[int] = set()
    horse = 0
    for row, line in enumerate(grid_lines):
        for col, char in enumerate(line):
            cell = row * size + col
            if char == "~":
                water.add(cell)
            elif char == "H":
                horse = cell
    return size, water, horse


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
    initial_reachable_pct: float
    budget_utilization_pct: float
    optimal_score_pct: float


def _generate_fragmented_water(rng: Prng, size: int, density_pct: int) -> set[int]:  # noqa: PLR0912
    """Generate fragmented water on a rough grid.

    Places water at grid points with some probability, keeping most cells
    isolated (no orthogonal neighbors) to maximize component count. Allows
    occasional intentional pairs and short bars.
    """
    water: set[int] = set()
    grid_step = 2

    for row in range(0, size, grid_step):
        for col in range(0, size, grid_step):
            if rng.below(100) >= density_pct:
                continue

            cell = row * size + col
            water.add(cell)

            # Low chance of extending to a neighbor (keeps components small)
            ext = rng.below(20)
            if ext < 2 and col + 1 < size:  # noqa: PLR2004
                water.add(row * size + col + 1)
            elif ext < 4 and row + 1 < size:  # noqa: PLR2004
                water.add((row + 1) * size + col)

    # Offset grid for variety
    for row in range(1, size, grid_step):
        for col in range(1, size, grid_step):
            if rng.below(100) >= density_pct // 2:
                continue
            cell = row * size + col
            # Only add if it won't merge with existing water
            has_water_neighbor = any(n in water for n in neighbours(size, cell))
            if not has_water_neighbor:
                water.add(cell)

    # Edge rows: higher density
    for col in range(size):
        if rng.below(100) < density_pct + 20:
            water.add(0 * size + col)
        if rng.below(100) < density_pct + 20:
            water.add((size - 1) * size + col)

    # Edge columns: higher density
    for row in range(1, size - 1):
        if rng.below(100) < density_pct + 10:
            water.add(row * size + 0)
        if rng.below(100) < density_pct + 10:
            water.add(row * size + size - 1)

    return water


def _generate_scattered_bars(rng: Prng, size: int, density_pct: int) -> set[int]:
    """Generate scattered short bars (3-5 cells) with gaps between them."""
    water: set[int] = set()
    bar_count = max(3, size * density_pct // 30)

    for _ in range(bar_count):
        horizontal = rng.below(2) == 0
        length = 3 + rng.below(3)  # 3-5 cells

        if horizontal:
            row = rng.below(size)
            col = rng.below(max(1, size - length))
            for dc in range(length):
                water.add(row * size + col + dc)
        else:
            row = rng.below(max(1, size - length))
            col = rng.below(size)
            for dr in range(length):
                water.add((row + dr) * size + col)

    # Add scattered singles
    for row in range(size):
        for col in range(size):
            cell = row * size + col
            if cell in water:
                continue
            if rng.below(100) < density_pct // 3:
                has_water_neighbor = any(n in water for n in neighbours(size, cell))
                if not has_water_neighbor:
                    water.add(cell)

    return water


def _generate_checkerboard(rng: Prng, size: int, density_pct: int) -> set[int]:
    """Generate a checkerboard-like pattern with jitter."""
    water: set[int] = set()

    for row in range(size):
        for col in range(size):
            # Base checkerboard: water on even squares
            is_even = (row + col) % 2 == 0
            threshold = density_pct + 20 if is_even else density_pct - 20
            threshold = max(5, min(95, threshold))

            if rng.below(100) < threshold:
                water.add(row * size + col)

    return water


def _pick_horse(rng: Prng, size: int, water: set[int]) -> int:
    """Pick a horse position on open grass."""
    land = [c for c in range(size * size) if c not in water]
    if not land:
        return 0
    min_land_neighbors = 2
    spacious = [
        c
        for c in land
        if sum(1 for n in neighbours(size, c) if n not in water) >= min_land_neighbors
    ]
    pool = spacious if spacious else land
    return pool[rng.below(len(pool))]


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


GENERATORS = {
    "fragmented_grid": _generate_fragmented_water,
    "scattered_bars": _generate_scattered_bars,
    "checkerboard": _generate_checkerboard,
}

STRATEGIES = list(GENERATORS.keys())


def generate_v2(
    seed: int,
    *,
    size: int = _SIZE_12,
    strategy: str = "fragmented_grid",
) -> EnclosureGrid:
    """Generate a certified v2 enclosure board."""
    return generate_v2_with_report(seed, size=size, strategy=strategy)[0]


def generate_v2_with_report(  # noqa: PLR0912, PLR0915
    seed: int,
    *,
    size: int = _SIZE_12,
    strategy: str = "fragmented_grid",
) -> tuple[EnclosureGrid, V2GenerationReport]:
    """Generate a v2 board with full quality diagnostics and strict filtering."""
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")
    if size not in BUDGET_RANGES:
        raise ValueError(f"size must be one of {sorted(BUDGET_RANGES)}")
    if strategy not in GENERATORS:
        raise ValueError(f"strategy must be one of {STRATEGIES}")

    generator = GENERATORS[strategy]
    rng = Prng(seed)
    rejected: Counter[str] = Counter()
    min_budget, max_budget = BUDGET_RANGES[size]

    for attempt in range(1, MAX_ATTEMPTS + 1):
        density_pct = 20 + rng.below(20)  # 20-39%
        water = generator(rng, size, density_pct)
        horse = _pick_horse(rng, size, water)
        water.discard(horse)

        if not water:
            rejected["no_water"] += 1
            continue

        budget = min_budget + rng.below(max_budget - min_budget + 1)
        grid = EnclosureGrid(size, tuple(sorted(water)), horse, budget)

        # Filter 1: horse must be able to escape initially
        initial = evaluate(grid, ())
        if not initial.escaped:
            rejected["initially_enclosed"] += 1
            continue

        # Filter 2: initial reachable must be high (no large disconnected pockets)
        land_count = size * size - len(water)
        initial_reachable_pct = len(initial.reachable) / land_count
        if initial_reachable_pct < MIN_INITIAL_REACHABLE_PCT:
            rejected["low_initial_reachable"] += 1
            continue

        # Solve
        result = solve_optimal(grid)
        if isinstance(result, InconclusiveResult):
            rejected["inconclusive"] += 1
            continue
        if not isinstance(result, OptimalResult):
            rejected["infeasible"] += 1
            continue

        # Filter 3: budget utilization must be high (walls matter)
        walls_used = len(result.walls)
        budget_utilization_pct = walls_used / budget
        if budget_utilization_pct < MIN_BUDGET_UTILIZATION_PCT:
            rejected["low_budget_utilization"] += 1
            continue

        # Filter 4: optimal score must be in a meaningful range
        optimal_score_pct = result.score / land_count
        if not (MIN_OPTIMAL_SCORE_PCT <= optimal_score_pct <= MAX_OPTIMAL_SCORE_PCT):
            rejected["score_out_of_range"] += 1
            continue

        # Filter 5: greedy gap must be meaningful (strategic depth)
        greedy, scores, plateau = greedy_diagnostics(grid)
        greedy_gap = result.score - greedy
        if greedy_gap < MIN_GREEDY_GAP:
            rejected["low_greedy_gap"] += 1
            continue

        # Filter 6: water must be fragmented (maze-like)
        components, bottlenecks = structure_diagnostics(grid)
        if components < MIN_WATER_COMPONENTS:
            rejected["low_water_components"] += 1
            continue

        pockets = _count_enclosed_pockets(grid)
        report = V2GenerationReport(
            attempts=attempt,
            rejections=dict(sorted(rejected.items())),
            best_bound=result.best_bound,
            greedy_score=greedy,
            greedy_gap=greedy_gap,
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
            initial_reachable_pct=initial_reachable_pct,
            budget_utilization_pct=budget_utilization_pct,
            optimal_score_pct=optimal_score_pct,
        )
        return replace(grid, optimal_score=result.score), report

    raise EnclosureV2GenerationError(dict(sorted(rejected.items())))


__all__ = [
    "GENERATOR_VERSION",
    "REFERENCE_GRIDS",
    "STRATEGIES",
    "EnclosureV2GenerationError",
    "V2GenerationReport",
    "generate_v2",
    "generate_v2_with_report",
    "parse_template",
]
