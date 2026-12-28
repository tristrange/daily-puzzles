"""Experimental v5 generation: winding water + dual signed tiles.

Extends the approved v4 recipe with the follow-up direction from
enclosure-m44.md:
- Portal terrain beyond a straight water row/column (winding water path)
- Two signed tiles on the same board (same or mixed signs), each verified
  individually by solve-and-verify ablation

Every accepted board is certified by CP-SAT. Each tile's influence is proven
by solving without that tile and requiring a strict intermediate optimum,
matching v4's methodology. The second tile additionally requires the first
tile's influence to survive its presence.

This is an isolated experimental recipe. It is not wired into the rulebook,
schema, publisher, or app. Generator version 5 is reserved for future
activation pending owner review.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace

from .enclosure import EnclosureGrid, Mechanics, evaluate, neighbours
from .enclosure_gen import EnclosureGenerationError, structure_diagnostics
from .enclosure_gen_v2 import GENERATORS
from .enclosure_gen_v3 import V3_SIZES, weighted_greedy_diagnostics
from .enclosure_gen_v4 import (
    MIN_APPROACH,
    MIN_BEAM_GAP,
    MIN_CHANGED,
    MIN_COMPONENTS,
    MIN_GAP,
    MIN_GAIN,
    MIN_PORTAL_GAIN,
    POND_PERCENT,
    _distance,
    _reverse,
    beam,
)
from .enclosure_solver import OptimalResult, solve_optimal
from .prng import Prng

VERSION = 5
MAX_ATTEMPTS = 512
MAX_TILE_PROBES = 5
SOLVER_WORK = 0.18
# Per-tile changed-cells threshold is lower than v4's MIN_CHANGED because two
# tiles combine for the total strategic shift. The combined changed cells
# must still meet MIN_CHANGED.
MIN_TILE_CHANGED = 3

# Tile combination categories for v5
TILE_SETS = {
    "none": (),
    "dual_cherry": (5, 5),
    "dual_bee": (-5, -5),
    "cherry_bee": (5, -5),
    "bee_cherry": (-5, 5),
}


@dataclass(frozen=True)
class V5Report:
    grid: EnclosureGrid
    result: OptimalResult
    strategy: str
    tile_set: str
    winding: bool
    rejections: dict[str, int]
    beam_score: int
    greedy: int
    reverse: int
    tile_regrets: tuple[int, ...]
    portal_gain: int | None
    changed_cells: int
    attempts: int
    alternative: tuple[int, ...]


def _winding_water(rng: Prng, n: int, axis: int) -> set[int]:
    """Generate a meandering water path separating the board along `axis`.

    axis=0: path runs top-to-bottom (separates left from right)
    axis=1: path runs left-to-right (separates top from bottom)

    The path advances one cell per step along the primary axis, with a 35%
    chance of a sideways step first. Every step is 4-adjacent to the last,
    so the path is connected and spans edge to edge.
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
        if rng.below(100) < 35:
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


def _terrain(
    rng: Prng, n: int, portal: bool, strategy: str, winding: bool
) -> EnclosureGrid | None:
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
    if not interior:
        return None

    if portal and winding:
        assert side_map is not None
        interior = [c for c in interior if c in side_map]
        if not interior:
            return None

    horse = interior[0]

    if portal:
        if winding:
            assert side_map is not None

            def side(c: int) -> int:
                return side_map[c]

        else:

            def side(c: int) -> bool:
                return divmod(c, n)[axis] < cut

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


def _tile_candidates(
    grid: EnclosureGrid, result: OptimalResult, delta: int, exclude: set[int]
) -> list[int]:
    """Candidate cells for a tile of the given sign, matching v4's probe strategy."""
    inside = set(evaluate(grid, result.walls).reachable)
    if delta > 0:
        cells = result.walls
    else:
        cells = tuple(
            sorted(
                c
                for c in inside
                if grid.wall_allowed(c)
                and any(x in result.walls for x in grid.adjacent(c))
            )
        )
    return [
        c
        for c in cells
        if all(0 < x < grid.size - 1 for x in divmod(c, grid.size))
        and c not in exclude
        and c not in grid.portal
    ]


