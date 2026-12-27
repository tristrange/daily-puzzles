"""Exercise the real daily publisher over 100 consecutive days in isolation.

Only Galaxies is marked published in memory, and the publisher's clock is
pinned so `--lead` covers the requested fixed window. The actual
`tools.publish.main` generates every puzzle and bound solution asset in a
`TemporaryDirectory`. A second identical call must skip every slot and leave
every output file byte-identical, including the SHA-256-hashed solution assets.
The full verifier then checks schema, replay and witness binding.

Nothing touches the real archive or the conformance manifest.

Usage:
    python -m tools.galaxy_benchmark [--days 100]
"""

from __future__ import annotations

import argparse
import hashlib
import io
import sys
from contextlib import redirect_stdout
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from tools import publish, verify

from queens_engine import PuzzleType, load_puzzle, rulebooks
from queens_engine.galaxies import GalaxyGrid
from queens_engine.rulebook import GALAXIES_START


def output_files(root: Path) -> dict[str, bytes]:
    """Every generated file, keyed by its relative POSIX path."""
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def run_publisher(arguments: list[str]) -> tuple[int, str]:
    output = io.StringIO()
    with redirect_stdout(output):
        result = publish.main(arguments)
    return result, output.getvalue()


def output_count(output: str, prefix: str) -> int:
    return sum(line.startswith(prefix) for line in output.splitlines())


def layout_key(grid: GalaxyGrid) -> tuple[int, tuple[tuple[int, int], ...]]:
    """A centre layout canonicalised under rotations and reflections."""
    n = grid.size
    return n, min(
        tuple(
            sorted(
                (a if u else 2 * n - a, b if v else 2 * n - b)
                for x, y in grid.centres
                for a, b in [(x, y) if swap else (y, x)]
            )
        )
        for u in range(2)
        for v in range(2)
        for swap in range(2)
    )


def main(argv: list[str] | None = None) -> int:  # noqa: PLR0911, PLR0915
    parser = argparse.ArgumentParser(prog="tools.galaxy_benchmark")
    parser.add_argument("--days", type=int, default=100, help="consecutive days to publish")
    args = parser.parse_args(argv)
    if args.days < 1:
        parser.error("--days must be positive")

    books = rulebooks()
    galaxies_book = next(book for book in books if book.puzzle_type is PuzzleType.GALAXIES)
    original_published = {book.puzzle_type: book.published for book in books}
    for book in books:
        book.published = book.puzzle_type is PuzzleType.GALAXIES

    try:
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            out_dir = root / "puzzles"
            start_day = GALAXIES_START
            end_day = start_day + timedelta(days=args.days - 1)
            day_ids = [
                day_id
                for offset in range(args.days)
                for day_id in galaxies_book.daily_ids(start_day + timedelta(days=offset))
            ]
            if len(day_ids) != args.days:
                print(
                    f"ERROR: expected one Galaxies slot per day, got {len(day_ids)}",
                    file=sys.stderr,
                )
                return 1
            arguments = [
                "--out",
                str(out_dir),
                "--start",
                start_day.isoformat(),
                "--lead",
                str(args.days - 1),
            ]

            print(
                f"Publishing {start_day} through {end_day} ({args.days} days) "
                "via tools.publish.main"
            )
            with patch("tools.publish.date") as clock:
                clock.today.return_value = start_day
                clock.fromisoformat.side_effect = date.fromisoformat

                started = perf_counter()
                first_rc, first_output = run_publisher(arguments)
                first_seconds = perf_counter() - started
                first_published = output_count(first_output, "publish ")
                if first_rc != 0 or first_published != len(day_ids):
                    print(first_output, file=sys.stderr)
                    print(
                        f"ERROR: first publisher.main returned {first_rc}, "
                        f"published {first_published}/{len(day_ids)}",
                        file=sys.stderr,
                    )
                    return 1

                before = output_files(root)
                expected_files = {
                    *(f"puzzles/{day_id}.json" for day_id in day_ids),
                    *(f"solutions/galaxies/{day_id}.json" for day_id in day_ids),
                }
                if set(before) != expected_files:
                    missing = sorted(expected_files - set(before))
                    unexpected = sorted(set(before) - expected_files)
                    print(
                        f"ERROR: output mismatch; missing={missing}, unexpected={unexpected}",
                        file=sys.stderr,
                    )
                    return 1

                started = perf_counter()
                second_rc, second_output = run_publisher(arguments)
                second_seconds = perf_counter() - started

            second_skipped = output_count(second_output, "skip   ")
            second_published = output_count(second_output, "publish ")
            if second_rc != 0 or second_skipped != len(day_ids) or second_published != 0:
                print(second_output, file=sys.stderr)
                print(
                    f"ERROR: second publisher.main returned {second_rc}, skipped "
                    f"{second_skipped}/{len(day_ids)}, published {second_published}",
                    file=sys.stderr,
                )
                return 1

            after = output_files(root)
            if before != after:
                changed = sorted(
                    name for name in set(before) | set(after) if before.get(name) != after.get(name)
                )
                print(f"ERROR: files changed on second publisher.main: {changed}", file=sys.stderr)
                return 1

            digest = hashlib.sha256()
            for name, contents in sorted(before.items()):
                digest.update(name.encode("utf-8"))
                digest.update(b"\0")
                digest.update(hashlib.sha256(contents).digest())
            print(
                f"Idempotence: second call skipped {second_skipped}/{len(day_ids)}; "
                f"{len(before)} files byte-identical, including {len(day_ids)} solution assets"
            )
            print(f"Output SHA-256: {digest.hexdigest()}")

            # Full verify: schema, replay, witness binding and canonical form.
            verify_rc = verify.main(["--dir", str(out_dir), "--jobs", "1"])
            if verify_rc != 0:
                print("ERROR: verify failed", file=sys.stderr)
                return 1

            published = sorted(out_dir.glob("*.json"))
            sizes: dict[int, int] = {}
            layouts: set[tuple[int, tuple[tuple[int, int], ...]]] = set()
            total_centres = 0
            seeds: list[int] = []
            for path in published:
                puzzle = load_puzzle(path)
                grid = puzzle.board
                assert isinstance(grid, GalaxyGrid)
                sizes[grid.size] = sizes.get(grid.size, 0) + 1
                total_centres += len(grid.centres)
                seeds.append(puzzle.seed)
                layouts.add(layout_key(grid))

            print("\nEvidence:")
            print(
                f"  publisher calls: first published {first_published}, "
                f"second skipped {second_skipped}"
            )
            size_mix = ", ".join(f"{size}x{size}={count}" for size, count in sorted(sizes.items()))
            print(f"  size mix: {size_mix}")
            print(f"  avg centres: {total_centres / len(published):.1f}")
            print(f"  unique seeds: {len(set(seeds))}/{len(seeds)}")
            print(f"  distinct layouts (under symmetry): {len(layouts)}/{len(published)}")
            print(f"  solution assets on disk: {len(day_ids)}")
            print(
                f"  publisher latency: first {first_seconds:.3f}s total "
                f"({first_seconds / len(day_ids) * 1000:.1f}ms/day mean), "
                f"second {second_seconds:.3f}s"
            )
            print("ALL CHECKS PASSED")
            return 0
    finally:
        for book in books:
            book.published = original_published[book.puzzle_type]


if __name__ == "__main__":
    raise SystemExit(main())
