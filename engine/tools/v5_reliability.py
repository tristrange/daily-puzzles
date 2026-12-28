"""Bounded reliability benchmark for v5 variants vs matched v4 baseline.

Runs ~10 seeds per variant, recording ALL outcomes: successes, exhaustions,
timeouts, rejection reasons, timing, attempts, and exact ablation/witness data.

Variants:
- winding_portal_only: winding water + portal, no tiles
- cherry_bee_no_portal: mixed signs (cherry+bee), no portal, no winding
- dual_bee_winding_portal: same-sign bees with winding+portal

Matched baseline: v4 generate_with_report on the same seeds.

No attempt budget increases. Per-seed wall-clock timeout enforced.
Results written to JSONL for analysis.
"""

from __future__ import annotations

import json
import signal
import sys
from dataclasses import asdict
from time import monotonic
from typing import Any

from queens_engine.enclosure import evaluate
from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_gen_v4 import generate_with_report as generate_v4
from queens_engine.enclosure_gen_v5 import generate_v5_with_report
from queens_engine.enclosure_solver import OptimalResult, solve_optimal

# Bounded seed set: mix of previously-tested and fresh seeds
SEEDS = [
    3147769262, 2469274202, 1388818775, 445718731, 777777777,
    123456789, 987654321, 555555555, 242424242, 909090909,
]

# Per-seed wall-clock timeout (seconds)
SEED_TIMEOUT = 120

# Variants to test
VARIANTS = [
    ("winding_portal_only", {"tile_set": "none", "winding": True, "portal": True}),
    ("cherry_bee_no_portal", {"tile_set": "cherry_bee", "winding": False, "portal": False}),
    ("dual_bee_winding_portal", {"tile_set": "dual_bee", "winding": True, "portal": True}),
]


class SeedTimeoutError(Exception):
    pass


def _timeout_handler(signum: int, frame: Any) -> None:
    raise SeedTimeoutError


def _verify_witness(grid: Any, result: OptimalResult) -> dict[str, Any]:
    """Independent witness verification: replay walls, check score and bound."""
    checked = evaluate(grid, result.walls)
    return {
        "witness_replays": not checked.escaped and checked.score == result.score,
        "bound_matches": result.best_bound == result.score,
        "walls_count": len(result.walls),
        "budget": grid.wall_budget,
    }


def _ablation_check(grid: Any, result: OptimalResult) -> dict[str, Any]:
    """Per-mechanic ablation: solve without each tile/portal, record deltas."""
    ablation: dict[str, Any] = {"tiles": [], "portal": None}
    if not grid.mechanics:
        return ablation

    for cell, delta in grid.mechanics.tiles:
        other = tuple(t for t in grid.mechanics.tiles if t != (cell, delta))
        if other or grid.portal:
            from dataclasses import replace
            from queens_engine.enclosure import Mechanics
            ab_grid = replace(grid, mechanics=Mechanics(2, other, grid.portal))
        else:
            from dataclasses import replace
            ab_grid = replace(grid, mechanics=None)
        ab_result = solve_optimal(ab_grid, max_deterministic_time=0.18)
        if isinstance(ab_result, OptimalResult):
            ablation["tiles"].append({
                "cell": cell,
                "delta": delta,
                "score_without": ab_result.score,
                "score_with": result.score,
                "delta_score": result.score - ab_result.score,
            })
        else:
            ablation["tiles"].append({
                "cell": cell,
                "delta": delta,
                "error": "unproved",
            })

    if grid.portal:
        from dataclasses import replace
        plain = replace(grid, mechanics=replace(grid.mechanics, portal=()))
        ab_result = solve_optimal(plain, max_deterministic_time=0.18)
        if isinstance(ab_result, OptimalResult):
            ablation["portal"] = {
                "score_without": ab_result.score,
                "score_with": result.score,
                "gain": result.score - ab_result.score,
            }
        else:
            ablation["portal"] = {"error": "unproved"}

    return ablation


