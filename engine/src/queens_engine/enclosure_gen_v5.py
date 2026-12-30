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

Research only. A seed is repeatable within a tested runtime. Tied optimal
cuts feed the next shuffle, and a work-limited solve can finish on only one
platform. Preserve the full board and witness for comparisons across builds.
V5 is ineligible for daily replay. See docs/enclosure-vnext-study.md.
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
    MIN_GAIN,
    MIN_GAP,
    MIN_PORTAL_GAIN,
    POND_PERCENT,
    _distance,  # pyright: ignore[reportPrivateUsage]
    _reverse,  # pyright: ignore[reportPrivateUsage]
    beam,
)
from .enclosure_solver import OptimalResult, solve_optimal
from .prng import Prng

VERSION = 5
MAX_ATTEMPTS = 512
MAX_TILE_PROBES = 5
OPEN_ATTEMPTS = 32
MIXED_ATTEMPTS = 128
TURN_PERCENT = 35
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


def _straight_divide(water: set[int], n: int, axis: int) -> bool:
    # Even a bent path can be filled in by the original ponds and bars.
    return any(
        all((i * n + j if axis == 0 else j * n + i) in water for i in range(n))
        for j in range(1, n - 1)
    )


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
            if _straight_divide(water, n, axis):
                return None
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
                if grid.wall_allowed(c) and any(x in result.walls for x in grid.adjacent(c))
            )
        )
    return [
        c
        for c in cells
        if all(0 < x < grid.size - 1 for x in divmod(c, grid.size))
        and c not in exclude
        and c not in grid.portal
    ]


def _regret(result: OptimalResult, without: OptimalResult, delta: int) -> int | None:
    """Strictly intermediate gain forces a membership change across all ties."""
    regret = result.score - without.score - min(delta, 0)
    return regret if MIN_GAIN <= regret < abs(delta) else None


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
    inside_base = set(evaluate(grid, base.walls).reachable)
    candidates1 = _tile_candidates(grid, base, deltas[0], set())
    for cell in rng.shuffled(candidates1)[:MAX_TILE_PROBES]:
        first = (cell, deltas[0])
        grid1 = replace(grid, mechanics=Mechanics(2, (first,), grid.portal))
        result1 = _solve(grid1)
        if result1 is None:
            rejected["tile1_unproved"] += 1
            continue
        if _regret(result1, base, first[1]) is None:
            rejected["tile1_free_or_weak"] += 1
            continue
        inside1 = set(evaluate(grid1, result1.walls).reachable)
        if len(inside_base ^ inside1) < MIN_TILE_CHANGED:
            rejected["tile1_local"] += 1
            continue
        break
    else:
        return None

    candidates2 = _tile_candidates(grid1, result1, deltas[1], {first[0]})
    for cell in rng.shuffled(candidates2)[:MAX_TILE_PROBES]:
        second = (cell, deltas[1])
        tiles = tuple(sorted((first, second)))
        weighted = replace(grid, mechanics=Mechanics(2, tiles, grid.portal))
        result = _solve(weighted)
        if result is None:
            rejected["tile2_unproved"] += 1
            continue
        # Removing the second tile gives exactly grid1, already proved above.
        regret2 = _regret(result, result1, second[1])
        if regret2 is None:
            rejected["tile2_free_or_weak"] += 1
            continue
        inside = set(evaluate(weighted, result.walls).reachable)
        if len(inside1 ^ inside) < MIN_TILE_CHANGED:
            rejected["tile2_local"] += 1
            continue
        changed = len(inside_base ^ inside)
        if changed < MIN_CHANGED:
            rejected["combined_local"] += 1
            continue

        # The reverse ablation is new. Pay for it only after cheap rejections.
        without_first = _solve(replace(grid, mechanics=Mechanics(2, (second,), grid.portal)))
        if without_first is None:
            rejected["ablation_unproved"] += 1
            continue
        regret1 = _regret(result, without_first, first[1])
        if regret1 is None:
            rejected["tile1_lost_influence"] += 1
            continue
        regrets = (regret1, regret2) if first < second else (regret2, regret1)
        return weighted, result, regrets, changed

    return None


def generate_v5_with_report(
    seed: int, *, tile_set: str = "cherry_bee", winding: bool = True, portal: bool = True
) -> V5Report:
    """Screen a single configuration without substituting a different variant."""
    return _generate(seed, tile_set, winding, portal, staged=False)


def generate_staged(seed: int) -> V5Report:
    """Probe both mixed variants, then winding portals, under a single attempt cap."""
    return _generate(seed, "cherry_bee", False, False, staged=True)


def _generate(  # noqa: PLR0912, PLR0915
    seed: int, tile_set: str, winding: bool, portal: bool, *, staged: bool
) -> V5Report:
    if tile_set not in TILE_SETS:
        raise ValueError(f"tile_set must be one of {list(TILE_SETS)}")
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")

    deltas = TILE_SETS[tile_set]
    rng = Prng(seed)
    n = V3_SIZES[rng.below(len(V3_SIZES))]
    rejected: Counter[str] = Counter()

    for attempt in range(1, MAX_ATTEMPTS + 1):
        if staged:
            winding = portal = attempt > OPEN_ATTEMPTS
            tile_set = "cherry_bee" if attempt <= MIXED_ATTEMPTS else "none"
            deltas = TILE_SETS[tile_set]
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
    "generate_staged",
    "generate_v5_with_report",
]
