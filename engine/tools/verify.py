"""Re-verify every committed puzzle: shape and byte-for-byte replay.

Usage:
    python -m tools.verify [--dir ../app/public/puzzles] [--jobs 2]

Every published puzzle must still parse against the schema/board rules and must
regenerate byte-for-byte from its own seed (`verify_replay`). This is the daily
pipeline's guard: CI runs it over the committed archive, and the cron job runs
it again on the files it is about to commit, so a generator change cannot drift
the archive silently.

A Star Battle file must also keep its distance from its neighbours: a board
published within `STAR_LAYOUT_WINDOW_DAYS` of another with the same solution
layout would be playable from memory, how ever the file got into the archive, so
the replay checks are not enough on their own. Verifying here closes the gap
left by publish, which enforces the rule only when it generates a file.
"""

from __future__ import annotations

import argparse
import multiprocessing
import sys
from concurrent.futures import ProcessPoolExecutor
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import date, timedelta
from functools import partial
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from tools.galaxy_assets import solution_asset

from queens_engine import (
    LEVEL_NAMES,
    RAMP_START,
    STAR_BATTLE_SIZE,
    STAR_LAYOUT_WINDOW_DAYS,
    Puzzle,
    PuzzleParseError,
    PuzzleType,
    as_marks_board,
    dumps_puzzle,
    load_puzzle,
    queens_pressure,
    rulebook_for,
    split_puzzle_id,
    star_layout,
    target_for,
    verify_replay,
)
from queens_engine.enclosure import EnclosureGrid
from queens_engine.enclosure_gen import LAYOUT_WINDOW_DAYS as ENCLOSURE_LAYOUT_WINDOW_DAYS
from queens_engine.enclosure_gen import terrain_layout
from queens_engine.nurikabe import NurikabeGrid
from queens_engine.nurikabe import solve as solve_nurikabe
from queens_engine.nurikabe_gen import LAYOUT_WINDOW_DAYS, canonical_layout
from queens_engine.rulebook import ENCLOSURE_START


class RampCheck(NamedTuple):
    """What the ramp made of one file.

    A `problem` is a reason to fail verification, kept separate from `note` so a
    broken ramp cannot be reported as a passing file with an odd-looking remark.
    """

    note: str
    problem: str | None = None


def _star_repeat_problem(
    day: date,
    puzzle: Puzzle,
    seen: list[tuple[date, tuple[tuple[int, ...], ...]]],
) -> str | None:
    """Why a star puzzle breaks the repeat window, or None if it does not.

    Non-star puzzles are not in the repeat rule. So is any star board of a size
    other than the current published one: layouts are row-counted, so an 8x8
    arrangement can never equal a 9x9 one, and the pre-9x9 era board repeated
    its two mirror images by design — that is the degeneracy the size change
    retired, not a defect this check should reopen. Star boards only matter
    against layouts published on a day within `STAR_LAYOUT_WINDOW_DAYS` before
    them. `seen` holds those layouts in ascending day order, so it is scanned
    newest-first: the older a layout is, the further outside the window it sits,
    and the first out-of-window one means nothing earlier can be closer. A board
    that passes is appended, holding later files to the same rule.
    """
    if puzzle.puzzle_type is not PuzzleType.STAR_BATTLE:
        return None
    board = as_marks_board(puzzle.board)
    if board.size != STAR_BATTLE_SIZE:
        return None
    layout = star_layout(board)
    # Reversing matters: an entry more than the window behind would stop an
    # ascending scan on its very first item and skip the in-window layouts
    # published just before this file, so duplicates from yesterday would be
    # accepted once the archive holds any sufficiently old 9x9 board.
    for other_day, other_layout in reversed(seen):
        if day - other_day > timedelta(days=STAR_LAYOUT_WINDOW_DAYS):
            break
        if layout == other_layout:
            return (
                f"repeats the solution layout published on {other_day.isoformat()} "
                f"(within {STAR_LAYOUT_WINDOW_DAYS} days)"
            )
    seen.append((day, layout))
    return None


def _nurikabe_repeat_problem(
    day: date,
    puzzle: Puzzle,
    seen: list[tuple[date, tuple[int, ...]]],
) -> str | None:
    if not isinstance(puzzle.board, NurikabeGrid):
        return None
    result = solve_nurikabe(puzzle.board)
    if len(result.solutions) != 1:
        return "Nurikabe uniqueness is not certified"
    layout = canonical_layout(puzzle.board.size, result.solutions[0])
    for other_day, other_layout in reversed(seen):
        if day - other_day > timedelta(days=LAYOUT_WINDOW_DAYS):
            break
        if layout == other_layout:
            return f"repeats the Nurikabe solution layout published on {other_day}"
    seen.append((day, layout))
    return None


