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
  reproducible from the recorded meta block alone. Archive sampling stratifies
  across size/difficulty variants by default (`--sample-mode stratified`), so a
  sample cannot silently collapse onto one board size or band.
- Bounded: every measurement — exact, logical, replay and generation — runs
  under a hard wall-clock timeout (`--timeout-s`, SIGALRM; this is a
  single-threaded tool, so the signal interrupts the search mid-flight) and
  records `timeout` when it fires. `--budget-ms` additionally flags
  slow-but-finished runs as `over_budget`. Engine search-budget exhaustion
  surfaces as `limit` (exact/logical) or `rejected` (generation), replay
  disagreements as `mismatch`, and anything else as `error` with its exception
  class — an unexpected exception is never labelled `unsupported`.
- Explicit, never silent: archive files that fail to load are reported by id
  under `meta.archive.discovery_failures`, and every aggregate distinguishes
  timeout / budget / correctness failure / unexpected error.
- Per-family metrics are normalized through the family's Rulebook, so no
  family is forced onto another family's yardstick. Enclosure (an optimization
  game) reports the certified optimal score and solver time instead of
  solution counting, which its rulebook declares unsupported.
- This is a lab tool: it is not wired into ordinary CI. Run it on demand and
  commit selected outputs under docs/measurements/. Output schema is versioned
  (`meta.schema_version`); committed pre-v2 outputs stay untouched as
  historical evidence.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import platform
import random
import re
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
from queens_engine.generator import GenerationError
from queens_engine.puzzle import canonical_dumps
from queens_engine.rulebook import rulebook_for, verify_replay

#: Bumped when the output document changes shape. v1 outputs (committed under
#: docs/measurements/) are preserved as historical evidence and are not rewritten.
MEASUREMENT_SCHEMA_VERSION: Final = 2

#: How percentiles are computed, recorded in every output's meta block.
PERCENTILE_METHOD: Final = (
    "median: middle value of the sorted sample, or the mean of the two middle "
    "values for an even-sized sample; p95: nearest-rank, i.e. the value at index "
    "ceil(0.95 * n) - 1 of the sorted sample"
)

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
    "replay": "rulebook.verify_replay(puzzle) under the same wall-clock timeout: "
    "regenerates from the file's own seed and compares board, generator version "
    "and difficulty (archive source only). Outcomes: match | mismatch (the seed "
    "deterministically produced something else — a correctness failure) | timeout | error",
    "generation": "rulebook.generate(seed=seed, puzzle_id=...) per seed under the same "
    "wall-clock timeout (generated source only). Verdicts: accepted | rejected "
    "(GenerationError — the generator's own attempt budget) | timeout | error, "
    "with wall-clock runtime per attempt",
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


def _median(values: list[float]) -> float:
    """Median of a sorted sample: the middle value, or the mean of the two
    middle values when the sample has even size."""
    if not values:
        return 0.0
    mid = len(values) // 2
    if len(values) % 2:
        return values[mid]
    return (values[mid - 1] + values[mid]) / 2


def _percentile(values: list[float], q: float) -> float:
    """Nearest-rank percentile of a sorted sample: index `ceil(q * n) - 1`."""
    if not values:
        return 0.0
    rank = max(1, math.ceil(q * len(values)))
    return values[min(rank, len(values)) - 1]


