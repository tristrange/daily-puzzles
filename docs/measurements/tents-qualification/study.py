"""Read-only qualification study. Run from this directory using the engine environment."""

import csv
import hashlib
import json
import subprocess
import sys
from collections import Counter
from dataclasses import asdict
from pathlib import Path

from queens_engine.prng import Prng
from queens_engine.tents import TentsGrid, TentsSearchLimitError, candidate, solutions
from queens_engine.tents_gen import (
    CONSTRUCTION_ATTEMPTS,
    SIDE,
    generate,
    has_easy_opening,
    solves_by_line_patterns,
)

from proof import Proof, require


def archive():
    for path in sorted(Path("../../../app/public/puzzles").glob("*-tents.json")):
        if path.name > "2027-01-01-tents.json":
            continue
        raw = json.loads(path.read_text())
        data = raw["board"]
        grid = TentsGrid(
            data["size"],
            tuple(data["trees"]),
            tuple(data["rowClues"]),
            tuple(data["colClues"]),
        )
        require(
            raw["generatorVersion"] == 1
            and grid.size == SIDE
            and len(grid.trees) == 18,
            path,
        )
        yield raw["id"], raw["seed"], grid


def measure(node, grid, answer, probe=False):
    node.stdin.write(json.dumps(dict(asdict(grid), probe=probe)) + "\n")
    node.stdin.flush()
    replay = json.loads(node.stdout.readline())
    proof = Proof(grid)
    tents, lines = proof.verify(replay, probe=probe)
    exact = proof.exact()
    require(exact == set(answer), "independent solution mismatch")
    require(replay["answer"] == sorted(exact), "Check not unique or disagrees")
    require(
        all((h["cell"] in exact) == (h["value"] == 1) for h in replay["hints"]),
        "wrong action",
    )
    if replay["status"] == "solved":
        require(tents == exact, "incomplete solution")
    extra = [h for h in replay["hints"] if h.get("rule") == "adjacent-line"]
    data = {
        "status": replay["status"],
        "extra": len(extra),
        "actions": len(replay["hints"]),
        "arrangements": len(lines),
        "distinct": len({n for n, _ in lines}),
        "overlap": sum(k > 1 for _, k in lines),
        "omitted": sum(k > 4 for _, k in lines),
        "sequence": " ".join(n[0] + n.split()[1] + "/" + str(k) for n, k in lines),
        "example": extra[0]["reason"] + " Cell " + str(extra[0]["cell"])
        if extra
        else "",
    }
    if probe:
        return data
    waves = proof.waves()
    require(waves is not None, "parallel proof stalled")
    return dict(
        data,
        waves=waves,
        spacing=int(proof.waves(False, False) is None),
        matching=int(proof.waves(False, True) is None),
        reach=int(proof.waves(True, False) is None),
    )


def seeds(group):
    if group == "fixed":
        return range(1, 25)
    require(group == "held", "expected archive, fixed or held")
    return [
        int.from_bytes(
            hashlib.sha256(f"tents-study-v1/{i}".encode()).digest()[:4], "big"
        )
        for i in range(64)
    ]


def stream(node, seed):
    rng = Prng(seed)
    counts = Counter()
    seen_probe = False
    for attempt in range(1, CONSTRUCTION_ATTEMPTS + 1):
        draw = rng.below(2**32)
        grid = candidate(draw, size=SIDE)
        if grid is None or min(*grid.rows, *grid.cols) == 0 or has_easy_opening(grid):
            counts["opening"] += 1
            continue
        try:
            offline = solves_by_line_patterns(grid)
            answers = solutions(grid)
        except TentsSearchLimitError:
            counts["limit"] += 1
            continue
        if len(answers) != 1:
            counts["nonunique"] += 1
            continue
        if offline:
            counts["admitted"] += 1
            if counts["admitted"] == 1:
                require(grid == generate(seed), "baseline stream drift")
        else:
            counts["offline_stall"] += 1
            if seen_probe:
                continue
            seen_probe = True
        metrics = measure(node, grid, answers[0], probe=not offline)
        yield dict(
            attempt=attempt,
            draw=draw,
            kind="candidate" if offline else "probe",
            rank=counts["admitted"] if offline else "",
            **metrics,
        )
        if counts["admitted"] == 12:
            break
    require(counts.total() == attempt, "construction accounting")
    yield {
        "kind": "total",
        "attempt": attempt,
        "rank": counts["admitted"],
        "opening": counts["opening"],
        "nonunique": counts["nonunique"],
        "limit": counts["limit"],
        "offline_stall": counts["offline_stall"],
    }


def main(node, group):
    boards = list(archive())
    if group == "archive":
        for name, seed, grid in boards:
            require(solves_by_line_patterns(grid), name)
            (answer,) = solutions(grid)
            yield dict(
                name=name, seed=seed, kind="archive", **measure(node, grid, answer)
            )
    else:
        roots = seeds(group)
        excluded = {seed for _, seed, _ in boards}
        if group == "held":
            excluded.update(seeds("fixed"))
        require(
            len(set(roots)) == len(roots) and not excluded.intersection(roots),
            "seed collision",
        )
        for seed in roots:
            for row in stream(node, seed):
                yield dict(name=group, seed=seed, **row)


FIELDS = [
    "name",
    "seed",
    "kind",
    "attempt",
    "draw",
    "rank",
    "opening",
    "nonunique",
    "limit",
    "offline_stall",
    "status",
    "extra",
    "waves",
    "spacing",
    "matching",
    "reach",
    "actions",
    "arrangements",
    "distinct",
    "overlap",
    "omitted",
    "sequence",
    "example",
]

if __name__ == "__main__":
    with subprocess.Popen(
        ["node", "replay.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as node:
        writer = csv.DictWriter(sys.stdout, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        for row in main(node, sys.argv[1]):
            writer.writerow(row)
            sys.stdout.flush()
        node.stdin.close()
        require(node.wait() == 0, "node failure")
