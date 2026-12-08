"""Reproducible puzzle-quality benchmark harness (workstream B2).

Evaluates either the committed archive or freshly generated puzzles from a
fixed seed range, per game family, and writes one machine-readable JSON
document recording the environment, the configurations and every measurement.

Usage (from `engine/`):
    uv run python -m tools.benchmark --game queens --source archive --sample 40 --sample-seed 7
    uv run python -m tools.benchmark --game trio --source generated --seed-start 0 --seed-count 40
    uv run python -m tools.benchmark --all --source archive --sample 16 --out /tmp/bench.json

Design notes:
- Deterministic: archive sampling shuffles ids with `--sample-seed`; generated
  puzzles use `--seed-start .. --seed-start+count` verbatim, so a run is
  reproducible from the recorded meta block alone.
- Bounded: every exact/logical measurement runs under a hard wall-clock
  timeout (`--timeout-s`, SIGALRM; this is a single-threaded tool, so the
  signal interrupts the search mid-flight) and records `timeout` when it
  fires; `--budget-ms` additionally flags slow-but-finished runs as
  `over_budget`. Engine search-budget exhaustion surfaces as `limit`.
- Per-family metrics are normalized through the family's Rulebook, so no
  family is forced onto another family's yardstick. Enclosure (an optimization
  game) reports the certified optimal score and solver time instead of
  solution counting, which its rulebook declares unsupported.
- This is a lab tool: it is not wired into ordinary CI. Run it on demand and
  commit selected outputs under docs/measurements/.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import random
import signal
import subprocess
import sys
import time
from collections import Counter
from dataclasses import asdict, is_dataclass
from datetime import date
from pathlib import Path
from typing import Any, Final, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from dataclasses import replace

from queens_engine import load_puzzle
from queens_engine.board import Board, Puzzle, PuzzleType
from queens_engine.enclosure import EnclosureGrid, evaluate
from queens_engine.enclosure_solution import make_solution, validate_solution
from queens_engine.enclosure_solver import OptimalResult, solve_optimal
from queens_engine.puzzle import canonical_dumps
from queens_engine.rulebook import rulebook_for, verify_replay

ARCHIVE: Final[Path] = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
ENCLOSURE_SOLUTIONS: Final[Path] = (
    Path(__file__).resolve().parents[2] / "app" / "public" / "solutions" / "enclosure"
)
#: Fixed day used only to name generated puzzles; generation is seed-driven.
GENERATION_DAY: Final = date(2026, 12, 1)


class _MeasurementTimeoutError(Exception):
    """Raised when a per-puzzle measurement exceeds its wall-clock timeout."""


def _timed(seconds: float, fn: Any) -> Any:
    """Run `fn` with a hard wall-clock timeout (SIGALRM; single-threaded tool)."""

    def _raise(_signum: int, _frame: Any) -> None:
        raise _MeasurementTimeoutError

    previous = signal.signal(signal.SIGALRM, _raise)
    signal.alarm(int(seconds) if seconds >= 1 else 1)
    try:
        return fn()
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)


MEASUREMENT_DEFINITIONS: Final = {
    "exact": "rulebook.count_solutions(board, limit=2) with wall-clock timing; "
    "verdict unique iff count==1, none iff 0, multiple iff the limit was hit, "
    "limit iff the engine's search budget raised",
    "logical": "rulebook.deduce(board, allow_guesses=...) run twice — pure deductions, then with "
    "bounded trial search; solved/needs_guessing/steps/rounds/rule_counts come from the "
    "returned trace (family-specific result objects are normalized to the same fields)",
    "replay": "rulebook.verify_replay(puzzle): regenerates from the file's own seed "
    "and compares board and generator version (archive source only)",
    "generation": "rulebook.generate(seed=seed, puzzle_id=...) per seed; success, "
    "exception class and wall-clock runtime per attempt (generated source only)",
    "diversity": "SHA-256 of the canonical board dump per puzzle; exact duplicates "
    "within the sample, plus symmetry-equivalent duplicates for square marks boards "
    "under the 8 dihedral transforms with regions relabeled by first appearance",
    "enclosure": "enclosure_solver.solve_optimal (CP-SAT) wall-clock time and the "
    "certified optimal score, plus evaluate() of the published witness",
}


def _commit() -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
    except Exception:
        return "unknown"


def _board_dict(puzzle: Puzzle) -> dict[str, Any]:
    book = rulebook_for(puzzle.puzzle_type)
    return cast(dict[str, Any], book.board_to_dict(puzzle.board))


def _canonical(puzzle: Puzzle) -> str:
    return canonical_dumps(_board_dict(puzzle))


def _marks_symmetry_hashes(board: Board) -> list[str]:
    """Canonical dumps of the board under all 8 dihedral transforms.

    Regions are relabeled by first appearance so that two boards differing only
    by a symmetry (or a region renaming) hash equally.
    """
    n = board.size
    cells = n * n
    regions = list(board.regions)
    capacity = list(board.region_capacity)

    # The 8 dihedral transforms as per-cell index mapping tables: 4 rotations,
    # each optionally preceded by a transpose.
    tables: list[list[int]] = []
    for transpose in (False, True):
        for rot in range(4):
            table: list[int] = []
            for index in range(cells):
                r, c = divmod(index, n)
                if transpose:
                    r, c = c, r
                for _ in range(rot):
                    r, c = c, n - 1 - r
                table.append(r * n + c)
            tables.append(table)

    def transform(index: int, kind: int) -> int:
        return tables[kind][index]

    out: list[str] = []
    for kind in range(len(tables)):
        new_regions = [0] * cells
        new_capacity: list[int] = []
        mapping: dict[int, int] = {}
        for index in range(cells):
            old = regions[transform(index, kind)]
            if old not in mapping:
                mapping[old] = len(new_capacity)
                new_capacity.append(capacity[old])
            new_regions[index] = mapping[old]
        payload = json.dumps(
            {"regions": new_regions, "capacity": new_capacity}, separators=(",", ":")
        )
        out.append(hashlib.sha256(payload.encode()).hexdigest())
    return out


def _exact_metrics(book: Any, puzzle: Puzzle, budget_ms: int, timeout_s: float) -> dict[str, Any]:
    start = time.perf_counter()
    try:
        count = _timed(timeout_s, lambda: book.count_solutions(puzzle.board, limit=2))
        verdict = {0: "none", 1: "unique", 2: "multiple"}[count]
    except _MeasurementTimeoutError:
        verdict = "timeout"
    except RuntimeError:
        verdict = "limit"
    except Exception as error:  # enclosure declares counting unsupported
        verdict = f"unsupported:{type(error).__name__}"
    elapsed_ms = (time.perf_counter() - start) * 1000
    return {
        "verdict": verdict,
        "elapsed_ms": round(elapsed_ms, 3),
        "over_budget": elapsed_ms > budget_ms,
    }


def _normalize_trace(trace: Any, elapsed_ms: float, budget_ms: int) -> dict[str, Any]:
    data: dict[str, Any]
    if is_dataclass(trace):
        data = asdict(cast(Any, trace))
        # dataclass fields only: computed properties like `solved` are not in
        # asdict output, so read them from the object.
        for name in ("solved", "needs_guessing"):
            if name not in data:
                value = getattr(trace, name, None)
                if isinstance(value, bool):
                    data[name] = value
    else:
        data = {
            k: getattr(trace, k)
            for k in dir(trace)
            if not k.startswith("_") and not callable(getattr(trace, k))
        }
    steps: Any = data.get("steps") or ()
    rule_counts: Counter[str] = Counter()
    for step in steps:
        rule: str
        if isinstance(step, dict):
            step_dict = cast("dict[str, Any]", step)
            rule = str(
                step_dict.get("rule")
                or step_dict.get("kind")
                or step_dict.get("technique")
                or "unknown"
            )
        else:
            rule = str(getattr(step, "rule", None) or getattr(step, "kind", None) or "unknown")
        rule_counts[rule] += 1
    result: dict[str, Any] = {
        "outcome": "solved"
        if data.get("solved")
        else ("needs-guessing" if data.get("needs_guessing") else "stalled"),
        "solved": bool(data.get("solved")),
        "needs_guessing": bool(data.get("needs_guessing", False)),
        "steps": len(steps),
        "rounds": data.get("rounds"),
        "guesses": data.get("guesses"),
        "rule_counts": dict(sorted(rule_counts.items())),
        "elapsed_ms": round(elapsed_ms, 3),
        "over_budget": elapsed_ms > budget_ms,
    }
    # Killer Sudoku's LogicResult counts techniques as naked/hidden totals
    # instead of a step list; keep them visible rather than dropping them.
    for key in ("naked", "hidden"):
        if key in data and isinstance(data[key], int):
            result["rule_counts"][key] = data[key]
    return result


def _logical_metrics(book: Any, puzzle: Puzzle, budget_ms: int, timeout_s: float) -> dict[str, Any]:
    """Two passes: pure deduction, then deduction with bounded trial search.

    The pair separates "solvable by direct deductions" from "needs
    trial-and-contradiction", which is the distinction the quality lab cares
    about and the single biggest thing a pure pass hides.
    """

    def _outcome_of(call: Any) -> dict[str, Any]:
        """Run one deduce pass, normalizing timeout/limit/None to an outcome."""
        start = time.perf_counter()
        try:
            trace = _timed(timeout_s, call)
        except _MeasurementTimeoutError:
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {"outcome": "timeout", "elapsed_ms": round(elapsed_ms, 3), "over_budget": True}
        except RuntimeError:
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {"outcome": "limit", "elapsed_ms": round(elapsed_ms, 3), "over_budget": True}
        elapsed_ms = (time.perf_counter() - start) * 1000
        if trace is None:
            return {"outcome": "no-logical-engine", "elapsed_ms": round(elapsed_ms, 3)}
        return _normalize_trace(trace, elapsed_ms, budget_ms)

    pure = _outcome_of(lambda: book.deduce(puzzle.board, allow_guesses=False))
    if pure["outcome"] == "no-logical-engine":
        return {"pure": pure}
    full = _outcome_of(lambda: book.deduce(puzzle.board, allow_guesses=True))
    if full["outcome"] == "no-logical-engine":
        return {"pure": pure}
    return {"pure": pure, "full": full}


def _witness_fields(
    puzzle: Puzzle, certified: EnclosureGrid, optimal: int, source: str
) -> dict[str, Any]:
    """Check the witness for `puzzle`: the published file for archive runs,
    a freshly generated one otherwise. Never raises — outcomes are data."""
    if source == "archive":
        path = ENCLOSURE_SOLUTIONS / f"{puzzle.id}.json"
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"witness": "missing published file", "witness_achieves_optimal": False}
        except (OSError, json.JSONDecodeError) as error:
            return {
                "witness": f"unreadable: {type(error).__name__}",
                "witness_achieves_optimal": False,
            }
        try:
            validate_solution(raw, puzzle.id, certified)
        except ValueError as error:
            raw_dict = cast("dict[str, Any]", raw) if isinstance(raw, dict) else {}
            walls_value = raw_dict.get("walls")
            walls = cast("list[int]", walls_value) if isinstance(walls_value, list) else []
            return {
                "witness": f"invalid published file: {error}",
                "witness_score": evaluate(certified, walls).score,
                "witness_achieves_optimal": False,
            }
        return {
            "witness": "published file validates against the certified optimum",
            "witness_score": evaluate(certified, cast("list[int]", raw["walls"])).score,
            "witness_achieves_optimal": True,
        }
    witness = make_solution(puzzle.id, certified)
    score = evaluate(certified, witness["walls"]).score
    return {
        "witness": "freshly generated witness",
        "witness_score": score,
        "witness_achieves_optimal": score == optimal,
    }


def _enclosure_metrics(
    puzzle: Puzzle, budget_ms: int, solver_time_s: float, source: str
) -> dict[str, Any]:
    grid = puzzle.board
    if not isinstance(grid, EnclosureGrid):
        raise TypeError(f"{puzzle.id} is not an enclosure board")
    start = time.perf_counter()
    try:
        result = solve_optimal(grid, max_time_seconds=solver_time_s)
    except RuntimeError:
        elapsed_ms = (time.perf_counter() - start) * 1000
        return {"solver": "limit", "elapsed_ms": round(elapsed_ms, 3), "over_budget": True}
    elapsed_ms = (time.perf_counter() - start) * 1000
    out: dict[str, Any] = {
        "solver": result.status,
        "deterministic_time_s": getattr(result, "deterministic_time", None),
        "elapsed_ms": round(elapsed_ms, 3),
        "over_budget": elapsed_ms > budget_ms,
    }
    if not isinstance(result, OptimalResult):
        # Infeasible or inconclusive: no certified optimum, so no witness can
        # be checked. Record the outcome instead of solving again.
        out["optimal_score"] = None
        out["witness"] = "skipped: no certified optimal score"
        return out
    out["optimal_score"] = result.score
    out.update(
        _witness_fields(puzzle, replace(grid, optimal_score=result.score), result.score, source)
    )
    return out


def _measure(book: Any, puzzle: Puzzle, args: argparse.Namespace) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "id": puzzle.id,
        "seed": puzzle.seed,
        "generator_version": puzzle.generator_version,
    }
    if isinstance(puzzle.board, EnclosureGrid):
        entry["enclosure"] = _enclosure_metrics(
            puzzle, args.budget_ms, args.solver_time_s, args.source
        )
    else:
        entry["exact"] = _exact_metrics(book, puzzle, args.budget_ms, args.timeout_s)
        entry["logical"] = _logical_metrics(book, puzzle, args.budget_ms, args.timeout_s)
    if args.source == "archive":
        start = time.perf_counter()
        try:
            verify_replay(puzzle)
            entry["replay"] = {
                "match": True,
                "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
            }
        except Exception as error:
            entry["replay"] = {"match": False, "error": f"{type(error).__name__}: {error}"}
    if getattr(puzzle, "difficulty", None) is not None:
        entry["difficulty"] = puzzle.difficulty
    entry["board_sha256"] = hashlib.sha256(_canonical(puzzle).encode()).hexdigest()
    if isinstance(puzzle.board, Board):
        entry["symmetry_hashes"] = _marks_symmetry_hashes(puzzle.board)
    return entry


def _archive_ids(game: PuzzleType) -> list[str]:
    ids: list[str] = []
    for path in sorted(ARCHIVE.glob("*.json")):
        try:
            if load_puzzle(path).puzzle_type == game:
                ids.append(path.stem)
        except Exception:
            continue
    return ids


def _run_game(game: PuzzleType, args: argparse.Namespace) -> dict[str, Any]:
    book = rulebook_for(game)
    puzzles: list[Puzzle] = []
    generation: list[dict[str, Any]] = []
    if args.source == "archive":
        ids = _archive_ids(game)
        rng = random.Random(args.sample_seed)
        rng.shuffle(ids)
        chosen = ids[: args.sample]
        puzzles.extend(load_puzzle(ARCHIVE / f"{stem}.json") for stem in chosen)
    else:
        slots = book.daily_ids(GENERATION_DAY)
        for seed in range(args.seed_start, args.seed_start + args.seed_count):
            for slot in slots:
                start = time.perf_counter()
                try:
                    puzzle = book.generate(seed=seed, puzzle_id=slot)
                    puzzles.append(puzzle)
                    generation.append(
                        {
                            "seed": seed,
                            "id": slot,
                            "ok": True,
                            "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                        }
                    )
                except Exception as error:
                    generation.append(
                        {
                            "seed": seed,
                            "id": slot,
                            "ok": False,
                            "error": type(error).__name__,
                            "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                        }
                    )
            if len(puzzles) >= args.sample:
                break
        puzzles = puzzles[: args.sample]

    entries = [_measure(book, puzzle, args) for puzzle in puzzles]
    return _aggregate(game, args, entries, generation)


def _aggregate(
    game: PuzzleType,
    args: argparse.Namespace,
    entries: list[dict[str, Any]],
    generation: list[dict[str, Any]],
) -> dict[str, Any]:
    exact_verdicts = Counter(e["exact"]["verdict"] for e in entries if "exact" in e)
    logical_outcomes = Counter(e["logical"]["pure"]["outcome"] for e in entries if "logical" in e)
    logical_full_outcomes = Counter(
        e["logical"]["full"]["outcome"]
        for e in entries
        if "logical" in e and "full" in e["logical"]
    )
    exact_times = sorted(e["exact"]["elapsed_ms"] for e in entries if "exact" in e)
    logical_times = sorted(
        e["logical"]["pure"].get("elapsed_ms", 0) for e in entries if "logical" in e
    )

    def pct(values: list[float], q: float) -> float:
        if not values:
            return 0.0
        k = min(len(values) - 1, int(q * len(values)))
        return values[k]

    rule_totals: Counter[str] = Counter()
    for e in entries:
        rule_totals.update(e.get("logical", {}).get("pure", {}).get("rule_counts", {}))

    board_hashes = Counter(e["board_sha256"] for e in entries)
    exact_dupes = sum(c - 1 for c in board_hashes.values() if c > 1)
    symmetry_dupes = 0
    seen: set[str] = set()
    for e in entries:
        hashes = e.get("symmetry_hashes")
        if hashes and any(h in seen for h in hashes):
            symmetry_dupes += 1
        elif hashes:
            seen.update(hashes)

    replay_mismatches = [e["replay"] for e in entries if "replay" in e and not e["replay"]["match"]]

    result: dict[str, Any] = {
        "meta": {
            "tool": "tools/benchmark.py",
            "game": game.value,
            "source": args.source,
            "sample": len(entries),
            "sample_seed": args.sample_seed,
            "seed_start": args.seed_start if args.source == "generated" else None,
            "seed_count": args.seed_count if args.source == "generated" else None,
            "budget_ms": args.budget_ms,
            "commit": _commit(),
            "python": platform.python_version(),
            "platform": platform.platform(),
            "definitions": MEASUREMENT_DEFINITIONS,
        },
        "aggregates": {
            "exact_verdicts": dict(exact_verdicts),
            "logical_outcomes": dict(logical_outcomes),
            "logical_full_outcomes": dict(logical_full_outcomes),
            "exact_ms": {
                "median": pct(exact_times, 0.5),
                "p95": pct(exact_times, 0.95),
                "max": max(exact_times, default=0),
            },
            "logical_ms": {
                "median": pct(logical_times, 0.5),
                "p95": pct(logical_times, 0.95),
                "max": max(logical_times, default=0),
            },
            "logical_rule_counts": dict(sorted(rule_totals.items())),
            "exact_duplicate_boards": exact_dupes,
            "symmetry_equivalent_boards": symmetry_dupes,
            "replay_mismatches": len(replay_mismatches),
            "generation": (
                {
                    "attempts": len(generation),
                    "accepted": sum(1 for g in generation if g["ok"]),
                    "rejected": sum(1 for g in generation if not g["ok"]),
                    "rejection_errors": dict(
                        Counter(g["error"] for g in generation if not g["ok"])
                    ),
                }
                if generation
                else None
            ),
        },
        "puzzles": entries,
        "generation_attempts": generation or None,
    }
    return result


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--game", type=PuzzleType, choices=list(PuzzleType), help="one family")
    parser.add_argument("--all", action="store_true", help="every registered family")
    parser.add_argument("--source", choices=["archive", "generated"], default="archive")
    parser.add_argument(
        "--sample", type=int, default=25, help="puzzles to measure (archive) or accept (generated)"
    )
    parser.add_argument(
        "--sample-seed", type=int, default=7, help="shuffle seed for archive sampling"
    )
    parser.add_argument("--seed-start", type=int, default=0, help="first generation seed")
    parser.add_argument("--seed-count", type=int, default=25, help="generation seeds to try")
    parser.add_argument(
        "--budget-ms", type=int, default=5000, help="per-puzzle wall-clock budget flag"
    )
    parser.add_argument(
        "--timeout-s",
        type=float,
        default=20.0,
        help="hard wall-clock timeout per exact/logical measurement (SIGALRM)",
    )
    parser.add_argument(
        "--solver-time-s",
        type=float,
        default=15.0,
        help="wall-clock cap for the enclosure CP-SAT solver per puzzle",
    )
    parser.add_argument("--out", default="-", help="output JSON path, or - for stdout")
    args = parser.parse_args()

    if not args.all and not args.game:
        parser.error("pass --game <family> or --all")
    games = list(PuzzleType) if args.all else [args.game]
    results = [_run_game(game, args) for game in games]
    document = {"runs": results} if len(results) > 1 else results[0]
    text = json.dumps(document, indent=1)
    if args.out == "-":
        print(text)
    else:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
        print(f"wrote {args.out}", file=sys.stderr)
    for run in results:
        agg = run["aggregates"]
        print(
            f"{run['meta']['game']}: n={run['meta']['sample']} exact={agg['exact_verdicts']} "
            f"logical={agg['logical_outcomes']} "
            f"dupes={agg['exact_duplicate_boards']}+{agg['symmetry_equivalent_boards']}sym",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
