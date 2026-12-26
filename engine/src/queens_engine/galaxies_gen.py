"""Practice recipe 1. Pack connected half-turn orbits, then certify from clues alone."""

from dataclasses import dataclass

from .galaxies import Board, Result, pairs, partner, solve
from .generator import MAX_SEED
from .prng import Prng

MIN_GROWTH = 4
VERSION = 1
SIZES = (7, 9)


class GenerationExhaustedError(RuntimeError):
    """All deterministic attempts were rejected."""


@dataclass(frozen=True)
class Practice:
    centres: Board
    proof: Result
    attempt: int
    irregular: int


def rectangular(n: int, cells: set[int]) -> bool:
    cols = [i % n for i in cells]
    rows = [i // n for i in cells]
    return (max(cols) - min(cols) + 1) * (max(rows) - min(rows) + 1) == len(cells)


def pack(n: int, rng: Prng) -> tuple[Board, int]:
    links = [set[int]() for _ in range(n * n)]
    for i, j in pairs(n):
        links[i].add(j)
        links[j].add(i)
    free = set(range(n * n))
    centres: list[tuple[int, int]] = []
    irregular = 0
    # Prefer large shapes, leaving the smallest gaps to the end.
    locations = [(x, y) for y in range(1, 2 * n) for x in range(1, 2 * n)]
    for pos in rng.shuffled(range(len(locations))):
        x, y = locations[pos]
        cells = {r * n + c for r in ((y - 1) // 2, y // 2) for c in ((x - 1) // 2, x // 2)}
        if not cells <= free:
            continue
        target = 6 + rng.below(10)
        while len(cells) < target:
            fringe = set[int]().union(*(links[i] for i in cells)) & (free - cells)
            choices = sorted(i for i in fringe if partner(n, (x, y), i) in fringe)
            if not choices:
                break
            i = choices[rng.below(len(choices))]
            cells.update((i, partner(n, (x, y), i)))
        if len(cells) < MIN_GROWTH:
            continue
        irregular += int(not rectangular(n, cells))
        centres.append((x, y))
        free -= cells
    while free:
        i = min(free)
        free.remove(i)
        options = sorted(links[i] & free)
        j = options[rng.below(len(options))] if options else i
        free.discard(j)
        centres.append((i % n + j % n + 1, i // n + j // n + 1))
    return tuple(sorted(centres, key=lambda p: (p[1], p[0]))), irregular


def generate(size: int, seed: int) -> Practice:
    if (
        type(size) is not int
        or size not in SIZES
        or type(seed) is not int
        or not 0 <= seed <= MAX_SEED
    ):
        raise ValueError("Unsupported practice size or seed")
    rng = Prng(seed)
    for attempt in range(1, 2501):
        centres, irregular = pack(size, rng)
        if irregular * 2 <= len(centres) or {x % 2 + y % 2 for x, y in centres} != {0, 1, 2}:
            continue
        proof = solve(size, centres, budget=2000)
        if proof.status == "unique":
            return Practice(centres, proof, attempt, irregular)
    raise GenerationExhaustedError(f"No certified {size}x{size} board for seed {seed}")