def _verify_tile_influence(
    grid: EnclosureGrid,
    result: OptimalResult,
    tile: tuple[int, int],
    base_result: OptimalResult,
) -> int | None:
    """Verify a tile's influence by ablation. Returns regret or None.

    For a cherry (+d): regret = W - N must be in [MIN_GAIN, d).
    For a bee (-d): regret = W - (N + d) must be in [MIN_GAIN, |d|).
    """
    cell, delta = tile
    other_tiles = tuple(t for t in grid.mechanics.tiles if t != tile) if grid.mechanics else ()
    portal = grid.portal

    if other_tiles or portal:
        ablation_grid = replace(grid, mechanics=Mechanics(2, other_tiles, portal))
    else:
        ablation_grid = replace(grid, mechanics=None)

    ablation_result = _solve(ablation_grid)
    if ablation_result is None:
        return None

    if delta > 0:
        regret = result.score - ablation_result.score
        if not MIN_GAIN <= regret < delta:
            return None
    else:
        regret = result.score - ablation_result.score - delta
        if not MIN_GAIN <= regret < abs(delta):
            return None

    return regret


def _place_two_tiles(
    grid: EnclosureGrid,
    base: OptimalResult,
    deltas: tuple[int, int],
    rng: Prng,
    rejected: Counter[str],
) -> tuple[EnclosureGrid, OptimalResult, tuple[int, int], int] | None:
    """Place two signed tiles with solve-and-verify for each.

    Tile 1 is placed and verified against the neutral base (v4 methodology).
    Tile 2 is placed and verified against the tile-1 board. Additionally,
    tile 1's influence is re-verified in the presence of tile 2 by ablation.
    """
    # Place tile 1
    candidates1 = _tile_candidates(grid, base, deltas[0], set())
    tile1_result: tuple[EnclosureGrid, OptimalResult, int, int] | None = None

    for cell in rng.shuffled(candidates1)[:MAX_TILE_PROBES]:
        weighted1 = replace(grid, mechanics=Mechanics(2, ((cell, deltas[0]),), grid.portal))
        result1 = _solve(weighted1)
        if result1 is None:
            rejected["tile1_unproved"] += 1
            continue

        regret1 = _verify_tile_influence(weighted1, result1, (cell, deltas[0]), base)
        if regret1 is None:
            rejected["tile1_free_or_weak"] += 1
            continue

        inside_base = set(evaluate(grid, base.walls).reachable)
        changed1 = len(inside_base.symmetric_difference(evaluate(weighted1, result1.walls).reachable))
        if changed1 < MIN_TILE_CHANGED:
            rejected["tile1_local"] += 1
            continue

        tile1_result = (weighted1, result1, regret1, changed1)
        break

    if tile1_result is None:
        return None

    grid1, result1, regret1, changed1 = tile1_result

    # Place tile 2
    candidates2 = _tile_candidates(grid1, result1, deltas[1], {grid1.mechanics.tiles[0][0]})
    for cell in rng.shuffled(candidates2)[:MAX_TILE_PROBES]:
        tiles2 = tuple(sorted([grid1.mechanics.tiles[0], (cell, deltas[1])]))
        weighted2 = replace(grid1, mechanics=Mechanics(2, tiles2, grid1.portal))
        result2 = _solve(weighted2)
        if result2 is None:
            rejected["tile2_unproved"] += 1
            continue

        # Verify tile 2's influence (ablation: remove tile 2, keep tile 1)
        regret2 = _verify_tile_influence(weighted2, result2, (cell, deltas[1]), result1)
        if regret2 is None:
            rejected["tile2_free_or_weak"] += 1
            continue

        # Re-verify tile 1's influence in the presence of tile 2
        regret1_again = _verify_tile_influence(
            weighted2, result2, grid1.mechanics.tiles[0], result1
        )
        if regret1_again is None:
            rejected["tile1_lost_influence"] += 1
            continue

        inside1 = set(evaluate(grid1, result1.walls).reachable)
        changed2 = len(inside1.symmetric_difference(evaluate(weighted2, result2.walls).reachable))
        if changed2 < MIN_TILE_CHANGED:
            rejected["tile2_local"] += 1
            continue

        # Combined change from neutral base must meet v4's MIN_CHANGED
        inside_base = set(evaluate(grid, base.walls).reachable)
        total_changed = len(
            inside_base.symmetric_difference(evaluate(weighted2, result2.walls).reachable)
        )
        if total_changed < MIN_CHANGED:
            rejected["combined_local"] += 1
            continue

        return weighted2, result2, (regret1_again, regret2), total_changed

    return None


