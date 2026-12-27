"""Galaxies partitions, independent wall checker and bounded ownership search."""

from dataclasses import dataclass
from typing import Literal

DIMENSIONS = 2
SOLUTION_LIMIT = 2
type Point = tuple[int, int]
type Board = tuple[Point, ...]
type Partition = tuple[int, ...]
type Domains = list[set[int]]


def well_formed(size: int, centres: Board) -> bool:
    return (
        type(size) is int
        and size > 0
        and bool(centres)
        and all(
            len(p) == DIMENSIONS and all(type(v) is int and 0 < v < 2 * size for v in p)
            for p in centres
        )
        and len(set(centres)) == len(centres)
    )


def boundaries(size: int, labels: Partition) -> set[str]:
    return {f"{i}:{j}" for i, j in pairs(size) if labels[i] != labels[j]}


def pairs(size: int) -> list[Point]:
    return [
        (i, j)
        for i in range(size**2)
        for j in (i + 1, i + size)
        if j < size**2 and (j == i + size or j % size != 0)
    ]


def validate(size: int, centres: Board, walls: set[str]) -> Partition | None:
    """Flood from the centre footprints, then check doubled-coordinate point sets."""
    if not well_formed(size, centres):
        return None
    links: list[list[int]] = [[] for _ in range(size**2)]
    for i, j in pairs(size):
        if f"{i}:{j}" not in walls:
            links[i].append(j)
            links[j].append(i)
    labels = [-1] * len(links)
    for k, (x, y) in enumerate(centres):
        start = (y // 2) * size + x // 2
        queue = [start]
        points: set[Point] = set()
        for i in queue:
            if labels[i] == k:
                continue
            if labels[i] != -1:
                return None
            labels[i] = k
            points.add((2 * (i % size) + 1, 2 * (i // size) + 1))
            queue.extend(links[i])
        if any((2 * x - a, 2 * y - b) not in points for a, b in points):
            return None
        if any(
            (a, b) not in points
            for a in range(x - 1, x + 2)
            if a % 2
            for b in range(y - 1, y + 2)
            if b % 2
        ):
            return None
    result = tuple(labels)
    return result if -1 not in labels and boundaries(size, result) == walls else None


@dataclass(frozen=True)
class Step:
    rule: Literal["centre", "mirror", "rotation", "connectivity"]
    cells: tuple[int, ...]


@dataclass(frozen=True)
class Result:
    status: Literal["none", "unique", "multiple", "inconclusive"]
    solutions: tuple[Partition, ...]
    nodes: int
    steps: tuple[Step, ...]
    unresolved: tuple[int, ...]


def partner(n: int, p: Point, i: int) -> int:
    c, r = p[0] - 1 - i % n, p[1] - 1 - i // n
    return r * n + c if 0 <= c < n and 0 <= r < n else -1


def reachable(allowed: set[int], start: int, links: list[list[int]]) -> set[int]:
    seen = {start}
    queue = [start]
    for i in queue:
        for j in links[i]:
            if j in allowed and j not in seen:
                queue.append(j)
                seen.add(j)
    return seen


def solve(size: int, centres: Board, *, budget: int = 10000) -> Result:
    if not well_formed(size, centres):
        raise ValueError("Invalid Galaxies board")
    links: list[list[int]] = [[] for _ in range(size**2)]
    for i, j in pairs(size):
        links[i].append(j)
        links[j].append(i)
    roots = [y // 2 * size + x // 2 for x, y in centres]
    mirrors = [[partner(size, p, i) for i in range(size**2)] for p in centres]
    domains = [set(range(len(centres))) for _ in links]
    for k, (x, y) in enumerate(centres):
        for i, d in enumerate(domains):
            if abs(2 * (i % size) + 1 - x) <= 1 and abs(2 * (i // size) + 1 - y) <= 1:
                d.intersection_update({k})
    steps = [Step("centre", tuple(i for i, d in enumerate(domains) if len(d) == 1))]
    solutions: list[Partition] = []
    nodes = 0
    unresolved: tuple[int, ...] = ()

    def search(state: Domains) -> bool:
        """False signals a cut-off. Each branch fixes a different owner."""
        nonlocal nodes, unresolved
        if nodes >= budget:
            return False
        nodes += 1
        if not propagate(state, roots, links, mirrors, steps if nodes == 1 else None):
            return True
        free = tuple(i for i, d in enumerate(state) if len(d) > 1)
        if nodes == 1:
            unresolved = free
        if not free:
            labels = tuple(next(iter(d)) for d in state)
            if validate(size, centres, boundaries(size, labels)) != labels:
                raise AssertionError("Invalid solver partition")
            solutions.append(labels)
            return True
        cell = min(free, key=lambda i: len(state[i]))
        for owner in sorted(state[cell]):
            child = [d.copy() for d in state]
            child[cell] = {owner}
            if not search(child):
                return False
            if len(solutions) >= SOLUTION_LIMIT:
                break
        return True

    complete = search(domains)
    status: Literal["none", "unique", "multiple", "inconclusive"] = "inconclusive"
    if complete:
        status = "multiple" if len(solutions) > 1 else "unique" if solutions else "none"
    return Result(status, tuple(solutions), nodes, tuple(steps), unresolved)


def force_mirrors(state: Domains, mirrors: list[list[int]], steps: list[Step] | None) -> bool:
    reflected: list[int] = []
    for i, d in enumerate(state):
        if len(d) != 1:
            continue
        k = next(iter(d))
        j = mirrors[k][i]
        if j < 0 or k not in state[j]:
            return False
        if len(state[j]) > 1:
            state[j] = {k}
            reflected.append(j)
    if reflected and steps is not None:
        steps.append(Step("mirror", tuple(reflected)))
    return True


def propagate(
    state: Domains,
    roots: list[int],
    links: list[list[int]],
    mirrors: list[list[int]],
    steps: list[Step] | None,
) -> bool:
    # Exhaust cheaper rotation deductions before testing possible paths.
    while all(state):
        if not force_mirrors(state, mirrors, steps):
            return False
        changed = False
        for rule in ("rotation", "connectivity"):
            fixed: list[int] = []
            for k, root in enumerate(roots):
                allowed = {i for i, d in enumerate(state) if k in d}
                if rule == "rotation":
                    keep = {i for i in allowed if mirrors[k][i] in allowed}
                else:
                    keep = reachable(allowed, root, links)
                for i in sorted(allowed - keep):
                    state[i].remove(k)
                    changed = True
                    if len(state[i]) == 1:
                        fixed.append(i)
            if fixed and steps is not None:
                steps.append(
                    Step("rotation" if rule == "rotation" else "connectivity", tuple(fixed))
                )
            if changed:
                break
        if not changed:
            return True
    return False


@dataclass(frozen=True)
class GalaxyGrid:
    size: int
    centres: Board

    @property
    def width(self) -> int:
        return self.size

    @property
    def height(self) -> int:
        return self.size

    def answer(self) -> Partition:
        proof = solve(self.size, self.centres, budget=2000)
        if proof.status != "unique":
            raise ValueError(f"Uncertified Galaxies solution: {proof.status}")
        labels = proof.solutions[0]
        if validate(self.size, self.centres, boundaries(self.size, labels)) != labels:
            raise ValueError("Invalid Galaxies partition")
        return labels
