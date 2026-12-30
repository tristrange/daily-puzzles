"""Offline 9x9 packing experiment. Never called by the daily recipe."""

from functools import cache

from queens_engine.galaxies import Board, Point, pairs, partner
from queens_engine.prng import Prng

SIDE = 9
AREA = SIDE**2
MIN_SIZE, MAX_SIZE = 4, 11
PACK_NODES = 256
type Placement = tuple[int, Point]


@cache
def placements() -> list[list[Placement]]:
    """Index feasible regions by their first square in reading order."""
    links = [set[int]() for _ in range(AREA)]
    for i, j in pairs(SIDE):
        links[i].add(j)
        links[j].add(i)
    choices: list[list[Placement]] = [[] for _ in links]
    for y in range(1, SIDE * 2):
        for x in range(1, SIDE * 2):
            centre = (x, y)
            footprint = frozenset(
                r * SIDE + c for r in ((y - 1) // 2, y // 2) for c in ((x - 1) // 2, x // 2)
            )
            shapes = {footprint}
            while shapes:
                grown: set[frozenset[int]] = set()
                for shape in shapes:
                    if len(shape) >= MIN_SIZE:
                        choices[min(shape)].append((sum(1 << i for i in shape), centre))
                    if len(shape) + 2 <= MAX_SIZE:
                        fringe = set[int]().union(*(links[i] for i in shape)) - shape
                        for i in fringe:
                            j = partner(SIDE, centre, i)
                            if i < j and j in fringe:
                                grown.add(shape.union((i, j)))
                shapes = grown
    return [sorted(row) for row in choices]


LEFT = sum(1 << i for i in range(0, AREA, SIDE))
RIGHT = LEFT << (SIDE - 1)


def neighbours(cells: int) -> int:
    return ((cells & ~LEFT) >> 1) | ((cells & ~RIGHT) << 1) | (cells >> SIDE) | (cells << SIDE)


def has_island(free: int) -> bool:
    """A component of size >=4 contains a three-armed star or two adjacent hubs."""
    left, right = (free & ~LEFT) >> 1, (free & ~RIGHT) << 1
    up, down = free >> SIDE, free << SIDE
    hubs = free & ((left & right) | (up & down) | ((left | right) & (up | down)))
    stars = (left & right & (up | down)) | (up & down & (left | right))
    valid = hubs & (stars | neighbours(hubs))
    return bool(free & ~(valid | neighbours(valid)))


def pack(rng: Prng) -> Board | None:
    """Bounded randomized backtracking. Discard all occupancy data before certification."""
    choices = placements()
    remaining = PACK_NODES

    def visit(free: int) -> Board | None:
        nonlocal remaining
        if not free:
            return ()
        remaining -= 1
        first = (free & -free).bit_length() - 1
        options = [(mask, point) for mask, point in choices[first] if mask & free == mask]
        while options and remaining:
            index = rng.below(len(options))
            mask, point = options[index]
            options[index] = options[-1]
            options.pop()
            if has_island(free ^ mask):
                continue
            tail = visit(free ^ mask)
            if tail is not None:
                return (point, *tail)
        return None

    board = visit((1 << AREA) - 1)
    return tuple(sorted(board, key=lambda p: (p[1], p[0]))) if board else None
