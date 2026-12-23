"""Pure rules and a small exhaustive oracle for Horse Enclosure."""

from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import combinations
from math import comb

MAX_SIZE = 16
MECHANICS_VERSION = 2
TILE_FIELDS = 2


def _integer(value: object) -> bool:
    return type(value) is int


@dataclass(frozen=True)
class Mechanics:
    version: int
    tiles: tuple[tuple[int, int], ...]
    portal: tuple[int, ...]

    def __post_init__(self) -> None:
        if not _integer(self.version) or self.version != MECHANICS_VERSION:
            raise ValueError("invalid mechanics version")
        if (
            type(self.tiles) is not tuple
            or type(self.portal) is not tuple
            or len(self.portal) not in (0, 2)
        ):
            raise ValueError("invalid mechanics")
        previous = -1
        for pair in self.tiles:
            if type(pair) is not tuple or len(pair) != TILE_FIELDS:
                raise ValueError("invalid tile")
            cell, delta = pair
            if (
                not _integer(cell)
                or cell <= previous
                or not _integer(delta)
                or delta not in (-5, -3, 3, 5)
            ):
                raise ValueError("invalid tile")
            previous = cell
        if any(not _integer(c) for c in self.portal) or (
            self.portal and self.portal[0] >= self.portal[1]
        ):
            raise ValueError("invalid portal")


@dataclass(frozen=True)
class EnclosureGrid:
    size: int
    water: tuple[int, ...]
    horse: int
    wall_budget: int
    optimal_score: int | None = None
    mechanics: Mechanics | None = None

    def __post_init__(self) -> None:
        if not _integer(self.size) or not 1 <= self.size <= MAX_SIZE:
            raise ValueError("invalid size")
        if (
            type(self.water) is not tuple
            or any(not _integer(c) or not 0 <= c < self.cell_count for c in self.water)
            or tuple(sorted(set(self.water))) != self.water
        ):
            raise ValueError("invalid water")
        if (
            not _integer(self.horse)
            or not 0 <= self.horse < self.cell_count
            or self.horse in self.water
        ):
            raise ValueError("invalid horse")
        if not _integer(self.wall_budget) or not 0 <= self.wall_budget < self.cell_count:
            raise ValueError("invalid wall budget")
        low, high = 1, self.cell_count - len(self.water)
        if self.mechanics is not None:
            tiles = dict(self.mechanics.tiles)
            if any(
                c < 0 or c >= self.cell_count or c == self.horse or c in self.water
                for c in (*tiles, *self.portal)
            ):
                raise ValueError("invalid feature location")
            if self.portal and (
                tiles.keys() & set(self.portal)
                or self.portal[1] in neighbours(self.size, self.portal[0])
            ):
                raise ValueError("invalid portal location")
            for delta in tiles.values():
                low += min(0, 1 + delta)
                high += max(-1, delta)
        if self.optimal_score is not None and (
            not _integer(self.optimal_score) or not low <= self.optimal_score <= high
        ):
            raise ValueError("invalid optimal score")

    @property
    def portal(self) -> tuple[int, ...]:
        return self.mechanics.portal if self.mechanics else ()

    def adjacent(self, cell: int) -> tuple[int, ...]:
        edges = neighbours(self.size, cell)
        if cell in self.portal:
            return (*edges, self.portal[1 - self.portal.index(cell)])
        return edges

    def wall_allowed(self, cell: int) -> bool:
        return cell != self.horse and cell not in self.water and cell not in self.portal

    @property
    def width(self) -> int:
        return self.size

    @property
    def height(self) -> int:
        return self.size

    @property
    def cell_count(self) -> int:
        return self.size * self.size


def neighbours(size: int, cell: int) -> tuple[int, ...]:
    if (
        not _integer(size)
        or not 1 <= size <= MAX_SIZE
        or not _integer(cell)
        or not 0 <= cell < size * size
    ):
        raise ValueError("invalid cell or size")
    row, col = divmod(cell, size)
    return tuple(
        sorted(
            r * size + c
            for r, c in ((row - 1, col), (row, col - 1), (row, col + 1), (row + 1, col))
            if 0 <= r < size and 0 <= c < size
        )
    )


def _walls(grid: EnclosureGrid, walls: Sequence[int]) -> tuple[int, ...]:
    if isinstance(walls, (str, bytes)) or not isinstance(walls, Sequence):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("invalid walls")
    result = tuple(walls)
    if (
        len(result) > grid.wall_budget
        or any(
            not _integer(c) or not 0 <= c < grid.cell_count or not grid.wall_allowed(c)
            for c in result
        )
        or tuple(sorted(set(result))) != result
    ):
        raise ValueError("invalid walls")
    return result


@dataclass(frozen=True)
class Evaluation:
    escaped: bool
    reachable: tuple[int, ...]
    score: int


def evaluate(grid: EnclosureGrid, walls: Sequence[int]) -> Evaluation:
    blocked = set(grid.water) | set(_walls(grid, walls))
    seen = {grid.horse}
    queue = deque([grid.horse])
    while queue:
        for cell in grid.adjacent(queue.popleft()):
            if cell not in blocked and cell not in seen:
                seen.add(cell)
                queue.append(cell)
    escaped = any(
        c // grid.size in (0, grid.size - 1) or c % grid.size in (0, grid.size - 1) for c in seen
    )
    score = len(seen)
    if grid.mechanics:
        score += sum(delta for cell, delta in grid.mechanics.tiles if cell in seen)
    return Evaluation(escaped, tuple(sorted(seen)), 0 if escaped else score)


def toggle_wall(grid: EnclosureGrid, walls: Sequence[int], cell: int) -> tuple[int, ...]:
    current = _walls(grid, walls)
    if _integer(cell) and cell in current:
        return tuple(wall for wall in current if wall != cell)
    if (
        not _integer(cell)
        or not 0 <= cell < grid.cell_count
        or not grid.wall_allowed(cell)
        or len(current) >= grid.wall_budget
    ):
        return current
    return tuple(sorted((*current, cell)))


@dataclass(frozen=True)
class OracleResult:
    score: int | None
    walls: tuple[int, ...]


def exhaustive_optimum(grid: EnclosureGrid, max_candidates: int = 1000000) -> OracleResult:
    if not _integer(max_candidates) or max_candidates < 1:
        raise ValueError("invalid enumeration cap")
    candidates = tuple(c for c in range(grid.cell_count) if grid.wall_allowed(c))
    limit = min(grid.wall_budget, len(candidates))
    if sum(comb(len(candidates), n) for n in range(limit + 1)) > max_candidates:
        raise ValueError("enumeration cap exceeded")
    best = OracleResult(None, ())
    for n in range(limit + 1):
        for walls in combinations(candidates, n):
            result = evaluate(grid, walls)
            if not result.escaped and (best.score is None or result.score > best.score):
                best = OracleResult(result.score, walls)
    return best
