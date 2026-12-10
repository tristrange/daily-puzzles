"""Published-puzzle immutability guard: history never rewrites itself.

Two different guarantees are easy to confuse, and this tool provides only the
second one:

- *Deterministic replay* (`tools/verify.py`, `rulebook.verify_replay`) proves
  that a committed file's board is exactly what its own seed regenerates
  under the file's claimed generator version. It says nothing about whether
  the file *changed* — a file can replay perfectly and still have been
  replaced wholesale.
- *Immutability* (this tool) proves that every published file that existed on
  a base ref is byte-identical in the current tree: no historical puzzle or
  solution witness was modified, replaced with another valid file, or deleted.
  Additions are allowed — that is what publishing a new day is. This is what
  keeps old share links, saved progress and offline caches meaningful: a URL
  that worked yesterday serves the same bytes today. It covers the puzzle
  archive (`app/public/puzzles`) and the Horse Enclosure solution witnesses
  (`app/public/solutions`), which players download and cache offline for the
  same reason.

Usage (from `engine/`):
    uv run python -m tools.immutability --base-ref origin/main \
        --dir ../app/public/puzzles --dir ../app/public/solutions

Exit 0 when every base-ref file is unchanged (or a dir is absent on the base
ref); exit 1 with one line per violation otherwise. Pure comparison logic
lives in `find_violations` so tests need no git repo.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


def find_violations(base_files: dict[str, bytes], head_files: dict[str, bytes]) -> list[str]:
    """Compare two snapshots of a puzzle directory, keyed by relative path.

    A violation is a base file whose bytes changed, or a base file missing
    from the head snapshot (deleting a published file breaks the same history
    replacing one does). Files only in `head_files` are additions and are
    fine. Both inputs are raw bytes: validity is `verify.py`'s job, not this
    one's — a replaced file that is a perfectly valid puzzle or witness must
    still be rejected here.
    """
    violations: list[str] = []
    for rel in sorted(base_files):
        if rel not in head_files:
            violations.append(f"{rel}: published file deleted relative to the base ref")
        elif head_files[rel] != base_files[rel]:
            violations.append(f"{rel}: published file bytes changed relative to the base ref")
    return violations


def _git_bytes(repo: Path, ref: str, rel: str) -> bytes | None:
    result = subprocess.run(
        ["git", "show", f"{ref}:{rel}"],
        cwd=repo,
        capture_output=True,
        check=False,
    )
    return result.stdout if result.returncode == 0 else None


def _snapshot(repo: Path, ref: str, rel_dir: str) -> dict[str, bytes]:
    listing_result = subprocess.run(
        ["git", "ls-tree", "-r", "--name-only", ref, "--", rel_dir],
        cwd=repo,
        capture_output=True,
        text=True,
        check=True,
    )
    listing: str = listing_result.stdout or ""
    snapshot: dict[str, bytes] = {}
    for rel in listing.splitlines():
        if not rel.endswith(".json"):
            continue
        data = _git_bytes(repo, ref, rel)
        if data is not None:
            snapshot[rel] = data
    return snapshot


def _head_snapshot(repo: Path, directory: Path) -> dict[str, bytes]:
    """Working-tree snapshot of one guarded directory, keyed by repo-relative path.

    Recursive on purpose: guarded directories may nest
    (app/public/solutions/enclosure/), and the base snapshot from
    `git ls-tree -r` is recursive too, so the two only line up if these keys
    are full repo-relative paths.
    """
    head: dict[str, bytes] = {}
    for path in sorted(directory.rglob("*.json")):
        head[path.relative_to(repo).as_posix()] = path.read_bytes()
    return head


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    default_dir = str(Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles")
    parser.add_argument("--base-ref", required=True, help="git ref whose archive is the baseline")
    parser.add_argument(
        "--dir",
        action="append",
        default=None,
        help="published directory in the working tree (repo-relative for git lookups); "
        "repeat to guard several, defaults to the puzzle archive",
    )
    args = parser.parse_args(argv)
    repo = Path(__file__).resolve().parents[2]
    dirs = args.dir if args.dir else [default_dir]

    violations: list[str] = []
    checked = 0
    for raw_dir in dirs:
        directory = Path(raw_dir)
        if not directory.is_absolute():
            directory = Path.cwd() / directory
        directory = directory.resolve()
        rel_dir = directory.relative_to(repo).as_posix()
        base = _snapshot(repo, args.base_ref, rel_dir)
        head = _head_snapshot(repo, directory)
        checked += len(base)
        violations.extend(find_violations(base, head))

    for violation in violations:
        print(f"IMMUTABLE {violation}", file=sys.stderr)
    if violations:
        print(
            f"{len(violations)} published file(s) differ from {args.base_ref}",
            file=sys.stderr,
        )
        return 1
    print(f"immutability ok: {checked} base-ref published file(s) unchanged")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