def _exact_metrics(book: Any, puzzle: Puzzle, budget_ms: int, timeout_s: float) -> dict[str, Any]:
    start = time.perf_counter()
    detail: str | None = None
    try:
        count = _timed(timeout_s, lambda: book.count_solutions(puzzle.board, limit=2))
        verdict = {0: "none", 1: "unique", 2: "multiple"}[count]
    except _MeasurementTimeoutError:
        verdict = "timeout"
    except NotImplementedError as error:
        # Caught before RuntimeError (its parent class): the rulebook declares
        # this measurement unsupported for the family.
        verdict, detail = "unsupported", f"{type(error).__name__}: {error}"
    except RuntimeError as error:
        # The engine's own search budget fired: a bounded search, not a bug.
        verdict, detail = "limit", str(error)
    except Exception as error:
        # Anything else is an unexpected failure and must not hide behind
        # "unsupported" — record the exception class and message.
        verdict, detail = "error", f"{type(error).__name__}: {error}"
    elapsed_ms = (time.perf_counter() - start) * 1000
    out: dict[str, Any] = {
        "verdict": verdict,
        "elapsed_ms": round(elapsed_ms, 3),
        "over_budget": elapsed_ms > budget_ms,
    }
    if detail is not None:
        out["detail"] = detail
    return out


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
        """Run one deduce pass, normalizing timeout/limit/None/error to an outcome."""
        start = time.perf_counter()
        try:
            trace = _timed(timeout_s, call)
        except _MeasurementTimeoutError:
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {"outcome": "timeout", "elapsed_ms": round(elapsed_ms, 3), "over_budget": True}
        except NotImplementedError as error:
            # Before RuntimeError (its parent): declared unsupported by the rulebook.
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {
                "outcome": "unsupported",
                "elapsed_ms": round(elapsed_ms, 3),
                "detail": f"{type(error).__name__}: {error}",
            }
        except RuntimeError as error:
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {
                "outcome": "limit",
                "elapsed_ms": round(elapsed_ms, 3),
                "over_budget": True,
                "detail": str(error),
            }
        except Exception as error:
            elapsed_ms = (time.perf_counter() - start) * 1000
            return {
                "outcome": "error",
                "elapsed_ms": round(elapsed_ms, 3),
                "detail": f"{type(error).__name__}: {error}",
            }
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
    puzzle: Puzzle, budget_ms: int, solver_time_s: float, timeout_s: float, source: str
) -> dict[str, Any]:
    grid = puzzle.board
    if not isinstance(grid, EnclosureGrid):
        raise TypeError(f"{puzzle.id} is not an enclosure board")
    start = time.perf_counter()
    try:
        result = _timed(timeout_s, lambda: solve_optimal(grid, max_time_seconds=solver_time_s))
    except _MeasurementTimeoutError:
        elapsed_ms = (time.perf_counter() - start) * 1000
        return {"solver": "timeout", "elapsed_ms": round(elapsed_ms, 3), "over_budget": True}
    except NotImplementedError as error:
        elapsed_ms = (time.perf_counter() - start) * 1000
        return {
            "solver": "unsupported",
            "elapsed_ms": round(elapsed_ms, 3),
            "detail": f"{type(error).__name__}: {error}",
        }
    except RuntimeError as error:
        elapsed_ms = (time.perf_counter() - start) * 1000
        return {
            "solver": "limit",
            "elapsed_ms": round(elapsed_ms, 3),
            "over_budget": True,
            "detail": str(error),
        }
    except Exception as error:
        elapsed_ms = (time.perf_counter() - start) * 1000
        return {
            "solver": "error",
            "elapsed_ms": round(elapsed_ms, 3),
            "detail": f"{type(error).__name__}: {error}",
        }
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


def _replay_metrics(puzzle: Puzzle, timeout_s: float) -> dict[str, Any]:
    """Bounded deterministic-replay check with classified outcomes.

    `match` is a replay success; `mismatch` is a correctness failure — the seed
    deterministically produced a different board, version or band, which
    `verify_replay` reports as `GenerationError`; `timeout` is the wall-clock
    cap firing; `error` is anything unexpected.
    """
    start = time.perf_counter()
    try:
        _timed(timeout_s, lambda: verify_replay(puzzle))
    except _MeasurementTimeoutError:
        return {
            "outcome": "timeout",
            "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
        }
    except GenerationError as error:
        return {
            "outcome": "mismatch",
            "error": str(error),
            "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
        }
    except Exception as error:
        return {
            "outcome": "error",
            "error": f"{type(error).__name__}: {error}",
            "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
        }
    return {
        "outcome": "match",
        "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
    }


