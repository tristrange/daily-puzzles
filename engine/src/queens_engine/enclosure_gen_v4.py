"""Daily weighted recipe. Search for a change of strategy with a certified price."""

from collections import Counter
from dataclasses import dataclass, replace

from .enclosure import EnclosureGrid, Mechanics, evaluate
from .enclosure_gen import EnclosureGenerationError, structure_diagnostics
from .enclosure_gen_v2 import GENERATORS
from .enclosure_gen_v3 import V3_SIZES, weighted_greedy_diagnostics
from .enclosure_solver import OptimalResult, solve_optimal
from .prng import Prng

VERSION = 4
MAX_ATTEMPTS = 512
MIN_BEAM_GAP = 5
POND_PERCENT = 10
MIN_APPROACH = 3
MIN_CHANGED = 6
MIN_COMPONENTS = 12
MIN_GAIN = 3
MIN_PORTAL_GAIN = 4
MIN_GAP = 8


@dataclass(frozen=True)
class Report:
    grid: EnclosureGrid
    result: OptimalResult
    strategy: str
    rejections: dict[str, int]
    beam: int
    greedy: int
    reverse: int
    tile_regret: int | None
    portal_gain: int | None
    changed_cells: int
    attempts: int
    alternative: tuple[int, ...]


def _terrain(rng: Prng, n: int, portal: bool, strategy: str) -> EnclosureGrid | None:
    water = GENERATORS[strategy](rng, n, 26 + rng.below(11))
    if strategy == "scattered_bars":
        # Break up long open runs between bars with isolated ponds.
        water.update(c for c in range(n * n) if rng.below(100) < POND_PERCENT)
    axis = rng.below(2)
    cut = n // 2 + rng.below(3) - 1
    if portal:
        water.update(c for c in range(n * n) if divmod(c, n)[axis] == cut)
    interior = rng.shuffled(
        [c for c in range(n * n) if c not in water and all(1 < x < n - 2 for x in divmod(c, n))]
    )
    if not interior:
        return None
    horse = interior[0]
    pair: tuple[int, ...] = ()
    if portal:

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
            (c for c in interior if side(c) != side(horse) and _distance(c, a, n) >= n // 2), None
        )
        if b is None:
            return None
        pair = tuple(sorted((a, b)))
    return EnclosureGrid(
        n, tuple(sorted(water)), horse, n - 3 + rng.below(5), mechanics=Mechanics(2, (), pair)
    )


