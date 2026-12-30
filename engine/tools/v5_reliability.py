"""Offline matched Enclosure screens. Each job has a hard subprocess deadline."""

import argparse
import json
import os
import platform
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import date, timedelta
from importlib.metadata import version
from pathlib import Path
from time import monotonic, process_time
from typing import Any
from unittest.mock import patch

from tools.generate import seed_from_date

from queens_engine import enclosure_gen_v4 as v4
from queens_engine import enclosure_gen_v5 as v5
from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_solution import make_solution
from queens_engine.enclosure_solver import OptimalResult, solve_optimal

# Keep the entire original ten first. Extend with consecutive M4.4 dates.
SEEDS = [
    3147769262,
    2469274202,
    1388818775,
    445718731,
    777777777,
    123456789,
    987654321,
    555555555,
    242424242,
    909090909,
]
for offset in range(100):
    day = date(2027, 1, 1) + timedelta(days=offset)
    candidate = seed_from_date(f"{day}-enclosure")
    if candidate not in SEEDS:
        SEEDS.append(candidate)

VARIANTS = {
    "winding": ("none", True),
    "mixed": ("cherry_bee", False),
    "both": ("cherry_bee", True),
}


def optimum(grid: EnclosureGrid) -> int:
    result = solve_optimal(grid, max_deterministic_time=v5.SOLVER_WORK)
    if not isinstance(result, OptimalResult) or result.best_bound != result.score:
        raise ValueError(f"unproved ablation: {result.status}")
    return result.score


def certify(report: v4.Report | v5.V5Report) -> dict[str, Any]:
    grid, result = report.grid, report.result
    mechanics = grid.mechanics
    check = evaluate(grid, result.walls)
    if (
        not mechanics
        or check.escaped
        or check.score != result.score
        or result.best_bound != result.score
        or grid.optimal_score != result.score
    ):
        raise ValueError("invalid generation certificate")
    # Same fresh solve and independent replay as the publisher. No writes.
    make_solution("2027-01-01-enclosure", grid)
    neutral = replace(grid, optimal_score=None)
    removed: list[int] = []
    regrets: list[int] = []
    for tile in mechanics.tiles:
        remaining = tuple(t for t in mechanics.tiles if t != tile)
        without = optimum(replace(neutral, mechanics=replace(mechanics, tiles=remaining)))
        removed.append(without)
        regret = result.score - without - min(0, tile[1])
        if not v4.MIN_GAIN <= regret < abs(tile[1]):
            raise ValueError("weak tile")
        regrets.append(regret)
    if isinstance(report, v5.V5Report) and tuple(regrets) != report.tile_regrets:
        raise ValueError("inconsistent tile regrets")
    gain = None
    remote = None
    if grid.portal:
        plain = replace(neutral, mechanics=replace(mechanics, portal=()))
        gain = result.score - optimum(plain)
        far = set(check.reachable) - set(evaluate(plain, result.walls).reachable)
        remote = len(far)
        near = tuple(w for w in result.walls if not far.intersection(grid.adjacent(w)))
        if min(gain, remote) < v4.MIN_PORTAL_GAIN or not evaluate(grid, near).escaped:
            raise ValueError("weak portal")
    if gain != report.portal_gain:
        raise ValueError("inconsistent portal gain")
    return {
        "bound": result.best_bound,
        "area": len(check.reachable),
        "without": removed,
        "regrets": regrets,
        "gain": gain,
        "remote": remote,
    }


