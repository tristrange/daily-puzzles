"""Generate the M4.3B experimental board collection with certified witnesses.

Produces 20-24 original boards across categories (classic, bonus, penalty,
bonus+penalty, portal, all) and sizes (12, 14, 15, 16). Every board is
fully certified by CP-SAT with a replayed witness. Mechanic influence is
verified by solving alternate-rules variants.

Outputs:
- app/src/domain/enclosureExperimentalPreviews.json
- app/src/domain/enclosureExperimentalSolutions.json
- measurements/enclosure-m43b-collection.json (benchmark data)

Usage from engine/:
    uv run python -m tools.enclosure_collect_v3 --output-dir ../app/src/domain
"""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict
from pathlib import Path
from time import monotonic
from typing import Any

from queens_engine.enclosure import EnclosureGrid
from queens_engine.enclosure_gen_v3 import (
    EnclosureV3GenerationError,
    MechanicCategory,
    generate_v3_with_report,
)
from queens_engine.enclosure_solution import Solution, make_solution
from queens_engine.enclosure_solver import EnclosureSolverTimeoutError

ROOT = Path(__file__).resolve().parents[2]

# Target collection: 20 boards across 6 categories and 4 sizes.
# fragmented_grid is slow at 14+ (many inconclusive solves), so larger
# boards use scattered_bars and checkerboard which certify faster.
CATEGORY_SIZE_PLAN: list[tuple[MechanicCategory, int, str]] = [
    # (category, size, strategy)
    ("classic", 12, "fragmented_grid"),
    ("classic", 12, "scattered_bars"),
    ("classic", 14, "scattered_bars"),
    ("classic", 16, "checkerboard"),
    ("bonus", 12, "fragmented_grid"),
    ("bonus", 12, "checkerboard"),
    ("bonus", 14, "scattered_bars"),
    ("bonus", 15, "checkerboard"),
    ("penalty", 12, "fragmented_grid"),
    ("penalty", 12, "scattered_bars"),
    ("penalty", 14, "checkerboard"),
    ("bonus_penalty", 12, "fragmented_grid"),
    ("bonus_penalty", 12, "checkerboard"),
    ("bonus_penalty", 14, "scattered_bars"),
    ("portal", 12, "fragmented_grid"),
    ("portal", 12, "scattered_bars"),
    ("portal", 14, "checkerboard"),
    ("all", 12, "fragmented_grid"),
    ("all", 14, "scattered_bars"),
    ("all", 16, "checkerboard"),
]

CATEGORY_LABELS: dict[str, str] = {
    "classic": "Classic terrain",
    "bonus": "Bonus tiles",
    "penalty": "Penalty tiles",
    "bonus_penalty": "Bonus + penalty",
    "portal": "Portal pair",
    "all": "All mechanics",
}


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


def _grid_to_preview(
    grid: EnclosureGrid,
    report: dict[str, Any],
    category: str,
) -> dict[str, Any]:
    """Convert a certified grid to the preview JSON format."""
    entry: dict[str, Any] = {
        "size": grid.size,
        "water": list(grid.water),
        "horse": grid.horse,
        "wallBudget": grid.wall_budget,
        "optimalScore": grid.optimal_score,
        "category": category,
        "categoryLabel": CATEGORY_LABELS.get(category, category),
        "strategy": report.get("strategy", ""),
        "seed": report.get("seed", 0),
        "greedyGap": report.get("greedy_gap"),
        "greedyScore": report.get("greedy_score"),
        "recipeVersion": 3,
    }
    if grid.mechanics is not None:
        entry["mechanics"] = {
            "version": grid.mechanics.version,
            "tiles": [list(t) for t in grid.mechanics.tiles],
            "portal": list(grid.mechanics.portal),
        }
    # Include influence data for metadata display.
    influences = report.get("influences", [])
    if influences:
        entry["influences"] = [
            {
                "category": inf["category"],
                "regret": inf["regret"],
                "reachableDelta": inf["reachable_delta"],
                "wallsChanged": inf["walls_changed"],
            }
            for inf in influences
        ]
    return entry


