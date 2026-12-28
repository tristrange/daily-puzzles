"""Side-by-side benchmark: v3 (random selection) vs v4 (rarity-guided).

Run: python -m tools.benchmark_word_paths_v4 --count 30 --out /tmp/wp-v4.json

Reports per-seed path counts, generation times, and aggregate quality metrics
for both generators. No files are published and no other puzzle family is
registered or changed. v4 is not activated; this tool exists only to measure
the quality hypothesis.
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from statistics import median
from time import perf_counter
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine.word_paths import (
    SearchBudget,
    WordGrid,
    WordSearchLimitError,
    count_solutions,
    v3_vocabulary,
    vocabulary_paths,
)
from queens_engine.word_paths_gen_v3 import generate_grid as generate_v3
from queens_engine.word_paths_gen_v4 import generate_grid as generate_v4

GeneratorFn = Callable[..., WordGrid]


@dataclass(frozen=True)
class Result:
    seed: int
    version: str
    outcome: str
    paths: int = 0
    solutions: int = 0
    generation_seconds: float = 0
    budget_spent: int = 0
    detail: str = ""


def _measure(seed: int, version: str, generate: GeneratorFn, max_states: int) -> Result:
    budget = SearchBudget(max_states)
    started = perf_counter()
    try:
        grid = generate(seed=seed, budget=budget)
    except (ValueError, WordSearchLimitError) as error:
        return Result(
            seed,
            version,
            "incomplete" if isinstance(error, WordSearchLimitError) else "error",
            generation_seconds=perf_counter() - started,
            budget_spent=budget.spent,
            detail=str(error),
        )
    elapsed = perf_counter() - started
    accepted = v3_vocabulary()
    paths = len(vocabulary_paths(grid, accepted))
    solutions = count_solutions(grid, accepted, limit=2)
    return Result(
        seed,
        version,
        "ok" if solutions == 1 else "ambiguous",
        paths=paths,
        solutions=solutions,
        generation_seconds=elapsed,
        budget_spent=budget.spent,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=30)
    parser.add_argument("--max-states", type=int, default=2_000_000)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.count <= 0:
        parser.error("count must be positive")

    results: list[Result] = []
    for seed in range(args.count):
        results.append(_measure(seed, "v3", generate_v3, 500_000))
        results.append(_measure(seed, "v4", generate_v4, args.max_states))

    report: dict[str, Any] = {
        "status": "experimental; v4 not approved for daily publication",
        "platform": platform.platform(),
        "python": platform.python_version(),
        "count": args.count,
        "results": [asdict(r) for r in results],
    }

    summaries: dict[str, dict[str, int | float]] = {}
    for version in ("v3", "v4"):
        ok = [r for r in results if r.version == version and r.outcome == "ok"]
        if ok:
            counts = [r.paths for r in ok]
            times = [r.generation_seconds for r in ok]
            summaries[version] = {
                "successes": len(ok),
                "attempted": args.count,
                "avg_paths": round(sum(counts) / len(counts), 1),
                "min_paths": min(counts),
                "max_paths": max(counts),
                "median_paths": median(counts),
                "avg_seconds": round(sum(times) / len(times), 4),
                "max_seconds": round(max(times), 4),
            }
    report["summaries"] = summaries

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    for version in ("v3", "v4"):
        s = summaries.get(version, {})
        print(
            f"{version}: {s.get('successes', 0)}/{args.count} ok, "
            f"avg paths={s.get('avg_paths', '-')}, max={s.get('max_paths', '-')}"
        )
    print(f"Report: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