def _enclosure_repeat_problem(
    day: date,
    puzzle: Puzzle,
    seen: list[tuple[date, tuple[int, ...]]],
) -> str | None:
    if not isinstance(puzzle.board, EnclosureGrid):
        return None
    if day < ENCLOSURE_START:
        return "enclosure puzzle predates daily activation"
    layout = terrain_layout(puzzle.board)
    for previous_day, previous in reversed(seen):
        if (day - previous_day).days > ENCLOSURE_LAYOUT_WINDOW_DAYS:
            break
        if layout == previous:
            return (
                f"enclosure terrain repeats {previous_day} "
                f"within {ENCLOSURE_LAYOUT_WINDOW_DAYS} days"
            )
    seen.append((day, layout))
    return None


def _ramp_check(day_text: str, puzzle_type: PuzzleType, puzzle: Puzzle) -> RampCheck:
    """Check the Queens cutover before interpreting historical weekday bands."""
    book = rulebook_for(puzzle_type)
    if not book.on_ramp:
        return RampCheck("")
    day = date.fromisoformat(day_text)
    if puzzle_type is PuzzleType.QUEENS:
        if day >= queens_pressure.START:
            if puzzle.generator_version != queens_pressure.VERSION:
                return RampCheck("", "Queens v4 required after cutover")
            return RampCheck("Queens v4, challenge verified")
        if puzzle.generator_version == queens_pressure.VERSION:
            return RampCheck("", "Queens v4 before cutover")
    return _legacy_ramp(day, puzzle)


def _legacy_ramp(day: date, puzzle: Puzzle) -> RampCheck:
    book = rulebook_for(puzzle.puzzle_type)
    target = target_for(day)
    if puzzle.difficulty is None:
        if day < RAMP_START:
            return RampCheck("")
        problem = f"no difficulty recorded; {day} is on or after {RAMP_START}"
        return RampCheck("", problem)
    band = LEVEL_NAMES[puzzle.difficulty - 1]
    # Dimensions come from the type rather than a `size` field, so this reads the
    # same for a genre that is not square. Only a ramped type reaches it, and the
    # ramp is square-only, so a mismatch here is a wrong size and nothing subtler.
    width, height = book.dimensions(puzzle)
    if (width, height) != (target.size, target.size):
        problem = f"{width}x{height}, expected {target.size}x{target.size}"
        return RampCheck("", problem)
    if puzzle.difficulty > target.level:
        return RampCheck("", f"{band} is above {target.level_name}")
    return RampCheck(f"ramp {band} (target {target.level_name})")


class FileCheck(NamedTuple):
    day: date
    puzzle: Puzzle
    raw: str
    ramp: RampCheck


def _repeat_problem(
    day: date,
    puzzle: Puzzle,
    star_layouts_seen: list[tuple[date, tuple[tuple[int, ...], ...]]],
    nurikabe_layouts_seen: list[tuple[date, tuple[int, ...]]],
    enclosure_layouts_seen: list[tuple[date, tuple[int, ...]]],
) -> str | None:
    """The cross-file repeat rules, with search budgets reported per file.

    The repeat checks re-solve boards, so a budget exhaustion (RuntimeError)
    is reported as this file's failure instead of escaping the loop.
    """
    try:
        return (
            _star_repeat_problem(day, puzzle, star_layouts_seen)
            or _nurikabe_repeat_problem(day, puzzle, nurikabe_layouts_seen)
            or _enclosure_repeat_problem(day, puzzle, enclosure_layouts_seen)
        )
    except RuntimeError as error:
        return f"search budget exhausted during repeat check ({error})"


@dataclass(frozen=True)
class ReplayShard:
    index: int
    count: int

    def includes(self, day: date) -> bool:
        return day.toordinal() % self.count == self.index - 1