def _distance(a: int, b: int, n: int) -> int:
    return abs(a // n - b // n) + abs(a % n - b % n)


def _solve(grid: EnclosureGrid) -> OptimalResult | None:
    result = solve_optimal(grid, max_deterministic_time=0.18)
    return result if isinstance(result, OptimalResult) else None


def _tile(
    grid: EnclosureGrid, base: OptimalResult, delta: int, rng: Prng, rejected: Counter[str]
) -> tuple[EnclosureGrid, OptimalResult, int] | None:
    inside = set(evaluate(grid, base.walls).reachable)
    # Test the cut itself and its inner lip, where a different wall allocation
    # can plausibly change membership without losing a whole chamber.
    cells = (
        base.walls
        if delta > 0
        else tuple(
            sorted(
                c
                for c in inside
                if grid.wall_allowed(c) and any(x in base.walls for x in grid.adjacent(c))
            )
        )
    )
    candidates = [c for c in cells if all(0 < x < grid.size - 1 for x in divmod(c, grid.size))]
    for cell in rng.shuffled(candidates)[:5]:
        weighted = replace(grid, mechanics=Mechanics(2, ((cell, delta),), grid.portal))
        result = _solve(weighted)
        if result is None:
            rejected["tile_unproved"] += 1
            continue
        # A strict intermediate optimum proves ALL neutral optima miss the
        # cherry / contain the bee, and ALL weighted optima do the opposite.
        regret = result.score - base.score - min(delta, 0)
        if not MIN_GAIN <= regret < abs(delta):
            rejected["tile_free_or_weak"] += 1
            continue
        changed = len(inside.symmetric_difference(evaluate(weighted, result.walls).reachable))
        if changed < MIN_CHANGED:
            rejected["local_adjustment"] += 1
            continue
        return weighted, result, changed
    return None


def _reverse(grid: EnclosureGrid) -> EnclosureGrid:
    def flip(c: int) -> int:
        return grid.cell_count - 1 - c

    assert grid.mechanics
    return replace(
        grid,
        water=tuple(map(flip, reversed(grid.water))),
        horse=flip(grid.horse),
        mechanics=Mechanics(
            2,
            tuple((flip(c), d) for c, d in reversed(grid.mechanics.tiles)),
            tuple(map(flip, reversed(grid.portal))),
        ),
    )


def beam(grid: EnclosureGrid) -> int:
    """Keep eight distinct partial regions. Prefer points minus two per wall."""
    assert grid.mechanics
    tiles = dict(grid.mechanics.tiles)
    portal = set(grid.portal)
    land = set(range(grid.cell_count)) - set(grid.water)
    adj = {c: set(grid.adjacent(c)) & land for c in land}
    edge = {c for c in land if any(x in (0, grid.size - 1) for x in divmod(c, grid.size))}
    start = frozenset([grid.horse])
    states = {start: adj[grid.horse]}
    best = -grid.cell_count * 5
    while states:
        candidates: dict[frozenset[int], set[int]] = {}
        for region, front in states.items():
            score = len(region) + sum(d for c, d in tiles.items() if c in region)
            if score > best:
                check = evaluate(grid, tuple(sorted(front)))
                if check.escaped or check.score != score:
                    raise RuntimeError("beam frontier failed replay")
                best = score
            for cell in front - edge:
                new = region | {cell}
                boundary = (front | adj[cell]) - new
                if portal & boundary:
                    new = new | portal
                    boundary = (boundary.union(*(adj[c] for c in portal))) - new
                if len(boundary) <= grid.wall_budget:
                    candidates[new] = boundary

        def priority(
            area: frozenset[int], costs: dict[frozenset[int], set[int]] = candidates
        ) -> tuple[int, list[int]]:
            return (
                2 * len(costs[area]) - len(area) - sum(d for c, d in tiles.items() if c in area),
                sorted(area),
            )

        states = {key: candidates[key] for key in sorted(candidates, key=priority)[:8]}
    return best


def generate_with_report(seed: int) -> Report:  # noqa: PLR0912, PLR0915
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("seed must be an unsigned 32-bit integer")
    rng = Prng(seed)
    n = V3_SIZES[rng.below(len(V3_SIZES))]
    rejected: Counter[str] = Counter()
    for attempt in range(1, MAX_ATTEMPTS + 1):
        portal, delta = ((False, 5), (False, -5), (True, 0), (True, 5), (True, -5))[rng.below(5)]
        strategy = ("scattered_bars", "checkerboard")[rng.below(2)]
        grid = _terrain(rng, n, portal, strategy)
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
        result = base
        regret = gain = None
        changed = 0
        if delta:
            placed = _tile(grid, base, delta, rng, rejected)
            if not placed:
                rejected["no_tradeoff"] += 1
                continue
            grid, result, changed = placed
            regret = result.score - base.score - min(delta, 0)
        area = len(evaluate(grid, result.walls).reachable)
        if not 0.2 * land <= area <= 0.8 * land:
            rejected["area"] += 1
            continue
        if len(result.walls) < 0.75 * grid.wall_budget:
            rejected["budget"] += 1
            continue
        alternate = base
        if portal:
            assert grid.mechanics
            plain = replace(grid, mechanics=replace(grid.mechanics, portal=()))
            alternate = _solve(plain)
            if alternate is None:
                rejected["portal_unproved"] += 1
                continue
            gain = result.score - alternate.score
            remote = set(evaluate(grid, result.walls).reachable) - set(
                evaluate(plain, result.walls).reachable
            )
            if gain < MIN_PORTAL_GAIN or len(remote) < MIN_PORTAL_GAIN:
                rejected["weak_portal"] += 1
                continue
            # Opening the far shore must introduce a real escape route.
            near_walls = tuple(w for w in result.walls if not remote.intersection(grid.adjacent(w)))
            if not evaluate(grid, near_walls).escaped:
                rejected["free_portal"] += 1
                continue
            if not delta:
                changed = len(remote)
        greedy = weighted_greedy_diagnostics(grid)[0]
        reverse = weighted_greedy_diagnostics(_reverse(grid))[0]
        if greedy is None or reverse is None or result.score - max(greedy, reverse) < MIN_GAP:
            rejected["greedy"] += 1
            continue
        search = beam(grid)
        if result.score - search < MIN_BEAM_GAP:
            rejected["beam"] += 1
            continue
        return Report(
            replace(grid, optimal_score=result.score),
            result,
            strategy,
            dict(rejected),
            search,
            greedy,
            reverse,
            regret,
            gain,
            changed,
            attempt,
            base.walls if delta else alternate.walls,
        )
    raise EnclosureGenerationError(dict(rejected), MAX_ATTEMPTS)
