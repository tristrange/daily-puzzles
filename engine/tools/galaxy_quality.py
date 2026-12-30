"""Read-only Galaxies study. Emit one JSON line per seed or archive board."""

import argparse
import json
import subprocess
from collections import Counter
from collections.abc import Iterator
from dataclasses import asdict, dataclass
from time import perf_counter
from typing import Any

from tools.galaxies import ROOT
from tools.galaxy_packing import SIDE, pack

from queens_engine.galaxies import Board, Partition, Result, boundaries, solve
from queens_engine.galaxies_gen import GenerationExhaustedError, generate, rectangular
from queens_engine.galaxies_logic import replay
from queens_engine.prng import Prng

ATTEMPTS = 384
MIN_SHAPES = 10
MIN_SIZES = 6
BUDGET = 2000
SCRIPT = ROOT / "app/scripts/galaxy-quality.mjs"


def shape_key(n: int, cells: set[int]) -> Board:
    """Free polyomino: ignore translation, rotation and reflection."""
    points = [divmod(i, n) for i in cells]
    variants: list[Board] = []
    for _ in range(4):
        x0 = min(x for x, _ in points)
        y0 = min(y for _, y in points)
        variants.append(tuple(sorted((x - x0, y - y0) for x, y in points)))
        variants.append(tuple(sorted((y - y0, x - x0) for x, y in points)))
        points = [(-y, x) for x, y in points]
    return min(variants)


@dataclass(frozen=True)
class Layout:
    sizes: list[int]
    shapes: int
    irregular: int
    irregular_shapes: int

    def qualifies(self) -> bool:
        return (
            self.irregular * 2 > len(self.sizes)
            and self.shapes >= MIN_SHAPES
            and len(set(self.sizes)) >= MIN_SIZES
        )


def measure(n: int, labels: Partition) -> Layout:
    regions = [{i for i, v in enumerate(labels) if v == k} for k in sorted(set(labels))]
    shapes = [shape_key(n, region) for region in regions]
    irregular = [s for s, r in zip(shapes, regions, strict=True) if not rectangular(n, r)]
    return Layout(sorted(map(len, regions)), len(set(shapes)), len(irregular), len(set(irregular)))


def walk(n: int, centres: Board) -> dict[str, Any]:
    result = subprocess.run(
        ["node", "--experimental-strip-types", str(SCRIPT)],
        input=json.dumps({"size": n, "centres": centres}),
        capture_output=True,
        text=True,
        timeout=15,
        check=True,
    )
    return json.loads(result.stdout)


def audit(n: int, centres: Board, proof: Result) -> dict[str, Any]:
    if proof.status != "unique":
        raise ValueError(f"Exact search: {proof.status}")
    try:
        report = walk(n, centres)
        trace = report.pop("trace")
        domains = replay(n, centres, trace)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError) as error:
        error.add_note(f"Public proof failed for {n}x{n} {centres}")
        raise
    labels = proof.solutions[0]
    walls = set(report.pop("walls"))
    expected = boundaries(n, labels)
    if any(v not in d for v, d in zip(labels, domains, strict=True)) or not walls <= expected:
        raise ValueError("Public deductions disagree with exact search")
    if trace["status"] == "complete" and walls != expected:
        raise ValueError("Incomplete hint walk")
    return dict(
        centres=centres,
        baseline_free=len(proof.unresolved),
        nodes=proof.nodes,
        status=trace["status"],
        free=sum(len(d) > 1 for d in domains),
        rules=Counter(s["rule"] for s in trace["steps"]),
        **asdict(measure(n, labels)),
        **report,
    )


def experiment(seed: int, limit: int = ATTEMPTS) -> dict[str, Any]:
    rng = Prng(seed)
    rejected: Counter[str] = Counter()
    checks: list[dict[str, Any]] = []
    for attempt in range(1, limit + 1):
        centres = pack(rng)
        if not centres:
            rejected["packing"] += 1
            continue
        if {x % 2 + y % 2 for x, y in centres} != {0, 1, 2}:
            rejected["centre_types"] += 1
            continue
        proof = solve(SIDE, centres, budget=BUDGET)
        if proof.status != "unique":
            rejected[proof.status] += 1
            continue
        if not measure(SIDE, proof.solutions[0]).qualifies():
            rejected["layout"] += 1
            continue
        if not proof.unresolved:
            rejected["baseline_complete"] += 1
            continue
        check = audit(SIDE, centres, proof)
        checks.append(dict(attempt=attempt, **check))
        if check["status"] != "complete":
            rejected["stalled"] += 1
        elif not (check["techniques"]["bridge"] or check["techniques"]["competition"]):
            rejected["technique"] += 1
        else:
            return {
                "status": "accepted",
                "attempts": attempt,
                "rejected": rejected,
                "checks": checks,
            }
    return {"status": "exhausted", "attempts": limit, "rejected": rejected, "checks": checks}


def baseline(n: int, seed: int) -> dict[str, Any]:
    try:
        board = generate(n, seed)
    except GenerationExhaustedError:
        return {"status": "exhausted", "attempts": 2500, "checks": []}
    check = audit(n, board.centres, board.proof)
    return {"status": check["status"], "attempts": board.attempt, "checks": [check]}


def seeds(group: str) -> Iterator[int]:
    if group == "fixed":
        yield from range(16)
    else:
        rng = Prng(20261229)
        for _ in range(32):
            yield rng.below(2**32)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", choices=["archive", "fixed", "held-out"])
    args = parser.parse_args()
    if args.group == "archive":
        for path in sorted((ROOT / "app/public/puzzles").glob("*-galaxies.json")):
            board = json.loads(path.read_text())["board"]
            n = board["size"]
            centres: Board = tuple((x, y) for x, y in board["centres"])
            proof = solve(n, centres, budget=BUDGET)
            check = audit(n, centres, proof)
            print(json.dumps({"id": path.stem, "size": n, "checks": [check]}), flush=True)
        return
    for seed in seeds(args.group):
        for recipe, n in (("v1", 7), ("v1", 9), ("experiment", SIDE)):
            start = perf_counter()
            result = experiment(seed) if recipe == "experiment" else baseline(n, seed)
            print(
                json.dumps(
                    dict(
                        group=args.group,
                        recipe=recipe,
                        size=n,
                        seed=seed,
                        seconds=perf_counter() - start,
                        **result,
                    )
                ),
                flush=True,
            )


if __name__ == "__main__":
    main()
