"""Benchmark v1 vs v2 enclosure generation across strategies and board sizes.

Produces a reproducible JSON report comparing certified optimal scores, greedy
gaps, terrain diversity, wall-clock solve times, and generation success rates.
Wall-clock elapsed time is measured per seed (including rejected attempts),
separately from CP-SAT deterministic work. Inconclusive search counts are
reported per run. These are difficulty proxies, not calibrated human
difficulty ratings.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from dataclasses import asdict
from importlib.metadata import version
from pathlib import Path
from time import monotonic
from typing import Any

from queens_engine.enclosure import EnclosureGrid
from queens_engine.enclosure_gen import (
    EnclosureGenerationError,
    generate_with_report,
)
from queens_engine.enclosure_gen_v2 import (
    STRATEGIES,
    EnclosureV2GenerationError,
    generate_v2_with_report,
)
from queens_engine.enclosure_solver import EnclosureSolverTimeoutError


def _snapshot(grid: EnclosureGrid) -> str:
    water = set(grid.water)
    return "\n".join(
        "".join(
            "H" if cell == grid.horse else "~" if cell in water else "."
            for cell in range(row * grid.size, (row + 1) * grid.size)
        )
        for row in range(grid.size)
    )


def _summarize(boards: list[dict[str, Any]], rejections: Counter[str]) -> dict[str, Any]:
    """Summarize board metrics and rejection counts.

    Wall-clock elapsed time per seed is reported separately from CP-SAT
    deterministic work. Inconclusive search counts are included.
    """
    summary: dict[str, Any] = {
        "count": len(boards),
        "inconclusive_count": rejections.get("inconclusive", 0),
        "total_rejections": sum(rejections.values()),
        "rejections": dict(sorted(rejections.items())),
    }
    if not boards:
        return summary

    scores = [int(b["score"]) for b in boards]
    gaps = [int(b["greedy_gap"]) for b in boards]
    elapsed = [float(b["elapsed_seconds"]) for b in boards]
    det_times = [float(b["deterministic_time"]) for b in boards]
    branches = [int(b["branches"]) for b in boards]
    budgets = [int(b["budget"]) for b in boards]
    water_cells = [int(b["water_cells"]) for b in boards]
    components = [int(b["water_components"]) for b in boards]
    bottlenecks = [int(b["bottlenecks"]) for b in boards]

    summary.update(
        {
            "score_min": min(scores),
            "score_max": max(scores),
            "score_avg": sum(scores) / len(scores),
            "greedy_gap_min": min(gaps),
            "greedy_gap_max": max(gaps),
            "greedy_gap_avg": sum(gaps) / len(gaps),
            "elapsed_seconds_avg": sum(elapsed) / len(elapsed),
            "elapsed_seconds_max": max(elapsed),
            "deterministic_time_avg": sum(det_times) / len(det_times),
            "branches_avg": sum(branches) / len(branches),
            "budget_min": min(budgets),
            "budget_max": max(budgets),
            "water_cells_avg": sum(water_cells) / len(water_cells),
            "water_components_avg": sum(components) / len(components),
            "bottlenecks_avg": sum(bottlenecks) / len(bottlenecks),
        }
    )

    # V2-specific quality metrics (may not be present for v1)
    if "initial_reachable_pct" in boards[0]:
        reachable = [float(b["initial_reachable_pct"]) for b in boards]
        utilization = [float(b["budget_utilization_pct"]) for b in boards]
        summary["initial_reachable_pct_avg"] = sum(reachable) / len(reachable)
        summary["budget_utilization_pct_avg"] = sum(utilization) / len(utilization)

    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seeds", type=int, default=20)
    parser.add_argument("--output", type=Path)
    parser.add_argument(
        "--sizes",
        type=int,
        nargs="+",
        default=[10, 12],
        help="Board sizes for v2 (v1 is always 8)",
    )
    args = parser.parse_args(argv)
    if args.seeds < 1:
        parser.error("--seeds must be positive")

    started = monotonic()
    runs: dict[str, Any] = {}
    errors: list[dict[str, Any]] = []

    # V1 baseline (8x8)
    v1_boards: list[dict[str, Any]] = []
    v1_rejections: Counter[str] = Counter()
    for seed in range(args.seeds):
        seed_started = monotonic()
        try:
            grid, gen_report = generate_with_report(seed)
            elapsed = monotonic() - seed_started
            v1_rejections.update(gen_report.rejections)
            v1_boards.append(
                {
                    "seed": seed,
                    "score": grid.optimal_score,
                    "budget": grid.wall_budget,
                    "snapshot": _snapshot(grid),
                    "elapsed_seconds": elapsed,
                    **asdict(gen_report),
                }
            )
        except EnclosureGenerationError as exc:
            v1_rejections.update(exc.rejections)
            errors.append({"run": "v1-8x8", "seed": seed, "error": str(exc)})
        except EnclosureSolverTimeoutError as exc:
            errors.append({"run": "v1-8x8", "seed": seed, "error": str(exc), "aborted": True})
            break
    runs["v1-8x8"] = {
        "summary": _summarize(v1_boards, v1_rejections),
        "boards": v1_boards,
    }

    # V2 experiments
    for size in args.sizes:
        for strategy_name in STRATEGIES:
            run_key = f"v2-{size}x{size}-{strategy_name}"
            v2_boards: list[dict[str, Any]] = []
            v2_rejections: Counter[str] = Counter()
            for seed in range(args.seeds):
                seed_started = monotonic()
                try:
                    grid, gen_report = generate_v2_with_report(
                        seed, size=size, strategy=strategy_name
                    )
                    elapsed = monotonic() - seed_started
                    v2_rejections.update(gen_report.rejections)
                    v2_boards.append(
                        {
                            "seed": seed,
                            "score": grid.optimal_score,
                            "budget": grid.wall_budget,
                            "snapshot": _snapshot(grid),
                            "elapsed_seconds": elapsed,
                            **asdict(gen_report),
                        }
                    )
                except (EnclosureGenerationError, EnclosureV2GenerationError) as exc:
                    v2_rejections.update(exc.rejections)
                    errors.append({"run": run_key, "seed": seed, "error": str(exc)})
                except EnclosureSolverTimeoutError as exc:
                    errors.append(
                        {
                            "run": run_key,
                            "seed": seed,
                            "error": str(exc),
                            "aborted": True,
                        }
                    )
                    break
            runs[run_key] = {
                "summary": _summarize(v2_boards, v2_rejections),
                "boards": v2_boards,
            }

    report: dict[str, Any] = {
        "requested_seeds": args.seeds,
        "solver_version": version("ortools"),
        "runs": runs,
        "errors": errors,
        "elapsed_seconds": monotonic() - started,
    }

    output = json.dumps(report, indent=2) + "\n"
    if args.output:
        args.output.write_text(output, encoding="utf-8")
    else:
        print(output, end="")
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
