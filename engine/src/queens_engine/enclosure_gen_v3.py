"""Experimental v3 generation: strategic mechanic placement on v2 terrain.

Builds on the quality-filtered v2 terrain generators and adds deliberately
placed mechanics (bonus tiles, penalty tiles, portal pairs) verified to
change optimal strategy — not merely offset the score. Every accepted board
is fully certified by CP-SAT with a replayed witness.

Mechanic placement principles:
- Bonuses encourage worthwhile detours: placed where the base optimal excludes the cell
  but a different wall allocation could include it profitably.
- Penalties create exclusion decisions: placed where the base optimal
  includes the cell, forcing a trade-off between area and score.
- Portals introduce remote opportunities or escape risks: placed between
  distant land cells that connect otherwise separate regions.

A mechanic is rejected as decorative when replaying the alternate-rules
optimal witness under the mechanic's rules yields no regret (the score is
unchanged or the same enclosure remains optimal).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace
from typing import Literal

from .enclosure import EnclosureGrid, Mechanics, evaluate, neighbours
from .enclosure_gen import EnclosureGenerationError, structure_diagnostics
from .enclosure_gen_v2 import GENERATORS, MAX_ATTEMPTS
from .enclosure_solver import InconclusiveResult, OptimalResult, solve_optimal
from .prng import Prng

GENERATOR_VERSION = 3

# v3 extends v2 size support to 14, 15 and 16 in addition to 12.
V3_SIZES = (12, 14, 15, 16)

BUDGET_RANGES_V3: dict[int, tuple[int, int]] = {
    12: (8, 14),
    14: (10, 16),
    15: (10, 18),
    16: (12, 20),
}

# Quality filter thresholds inherited from v2, with greedy gap raised to
# match the upper reference range per the v2 recommendation.
MIN_INITIAL_REACHABLE_PCT = 0.75
MIN_BUDGET_UTILIZATION_PCT = 0.75
MIN_GREEDY_GAP = 8
MIN_WATER_COMPONENTS = 12
MIN_OPTIMAL_SCORE_PCT = 0.20
MAX_OPTIMAL_SCORE_PCT = 0.80

# Mechanic influence thresholds.
MIN_BONUS_REGRET = 3  # Replaying the no-bonus witness must lose at least this much.
MIN_PENALTY_REGRET = 3  # Replaying the no-penalty witness must lose at least this much.
MIN_PORTAL_REACH_DELTA = 4  # Portal must change reachable count by at least this much.

MechanicCategory = Literal["classic", "bonus", "penalty", "bonus_penalty", "portal", "all"]


class EnclosureV3GenerationError(EnclosureGenerationError):
    pass


def _pick_horse(rng: Prng, size: int, water: set[int]) -> int:
    """Pick a horse position on open grass (mirrors v2 helper)."""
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
    """Count grass regions fully surrounded by water (mirrors v2 helper)."""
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


@dataclass(frozen=True)
class MechanicInfluence:
    """Measured influence of a mechanic on optimal strategy."""

    category: str
    score_with: int
    score_without: int
    regret: int  # Score lost by replaying the without-mechanic witness under with-mechanic rules.
    walls_changed: bool
    reachable_delta: int
    escape_changed: bool


@dataclass(frozen=True)
class V3GenerationReport:
    attempts: int
    rejections: dict[str, int]
    category: str
    strategy: str
    size: int
    seed: int
    best_bound: int
    greedy_score: int | None  # None when greedy finds no feasible enclosure.
    greedy_gap: int | None
    water_cells: int
    water_components: int
    bottlenecks: int
    enclosed_pockets: int
    initial_reachable_pct: float
    budget_utilization_pct: float
    optimal_score_pct: float
    deterministic_time: float
    branches: int
    influences: tuple[MechanicInfluence, ...]
    mechanics: dict[str, object] | None


def weighted_greedy_diagnostics(  # noqa: PLR0912
    grid: EnclosureGrid,
) -> tuple[int | None, tuple[int, ...], int]:
    """Portal-aware greedy expansion with signed scoring.

    Returns (best_score, feasible_scores, plateau_count). best_score is None
    when no feasible enclosure exists — distinct from a valid score of zero.
    Portal endpoints are treated as protected (never wallable) and forced
    traversal (reaching one reaches both). Boundary escape is detected.
    """
    region = {grid.horse}
    portal = set(grid.portal)
    scores: list[int] = []
    plateau = 0

    while True:
        # Compute frontier: cells adjacent to region via ordinary or portal edges.
        frontier: set[int] = set()
        for cell in region:
            for n in grid.adjacent(cell):
                if n not in region and n not in grid.water:
                    frontier.add(n)

        # Portal endpoints in the frontier are forced: they cannot be walled.
        # Remove them from the wallable frontier and add them to the region.
        forced = frontier & portal
        if forced:
            region |= forced
            continue

        wallable = frontier - portal

        # Try to enclose: wall everything on the frontier.
        if len(wallable) <= grid.wall_budget:
            result = evaluate(grid, tuple(sorted(wallable)))
            if not result.escaped:
                scores.append(result.score)

        # Find the best single-cell expansion.
        choices: list[tuple[int, int]] = []
        for cell in sorted(wallable):
            row, col = divmod(cell, grid.size)
            if row in (0, grid.size - 1) or col in (0, grid.size - 1):
                continue  # Expanding to a boundary cell means escape.
            expanded = region | {cell}
            # Recompute frontier after expansion, accounting for portals.
            new_frontier: set[int] = set()
            for c in expanded:
                for n in grid.adjacent(c):
                    if n not in expanded and n not in grid.water:
                        new_frontier.add(n)
            new_forced = new_frontier & portal
            new_wallable = new_frontier - portal - new_forced
            effective_cost = len(new_wallable)
            if effective_cost <= grid.wall_budget:
                choices.append((effective_cost, cell))

        if not choices:
            break
        best = min(choices)[0]
        plateau += sum(cost == best for cost, _ in choices) - 1
        region.add(min(choices)[1])

    return (max(scores) if scores else None), tuple(sorted(set(scores))), plateau


def _solve_or_none(grid: EnclosureGrid) -> OptimalResult | None:
    """Solve and return the optimal result, or None if inconclusive/infeasible."""
    result = solve_optimal(grid)
    return result if isinstance(result, OptimalResult) else None


def _measure_influence(
    grid_with: EnclosureGrid,
    with_result: OptimalResult,
    grid_without: EnclosureGrid,
    without_result: OptimalResult,
    category: str,
) -> MechanicInfluence | None:
    """Measure whether mechanics change optimal strategy, not just score.

    Both results must be pre-computed. Returns None when the mechanics are
    decorative (no regret, no escape change, no meaningful reachable delta).
    For combined categories, any single significant influence suffices.
    """
    # Replay the without-mechanic witness under with-mechanic rules.
    # Filter out walls that are on newly-protected portal endpoints.
    protected = set(grid_with.portal)
    replayable_walls = tuple(w for w in without_result.walls if w not in protected)
    try:
        replay = evaluate(grid_with, replayable_walls)
        regret = with_result.score - replay.score if not replay.escaped else with_result.score
    except ValueError:
        # Witness incompatible with new mechanics (e.g., wall on protected cell).
        regret = with_result.score  # Maximum regret: old strategy is invalid.

    with_eval = evaluate(grid_with, with_result.walls)
    without_eval = evaluate(grid_without, without_result.walls)

    reachable_delta = abs(len(with_eval.reachable) - len(without_eval.reachable))
    escape_changed = with_eval.escaped != without_eval.escaped
    walls_changed = set(with_result.walls) != set(without_result.walls)

    influence = MechanicInfluence(
        category=category,
        score_with=with_result.score,
        score_without=without_result.score,
        regret=regret,
        walls_changed=walls_changed,
        reachable_delta=reachable_delta,
        escape_changed=escape_changed,
    )

    # Decorative check based on which mechanics are present.
    has_bonus = category in ("bonus", "bonus_penalty", "all")
    has_penalty = category in ("penalty", "bonus_penalty", "all")
    has_portal = category in ("portal", "all")

    significant = escape_changed
    if has_bonus and regret >= MIN_BONUS_REGRET:
        significant = True
    if has_penalty and regret >= MIN_PENALTY_REGRET:
        significant = True
    if has_portal and reachable_delta >= MIN_PORTAL_REACH_DELTA:
        significant = True

    return influence if significant else None


def _pick_bonus_cell(
    grid: EnclosureGrid,
    base_result: OptimalResult,
    rng: Prng,
    exclude: set[int],
) -> tuple[int, int] | None:
    """Pick a single bonus cell using heuristics (no solving).

    Prefer cells adjacent to the base reachable region but not in it,
    where including the cell would require wall changes (a detour).
    """
    base_eval = evaluate(grid, base_result.walls)
    base_reachable = set(base_eval.reachable)
    water = set(grid.water)

    candidates: list[int] = []
    for cell in range(grid.cell_count):
        if cell in water or cell == grid.horse or cell in base_reachable or cell in exclude:
            continue
        if not any(n in base_reachable for n in neighbours(grid.size, cell)):
            continue
        row, col = divmod(cell, grid.size)
        if row in (0, grid.size - 1) or col in (0, grid.size - 1):
            continue
        candidates.append(cell)

    if not candidates:
        return None
    cell = candidates[rng.below(len(candidates))]
    delta = (3, 5)[rng.below(2)]
    return (cell, delta)


def _pick_penalty_cell(
    grid: EnclosureGrid,
    base_result: OptimalResult,
    rng: Prng,
    exclude: set[int],
) -> tuple[int, int] | None:
    """Pick a single penalty cell using heuristics (no solving).

    Prefer cells in the base reachable region that have many reachable
    neighbors (expensive to exclude, creating a real trade-off).
    """
    base_eval = evaluate(grid, base_result.walls)
    base_reachable = set(base_eval.reachable)

    candidates: list[int] = []
    for cell in sorted(base_reachable):
        if cell == grid.horse or cell in exclude:
            continue
        row, col = divmod(cell, grid.size)
        if row in (0, grid.size - 1) or col in (0, grid.size - 1):
            continue
        candidates.append(cell)

    if not candidates:
        return None
    cell = candidates[rng.below(len(candidates))]
    delta = (-3, -5)[rng.below(2)]
    return (cell, delta)


def _pick_portal_pair(
    grid: EnclosureGrid,
    base_result: OptimalResult,
    rng: Prng,
    exclude: set[int],
) -> tuple[int, int] | None:
    """Pick a single portal pair using heuristics (no solving).

    Prefer pairs where one endpoint is in the base reachable region and
    the other is outside it, connecting a remote opportunity.
    """
    base_eval = evaluate(grid, base_result.walls)
    base_reachable = set(base_eval.reachable)
    water = set(grid.water)

    inside = [c for c in sorted(base_reachable) if c != grid.horse and c not in exclude]
    outside = [
        c
        for c in range(grid.cell_count)
        if c not in water and c != grid.horse and c not in base_reachable and c not in exclude
    ]

    # Filter to non-boundary cells.
    def interior(c: int) -> bool:
        row, col = divmod(c, grid.size)
        return row not in (0, grid.size - 1) and col not in (0, grid.size - 1)

    inside = [c for c in inside if interior(c)]
    outside = [c for c in outside if interior(c)]

    pairs: list[tuple[int, int]] = []
    for a in inside:
        for b in outside:
            row_a, col_a = divmod(a, grid.size)
            row_b, col_b = divmod(b, grid.size)
            if abs(row_a - row_b) + abs(col_a - col_b) <= 1:
                continue
            pairs.append((min(a, b), max(a, b)))

    if not pairs:
        return None
    return pairs[rng.below(len(pairs))]


def _try_place_mechanics(
    grid: EnclosureGrid,
    base_result: OptimalResult,
    category: MechanicCategory,
    rng: Prng,
) -> EnclosureGrid | None:
    """Place mechanics using heuristics without solving.

    Returns the grid with mechanics placed, or None if no suitable candidate
    exists. Influence verification is done separately by the caller after
    certification, keeping generation fast.
    """
    tiles: list[tuple[int, int]] = []
    portal: tuple[int, ...] = ()
    used: set[int] = set()

    if category in ("bonus", "bonus_penalty", "all"):
        pick = _pick_bonus_cell(grid, base_result, rng, used)
        if pick is None:
            return None
        tiles.append(pick)
        used.add(pick[0])

    if category in ("penalty", "bonus_penalty", "all"):
        pick = _pick_penalty_cell(grid, base_result, rng, used)
        if pick is None:
            return None
        tiles.append(pick)
        used.add(pick[0])

    if category in ("portal", "all"):
        pick = _pick_portal_pair(grid, base_result, rng, used)
        if pick is None:
            return None
        portal = pick
        used.update(pick)

    if not tiles and not portal:
        return None

    mechanics = Mechanics(2, tuple(sorted(tiles)), portal)
    return replace(grid, mechanics=mechanics)


def verify_mechanic_influence(  # noqa: PLR0911
    grid_with: EnclosureGrid,
    result_with: OptimalResult,
    category: MechanicCategory,
) -> tuple[MechanicInfluence, ...] | None:
    """Verify each mechanic individually influences optimal strategy.

    For combined categories, solves intermediate grids (removing one mechanic
    at a time) to isolate each mechanic's influence. Returns None if any
    mechanic is decorative. This is expensive and intended as a post-filter
    on certified boards, not during generation.
    """
    influences: list[MechanicInfluence] = []
    mechanics = grid_with.mechanics
    if mechanics is None:
        return ()

    tiles = list(mechanics.tiles)
    portal = mechanics.portal

    # Measure bonus influence: compare full mechanics vs without bonuses.
    if category in ("bonus", "bonus_penalty", "all") and any(d > 0 for _, d in tiles):
        other_tiles = tuple((c, d) for c, d in tiles if d <= 0)
        without_mechanics = Mechanics(2, other_tiles, portal) if other_tiles or portal else None
        without_grid = replace(grid_with, mechanics=without_mechanics)
        without_result = _solve_or_none(without_grid)
        if without_result is None:
            return None
        inf = _measure_influence(grid_with, result_with, without_grid, without_result, "bonus")
        if inf is None:
            return None
        influences.append(inf)

    # Measure penalty influence: compare full mechanics vs without penalties.
    if category in ("penalty", "bonus_penalty", "all") and any(d < 0 for _, d in tiles):
        other_tiles = tuple((c, d) for c, d in tiles if d >= 0)
        without_mechanics = Mechanics(2, other_tiles, portal) if other_tiles or portal else None
        without_grid = replace(grid_with, mechanics=without_mechanics)
        without_result = _solve_or_none(without_grid)
        if without_result is None:
            return None
        inf = _measure_influence(grid_with, result_with, without_grid, without_result, "penalty")
        if inf is None:
            return None
        influences.append(inf)

    # Measure portal influence: compare full mechanics vs without portal.
    if category in ("portal", "all") and portal:
        without_mechanics = Mechanics(2, tuple(tiles), ()) if tiles else None
        without_grid = replace(grid_with, mechanics=without_mechanics)
        without_result = _solve_or_none(without_grid)
        if without_result is None:
            return None
        inf = _measure_influence(grid_with, result_with, without_grid, without_result, "portal")
        if inf is None:
            return None
        influences.append(inf)

    return tuple(influences)


def generate_v3(
    seed: int,
    *,
    size: int = 12,
    strategy: str = "fragmented_grid",
    category: MechanicCategory = "classic",
) -> EnclosureGrid:
    """Generate a certified v3 enclosure board."""
    return generate_v3_with_report(seed, size=size, strategy=strategy, category=category)[0]


def generate_v3_with_report(  # noqa: PLR0912, PLR0915
    seed: int,
    *,
    size: int = 12,
    strategy: str = "fragmented_grid",
    category: MechanicCategory = "classic",
    verify_influence: bool = True,
) -> tuple[EnclosureGrid, V3GenerationReport]:
    """Generate a v3 board with deliberate mechanic placement and full diagnostics.

    When verify_influence is True (default), each mechanic's influence on
    optimal strategy is verified by solving alternate-rules variants. This
    is expensive; disable for fast bulk generation and verify separately.
    """
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")
    if size not in V3_SIZES:
        raise ValueError(f"size must be one of {V3_SIZES}")
    if strategy not in GENERATORS:
        raise ValueError(f"strategy must be one of {list(GENERATORS)}")
    if category not in ("classic", "bonus", "penalty", "bonus_penalty", "portal", "all"):
        raise ValueError(f"invalid category: {category}")

    generator = GENERATORS[strategy]
    rng = Prng(seed)
    rejected: Counter[str] = Counter()
    min_budget, max_budget = BUDGET_RANGES_V3[size]

    for attempt in range(1, MAX_ATTEMPTS + 1):
        density_pct = 20 + rng.below(20)
        water = generator(rng, size, density_pct)
        horse = _pick_horse(rng, size, water)
        water.discard(horse)

        if not water:
            rejected["no_water"] += 1
            continue

        budget = min_budget + rng.below(max_budget - min_budget + 1)
        base_grid = EnclosureGrid(size, tuple(sorted(water)), horse, budget)

        # Filter 1: horse must be able to escape initially.
        initial = evaluate(base_grid, ())
        if not initial.escaped:
            rejected["initially_enclosed"] += 1
            continue

        # Filter 2: initial reachable must be high.
        land_count = size * size - len(water)
        initial_reachable_pct = len(initial.reachable) / land_count
        if initial_reachable_pct < MIN_INITIAL_REACHABLE_PCT:
            rejected["low_initial_reachable"] += 1
            continue

        # Filter 3: water must be fragmented.
        components, bottlenecks = structure_diagnostics(base_grid)
        if components < MIN_WATER_COMPONENTS:
            rejected["low_water_components"] += 1
            continue

        # Solve base grid once for mechanic placement and influence verification.
        base_result: OptimalResult | None = None
        if category != "classic":
            base_result = _solve_or_none(base_grid)
            if base_result is None:
                rejected["inconclusive"] += 1
                continue

        # Place mechanics if category requires them.
        influences: tuple[MechanicInfluence, ...] = ()
        if category == "classic":
            final_grid = base_grid
        else:
            assert base_result is not None
            placed_grid = _try_place_mechanics(base_grid, base_result, category, rng)
            if placed_grid is None:
                rejected["no_mechanic_candidate"] += 1
                continue
            final_grid = placed_grid

        # Solve the final grid.
        result = solve_optimal(final_grid)
        if isinstance(result, InconclusiveResult):
            rejected["inconclusive"] += 1
            continue
        if not isinstance(result, OptimalResult):
            rejected["infeasible"] += 1
            continue

        # Verify mechanic influence if requested.
        if category != "classic" and verify_influence:
            verified = verify_mechanic_influence(final_grid, result, category)
            if verified is None:
                rejected["decorative_mechanics"] += 1
                continue
            influences = verified

        # Filter 4: budget utilization must be high.
        walls_used = len(result.walls)
        budget_utilization_pct = walls_used / budget
        if budget_utilization_pct < MIN_BUDGET_UTILIZATION_PCT:
            rejected["low_budget_utilization"] += 1
            continue

        # Filter 5: optimal score must be in a meaningful range.
        # For weighted scores, use reachable area for the percentage check.
        final_eval = evaluate(final_grid, result.walls)
        area_pct = len(final_eval.reachable) / land_count
        if not (MIN_OPTIMAL_SCORE_PCT <= area_pct <= MAX_OPTIMAL_SCORE_PCT):
            rejected["score_out_of_range"] += 1
            continue

        # Filter 6: greedy gap must be meaningful.
        greedy_score, _scores, _plateau = weighted_greedy_diagnostics(final_grid)
        if greedy_score is None:
            rejected["no_greedy_solution"] += 1
            continue
        greedy_gap = result.score - greedy_score
        if greedy_gap < MIN_GREEDY_GAP:
            rejected["low_greedy_gap"] += 1
            continue

        pockets = _count_enclosed_pockets(final_grid)
        mechanics_dict: dict[str, object] | None = None
        if final_grid.mechanics is not None:
            mechanics_dict = {
                "version": final_grid.mechanics.version,
                "tiles": [list(t) for t in final_grid.mechanics.tiles],
                "portal": list(final_grid.mechanics.portal),
            }

        report = V3GenerationReport(
            attempts=attempt,
            rejections=dict(sorted(rejected.items())),
            category=category,
            strategy=strategy,
            size=size,
            seed=seed,
            best_bound=result.best_bound,
            greedy_score=greedy_score,
            greedy_gap=greedy_gap,
            water_cells=len(final_grid.water),
            water_components=components,
            bottlenecks=bottlenecks,
            enclosed_pockets=pockets,
            initial_reachable_pct=initial_reachable_pct,
            budget_utilization_pct=budget_utilization_pct,
            optimal_score_pct=area_pct,
            deterministic_time=result.deterministic_time,
            branches=result.branches,
            influences=influences,
            mechanics=mechanics_dict,
        )
        return replace(final_grid, optimal_score=result.score), report

    raise EnclosureV3GenerationError(dict(sorted(rejected.items())))


__all__ = [
    "BUDGET_RANGES_V3",
    "GENERATOR_VERSION",
    "V3_SIZES",
    "EnclosureV3GenerationError",
    "MechanicCategory",
    "MechanicInfluence",
    "V3GenerationReport",
    "generate_v3",
    "generate_v3_with_report",
    "verify_mechanic_influence",
    "weighted_greedy_diagnostics",
]
