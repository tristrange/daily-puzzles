"""Reproduce the practice collection and print deterministic work counts."""

import argparse
import json
from dataclasses import asdict
from pathlib import Path

from queens_engine.galaxies import Board, solve
from queens_engine.galaxies_gen import SIZES, VERSION, GenerationExhaustedError, generate

ROOT = Path(__file__).resolve().parents[2]
SEEDS = {7: (20, 44, 26, 10, 9, 0, 48, 16), 9: (25, 3, 21, 2, 18, 14, 19, 36)}
INTRO: tuple[tuple[str, int, Board], ...] = (
    ("Orbit", 3, ((2, 1), (5, 2), (1, 4), (3, 3), (4, 5))),
    ("Four corners", 4, ((2, 2), (6, 2), (2, 6), (6, 6))),
)


def collection() -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    boards: list[dict[str, object]] = []
    reports: list[dict[str, object]] = []

    def record(name: str, n: int, centres: Board, seed: int | None, attempt: int) -> None:
        proof = solve(n, centres)
        if proof.status != "unique":
            raise ValueError(f"{name}: {proof.status}")
        boards.append({"name": name, "size": n, "centres": centres, "solution": proof.solutions[0]})
        reports.append(
            dict(
                name=name,
                seed=seed,
                version=VERSION if seed is not None else "intro",
                attempt=attempt,
                **asdict(proof),
            )
        )
        print(
            name,
            seed,
            attempt,
            proof.status,
            proof.nodes,
            len(proof.steps),
            n * n - len(proof.unresolved),
            len(proof.unresolved),
        )

    print("board seed attempt status nodes rounds assigned remaining")
    for name, n, centres in INTRO:
        record(name, n, centres, None, 0)
    for n, seeds in SEEDS.items():
        for i, seed in enumerate(seeds, 1):
            b = generate(n, seed)
            record(f"{n}\u00d7{n} · {i:02}", n, b.centres, seed, b.attempt)
    return boards, reports


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--sweep", type=int, metavar="COUNT")
    args = parser.parse_args()
    if args.sweep is not None:
        print("size seed attempt regions irregular nodes rounds remaining")
        for size in SIZES:
            for seed in range(args.sweep):
                try:
                    b = generate(size, seed)
                except GenerationExhaustedError as err:
                    print(err)
                    continue
                print(
                    size,
                    seed,
                    b.attempt,
                    len(b.centres),
                    b.irregular,
                    b.proof.nodes,
                    len(b.proof.steps),
                    len(b.proof.unresolved),
                )
        return
    boards, reports = collection()
    for path, rows in (
        (ROOT / "app/src/domain/galaxyPractice.json", boards),
        (ROOT / "conformance/galaxies/certificates.json", reports),
    ):
        data = (
            "[\n" + ",\n".join("  " + json.dumps(row, ensure_ascii=False) for row in rows) + "\n]\n"
        )
        if args.write:
            path.write_text(data, encoding="utf-8")
        elif path.read_text(encoding="utf-8") != data:
            raise SystemExit(f"Replay mismatch: {path}")


if __name__ == "__main__":
    main()
