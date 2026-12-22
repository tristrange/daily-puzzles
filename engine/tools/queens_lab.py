"""Offline Queens playtest. No publication or date dependencies."""

import argparse
import json
import sys
from pathlib import Path
from time import perf_counter

from queens_engine.board import Board, PuzzleType
from queens_engine.deduce import deduce, first_forced_move
from queens_engine.difficulty import score_difficulty
from queens_engine.generator import _grow_regions_min  # pyright: ignore[reportPrivateUsage]
from queens_engine.prng import Prng
from queens_engine.queens_pressure import reshape, walk
from queens_engine.solver import count_solutions


def grow(n: int, rng: Prng, wide: int = 2) -> tuple[int, ...] | None:
    # Freeze most regions after three cells. Let a few compete for open space,
    # then let any frontier fill enclosed pockets.
    cells = [-1] * (n * n)
    edges: list[list[int]] = [[] for _ in range(n)]

    def add(i: int, r: int):
        cells[i] = r
        for j in (i - 1, i + 1, i - n, i + n):
            if 0 <= j < n * n and abs(i % n - j % n) <= 1 and cells[j] < 0:
                edges[r].append(j)

    def extend(r: int) -> bool:
        while edges[r]:
            j = edges[r].pop(rng.below(len(edges[r])))
            if cells[j] < 0:
                add(j, r)
                return True
        return False

    for r, i in enumerate(rng.shuffled(range(n * n))[:n]):
        add(i, r)
    for _ in range(2):
        for r in range(n):
            if not extend(r):
                return None
    for k in (wide, n):
        active = list(range(k))
        while active:
            r = active[rng.below(len(active))]
            if not extend(r):
                active.remove(r)
    return tuple(cells)


def candidate(n: int, seed: int, wide: int) -> Board | None:
    rng = Prng(seed)
    regions = _grow_regions_min(n, rng) if wide == 0 else grow(n, rng, wide)
    if not regions:
        return None
    return Board(size=n, regions=regions, region_capacity=(1,) * n, puzzle_type=PuzzleType.QUEENS)


def run(n: int, start: int, budget: int, wide: int):
    t = perf_counter()
    made = unique = solved = 0
    for seed in range(start, start + budget):
        b = candidate(n, seed, wide)
        if b is None:
            continue
        made += 1
        if count_solutions(b) != 1:
            continue
        unique += 1
        trace = deduce(b, allow_guesses=False)
        if trace.solved:
            solved += 1
            print(
                json.dumps(
                    {"size": n, "seed": seed, "regions": b.regions, "counts": trace.rule_counts}
                )
            )
    print(n, start, made, unique, solved, perf_counter() - t, file=sys.stderr)


def profile(b: Board) -> dict[str, object]:
    queens: set[int] = set()
    marks: set[int] = set()
    depths: set[int] = set()
    path = ""
    moves: list[str] = []
    while len(queens) < b.size:
        move = first_forced_move(b, queens=queens, marks=marks)
        if move is None:
            raise ValueError("stalled")
        if move.cell in queens or move.cell in marks:
            raise ValueError("non-progressing hint")
        moves.append(f"{move.rule}:{move.cell}")
        if move.rule == "subset":
            depths.add(len(queens))
        if move.action == "queen":
            queens.add(move.cell)
            path += "Q"
        else:
            marks.add(move.cell)
            path += "S" if move.rule == "subset" else "I"
    rating = score_difficulty(b)
    sizes = sorted(b.regions.count(i) for i in range(b.size))
    return {
        "score": rating.score,
        "subsets": rating.rule_counts.get("subset", 0),
        "depths": sorted(depths),
        "tail": len(path) - len(path.rstrip("Q")),
        "sizes": sizes,
        "path": path,
        "moves": moves,
    }


ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / "app/src/data/queens-playtest.json"
TRACES = ROOT / "engine/tests/fixtures/queens-playtest.json"
# Size, number of unrestricted frontiers (zero uses v3), independent PRNG seed.
PICKS = [
    (9, 0, 45770),
    (9, 4, 1044),
    (9, 0, 12862),
    (9, 4, 10647),
    (9, 0, 8211),
    (9, 2, 7447),
    (10, 4, 9134),
    (10, 2, 3778),
    (10, 4, 9989),
    (10, 4, 9591),
    (11, 2, 143),
    (11, 2, 6063),
    (12, 2, 1647),
    (12, 2, 8984),
]