def generate_v5_with_report(
    seed: int, *, tile_set: str = "cherry_bee", winding: bool = True, portal: bool = True
) -> V5Report:
    """Generate a certified v5 board with winding water and dual tiles."""
    if tile_set not in TILE_SETS:
        raise ValueError(f"tile_set must be one of {list(TILE_SETS)}")
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")

    deltas = TILE_SETS[tile_set]
    rng = Prng(seed)
    n = V3_SIZES[rng.below(len(V3_SIZES))]
    rejected: Counter[str] = Counter()

    for attempt in range(1, MAX_ATTEMPTS + 1):
        strategy = ("scattered_bars", "checkerboard")[rng.below(2)]
        grid = _terrain(rng, n, portal, strategy, winding)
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

        # Place two tiles with solve-and-verify (skip when tile_set="none")
        if deltas:
            placed = _place_two_tiles(grid, base, deltas, rng, rejected)
            if placed is None:
                rejected["no_tradeoff"] += 1
                continue
            grid, result, regrets, changed = placed
        else:
            result = base
            regrets = ()
            changed = 0

        # Area and budget checks
        area = len(evaluate(grid, result.walls).reachable)
        if not 0.2 * land <= area <= 0.8 * land:
            rejected["area"] += 1
            continue
        if len(result.walls) < 0.75 * grid.wall_budget:
            rejected["budget"] += 1
            continue

        # Portal verification (same as v4)
        portal_gain: int | None = None
        alternative = base.walls
        if portal:
            assert grid.mechanics
            plain = replace(grid, mechanics=replace(grid.mechanics, portal=()))
            alternate = _solve(plain)
            if alternate is None:
                rejected["portal_unproved"] += 1
                continue
            portal_gain = result.score - alternate.score
            remote = set(evaluate(grid, result.walls).reachable) - set(
                evaluate(plain, result.walls).reachable
            )
            if portal_gain < MIN_PORTAL_GAIN or len(remote) < MIN_PORTAL_GAIN:
                rejected["weak_portal"] += 1
                continue
            near_walls = tuple(w for w in result.walls if not remote.intersection(grid.adjacent(w)))
            if not evaluate(grid, near_walls).escaped:
                rejected["free_portal"] += 1
                continue
            alternative = alternate.walls
            if not deltas:
                changed = len(remote)

        # Heuristic gaps
        greedy = weighted_greedy_diagnostics(grid)[0]
        reverse = weighted_greedy_diagnostics(_reverse(grid))[0]
        if greedy is None or reverse is None or result.score - max(greedy, reverse) < MIN_GAP:
            rejected["greedy"] += 1
            continue
        search = beam(grid)
        if result.score - search < MIN_BEAM_GAP:
            rejected["beam"] += 1
            continue

        return V5Report(
            grid=replace(grid, optimal_score=result.score),
            result=result,
            strategy=strategy,
            tile_set=tile_set,
            winding=winding,
            rejections=dict(rejected),
            beam_score=search,
            greedy=greedy,
            reverse=reverse,
            tile_regrets=regrets,
            portal_gain=portal_gain,
            changed_cells=changed,
            attempts=attempt,
            alternative=alternative,
        )

    raise EnclosureGenerationError(dict(rejected), MAX_ATTEMPTS)


__all__ = [
    "VERSION",
    "V5Report",
    "generate_v5_with_report",
]
