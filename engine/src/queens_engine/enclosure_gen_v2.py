"""Experimental v2 generation: mutation-based from enclose.horse reference boards.

Uses owner-provided reference boards as templates and creates certified
mutations. Every mutation is certified by the CP-SAT solver before acceptance.

Reference boards (extracted from owner screenshots, power-ups treated as grass):
- Image 1: 15x15, 8 walls, 37% water, optimal=65, solve=21s
- Image 2: 15x15, 9 walls, 43% water, optimal=62, solve=0s
- Image 3: 12x12, 12 walls, 28% water, optimal=61, solve=4s
- Image 4: 16x16, 12 walls, 45% water, optimal=111, solve=0.4s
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
MAX_ATTEMPTS = 32
MIN_SCORE_FRACTION = 0.15

_SIZE_12 = 12
_SIZE_15 = 15
_SIZE_16 = 16

BUDGET_RANGES: dict[int, tuple[int, int]] = {
    12: (8, 12),
    15: (8, 12),
    16: (10, 14),
}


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


# Reference board templates as grid strings.
# ~ = water, . = grass, H = horse, P/? = power-up/unknown (treated as grass)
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


def _mutate_water(
    rng: Prng,
    size: int,
    water: set[int],
    horse: int,
    *,
    move_prob: float,
    add_prob: float,
    remove_prob: float,
) -> set[int]:
    """Create a mutation of the water layout."""
    result = set(water)
    cell_count = size * size

    # Remove some water cells
    to_remove = [c for c in result if c != horse and rng.below(100) < int(remove_prob * 100)]
    for c in to_remove:
        result.discard(c)

    # Move some water cells to nearby empty positions
    to_move = [c for c in result if c != horse and rng.below(100) < int(move_prob * 100)]
    for c in to_move:
        result.discard(c)
        r, col = divmod(c, size)
        candidates: list[int] = []
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                nr, nc = r + dr, col + dc
                if 0 <= nr < size and 0 <= nc < size:
                    nc_cell = nr * size + nc
                    if nc_cell not in result and nc_cell != horse:
                        candidates.append(nc_cell)
        if candidates:
            result.add(candidates[rng.below(len(candidates))])
        else:
            result.add(c)

    # Add some new water cells
    for c in range(cell_count):
        if c not in result and c != horse and rng.below(100) < int(add_prob * 100):
            result.add(c)

    result.discard(horse)
    return result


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


# Mutation strategies: different probabilities for variety.
MUTATION_STRATEGIES: dict[str, dict[str, float | int]] = {
    "light_mutation": {
        "move_prob": 0.05,
        "add_prob": 0.02,
        "remove_prob": 0.02,
        "budget_delta": 0,
    },
    "medium_mutation": {
        "move_prob": 0.15,
        "add_prob": 0.05,
        "remove_prob": 0.05,
        "budget_delta": 0,
    },
    "heavy_mutation": {
        "move_prob": 0.30,
        "add_prob": 0.10,
        "remove_prob": 0.10,
        "budget_delta": 0,
    },
    "budget_tight": {
        "move_prob": 0.10,
        "add_prob": 0.03,
        "remove_prob": 0.03,
        "budget_delta": -2,
    },
    "budget_loose": {
        "move_prob": 0.10,
        "add_prob": 0.03,
        "remove_prob": 0.03,
        "budget_delta": 2,
    },
}

STRATEGIES = list(MUTATION_STRATEGIES.keys())

# Pre-parse templates
_PARSED_TEMPLATES: list[tuple[int, set[int], int, int, str]] = []
for _name, _grid_lines, _budget in REFERENCE_GRIDS:
    _size, _water, _horse = parse_template(_grid_lines)
    _PARSED_TEMPLATES.append((_size, _water, _horse, _budget, _name))


def generate_v2(
    seed: int,
    *,
    size: int = _SIZE_12,
    strategy: str = "medium_mutation",
) -> EnclosureGrid:
    """Generate a certified v2 enclosure board."""
    return generate_v2_with_report(seed, size=size, strategy=strategy)[0]


def generate_v2_with_report(
    seed: int,
    *,
    size: int = _SIZE_12,
    strategy: str = "medium_mutation",
) -> tuple[EnclosureGrid, V2GenerationReport]:
    """Generate a v2 board with full quality diagnostics."""
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")
    if strategy not in MUTATION_STRATEGIES:
        raise ValueError(f"strategy must be one of {STRATEGIES}")

    params = MUTATION_STRATEGIES[strategy]
    move_prob = float(params["move_prob"])
    add_prob = float(params["add_prob"])
    remove_prob = float(params["remove_prob"])
    budget_delta = int(params["budget_delta"])

    # Filter templates by requested size
    template_indices = [i for i, t in enumerate(_PARSED_TEMPLATES) if t[0] == size]
    if not template_indices:
        template_indices = list(range(len(_PARSED_TEMPLATES)))

    rng = Prng(seed)
    rejected: Counter[str] = Counter()

    for attempt in range(1, MAX_ATTEMPTS + 1):
        template_idx = template_indices[rng.below(len(template_indices))]
        t_size, t_water, _t_horse, t_budget, _t_name = _PARSED_TEMPLATES[template_idx]

        water = _mutate_water(
            rng,
            t_size,
            t_water,
            _t_horse,
            move_prob=move_prob,
            add_prob=add_prob,
            remove_prob=remove_prob,
        )
        horse = _pick_horse(rng, t_size, water)
        water.discard(horse)

        min_budget, max_budget = BUDGET_RANGES.get(t_size, (6, 14))
        budget = max(min_budget, min(max_budget, t_budget + budget_delta))
        grid = EnclosureGrid(t_size, tuple(sorted(water)), horse, budget)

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

        min_score = int(grid.size * grid.size * MIN_SCORE_FRACTION)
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
            size=grid.size,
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