def _stratum_of(puzzle: Puzzle, book: Any) -> str:
    """Size/difficulty variant label used to stratify archive samples.

    Combines the board's dimensions, the recorded difficulty band (when the
    family records one) and the id suffix (which carries the Train Tracks size
    and the Sudoku/Killer level variants), so a sample can be checked for
    balance across every axis the archive actually varies on.
    """
    width, height = book.dimensions(puzzle)
    parts = [f"{width}x{height}"]
    if puzzle.difficulty is not None:
        parts.append(f"band-{puzzle.difficulty}")
    suffix = re.sub(r"^\d{4}-\d{2}-\d{2}", "", puzzle.id).lstrip("-")
    if suffix:
        parts.append(suffix)
    return "/".join(parts)


def _measure(book: Any, puzzle: Puzzle, args: argparse.Namespace) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "id": puzzle.id,
        "seed": puzzle.seed,
        "generator_version": puzzle.generator_version,
    }
    entry["stratum"] = _stratum_of(puzzle, book)
    if isinstance(puzzle.board, EnclosureGrid):
        entry["enclosure"] = _enclosure_metrics(
            puzzle, args.budget_ms, args.solver_time_s, args.timeout_s, args.source
        )
    else:
        entry["exact"] = _exact_metrics(book, puzzle, args.budget_ms, args.timeout_s)
        entry["logical"] = _logical_metrics(book, puzzle, args.budget_ms, args.timeout_s)
    if args.source == "archive":
        entry["replay"] = _replay_metrics(puzzle, args.timeout_s)
    if getattr(puzzle, "difficulty", None) is not None:
        entry["difficulty"] = puzzle.difficulty
    entry["board_sha256"] = hashlib.sha256(_canonical(puzzle).encode()).hexdigest()
    if isinstance(puzzle.board, Board):
        entry["symmetry_hashes"] = _marks_symmetry_hashes(puzzle.board)
    return entry


def _archive_inventory(
    game: PuzzleType, archive_dir: Path = ARCHIVE
) -> tuple[list[str], list[dict[str, str]], dict[str, Puzzle], int]:
    """Every archive file, partitioned into this game's ids, load failures and all
    loaded puzzles — plus the archive's total file count.

    A file that fails to load is never silently skipped: it is reported by id
    (file stem) with its exception class and message under `failures`, because a
    malformed committed archive file is discovery evidence, not noise.
    """
    ids: list[str] = []
    failures: list[dict[str, str]] = []
    puzzles: dict[str, Puzzle] = {}
    total = 0
    for path in sorted(archive_dir.glob("*.json")):
        total += 1
        try:
            puzzle = load_puzzle(path)
        except Exception as error:
            failures.append({"id": path.stem, "error": f"{type(error).__name__}: {error}"})
        else:
            puzzles[path.stem] = puzzle
            if puzzle.puzzle_type == game:
                ids.append(path.stem)
    return ids, failures, puzzles, total