def run_v5_seed(seed: int, variant_name: str, config: dict[str, Any]) -> dict[str, Any]:
    """Run one v5 seed with timeout, recording all outcome data."""
    record: dict[str, Any] = {
        "variant": variant_name,
        "seed": seed,
        "generator": "v5",
    }
    start = monotonic()

    # Set per-seed timeout
    old_handler = signal.signal(signal.SIGALRM, _timeout_handler)
    signal.alarm(SEED_TIMEOUT)

    try:
        report = generate_v5_with_report(seed, **config)
        signal.alarm(0)
        elapsed = monotonic() - start

        grid = report.grid
        result = report.result

        record.update({
            "ok": True,
            "seconds": round(elapsed, 2),
            "attempts": report.attempts,
            "size": grid.size,
            "score": result.score,
            "strategy": report.strategy,
            "tile_regrets": list(report.tile_regrets),
            "portal_gain": report.portal_gain,
            "changed_cells": report.changed_cells,
            "greedy": report.greedy,
            "reverse": report.reverse,
            "beam": report.beam_score,
            "greedy_gap": result.score - max(report.greedy, report.reverse),
            "beam_gap": result.score - report.beam_score,
            "tiles": [list(t) for t in grid.mechanics.tiles] if grid.mechanics else [],
            "portal": list(grid.portal),
            "witness": _verify_witness(grid, result),
            "ablation": _ablation_check(grid, result),
            "rejections": report.rejections,
        })
    except SeedTimeoutError:
        signal.alarm(0)
        record.update({
            "ok": False,
            "timeout": True,
            "seconds": round(monotonic() - start, 2),
        })
    except EnclosureGenerationError as e:
        signal.alarm(0)
        record.update({
            "ok": False,
            "exhausted": True,
            "seconds": round(monotonic() - start, 2),
            "rejections": dict(sorted(e.rejections.items(), key=lambda x: -x[1])),
        })
    except Exception as e:
        signal.alarm(0)
        record.update({
            "ok": False,
            "error": f"{type(e).__name__}: {e}",
            "seconds": round(monotonic() - start, 2),
        })
    finally:
        signal.signal(signal.SIGALRM, old_handler)

    return record


def run_v4_seed(seed: int) -> dict[str, Any]:
    """Run v4 baseline on the same seed for matched comparison."""
    record: dict[str, Any] = {
        "variant": "v4_baseline",
        "seed": seed,
        "generator": "v4",
    }
    start = monotonic()

    old_handler = signal.signal(signal.SIGALRM, _timeout_handler)
    signal.alarm(SEED_TIMEOUT)

    try:
        report = generate_v4(seed)
        signal.alarm(0)
        elapsed = monotonic() - start

        grid = report.grid
        result = report.result

        record.update({
            "ok": True,
            "seconds": round(elapsed, 2),
            "attempts": report.attempts,
            "size": grid.size,
            "score": result.score,
            "strategy": report.strategy,
            "tile_regret": report.tile_regret,
            "portal_gain": report.portal_gain,
            "changed_cells": report.changed_cells,
            "greedy": report.greedy,
            "reverse": report.reverse,
            "beam": report.beam,
            "tiles": [list(t) for t in grid.mechanics.tiles] if grid.mechanics else [],
            "portal": list(grid.portal),
            "witness": _verify_witness(grid, result),
        })
    except SeedTimeoutError:
        signal.alarm(0)
        record.update({
            "ok": False,
            "timeout": True,
            "seconds": round(monotonic() - start, 2),
        })
    except EnclosureGenerationError as e:
        signal.alarm(0)
        record.update({
            "ok": False,
            "exhausted": True,
            "seconds": round(monotonic() - start, 2),
            "rejections": dict(sorted(e.rejections.items(), key=lambda x: -x[1])),
        })
    except Exception as e:
        signal.alarm(0)
        record.update({
            "ok": False,
            "error": f"{type(e).__name__}: {e}",
            "seconds": round(monotonic() - start, 2),
        })
    finally:
        signal.signal(signal.SIGALRM, old_handler)

    return record


def main() -> None:
    output = sys.argv[1] if len(sys.argv) > 1 else "/tmp/v5-reliability.jsonl"
    total_start = monotonic()

    with open(output, "w") as f:
        # First: v4 baseline on all seeds (matched comparison)
        print("=== v4 BASELINE ===", flush=True)
        for seed in SEEDS:
            record = run_v4_seed(seed)
            f.write(json.dumps(record, separators=(",", ":")) + "\n")
            f.flush()
            status = "OK" if record["ok"] else ("TIMEOUT" if record.get("timeout") else "FAIL")
            print(f"  {status} v4 seed={seed} {record['seconds']}s", flush=True)

        # Then: each v5 variant
        for variant_name, config in VARIANTS:
            print(f"=== {variant_name} ===", flush=True)
            for seed in SEEDS:
                record = run_v5_seed(seed, variant_name, config)
                f.write(json.dumps(record, separators=(",", ":")) + "\n")
                f.flush()
                status = "OK" if record["ok"] else ("TIMEOUT" if record.get("timeout") else "FAIL")
                extra = ""
                if record["ok"]:
                    extra = f"score={record['score']} att={record['attempts']} regrets={record['tile_regrets']}"
                print(f"  {status} {variant_name} seed={seed} {record['seconds']}s {extra}", flush=True)

                # Check total elapsed budget (30 minutes)
                if monotonic() - total_start > 1800:
                    print("TOTAL TIME BUDGET EXCEEDED", flush=True)
                    return

    total_elapsed = monotonic() - total_start
    print(f"DONE total={total_elapsed:.0f}s", flush=True)


if __name__ == "__main__":
    main()