# Second playtest, keeping the original board numbers stable.
ROUND_TWO = [
    (10, 1482),
    (9, 692),
    (11, 2140),
    (9, 756),
    (9, 229),
    (10, 1904),
    (9, 829),
    (11, 2432),
    (9, 84),
    (10, 552),
    (9, 486),
    (11, 343),
]


def collection() -> tuple[str, str]:
    boards: list[str] = []
    traces: list[str] = []
    for n, wide, seed in PICKS:
        b = candidate(n, seed, wide)
        if b is None or count_solutions(b) != 1 or not deduce(b, allow_guesses=False).solved:
            raise ValueError((n, wide, seed))
        boards.append(json.dumps({"size": n, "regions": b.regions}))
        traces.append(json.dumps(profile(b)["moves"]))
    for n, seed in ROUND_TWO:
        b = reshape(n, seed)
        # Row-first app verification fits its unchanged budget in this orientation.
        if b and (n, seed) == ROUND_TWO[0]:
            rotated = tuple(
                b.regions[(n - 1 - col) * n + row] for row in range(n) for col in range(n)
            )
            b = Board(
                size=n, regions=rotated, region_capacity=(1,) * n, puzzle_type=PuzzleType.QUEENS
            )
        if b is None or deduce(b, allow_guesses=False).solved:
            raise ValueError(f"Expected a stall under daily rules: {n}, {seed}")
        moves = walk(b)
        if not moves or not any(m.startswith(("pair:", "cover:")) for m in moves):
            raise ValueError(f"Expected a pressure deduction: {n}, {seed}")
        boards.append(json.dumps({"size": n, "regions": b.regions}))
        traces.append(json.dumps(moves))
    return ("[\n" + ",\n".join(boards) + "\n]\n", "[\n" + ",\n".join(traces) + "\n]\n")


BASELINE_SIZE = 9


def archive():
    for file in sorted((ROOT / "app/public/puzzles").glob("????-??-??.json")):
        if file.stem > "2026-12-25":
            continue
        data = json.loads(file.read_text())
        board = data["board"]
        n = board["size"]
        if n != BASELINE_SIZE:
            continue
        b = Board(
            size=n,
            regions=tuple(board["regions"]),
            region_capacity=(1,) * n,
            puzzle_type=PuzzleType.QUEENS,
        )
        print(json.dumps({"id": file.stem, "version": data["generatorVersion"], **profile(b)}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["archive", "write", "pool", "profile"])
    parser.add_argument("--size", type=int, choices=range(9, 13), default=9)
    parser.add_argument("--wide", type=int, choices=[0, 2, 4], default=2)
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--budget", type=int, default=3000)
    args = parser.parse_args()
    if args.mode == "archive":
        archive()
    elif args.mode == "profile":
        for line in sys.stdin:
            row = json.loads(line)
            n = row["size"]
            board = Board(
                size=n,
                regions=tuple(row["regions"]),
                region_capacity=(1,) * n,
                puzzle_type=PuzzleType.QUEENS,
            )
            print(json.dumps({"size": n, "seed": row["seed"], **profile(board)}))
    elif args.mode == "write":
        boards, traces = collection()
        SAMPLES.write_text(boards)
        TRACES.write_text(traces)
    else:
        run(args.size, args.start, args.budget, args.wide)


if __name__ == "__main__":
    main()