def _stratified_pick[T](
    items: list[T], labels: list[str], sample: int, seed: int
) -> tuple[list[T], dict[str, int]]:
    """Deal `sample` items across size/difficulty strata, reserving coverage first.

    When the sample can cover every nonempty stratum, each stratum is reserved
    one slot first — a purely proportional quota can still zero out a small
    variant in an imbalanced population (65 size-9 vs 11 size-8 star boards at
    sample 2 would both go to size 9). The remaining slots then go by
    largest-remainder quotas, capped by stratum size. Within a stratum the
    items are shuffled with `seed`, so the sample is reproducible and balanced
    across the variants the population actually contains. Works for archive
    ids and for freshly generated puzzles alike.
    """
    rng = random.Random(seed)
    strata: dict[str, list[T]] = {}
    for item, label in zip(items, labels, strict=True):
        strata.setdefault(label, []).append(item)
    for group in strata.values():
        rng.shuffle(group)
    if sample >= len(items):
        chosen = list(items)
        rng.shuffle(chosen)
        return chosen, {name: len(group) for name, group in strata.items()}
    quota: dict[str, int] = {}
    remaining = sample
    if sample >= len(strata):
        # Reserve one slot per nonempty stratum first, so a small variant in an
        # imbalanced population cannot be zeroed out by pure proportionality.
        for name in strata:
            quota[name] = 1
            remaining -= 1
    capacity = {name: len(strata[name]) - quota.get(name, 0) for name in strata}
    total_capacity = sum(capacity.values())
    exact = (
        {name: remaining * capacity[name] / total_capacity for name in strata}
        if total_capacity
        else dict.fromkeys(strata, 0.0)
    )
    granted = {name: min(capacity[name], int(exact[name])) for name in strata}
    for name in strata:
        quota[name] = quota.get(name, 0) + granted[name]
        remaining -= granted[name]
    by_remainder = sorted(
        strata, key=lambda name: (exact[name] - granted[name], name), reverse=True
    )
    index = 0
    while remaining > 0:
        name = by_remainder[index % len(by_remainder)]
        if quota[name] < len(strata[name]):
            quota[name] += 1
            remaining -= 1
        index += 1
    chosen = [item for name in strata for item in strata[name][: quota[name]]]
    rng.shuffle(chosen)
    return chosen, {name: quota[name] for name in strata}


def _stratified_sample(
    ids: list[str], puzzles: dict[str, Puzzle], book: Any, sample: int, seed: int
) -> tuple[list[str], dict[str, int]]:
    """Stratified archive sample: ids labelled by their size/difficulty variant."""
    return _stratified_pick(ids, [_stratum_of(puzzles[pid], book) for pid in ids], sample, seed)


