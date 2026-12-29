"""Benchmark the prospective Galaxies logical-solvability gate over a wide seed grid.

For each size, runs a deterministic seed range through the v1 generator and
applies the prospective logic gate (TS proof engine + Python replay checker).
Reports accepted / rejected (unique but proof-stalled) / exhausted (generator
budget) counts, attempt and runtime distributions, and compares against the
old gate (uniqueness only) publication reliability.

Usage:
    python -m tools.galaxy_gate_benchmark [--seeds 100] [--size 7 9]

The TS proof engine is batched: all unique candidates are sent to Node in one
subprocess, then each trace is validated independently by the Python checker.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from tools.galaxies import ROOT

from queens_engine.galaxies import Board, solve
from queens_engine.galaxies_gen import SIZES, GenerationExhaustedError, generate
from queens_engine.galaxies_logic import replay


@dataclass
class SizeReport:
    size: int
    seeds: int
    exhausted: list[int] = field(default_factory=list[int])
    unique: list[int] = field(default_factory=list[int])
    gate_accepted: list[int] = field(default_factory=list[int])
    gate_rejected: list[int] = field(default_factory=list[int])
    attempts: list[int] = field(default_factory=list[int])
    gen_seconds: list[float] = field(default_factory=list[float])
    proof_steps: list[int] = field(default_factory=list[int])
    ts_batch_seconds: float = 0.0
    replay_seconds: float = 0.0


def run_size(size: int, seed_count: int) -> SizeReport:
    report = SizeReport(size=size, seeds=seed_count)
    candidates: list[tuple[int, Board]] = []

    # Phase 1: v1 generation (uniqueness gate only).
    for seed in range(seed_count):
        start = perf_counter()
        try:
            board = generate(size, seed)
        except GenerationExhaustedError:
            report.exhausted.append(seed)
            report.gen_seconds.append(perf_counter() - start)
            continue
        report.gen_seconds.append(perf_counter() - start)
        report.unique.append(seed)
        report.attempts.append(board.attempt)
        candidates.append((seed, board.centres))

    if not candidates:
        return report

    # Phase 2: batch TS proof engine over all unique candidates.
    script = ROOT / "app/scripts/galaxy-traces.mjs"
    data = "".join(
        json.dumps({"size": size, "centres": centres}) + "\n" for _, centres in candidates
    )
    start = perf_counter()
    result = subprocess.run(
        ["node", "--experimental-strip-types", str(script)],
        input=data,
        text=True,
        capture_output=True,
        check=True,
    )
    report.ts_batch_seconds = perf_counter() - start
    traces = [json.loads(line) for line in result.stdout.strip().splitlines()]
    if len(traces) != len(candidates):
        raise RuntimeError(f"expected {len(candidates)} traces, got {len(traces)}")

    # Phase 3: independent Python replay + partition match per candidate.
    for (seed, centres), trace in zip(candidates, traces, strict=True):
        start = perf_counter()
        proof = solve(size, centres, budget=2000)
        if proof.status != "unique":
            raise RuntimeError(f"seed {seed}: expected unique, got {proof.status}")
        domains = replay(size, centres, trace)
        report.replay_seconds += perf_counter() - start
        report.proof_steps.append(len(trace["steps"]))
        if trace["status"] == "complete":
            labels = tuple(next(iter(d)) for d in domains)
            if labels != proof.solutions[0]:
                raise RuntimeError(f"seed {seed}: proof partition != exact solution")
            report.gate_accepted.append(seed)
        else:
            report.gate_rejected.append(seed)

    return report


def print_report(report: SizeReport) -> None:
    n = report.seeds
    u = len(report.unique)
    a = len(report.gate_accepted)
    r = len(report.gate_rejected)
    e = len(report.exhausted)
    print(f"\n=== {report.size}x{report.size} ({n} seeds) ===")
    print(f"  generator exhausted:  {e}/{n} ({100 * e / n:.1f}%)")
    print(f"  unique (old gate):    {u}/{n} ({100 * u / n:.1f}%)")
    print(f"  gate accepted:        {a}/{n} ({100 * a / n:.1f}%)")
    print(f"  gate rejected:        {r}/{u} unique ({100 * r / max(u, 1):.1f}% of unique)")
    print(f"  oldgate reliability:  {100 * u / n:.1f}% of seeds publishable")
    print(f"  newgate reliability:  {100 * a / n:.1f}% of seeds publishable")
    if report.attempts:
        att = report.attempts
        print(f"  attempts min/mean/max: {min(att)}/{sum(att) / len(att):.0f}/{max(att)}")
    if report.gen_seconds:
        gen = report.gen_seconds
        total = sum(gen)
        print(
            f"  generation total:   {total:.1f}s "
            f"(mean {1000 * total / n:.0f}ms/seed, max {1000 * max(gen):.0f}ms)"
        )
    if report.proof_steps:
        steps = report.proof_steps
        print(
            f"  proof steps min/mean/max: {min(steps)}/{sum(steps) / len(steps):.0f}/{max(steps)}"
        )
    print(f"  TS batch:             {report.ts_batch_seconds:.1f}s for {u} boards")
    print(f"  Python replay total:  {report.replay_seconds:.1f}s")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seeds", type=int, default=100, help="seeds per size")
    parser.add_argument("--size", type=int, nargs="+", default=list(SIZES))
    args = parser.parse_args()

    for size in args.size:
        if size not in SIZES:
            parser.error(f"size {size} not in {SIZES}")
        report = run_size(size, args.seeds)
        print_report(report)


if __name__ == "__main__":
    main()
