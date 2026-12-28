"""Benchmark the prospective Star Battle public-logic gate.

Runs the public-only hint walk over (a) the committed archive and (b) a range of
freshly generated seeds, reporting per-board direct/refutation deduction counts,
walk/verify runtimes, and the aggregate rejection rate. Work is capped: a
configurable seed count, a per-batch subprocess timeout, and the hint engine's
own internal budgets bound the total work.

Usage:
    python -m tools.star_public_gate_benchmark [--seeds 100] [--size 9]
                                               [--seed-start 900001]
                                               [--timeout 600]
                                               [--skip-archive]

The fresh-seed batch is sent to the Node checker in one subprocess (--batch
mode) so Vite startup is amortized across all boards. The archive walk reuses
the checker's --archive --stats mode.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from time import perf_counter
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine import PuzzleType, dumps_puzzle, rulebook_for

_ROOT = Path(__file__).resolve().parents[2]
_CHECKER = _ROOT / "app" / "scripts" / "verify-star-public-hints.mjs"

#: Far-future base date for benchmark puzzle IDs, so they can never collide
#: with real archive entries. The schema requires canonical YYYY-MM-DD ids.
_BENCHMARK_BASE_DATE = date(2099, 1, 1)

#: Checker exit code for infrastructure errors (fail closed).
_EXIT_CHECKER_ERROR = 2

#: Maximum puzzles per batch subprocess. Larger payloads can exceed the OS pipe
#: buffer before the Node process starts reading stdin, causing EAGAIN errors.
_BATCH_CHUNK_SIZE = 20


@dataclass
class BenchmarkReport:
    label: str
    total: int = 0
    solved: int = 0
    stalled: int = 0
    mismatched: int = 0
    errored: int = 0
    direct_counts: list[int] = field(default_factory=list[int])
    refutation_counts: list[int] = field(default_factory=list[int])
    walk_ms: list[float] = field(default_factory=list[float])
    verify_ms: list[float] = field(default_factory=list[float])
    wall_seconds: float = 0.0

    def summarize(self) -> str:
        lines = [f"=== {self.label} ==="]
        lines.append(
            f"  boards: {self.total}  solved: {self.solved}  "
            f"stalled: {self.stalled}  mismatched: {self.mismatched}  errored: {self.errored}"
        )
        if self.total:
            rejected = self.stalled + self.mismatched + self.errored
            lines.append(f"  rejection rate: {rejected / self.total:.1%}")
        if self.direct_counts:
            d = sorted(self.direct_counts)
            r = sorted(self.refutation_counts)
            lines.append(
                f"  direct deductions:  med {d[len(d) // 2]}  "
                f"p95 {d[int(len(d) * 0.95)]}  max {d[-1]}  total {sum(d)}"
            )
            lines.append(
                f"  refutations:        med {r[len(r) // 2]}  "
                f"p95 {r[int(len(r) * 0.95)]}  max {r[-1]}  total {sum(r)}"
            )
        if self.walk_ms:
            w = sorted(self.walk_ms)
            lines.append(
                f"  walk ms:            med {w[len(w) // 2]:.1f}  "
                f"p95 {w[int(len(w) * 0.95)]:.1f}  max {w[-1]:.1f}"
            )
        if self.verify_ms:
            v = sorted(self.verify_ms)
            lines.append(
                f"  verify ms:          med {v[len(v) // 2]:.1f}  "
                f"p95 {v[int(len(v) * 0.95)]:.1f}  max {v[-1]:.1f}"
            )
        lines.append(f"  wall time:         {self.wall_seconds:.1f}s")
        return "\n".join(lines)


def _run_checker(
    args: list[str], stdin_data: str, timeout: int
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", str(_CHECKER), *args],
        input=stdin_data,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def _accumulate(report: BenchmarkReport, payload: dict[str, Any]) -> None:
    report.total = payload["total"]
    report.solved = payload["solvedCount"]
    report.stalled = len(payload["stalls"])
    report.mismatched = len(payload["mismatches"])
    report.errored = len(payload.get("errors", []))
    for result in payload["results"]:
        if result.get("solved"):
            report.direct_counts.append(result["directCount"])
            report.refutation_counts.append(result["refutationCount"])
            report.walk_ms.append(result["walkMs"])
            if "verifyMs" in result:
                report.verify_ms.append(result["verifyMs"])


def benchmark_archive(timeout: int) -> BenchmarkReport:
    """Walk every committed Star Battle board through the public-only gate."""
    report = BenchmarkReport(label="Committed archive")
    start = perf_counter()
    result = _run_checker(["--archive", "--stats"], "", timeout)
    report.wall_seconds = perf_counter() - start
    if result.returncode == _EXIT_CHECKER_ERROR:
        raise RuntimeError(f"archive walk failed: {result.stderr.strip()}")
    _accumulate(report, json.loads(result.stdout))
    return report


def benchmark_fresh_seeds(
    seed_count: int,
    *,
    size: int | None = None,
    seed_start: int = 900_001,
    timeout: int = 600,
) -> BenchmarkReport:
    """Generate fresh boards and walk each through the public-only gate.

    Generation uses the Star Battle rulebook's own `generate` (the same recipe
    the publisher uses), so the sample is representative of what the gate would
    actually see. All boards are sent to the Node checker in one batch subprocess.
    """
    report = BenchmarkReport(label=f"Fresh seeds {seed_start}..{seed_start + seed_count - 1}"
                             + (f" (size {size})" if size else ""))
    book = rulebook_for(PuzzleType.STAR_BATTLE)
    kwargs: dict[str, Any] = {"size": size} if size is not None else {}

    # Phase 1: generate all candidates (Python, fast).
    gen_start = perf_counter()
    batch_input: list[dict[str, Any]] = []
    gen_failures = 0
    for offset in range(seed_count):
        seed = seed_start + offset
        # Canonical date-based ID required by the schema; far-future dates
        # guarantee no collision with real archive entries.
        day = _BENCHMARK_BASE_DATE + timedelta(days=offset)
        puzzle_id = f"{day.isoformat()}-star"
        try:
            puzzle = book.generate(seed=seed, puzzle_id=puzzle_id, **kwargs)
        except Exception:
            gen_failures += 1
            continue
        batch_input.append({
            "name": f"seed-{seed}",
            "contents": json.loads(dumps_puzzle(puzzle)),
        })
    gen_seconds = perf_counter() - gen_start
    if gen_failures:
        print(f"  note: {gen_failures}/{seed_count} seeds failed generation", file=sys.stderr)
    if not batch_input:
        raise RuntimeError("no boards generated; nothing to benchmark")

    # Phase 2: batch walk through the Node checker, chunked to stay under the
    # OS pipe buffer limit. Each chunk pays Vite startup once.
    walk_start = perf_counter()
    all_results: list[dict[str, Any]] = []
    all_stalls: list[str] = []
    all_mismatches: list[str] = []
    all_errors: list[dict[str, str]] = []
    for chunk_start in range(0, len(batch_input), _BATCH_CHUNK_SIZE):
        chunk = batch_input[chunk_start : chunk_start + _BATCH_CHUNK_SIZE]
        result = _run_checker(["--batch"], json.dumps(chunk), timeout)
        if result.returncode == _EXIT_CHECKER_ERROR and not result.stdout.strip():
            raise RuntimeError(f"batch walk failed: {result.stderr.strip()}")
        payload = json.loads(result.stdout)
        all_results.extend(payload["results"])
        all_stalls.extend(payload["stalls"])
        all_mismatches.extend(payload["mismatches"])
        all_errors.extend(payload.get("errors", []))
    report.wall_seconds = perf_counter() - walk_start
    _accumulate(report, {
        "total": len(batch_input),
        "solvedCount": sum(1 for r in all_results if r.get("solved")),
        "stalls": all_stalls,
        "mismatches": all_mismatches,
        "errors": all_errors,
        "results": all_results,
    })
    report.total = len(batch_input)  # exclude generation failures from the rate
    print(
        f"  generation: {len(batch_input)}/{seed_count} boards in {gen_seconds:.1f}s",
        file=sys.stderr,
    )
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.star_public_gate_benchmark")
    parser.add_argument("--seeds", type=int, default=100, help="fresh seeds to benchmark")
    parser.add_argument("--size", type=int, default=None,
                        help="board size (default: rulebook default)")
    parser.add_argument("--seed-start", type=int, default=900_001, help="first fresh seed")
    parser.add_argument("--timeout", type=int, default=600, help="per-subprocess timeout (seconds)")
    parser.add_argument("--skip-archive", action="store_true", help="skip the archive walk")
    args = parser.parse_args(argv)

    if not (_ROOT / "app" / "node_modules" / "vite").exists():
        print("error: app node_modules not installed (run npm ci in app/)", file=sys.stderr)
        return 2

    if not args.skip_archive:
        archive = benchmark_archive(args.timeout)
        print(archive.summarize())
        print()

    fresh = benchmark_fresh_seeds(
        args.seeds,
        size=args.size,
        seed_start=args.seed_start,
        timeout=args.timeout,
    )
    print(fresh.summarize())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