def _check_file(path: Path, *, shard: ReplayShard) -> FileCheck | str | None:
    split = split_puzzle_id(path.stem)
    if split is None:
        return None
    day, name_type = split
    try:
        raw = path.read_text(encoding="utf-8")
        puzzle = load_puzzle(path)
        if puzzle.puzzle_type is PuzzleType.GALAXIES:
            solution_asset(path.parent, puzzle)
        if puzzle.id != path.stem:
            raise ValueError(f"filename {path.stem} does not match envelope id {puzzle.id}")
        # Only seed regeneration is independent. Every runner still sees
        # the complete ordered history for cross-date repeat checks.
        if shard.includes(day):
            verify_replay(puzzle)
        # The app derives the game from the filename; a mismatch would mislabel it.
        if puzzle.puzzle_type is not name_type:
            raise ValueError(
                f"filename says {name_type.value}, file declares {puzzle.puzzle_type.value}"
            )
        ramp = _ramp_check(day.isoformat(), puzzle.puzzle_type, puzzle)
    except (PuzzleParseError, ValueError, RuntimeError) as error:
        # Budget exhaustion raises RuntimeError subclasses (search limits,
        # solver watchdogs); one such file must fail on its own line rather
        # than crash the whole run — with --jobs > 1 the exception would
        # otherwise escape pool.map and kill every other file's report too.
        return str(error)
    return FileCheck(day, puzzle, raw, ramp)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tools.verify")
    parser.add_argument("--dir", type=Path, default=Path("./puzzles"))
    parser.add_argument("--jobs", type=int, default=1, help="parallel replay workers (default: 1)")
    parser.add_argument(
        "--replay-shard",
        nargs=2,
        type=int,
        metavar=("INDEX", "COUNT"),
        default=(1, 1),
        help="regenerate one date partition (1-based). All partitions are required.",
    )
    args = parser.parse_args(argv)
    shard = ReplayShard(*args.replay_shard)
    if not 1 <= shard.index <= shard.count:
        parser.error("require 1 <= shard index <= count")
    if args.jobs < 1:
        parser.error("--jobs must be at least 1")

    return _verify(args.dir, args.jobs, shard)


def _verify(directory: Path, jobs: int, shard: ReplayShard) -> int:
    check_file = partial(_check_file, shard=shard)
    total = 0
    failed: list[str] = []
    star_layouts_seen: list[tuple[date, tuple[tuple[int, ...], ...]]] = []
    nurikabe_layouts_seen: list[tuple[date, tuple[int, ...]]] = []
    enclosure_layouts_seen: list[tuple[date, tuple[int, ...]]] = []
    paths = sorted(directory.glob("*.json"))
    with (
        ProcessPoolExecutor(max_workers=jobs, mp_context=multiprocessing.get_context("spawn"))
        if jobs > 1
        else nullcontext()
    ) as pool:
        # map preserves filename order, including the cross-file Star Battle check.
        checks = map(check_file, paths) if pool is None else pool.map(check_file, paths)
        for path, check in zip(paths, checks, strict=True):
            if check is None:
                print(f"skip {path.name} (not a date-keyed puzzle file)")
                continue
            total += 1
            if isinstance(check, str):
                failed.append(f"{path}: {check}")
                print(f"{path.name}: FAILED ({check})")
                continue
            day, puzzle, raw, ramp = check
            if ramp.problem is not None:
                # A board that breaks the ramp is a failed verification, not a note:
                # this is the check that stops the pipeline shipping it.
                problem = f"RAMP MISMATCH ({ramp.problem})"
                failed.append(f"{path}: {problem}")
                print(f"{path.name}: FAILED ({problem})")
                continue
            # A board added with a replay-valid seed bypasses publish and its
            # repeat rule; failing here keeps the archive invariant whatever the
            # file's origin.
            if problem := _repeat_problem(
                day, puzzle, star_layouts_seen, nurikabe_layouts_seen, enclosure_layouts_seen
            ):
                failed.append(f"{path}: {problem}")
                print(f"{path.name}: FAILED ({problem})")
                continue
            # Replaying the seed proves the *puzzle* is unchanged; it says nothing
            # about the bytes. A file reformatted by hand or by a different writer
            # still verifies, and the archive then stops being byte-stable, which is
            # the property the next schema migration depends on. One committed file
            # was already in this state, with identical data and expanded arrays.
            if dumps_puzzle(puzzle) != raw:
                problem = "not in canonical form (arrays must stay on one line)"
                failed.append(f"{path}: {problem}")
                print(f"{path.name}: FAILED ({problem})")
                continue
            width, height = rulebook_for(puzzle.puzzle_type).dimensions(puzzle)
            label = f"{path.name}: ok ({width}x{height}"
            label += f", seed {puzzle.seed}, v{puzzle.generator_version}"
            label += ", replay match" if shard.includes(day) else ", replay on another shard"
            if ramp.note:
                label += f", {ramp.note}"
            label += ")"
            print(label)

    if failed:
        print(f"\n{len(failed)} of {total} puzzles FAILED:", file=sys.stderr)
        for line in failed:
            print(f"  {line}", file=sys.stderr)
        return 1
    if shard.count > 1:
        print(f"\nReplay shard {shard.index}/{shard.count} passed across {total} puzzles.")
    else:
        print(f"\n{total} puzzles verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
