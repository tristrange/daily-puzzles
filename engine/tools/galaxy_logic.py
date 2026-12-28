"""Read-only Galaxies archive audit and optional fixed-seed v1 acceptance study."""

import argparse
import hashlib
import json
import subprocess
from collections import Counter
from dataclasses import dataclass
from itertools import batched
from time import perf_counter
from typing import Any

from tools.galaxies import ROOT

from queens_engine.galaxies import Board, solve
from queens_engine.galaxies_gen import SIZES, GenerationExhaustedError, generate
from queens_engine.galaxies_logic import replay


@dataclass(frozen=True)
class Case:
    name: str
    size: int
    centres: Board


def traces(cases: list[Case]) -> list[dict[str, Any]]:
    script = ROOT / "app/scripts/galaxy-traces.mjs"
    records: list[dict[str, Any]] = []
    for batch in batched(cases, 16, strict=False):
        data = "".join(json.dumps({"size": c.size, "centres": c.centres}) + "\n" for c in batch)
        output = subprocess.run(
            ["node", "--experimental-strip-types", str(script)],
            input=data,
            text=True,
            capture_output=True,
            check=True,
        )
        records.extend(json.loads(line) for line in output.stdout.splitlines())
    return records


def audit(cases: list[Case]) -> None:
    if not cases:
        raise ValueError("No Galaxies boards to audit")
    start = perf_counter()
    reports = traces(cases)
    elapsed = perf_counter() - start
    counts: Counter[str] = Counter()
    digest = hashlib.sha256()
    for trace in reports:
        digest.update(json.dumps(trace, sort_keys=True).encode())
    print("trace digest", digest.hexdigest())
    for case, trace in zip(cases, reports, strict=True):
        n, clues = case.size, case.centres
        domains = replay(n, clues, trace)
        oracle = solve(n, clues, budget=2000)
        if oracle.status != "unique" or any(
            owner not in d for owner, d in zip(oracle.solutions[0], domains, strict=True)
        ):
            raise ValueError(f"{case.name}: inconsistent with independent certification")
        unresolved = sum(len(d) > 1 for d in domains)
        rules = Counter(s["rule"] for s in trace["steps"])
        counts["baseline_complete"] += int(not oracle.unresolved)
        counts["logic_complete"] += int(not unresolved)
        counts["logic_rejected"] += int(bool(unresolved))
        counts["competitions"] += rules["competition"]
        counts["bridges"] += rules["bridge"]
        counts["boards_using_connectivity"] += int(bool(rules["disconnected"]))
        if unresolved or oracle.unresolved or case.name.startswith("2026-12-26"):
            print(case.name, "baseline free", len(oracle.unresolved), "free", unresolved, rules)
    print(len(cases), "boards", dict(counts), "TS batch incl. startup (s)", round(elapsed, 3))


def sweep(size: int, count: int) -> None:
    cases: list[Case] = []
    failed: list[int] = []
    attempts: list[int] = []
    irregular: list[int] = []
    regions: list[int] = []
    start = perf_counter()
    for seed in range(count):
        try:
            board = generate(size, seed)
        except GenerationExhaustedError:
            failed.append(seed)
            continue
        cases.append(Case(f"{size}x{size} seed {seed}", size, board.centres))
        attempts.append(board.attempt)
        irregular.append(board.irregular)
        regions.append(len(board.centres))
    print(size, "v1 generation (s)", round(perf_counter() - start, 3), "exhausted", failed)
    if cases:
        for name, data in (("attempts", attempts), ("irregular", irregular), ("regions", regions)):
            print(name, "min/mean/max", min(data), round(sum(data) / len(data), 2), max(data))
        audit(cases)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sweep", type=int, default=0, help="also measure seeds 0 to COUNT-1")
    args = parser.parse_args()
    archive: list[Case] = []
    for path in sorted((ROOT / "app/public/puzzles").glob("*-galaxies.json")):
        board = json.loads(path.read_text())["board"]
        archive.append(Case(path.stem, board["size"], tuple(map(tuple, board["centres"]))))
    for n in SIZES:
        print("archive", n)
        audit([case for case in archive if case.size == n])
    print("practice excluding introductions")
    catalog = json.loads((ROOT / "app/src/domain/galaxyPractice.json").read_text())
    audit(
        [
            Case(b["name"], b["size"], tuple(map(tuple, b["centres"])))
            for b in catalog
            if b["size"] in SIZES
        ]
    )
    if args.sweep:
        for n in SIZES:
            sweep(n, args.sweep)


if __name__ == "__main__":
    main()
