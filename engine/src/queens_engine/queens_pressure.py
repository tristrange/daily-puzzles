"""Queens v4. Preserve planted queens while moving region boundaries."""

from datetime import date
from itertools import combinations
from random import Random

from queens_engine.board import Board, Puzzle, PuzzleType
from queens_engine.deduce import deduce, first_forced_move
from queens_engine.generator import _place_queens  # pyright: ignore[reportPrivateUsage]
from queens_engine.prng import Prng
from queens_engine.solver import count_solutions

START = date(2026, 12, 26)
VERSION = 4
SIZES = (9, 10, 10, 11)
MIN_EXCLUSIONS = 4
FLOOR = 4
SAMPLE = 24
UPHILL_RATE = 0.018


def placements(regions: list[int], attacks: list[int], size: int, limit: int) -> list[int]:
    """Sample competing placements for boundary edits, smallest region first.

    Region masks let us cheaply prune blocked cells on hundreds of tentative
    edits. The regular exact counter independently checks the final board.
    """
    masks = [0] * size
    for cell, region in enumerate(regions):
        masks[region] |= 1 << cell
    found: list[int] = []

    def visit(groups: list[int], placed: int) -> None:
        if not groups:
            found.append(placed)
            return
        options = min(groups, key=int.bit_count)
        while options:
            bit = options & -options
            options -= bit
            free = ~attacks[bit.bit_length() - 1]
            visit([mask & free for mask in groups if not mask & bit], placed | bit)
            if len(found) >= limit:
                return

    visit(masks, 0)
    return found


def draw(rng: Random, stop: int) -> int:
    """Freeze the playtest's CPython randrange rejection sampling for replay."""
    bits = stop.bit_length()
    while (value := rng.getrandbits(bits)) >= stop:
        pass
    return value


def flood(roots: list[int], adjacent: list[list[int]], rng: Random) -> list[int]:
    regions = [-1] * len(adjacent)
    for k, i in enumerate(roots):
        regions[i] = k
    frontier = [(j, k) for k, i in enumerate(roots) for j in adjacent[i]]
    while frontier:
        i, k = frontier.pop(draw(rng, len(frontier)))
        if regions[i] != -1:
            continue
        regions[i] = k
        frontier.extend((j, k) for j in adjacent[i] if regions[j] == -1)

    return regions


def reshape(n: int, seed: int) -> Board | None:
    rng = Random(seed)
    columns = _place_queens(n, Prng(seed))
    if not columns:
        return None
    cells = range(n * n)
    adjacent = [
        [j for j in (i - n, i + n, i - 1, i + 1) if j in cells and abs(j % n - i % n) <= 1]
        for i in cells
    ]
    attacks = [
        sum(
            1 << j
            for j in cells
            if i // n == j // n
            or i % n == j % n
            or (abs(i // n - j // n) == 1 and abs(i % n - j % n) == 1)
        )
        for i in cells
    ]
    roots = [i * n + c for i, c in enumerate(columns)]
    regions = flood(roots, adjacent, rng)

    def connected(r: int) -> bool:
        seen = {roots[r]}
        stack = [roots[r]]
        while stack:
            for h in adjacent[stack.pop()]:
                if h not in seen and regions[h] == r:
                    seen.add(h)
                    stack.append(h)
        return len(seen) == regions.count(r)

    def penalty() -> float:
        deficit = sum(max(0, FLOOR - regions.count(k)) for k in range(n))
        boundary = sum(regions[i] != regions[j] for i in cells for j in adjacent[i])
        return deficit * 10 + boundary * 0.03

    samples = placements(regions, attacks, n, SAMPLE)
    cost = penalty()
    for turn in range(600):
        if len(samples) == 1 and min(map(regions.count, range(n))) >= FLOOR:
            board = Board(
                size=n,
                regions=tuple(regions),
                region_capacity=(1,) * n,
                puzzle_type=PuzzleType.QUEENS,
            )
            if count_solutions(board) != 1:
                raise ValueError("Placement sample disagrees with exact counter")
            return board
        edges = [
            (i, j) for i in cells if i not in roots for j in adjacent[i] if regions[j] != regions[i]
        ]
        if not edges:
            break
        i, j = edges[draw(rng, len(edges))]
        # Try dislodging a competing queen on alternate edits.
        if turn % 2 and len(samples) > 1:
            targets = [edge for edge in edges if samples[0] >> edge[0] & 1]
            if targets:
                i, j = targets[draw(rng, len(targets))]
        old = regions[i]
        regions[i] = regions[j]
        if not connected(old):
            regions[i] = old
            continue
        new = penalty()
        other = placements(regions, attacks, n, min(len(samples) + 2, SAMPLE))
        # A small deterministic allowance for uphill edits escapes local minima.
        if new + len(other) <= cost + len(samples) or rng.random() < UPHILL_RATE:
            cost = new
            samples = other
        else:
            regions[i] = old
    return None


def pressure(board: Board, queens: set[int], marks: set[int]) -> tuple[str, int] | None:
    """Find an exclusion certified by one group or two disjoint groups."""
    n = board.size

    def clash(i: int, j: int) -> bool:
        return (
            i // n == j // n
            or i % n == j % n
            or board.regions[i] == board.regions[j]
            or abs(i // n - j // n) == abs(i % n - j % n) == 1
        )

    live = [i for i in range(n * n) if i not in marks and not any(clash(i, j) for j in queens)]
    families = [
        [[i for i in live if labels[i] == k] for k in range(n)]
        for labels in (
            board.regions,
            tuple(i // n for i in range(n * n)),
            tuple(i % n for i in range(n * n)),
        )
    ]
    for family in families:
        for group in family:
            if not group:
                continue
            for i in live:
                if i not in group and all(clash(i, j) for j in group):
                    return "cover", i
    for i in live:
        for family in families:
            options = [
                [j for j in group if not clash(i, j)]
                for group in family
                if group and i not in group
            ]
            for left, right in combinations(options, 2):
                if all(clash(j, k) for j in left for k in right):
                    return "pair", i
    return None


def walk(board: Board) -> list[str] | None:
    queens: set[int] = set()
    marks: set[int] = set()
    moves: list[str] = []
    for _ in range(board.cell_count):
        move = first_forced_move(board, queens=queens, marks=marks)
        if move:
            rule, cell = move.rule, move.cell
        else:
            extra = pressure(board, queens, marks)
            if extra is None:
                return None
            rule, cell = extra
        moves.append(f"{rule}:{cell}")
        if move and move.action == "queen":
            queens.add(cell)
            if len(queens) == board.size:
                return moves
        else:
            marks.add(cell)
    return None


def qualifies(board: Board) -> bool:
    """Provisional playtest profile. Count the opening before the first placement."""
    if deduce(board, allow_guesses=False).solved:
        return False
    moves = walk(board)
    if not moves:
        return False
    rules = [m.split(":")[0] for m in moves]
    first = next(i for i, rule in enumerate(rules) if rule.startswith("single"))
    return (
        first >= 2 * board.size
        and "subset" in rules[:first]
        and rules.count("cover") + rules.count("pair") >= MIN_EXCLUSIONS
    )


def candidate(seed: int, puzzle_id: str) -> Puzzle | None:
    """One bounded attempt. Replay uses only the winning seed."""
    board = reshape(SIZES[seed % len(SIZES)], seed)
    if board is None or not qualifies(board):
        return None
    return Puzzle(
        id=puzzle_id,
        seed=seed,
        generator_version=VERSION,
        puzzle_type=PuzzleType.QUEENS,
        board=board,
    )