def collect_boards(
    *,
    max_seeds_per_slot: int = 20,
    verify_influence: bool = True,
    output_dir: Path | None = None,
) -> tuple[list[dict[str, Any]], list[Solution], dict[str, Any]]:
    """Generate the board collection. Returns (previews, solutions, benchmark)."""
    previews: list[dict[str, Any]] = []
    solutions: list[Solution] = []
    benchmark: dict[str, Any] = {
        "recipe_version": 3,
        "generated_at": monotonic(),
        "slots": [],
        "errors": [],
    }

    def save_partial() -> None:
        """Save partial results after each board."""
        if output_dir is None:
            return
        output_dir.mkdir(parents=True, exist_ok=True)
        (output_dir / "enclosureExperimentalPreviews.json").write_text(
            json.dumps(previews, indent=2) + "\n", encoding="utf-8"
        )
        (output_dir / "enclosureExperimentalSolutions.json").write_text(
            json.dumps(solutions, separators=(",", ":")) + "\n", encoding="utf-8"
        )

    for slot_index, (category, size, strategy) in enumerate(CATEGORY_SIZE_PLAN):
        slot_started = monotonic()
        slot_result: dict[str, Any] = {
            "slot": slot_index,
            "category": category,
            "size": size,
            "strategy": strategy,
            "accepted_seed": None,
            "attempts": 0,
            "elapsed_seconds": 0,
            "rejections": {},
        }

        accepted = False
        for seed in range(max_seeds_per_slot):
            print(
                f"  Slot {slot_index + 1}/{len(CATEGORY_SIZE_PLAN)}: "
                f"{category} {size}x{size} seed={seed}...",
                flush=True,
            )
            try:
                grid, report = generate_v3_with_report(
                    seed,
                    size=size,
                    strategy=strategy,
                    category=category,
                    verify_influence=verify_influence,
                )
                slot_result["accepted_seed"] = seed
                slot_result["attempts"] = report.attempts
                slot_result["rejections"] = report.rejections
                slot_result["elapsed_seconds"] = monotonic() - slot_started

                preview_id = f"2000-02-{len(previews) + 1:02d}-enclosure"
                report_dict = asdict(report)
                # Convert influences to dicts for JSON serialization.
                report_dict["influences"] = [asdict(inf) for inf in report.influences]

                preview = _grid_to_preview(grid, report_dict, category)
                previews.append(preview)

                solution = make_solution(preview_id, grid)
                solutions.append(solution)

                slot_result["optimal_score"] = grid.optimal_score
                slot_result["greedy_gap"] = report.greedy_gap
                slot_result["snapshot"] = _snapshot(grid)
                slot_result["influences"] = [asdict(inf) for inf in report.influences]
                accepted = True
                save_partial()
                break
            except EnclosureV3GenerationError as exc:
                slot_result["rejections"] = exc.rejections
                continue
            except EnclosureSolverTimeoutError as exc:
                benchmark["errors"].append(
                    {"slot": slot_index, "seed": seed, "error": str(exc), "aborted": True}
                )
                break

        if not accepted:
            slot_result["error"] = "no certified board found"
            benchmark["errors"].append(slot_result)

        benchmark["slots"].append(slot_result)

    benchmark["total_boards"] = len(previews)
    benchmark["elapsed_seconds"] = monotonic() - benchmark["generated_at"]
    del benchmark["generated_at"]
    return previews, solutions, benchmark


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=ROOT / "app/src/domain",
    )
    parser.add_argument(
        "--measurements-dir",
        type=Path,
        default=ROOT / "docs/measurements",
    )
    parser.add_argument("--max-seeds", type=int, default=20)
    parser.add_argument("--no-verify", action="store_true")
    args = parser.parse_args()

    print(f"Generating {len(CATEGORY_SIZE_PLAN)} boards...")
    previews, solutions, benchmark = collect_boards(
        max_seeds_per_slot=args.max_seeds,
        verify_influence=not args.no_verify,
        output_dir=args.output_dir,
    )

    # Write preview JSON.
    previews_path = args.output_dir / "enclosureExperimentalPreviews.json"
    previews_path.write_text(json.dumps(previews, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(previews)} previews to {previews_path}")

    # Write solutions JSON.
    solutions_path = args.output_dir / "enclosureExperimentalSolutions.json"
    solutions_path.write_text(json.dumps(solutions, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {len(solutions)} solutions to {solutions_path}")

    # Write benchmark data.
    args.measurements_dir.mkdir(parents=True, exist_ok=True)
    benchmark_path = args.measurements_dir / "enclosure-m43b-collection.json"
    benchmark_path.write_text(json.dumps(benchmark, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote benchmark to {benchmark_path}")

    # Print summary.
    print("\n=== Collection Summary ===")
    for slot in benchmark["slots"]:
        status = "OK" if slot.get("accepted_seed") is not None else "FAIL"
        seed = slot.get("accepted_seed", "-")
        score = slot.get("optimal_score", "-")
        gap = slot.get("greedy_gap", "-")
        elapsed = slot.get("elapsed_seconds", 0)
        print(
            f"  [{status}] {slot['category']:15s} {slot['size']}x{slot['size']} "
            f"seed={seed} score={score} gap={gap} ({elapsed:.1f}s)"
        )
    if benchmark["errors"]:
        print(f"\n{len(benchmark['errors'])} errors encountered")


if __name__ == "__main__":
    main()
