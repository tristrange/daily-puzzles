"""Benchmark v3 experimental generation with mechanic influence analysis.

Extends the v2 benchmark with:
- Portal-aware greedy diagnostics (protected endpoints, forced traversal)
- Missing greedy solutions reported as null (distinct from valid zero scores)
- Mechanic influence: compare optima with and without each mechanic
- Near-optimal score distributions and alternate strategy sampling
- Area vs weighted score kept as separate diagnostics
- Generation acceptance rates and certification costs

Usage from engine/:
    uv run python -m tools.enclosure_benchmark_v3 --seeds 5 --output /tmp/bench-v3.json
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from dataclasses import replace
from importlib.metadata import version
from pathlib import Path
from time import monotonic
from typing import Any

from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_gen_v3 import (
    EnclosureV3GenerationError,
    MechanicCategory,
    generate_v3_with_report,
    weighted_greedy_diagnostics,
)
from queens_engine.enclosure_solver import (
    EnclosureSolverTimeoutError,
    OptimalResult,
    solve_optimal,
)

CATEGORIES: list[MechanicCategory] = [
    "classic",
    "bonus",
    "penalty",
    "bonus_penalty",
    "portal",
    "all",
]


def _snapshot(grid: EnclosureGrid) -> str:
    water = set(grid.water)
    tiles = dict(grid.mechanics.tiles) if grid.mechanics else {}
    portal = set(grid.portal)
    rows: list[str] = []
    for row in range(grid.size):
        line = ""
        for col in range(grid.size):
            cell = row * grid.size + col
            if cell == grid.horse:
                line += "H"
            elif cell in water:
                line += "~"
            elif cell in portal:
                line += "O"
            elif cell in tiles:
                line += "+" if tiles[cell] > 0 else "-"
            else:
                line += "."
        rows.append(line)
    return "\n".join(rows)


def _area_and_weighted(grid: EnclosureGrid, walls: tuple[int, ...]) -> dict[str, Any]:
    """Separate area (reachable count) from weighted score."""
    result = evaluate(grid, walls)
    area = len(result.reachable)
    land_count = grid.cell_count - len(grid.water)
    mechanics_tiles = grid.mechanics.tiles if grid.mechanics else ()
    tile_adjustment = sum(delta for cell, delta in mechanics_tiles if cell in result.reachable)
    return {
        "area": area,
        "area_pct": area / land_count if land_count else 0,
        "tile_adjustment": tile_adjustment,
        "weighted_score": result.score,
        "escaped": result.escaped,
    }


def _regret(score_with: int, replay_score: int, replay_escaped: bool) -> int:
    """Compute regret: score lost by replaying alternate-rules witness."""
    return score_with - replay_score if not replay_escaped else score_with


def _mechanic_influence_analysis(grid: EnclosureGrid) -> dict[str, Any] | None:
    """Compare optimal with and without each mechanic present."""
    if grid.mechanics is None:
        return None

    full_result = solve_optimal(grid)
    if not isinstance(full_result, OptimalResult):
        return None

    analysis: dict[str, Any] = {
        "full_score": full_result.score,
        "full_walls": list(full_result.walls),
        "mechanics": {},
    }

    tiles = list(grid.mechanics.tiles)
    portal = grid.mechanics.portal

    # Bonus influence: remove positive tiles.
    if any(d > 0 for _, d in tiles):
        other = tuple((c, d) for c, d in tiles if d <= 0)
        without = replace(
            grid,
            mechanics=Mechanics(2, other, portal) if other or portal else None,
        )
        result = solve_optimal(without)
        if isinstance(result, OptimalResult):
            replay = evaluate(grid, result.walls)
            analysis["mechanics"]["bonus"] = {
                "score_without": result.score,
                "score_with": full_result.score,
                "regret": _regret(full_result.score, replay.score, replay.escaped),
                "walls_changed": set(result.walls) != set(full_result.walls),
            }

    # Penalty influence: remove negative tiles.
    if any(d < 0 for _, d in tiles):
        other = tuple((c, d) for c, d in tiles if d >= 0)
        without = replace(
            grid,
            mechanics=Mechanics(2, other, portal) if other or portal else None,
        )
        result = solve_optimal(without)
        if isinstance(result, OptimalResult):
            replay = evaluate(grid, result.walls)
            analysis["mechanics"]["penalty"] = {
                "score_without": result.score,
                "score_with": full_result.score,
                "regret": _regret(full_result.score, replay.score, replay.escaped),
                "walls_changed": set(result.walls) != set(full_result.walls),
            }

    # Portal influence: remove portal.
    if portal:
        without = replace(
            grid,
            mechanics=Mechanics(2, tuple(tiles), ()) if tiles else None,
        )
        result = solve_optimal(without)
        if isinstance(result, OptimalResult):
            full_eval = evaluate(grid, full_result.walls)
            without_eval = evaluate(without, result.walls)
            analysis["mechanics"]["portal"] = {
                "score_without": result.score,
                "score_with": full_result.score,
                "reachable_delta": abs(len(full_eval.reachable) - len(without_eval.reachable)),
                "walls_changed": set(result.walls) != set(full_result.walls),
            }

    return analysis


def main() -> None:  # noqa: PLR0912, PLR0915
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seeds", type=int, default=3)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--sizes", type=int, nargs="+", default=[12])
    parser.add_argument("--no-influence", action="store_true")
    args = parser.parse_args()

    started = monotonic()
    runs: dict[str, Any] = {}
    errors: list[dict[str, Any]] = []

    for size in args.sizes:
        for category in CATEGORIES:
            run_key = f"v3-{size}x{size}-{category}"
            boards: list[dict[str, Any]] = []
            rejections: Counter[str] = Counter()

            for seed in range(args.seeds):
                seed_started = monotonic()
                try:
                    grid, report = generate_v3_with_report(
                        seed,
                        size=size,
                        category=category,
                        verify_influence=False,
                    )
                    elapsed = monotonic() - seed_started
                    rejections.update(report.rejections)

                    greedy_score, greedy_scores, _plateau = weighted_greedy_diagnostics(grid)
                    area_data = _area_and_weighted(grid, ())  # Initial state

                    greedy_gap = None
                    if greedy_score is not None and grid.optimal_score is not None:
                        greedy_gap = grid.optimal_score - greedy_score

                    entry: dict[str, Any] = {
                        "seed": seed,
                        "score": grid.optimal_score,
                        "budget": grid.wall_budget,
                        "snapshot": _snapshot(grid),
                        "elapsed_seconds": elapsed,
                        "greedy_score": greedy_score,
                        "greedy_scores": list(greedy_scores),
                        "greedy_gap": greedy_gap,
                        "initial_area": area_data["area"],
                        "initial_area_pct": area_data["area_pct"],
                        "attempts": report.attempts,
                        "deterministic_time": report.deterministic_time,
                        "branches": report.branches,
                        "water_components": report.water_components,
                        "bottlenecks": report.bottlenecks,
                        "initial_reachable_pct": report.initial_reachable_pct,
                        "budget_utilization_pct": report.budget_utilization_pct,
                    }

                    if grid.mechanics:
                        entry["mechanics"] = {
                            "tiles": [list(t) for t in grid.mechanics.tiles],
                            "portal": list(grid.mechanics.portal),
                        }

                    if not args.no_influence and grid.mechanics:
                        influence = _mechanic_influence_analysis(grid)
                        if influence:
                            entry["influence_analysis"] = influence

                    boards.append(entry)
                except EnclosureV3GenerationError as exc:
                    rejections.update(exc.rejections)
                    errors.append({"run": run_key, "seed": seed, "error": str(exc)})
                except EnclosureSolverTimeoutError as exc:
                    errors.append(
                        {"run": run_key, "seed": seed, "error": str(exc), "aborted": True}
                    )
                    break

            # Summarize.
            summary: dict[str, Any] = {
                "count": len(boards),
                "total_rejections": sum(rejections.values()),
                "rejections": dict(sorted(rejections.items())),
            }
            if boards:
                scores = [b["score"] for b in boards if b["score"] is not None]
                gaps = [b["greedy_gap"] for b in boards if b["greedy_gap"] is not None]
                summary["score_min"] = min(scores) if scores else None
                summary["score_max"] = max(scores) if scores else None
                summary["greedy_gap_avg"] = sum(gaps) / len(gaps) if gaps else None
                summary["elapsed_avg"] = sum(b["elapsed_seconds"] for b in boards) / len(boards)
                summary["deterministic_time_avg"] = sum(
                    b["deterministic_time"] for b in boards
                ) / len(boards)

            runs[run_key] = {"summary": summary, "boards": boards}

    benchmark_report: dict[str, Any] = {
        "requested_seeds": args.seeds,
        "solver_version": version("ortools"),
        "runs": runs,
        "errors": errors,
        "elapsed_seconds": monotonic() - started,
    }

    output = json.dumps(benchmark_report, indent=2) + "\n"
    if args.output:
        args.output.write_text(output, encoding="utf-8")
        print(f"Wrote benchmark to {args.output}")
    else:
        print(output, end="")

    # Print summary.
    print("\n=== Benchmark Summary ===")
    for run_key, run_data in runs.items():
        s = run_data["summary"]
        print(f"  {run_key}: count={s['count']}, rejections={s['total_rejections']}")


if __name__ == "__main__":
    main()
