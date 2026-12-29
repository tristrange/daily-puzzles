"""Certify the committed beginner Learn givens without regenerating boards.

Independent Python proof for naked-single and hidden-single placement lessons:
each fixture must have a unique solution, the advertised rule must be
reproducible by deterministic deduction replay, and a hidden single must really
hold other candidates in its target cell while the digit occurs in no other
cell of its unit.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import TypedDict, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from queens_engine.sudoku import ALL, PEERS, UNITS, SudokuGrid, solve
from queens_engine.sudoku_deduce import next_step, single

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "app/src/data/sudoku-beginner-lessons.json"
REPORT = ROOT / "docs/measurements/sudoku-beginner-lessons.json"
MAX_NODES = 200_000
TECHNIQUES = ("naked-singles", "hidden-singles")
EXERCISES_PER_TECHNIQUE = 3
CELL_COUNT = 81
DIGIT_COUNT = 9
MIN_HIDDEN_CANDIDATES = 2


class StepCertificate(TypedDict):
    cell: int
    before: int
    after: int
    rule: str
    group: list[int]


class Certificate(TypedDict):
    id: str
    seed: int
    unique_solution: list[int]
    trace_index: int
    step: StepCertificate
    candidates: list[int]
    support: list[int]


def read_catalog(data: Path) -> list[tuple[str, int, list[int], str]]:  # noqa: PLR0912
    raw: object = json.loads(data.read_text())
    if not isinstance(raw, dict):
        raise ValueError("lesson catalog must be an object")
    positions = cast(dict[str, object], raw)
    if set(positions) != set(TECHNIQUES):
        raise ValueError("beginner lesson givens must match the two-technique catalog")
    catalog: list[tuple[str, int, list[int], str]] = []
    ids: set[str] = set()
    seeds: set[int] = set()
    boards: set[tuple[int, ...]] = set()
    for technique in TECHNIQUES:
        raw_exercises = positions[technique]
        if not isinstance(raw_exercises, list):
            raise ValueError("technique exercises must be a list")
        exercises = cast(list[object], raw_exercises)
        if len(exercises) != EXERCISES_PER_TECHNIQUE:
            raise ValueError("each technique must have three ordered exercises")
        for index, raw_exercise in enumerate(exercises):
            expected_id = technique if index == 0 else f"{technique}-{index + 1}"
            if not isinstance(raw_exercise, dict):
                raise ValueError("invalid exercise descriptor")
            exercise = cast(dict[str, object], raw_exercise)
            if set(exercise) != {"id", "seed", "givens", "cue"}:
                raise ValueError("invalid exercise descriptor")
            identifier, seed, givens, cue = (
                exercise["id"],
                exercise["seed"],
                exercise["givens"],
                exercise["cue"],
            )
            if not isinstance(identifier, str) or identifier != expected_id or identifier in ids:
                raise ValueError("exercise IDs must preserve the ordered catalog")
            if type(seed) is not int or not 0 <= seed < 2**32 or seed in seeds:
                raise ValueError("exercise seeds must be distinct uint32 values")
            if not isinstance(givens, list):
                raise ValueError("exercise givens must be a list")
            values = cast(list[object], givens)
            if (
                len(values) != CELL_COUNT
                or any(type(value) is not int or not 0 <= value <= DIGIT_COUNT for value in values)
                or tuple(cast(list[int], values)) in boards
            ):
                raise ValueError("exercises need distinct source boards")
            if not isinstance(cue, str) or not cue.strip():
                raise ValueError("exercises need a clue")
            cells = cast(list[int], values)
            ids.add(identifier)
            seeds.add(seed)
            boards.add(tuple(cells))
            catalog.append((identifier, seed, cells, cue))
    return catalog


def certify(identifier: str, seed: int, givens: list[int], rule: str) -> Certificate:  # noqa: PLR0912
    exact = solve(SudokuGrid(tuple(givens), "easy"), max_nodes=MAX_NODES)
    if len(exact.solutions) != 1:
        raise ValueError(f"{identifier} must have exactly one solution")
    solution = exact.solutions[0]
    masks = [1 << (value - 1) if value else ALL for value in givens]
    trace_index = 0
    while step := next_step(tuple(masks), "easy"):
        if (
            not step.after
            or step.after == step.before
            or step.after & step.before != step.after
            or not step.after & (1 << (solution[step.cell] - 1))
        ):
            raise ValueError(f"{identifier} has an invalid restriction")
        if step.rule == rule:
            if not single(step.after):
                raise ValueError(f"{identifier} placement must resolve to one digit")
            answer = step.after.bit_length()
            if rule == "naked-single":
                # Public-state proof: placed peers exclude eight distinct
                # digits (the same digit may appear in several peers), leaving
                # exactly the answer. Never derive this from the solution.
                placed_peers = {
                    masks[peer].bit_length() for peer in PEERS[step.cell] if single(masks[peer])
                }
                if len(placed_peers) != DIGIT_COUNT - 1 or answer in placed_peers:
                    raise ValueError(
                        f"{identifier} naked single needs eight distinct placed peer digits"
                    )
                excluded = {
                    digit
                    for digit in range(1, DIGIT_COUNT + 1)
                    if (step.before & ~step.after) & (1 << (digit - 1))
                }
                if excluded != placed_peers:
                    raise ValueError(
                        f"{identifier} naked single excluded candidates must match placed peers"
                    )
            if rule == "hidden-single":
                # The target must really hold other candidates, yet the digit
                # occurs in no other cell of its unit.
                if step.before.bit_count() < MIN_HIDDEN_CANDIDATES:
                    raise ValueError(f"{identifier} hidden single needs 2+ target candidates")
                if step.group not in UNITS:
                    raise ValueError(f"{identifier} hidden single group must be a unit")
                places = [cell for cell in step.group if masks[cell] & step.after]
                if len(places) != 1 or places[0] != step.cell:
                    raise ValueError(f"{identifier} hidden single digit must be unique in its unit")
                # Visible evidence: every other unit cell shows a placed digit
                # (not the answer) or visible notes that exclude the answer.
                for other in step.group:
                    if other == step.cell:
                        continue
                    if single(masks[other]):
                        if masks[other].bit_length() == answer:
                            raise ValueError(
                                f"{identifier} hidden single digit is already placed in its unit"
                            )
                    elif masks[other] == 0 or masks[other] & step.after:
                        raise ValueError(
                            f"{identifier} hidden single needs visible notes excluding the digit"
                        )
            return Certificate(
                id=identifier,
                seed=seed,
                unique_solution=list(solution),
                trace_index=trace_index,
                step=StepCertificate(
                    cell=step.cell,
                    before=step.before,
                    after=step.after,
                    rule=step.rule,
                    group=list(step.group),
                ),
                candidates=masks,
                support=list(step.group),
            )
        masks[step.cell] = step.after
        trace_index += 1
    raise ValueError(f"missing teaching deduction: {identifier}")


def verify(data: Path, report: Path, *, write_report: bool = False) -> None:
    catalog = read_catalog(data)
    certificates = [
        certify(
            identifier,
            seed,
            givens,
            "naked-single" if identifier.startswith("naked-singles") else "hidden-single",
        )
        for identifier, seed, givens, _cue in catalog
    ]
    if len({tuple(item["candidates"]) for item in certificates}) != len(certificates):
        raise ValueError("exercises must have distinct prepared positions")
    document = {
        "purpose": (
            "Independent Python certificates for 6 beginner placement lessons; "
            "solutions are review-only data."
        ),
        "lessons": certificates,
        "recipe": (
            "Replay committed givens to the first named technique at easy level. "
            "Seeds record original generator provenance only. "
            "Verify with tools/sudoku_beginner_lessons.py; use --write-report"
        ),
    }
    if not write_report:
        if json.loads(report.read_text()) != document:
            raise ValueError(
                "beginner lesson certificates differ from committed givens and deduction replay"
            )
        return
    formatted = json.dumps(document, indent=2)
    formatted = re.sub(
        r"\[\n\s+(\d+(?:,\n\s+\d+)*)\n\s+\]",
        lambda match: "[" + re.sub(r",\n\s+", ", ", match[1]) + "]",
        formatted,
    )
    report.write_text(formatted + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-report", action="store_true")
    args = parser.parse_args()
    verify(DATA, REPORT, write_report=args.write_report)
    print(
        "Verified 6 beginner Sudoku placement exercises against exact solutions"
        " and deterministic deductions"
    )


if __name__ == "__main__":
    main()
