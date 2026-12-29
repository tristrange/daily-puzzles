"""Time public walks on the archive and a bounded, unfiltered fresh seed range."""

from __future__ import annotations

import argparse
import json
import math
import statistics
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path
from time import perf_counter
from typing import TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from tools.star_public_hints import PUBLIC_CHECKER

from queens_engine import STAR_BATTLE_SIZE, PuzzleType, dumps_puzzle, rulebook_for

_MAX_SEEDS = 500


class Result(TypedDict):
    name: str
    solved: bool
    directCount: int
    refutationCount: int
    walkMs: float
    slowestHintMs: float
    verifyMs: float


def _report(label: str, values: list[float], names: list[str]) -> None:
    if not values:
        return
    ordered = sorted(values)
    worst = names[values.index(ordered[-1])]
    print(
        f"  {label}: median {statistics.median(values):.1f} "
        f"p95 {ordered[math.ceil(0.95 * len(values)) - 1]:.1f} max {ordered[-1]:.1f} ({worst})"
    )


def _walk(names: list[str], timeout: int, batch: list[dict[str, str]] | None = None) -> None:
    start = perf_counter()
    args = ["--archive", "--stats"] if batch is None else ["--batch"]
    result = subprocess.run(
        ["node", str(PUBLIC_CHECKER), *args],
        input="" if batch is None else json.dumps(batch),
        text=True,
        capture_output=True,
        timeout=timeout,
        check=False,
    )
    if result.returncode not in (0, 1):
        raise RuntimeError(f"checker failed ({result.returncode}): {result.stderr.strip()}")
    rows: list[Result] = json.loads(result.stdout)["results"]
    stalls = [row["name"] for row in rows if row["solved"] is False]
    if (
        not rows
        or [row["name"] for row in rows] != names
        or any(type(row["solved"]) is not bool for row in rows)
        or result.returncode != int(bool(stalls))
    ):
        raise RuntimeError("incomplete or inconsistent verifier report")
    print(
        f"  solved {len(rows) - len(stalls)}/{len(rows)}, rejection {len(stalls) / len(rows):.1%}, "
        f"checker wall {perf_counter() - start:.2f}s"
    )
    if stalls:
        print("  stalled", *stalls)
    print(
        f"  direct {sum(row['directCount'] for row in rows)}, "
        f"refutations {sum(row['refutationCount'] for row in rows)}, "
        f"boards using refutations {sum(row['refutationCount'] > 0 for row in rows)}"
    )
    _report("direct", [row["directCount"] for row in rows], names)
    _report("refutations", [row["refutationCount"] for row in rows], names)
    _report("walk ms", [row["walkMs"] for row in rows], names)
    _report("slowest hint ms", [row["slowestHintMs"] for row in rows], names)
    solved = [row for row in rows if row["solved"]]
    _report("verify ms", [row["verifyMs"] for row in solved], [row["name"] for row in solved])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.star_public_gate_benchmark")
    parser.add_argument("--seeds", type=int, default=100)
    parser.add_argument("--size", type=int, choices=(8, 9), default=STAR_BATTLE_SIZE)
    parser.add_argument("--seed-start", type=int, default=900_001)
    parser.add_argument("--timeout", type=int, default=600, help="seconds per checker process")
    parser.add_argument("--skip-archive", action="store_true")
    args = parser.parse_args(argv)
    if not 1 <= args.seeds <= _MAX_SEEDS or not 0 <= args.seed_start <= 2**32 - args.seeds:
        parser.error(f"choose 1..{_MAX_SEEDS} seeds within the unsigned 32-bit range")
    if args.timeout <= 0:
        parser.error("timeout must be positive")

    if not args.skip_archive:
        print("Committed archive")
        directory = PUBLIC_CHECKER.parents[1] / "public" / "puzzles"
        _walk(sorted(path.name for path in directory.glob("*-star.json")), args.timeout)

    last = args.seed_start + args.seeds - 1
    print(f"Fresh {args.size}x{args.size} seeds {args.seed_start}..{last}")
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    batch: list[dict[str, str]] = []
    times: list[float] = []
    for offset in range(args.seeds):
        seed = args.seed_start + offset
        day = date(2099, 1, 1) + timedelta(days=offset)
        start = perf_counter()
        # A failed draw invalidates this fixed sample. Never silently omit a seed.
        puzzle = book.generate(seed=seed, puzzle_id=f"{day.isoformat()}-star", size=args.size)
        times.append((perf_counter() - start) * 1000)
        batch.append({"name": f"seed-{seed}", "contents": dumps_puzzle(puzzle)})
    names = [entry["name"] for entry in batch]
    _report("generation ms", times, names)
    _walk(names, args.timeout, batch)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