def sample(variant: str, seed: int) -> dict[str, Any]:
    start, cpu = monotonic(), process_time()
    seen: set[EnclosureGrid] = set()
    stats: Counter[str] = Counter()
    solve_seconds = 0.0
    record: dict[str, Any] = {"stats": stats, "phase": "generate"}

    def counted(grid: EnclosureGrid, *, max_deterministic_time: float) -> object:
        nonlocal solve_seconds
        key = grid if grid.mechanics else replace(grid, mechanics=Mechanics(2, (), ()))
        if key in seen:
            stats["repeat"] += 1
        seen.add(key)
        stats["calls"] += 1
        before = monotonic()
        answer = solve_optimal(grid, max_deterministic_time=max_deterministic_time)
        solve_seconds += monotonic() - before
        stats[answer.status] += 1
        if stats["calls"] % 25 == 0:
            print(json.dumps({"stats": stats, "solver": round(solve_seconds, 3)}), flush=True)
        return answer

    try:
        with patch.object(v4 if variant == "v4" else v5, "solve_optimal", counted):
            if variant == "v4":
                report = v4.generate_with_report(seed)
            elif variant == "staged":
                report = v5.generate_staged(seed)
            else:
                tiles, portal = VARIANTS[variant]
                report = v5.generate_v5_with_report(
                    seed, tile_set=tiles, winding=portal, portal=portal
                )
        grid = report.grid
        beam = report.beam if isinstance(report, v4.Report) else report.beam_score
        record.update(
            phase="certify",
            generation=round(monotonic() - start, 3),
            attempts=report.attempts,
            rejections=report.rejections,
            size=grid.size,
            strategy=report.strategy,
            score=report.result.score,
            changed=report.changed_cells,
            greedy_gap=report.result.score - max(report.greedy, report.reverse),
            beam_gap=report.result.score - beam,
            water=grid.water,
            horse=grid.horse,
            budget=grid.wall_budget,
            tiles=grid.mechanics.tiles if grid.mechanics else (),
            portal=grid.portal,
            walls=report.result.walls,
        )
        print(json.dumps(record), flush=True)
        record.update(certify(report))
        record.update(status="ok", phase="done")
    except EnclosureGenerationError as error:
        record.update(status="exhausted", rejections=error.rejections, attempts=v5.MAX_ATTEMPTS)
    except Exception as error:
        record.update(status="error", error=repr(error))
    record.update(
        solver=round(solve_seconds, 3),
        seconds=round(monotonic() - start, 3),
        cpu=round(process_time() - cpu, 3),
    )
    return record


def run() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("variants", nargs="+", choices=["v4", "staged", *VARIANTS])
    parser.add_argument("--count", type=int, choices=range(1, 101), default=10)
    parser.add_argument("--workers", type=int, choices=range(1, 5), default=4)
    parser.add_argument("--seconds", type=int, default=60)
    parser.add_argument("--total", type=int, default=245)
    args = parser.parse_args()
    runtime = {
        "os": platform.system(),
        "machine": platform.machine(),
        "python": platform.python_version(),
        "ortools": version("ortools"),
    }
    start = monotonic()
    deadline = start + args.total

    def job(task: tuple[str, int]) -> dict[str, Any]:
        variant, seed = task
        began = monotonic()
        remaining = deadline - began
        row: dict[str, Any] = {
            "variant": variant,
            "seed": seed,
            "runtime": runtime,
            "load": round(os.getloadavg()[0], 2),
        }
        if remaining <= 0:
            return dict(row, status="unstarted", wall=0)
        cmd = [sys.executable, "-m", "tools.v5_reliability", "--one", variant, str(seed)]
        try:
            child = subprocess.run(
                cmd, capture_output=True, timeout=min(remaining, args.seconds), check=True
            )
            row.update(json.loads(child.stdout.splitlines()[-1]))
        except subprocess.TimeoutExpired as error:
            for line in (error.stdout or b"").splitlines():
                if line.endswith(b"}"):
                    row.update(json.loads(line))
            row.update(status="cap" if remaining < args.seconds else "timeout")
        except subprocess.CalledProcessError as error:
            row.update(status="crash", error=error.stderr.decode()[-500:])
        return dict(row, wall=round(monotonic() - began, 3))

    tasks = [(variant, seed) for seed in SEEDS[: args.count] for variant in args.variants]
    with args.output.open("x") as output, ThreadPoolExecutor(args.workers) as pool:
        for record in pool.map(job, tasks):
            print(json.dumps(record, separators=(",", ":")), file=output, flush=True)
            print(
                record["variant"],
                record["seed"],
                record["status"],
                record["wall"],
                record.get("stats"),
                flush=True,
            )
    print("Elapsed", round(monotonic() - start, 2))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--one"]:
        print(json.dumps(sample(sys.argv[2], int(sys.argv[3]))))
    else:
        run()