def _generate_puzzles(
    book: Any, args: argparse.Namespace
) -> tuple[list[Puzzle], list[dict[str, Any]], dict[str, int] | None]:
    """Generate a candidate pool from the seed range, then pick the sample.

    Stratified mode over-generates into a pool several times the sample size
    and picks the measured sample across size/difficulty strata, so generated
    sampling is balanced like archive sampling instead of collapsing onto
    whichever variant the first seeds happen to accept.
    """
    puzzles: list[Puzzle] = []
    generation: list[dict[str, Any]] = []
    strata_counts: dict[str, int] | None = None
    slots = book.daily_ids(GENERATION_DAY)
    pool_target = (
        max(args.sample * 3, args.sample) if args.sample_mode == "stratified" else args.sample
    )
    for seed in range(args.seed_start, args.seed_start + args.seed_count):
        for slot in slots:
            start = time.perf_counter()
            try:
                puzzle = _timed(
                    args.timeout_s,
                    lambda seed=seed, slot=slot: book.generate(seed=seed, puzzle_id=slot),
                )
            except _MeasurementTimeoutError:
                generation.append(
                    {
                        "seed": seed,
                        "id": slot,
                        "ok": False,
                        "verdict": "timeout",
                        "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                    }
                )
            except GenerationError as error:
                # The generator's own attempt budget fired: an expected
                # rejection, not a tool failure.
                generation.append(
                    {
                        "seed": seed,
                        "id": slot,
                        "ok": False,
                        "verdict": "rejected",
                        "error": f"GenerationError: {error}",
                        "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                    }
                )
            except Exception as error:
                generation.append(
                    {
                        "seed": seed,
                        "id": slot,
                        "ok": False,
                        "verdict": "error",
                        "error": f"{type(error).__name__}: {error}",
                        "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                    }
                )
            else:
                puzzles.append(puzzle)
                generation.append(
                    {
                        "seed": seed,
                        "id": slot,
                        "ok": True,
                        "verdict": "accepted",
                        "elapsed_ms": round((time.perf_counter() - start) * 1000, 3),
                    }
                )
        if len(puzzles) >= pool_target:
            break
    if args.sample_mode == "stratified" and len(puzzles) > args.sample:
        puzzles, strata_counts = _stratified_pick(
            puzzles,
            [_stratum_of(puzzle, book) for puzzle in puzzles],
            args.sample,
            args.sample_seed,
        )
    else:
        puzzles = puzzles[: args.sample]
    return puzzles, generation, strata_counts


def _run_game(game: PuzzleType, args: argparse.Namespace) -> dict[str, Any]:
    book = rulebook_for(game)
    puzzles: list[Puzzle] = []
    generation: list[dict[str, Any]] = []
    discovery_failures: list[dict[str, str]] = []
    archive_files_total = 0
    strata_counts: dict[str, int] | None = None
    if args.source == "archive":
        ids, discovery_failures, loaded, archive_files_total = _archive_inventory(game)
        rng = random.Random(args.sample_seed)
        if args.sample_mode == "stratified":
            chosen, strata_counts = _stratified_sample(
                ids, loaded, book, args.sample, args.sample_seed
            )
        else:
            shuffled = list(ids)
            rng.shuffle(shuffled)
            chosen = shuffled[: args.sample]
        puzzles.extend(loaded[stem] for stem in chosen)
    else:
        puzzles, generation, strata_counts = _generate_puzzles(book, args)

    entries = [_measure(book, puzzle, args) for puzzle in puzzles]
    return _aggregate(
        game,
        args,
        entries,
        generation,
        discovery_failures=discovery_failures,
        archive_files_total=archive_files_total,
        strata_counts=strata_counts,
    )


def _baseline_provenance(path: str | None) -> dict[str, Any] | None:
    """Identify a baseline output file for provenance: its path, content hash and
    the commit/tool version it recorded, so a comparison is attributable."""
    if path is None:
        return None
    raw = Path(path).read_bytes()
    document = cast("dict[str, Any]", json.loads(raw.decode("utf-8")))
    recorded: dict[str, Any] = {}
    runs = document.get("runs")
    if isinstance(runs, list) and runs and isinstance(runs[0], dict):
        meta = cast("dict[str, Any]", runs[0]).get("meta")
        if isinstance(meta, dict):
            recorded = cast("dict[str, Any]", meta)
    else:
        meta = document.get("meta")
        if isinstance(meta, dict):
            recorded = cast("dict[str, Any]", meta)
    return {
        "path": str(path),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "recorded_commit": recorded.get("commit"),
        "recorded_schema_version": recorded.get("schema_version"),
        "recorded_tool": recorded.get("tool"),
    }


def _aggregate(
    game: PuzzleType,
    args: argparse.Namespace,
    entries: list[dict[str, Any]],
    generation: list[dict[str, Any]],
    *,
    discovery_failures: list[dict[str, str]],
    archive_files_total: int,
    strata_counts: dict[str, int] | None,
) -> dict[str, Any]:
    exact_verdicts = Counter(e["exact"]["verdict"] for e in entries if "exact" in e)
    logical_outcomes = Counter(e["logical"]["pure"]["outcome"] for e in entries if "logical" in e)
    logical_full_outcomes = Counter(
        e["logical"]["full"]["outcome"]
        for e in entries
        if "logical" in e and "full" in e["logical"]
    )
    replay_outcomes = Counter(e["replay"]["outcome"] for e in entries if "replay" in e)
    exact_times = sorted(e["exact"]["elapsed_ms"] for e in entries if "exact" in e)
    logical_times = sorted(
        e["logical"]["pure"].get("elapsed_ms", 0) for e in entries if "logical" in e
    )
    logical_full_times = sorted(
        e["logical"]["full"].get("elapsed_ms", 0)
        for e in entries
        if "logical" in e and "full" in e["logical"]
    )

    def timing(values: list[float]) -> dict[str, float]:
        return {
            "median": _median(values),
            "p95": _percentile(values, 0.95),
            "max": max(values, default=0),
        }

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

    def _error_count(verdicts: Counter[str]) -> int:
        return sum(n for k, n in verdicts.items() if k == "error")

    result: dict[str, Any] = {
        "meta": {
            "tool": "tools/benchmark.py",
            "schema_version": MEASUREMENT_SCHEMA_VERSION,
            "game": game.value,
            "source": args.source,
            "sample_requested": args.sample,
            "sample": len(entries),
            "sample_mode": args.sample_mode,
            "sample_seed": args.sample_seed,
            "seed_start": args.seed_start if args.source == "generated" else None,
            "seed_count": args.seed_count if args.source == "generated" else None,
            "generation_day": GENERATION_DAY.isoformat() if args.source == "generated" else None,
            "budget_ms": args.budget_ms,
            "timeout_s": args.timeout_s,
            "solver_time_s": args.solver_time_s,
            "archive": {
                "path": str(ARCHIVE),
                "files_total": archive_files_total,
                "discovery_failures": discovery_failures,
            },
            "baseline": _baseline_provenance(args.baseline),
            "percentile_method": PERCENTILE_METHOD,
            "commit": _commit(),
            "python": platform.python_version(),
            "platform": platform.platform(),
            "definitions": MEASUREMENT_DEFINITIONS,
        },
        "aggregates": {
            "exact_verdicts": dict(exact_verdicts),
            "logical_outcomes": dict(logical_outcomes),
            "logical_full_outcomes": dict(logical_full_outcomes),
            "replay_outcomes": dict(replay_outcomes),
            "replay_mismatches": replay_outcomes.get("mismatch", 0),
            "unexpected_errors": _error_count(exact_verdicts)
            + _error_count(logical_outcomes)
            + _error_count(logical_full_outcomes)
            + replay_outcomes.get("error", 0),
            "unsupported_measurements": sum(
                n
                for k, n in (
                    *exact_verdicts.items(),
                    *logical_outcomes.items(),
                    *logical_full_outcomes.items(),
                )
                if k == "unsupported"
            ),
            "exact_ms": timing(exact_times),
            "logical_ms": timing(logical_times),
            "logical_full_ms": timing(logical_full_times),
            "logical_rule_counts": dict(sorted(rule_totals.items())),
            "exact_duplicate_boards": exact_dupes,
            "symmetry_equivalent_boards": symmetry_dupes,
            "sample_strata": strata_counts,
            "generation": (
                {
                    "attempts": len(generation),
                    "accepted": sum(1 for g in generation if g["ok"]),
                    "rejected": sum(
                        1 for g in generation if not g["ok"] and g.get("verdict") == "rejected"
                    ),
                    "timeouts": sum(1 for g in generation if g.get("verdict") == "timeout"),
                    "errors": sum(1 for g in generation if g.get("verdict") == "error"),
                    "rejection_errors": dict(
                        Counter(g["error"] for g in generation if not g["ok"] and "error" in g)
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


def main(argv: list[str] | None = None) -> int:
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
        "--sample-mode",
        choices=["stratified", "uniform"],
        default="stratified",
        help="archive sampling: stratified balances size/difficulty variants; "
        "uniform is the pre-v2 plain shuffle",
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
        help="hard wall-clock timeout per measurement: exact, logical, replay, "
        "generation and the enclosure solver (SIGALRM)",
    )
    parser.add_argument(
        "--solver-time-s",
        type=float,
        default=15.0,
        help="wall-clock cap for the enclosure CP-SAT solver per puzzle",
    )
    parser.add_argument(
        "--baseline",
        default=None,
        help="path to a previous output JSON whose provenance (hash, commit, schema) "
        "is recorded in this run's meta.baseline",
    )
    parser.add_argument("--out", default="-", help="output JSON path, or - for stdout")
    args = parser.parse_args(argv)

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
        meta = run["meta"]
        failures = meta["archive"]["discovery_failures"]
        print(
            f"{meta['game']}: n={meta['sample']}/{meta['sample_requested']} "
            f"mode={meta['sample_mode']} exact={agg['exact_verdicts']} "
            f"logical={agg['logical_outcomes']} replay={agg['replay_outcomes']} "
            f"errors={agg['unexpected_errors']} "
            f"dupes={agg['exact_duplicate_boards']}+{agg['symmetry_equivalent_boards']}sym "
            f"discovery_failures={len(failures)}",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
