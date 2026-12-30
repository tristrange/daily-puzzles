"""Audit the inactive recipe and app proof, without publishing or retrying stalls."""

from __future__ import annotations

import json
import signal
import subprocess
from collections import Counter
from itertools import pairwise
from pathlib import Path
from statistics import mean
from time import perf_counter
from typing import NotRequired, TypedDict

from queens_engine.rulebook import WordPathRulebook
from queens_engine.word_paths import (
    SearchBudget,
    WordGrid,
    WordPath,
    iter_solutions,
    spell_path,
    v3_vocabulary,
    vocabulary_paths,
)
from queens_engine.word_paths_gen_v4 import SIDE, construct_unique_grid

CHECKER = Path(__file__).resolve().parents[2] / "app/scripts/verify-word-hints.mjs"
BUDGET = 500_000
FIXED = range(20)
HELD_OUT = range(1000, 1040)


class Step(TypedDict):
    rule: str
    path: list[int]
    target: int
    witness: NotRequired[int]
    reasons: list[str]


class Proof(TypedDict):
    kind: str
    steps: list[Step]


def trace(grid: WordGrid) -> Proof:
    result = subprocess.run(
        ["node", str(CHECKER), "--trace"],
        input=json.dumps(WordPathRulebook().board_to_dict(grid)),
        text=True,
        capture_output=True,
        timeout=15,
        check=False,
    )
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stderr)
    proof: Proof = json.loads(result.stdout)
    if (result.returncode == 0) != (proof["kind"] == "solved"):
        raise ValueError("checker status mismatch")
    return proof


def shape(path: WordPath) -> tuple[int, ...]:
    """Signed turns, ignoring translation, rotation, reflection and travel direction."""
    points = [divmod(cell, SIDE) for cell in path.cells]
    edges = [(r2 - r1, c2 - c1) for (r1, c1), (r2, c2) in pairwise(points)]
    turns = tuple(a * d - b * c for (a, b), (c, d) in pairwise(edges))
    return min(t for seq in (turns, turns[::-1]) for t in (seq, tuple(-x for x in seq)))


def prune(paths: tuple[WordPath, ...]) -> tuple[WordPath, ...]:
    """Cross-check the older disjoint rule by simultaneous set reductions."""
    lengths = {len(p.word) for p in paths}
    while True:
        kept = tuple(
            p
            for p in paths
            if lengths - {len(p.word)}
            <= {len(q.word) for q in paths if set(p.cells).isdisjoint(q.cells)}
        )
        if kept == paths:
            return kept
        paths = kept


def check_evidence(move: Step, paths: tuple[WordPath, ...], needed: int, word: str) -> None:
    cells = move["path"]
    target = move["target"]
    if not move["reasons"] or target not in cells:
        raise ValueError("missing teaching evidence")
    choices = [p for p in paths if target in p.cells]
    match move["rule"]:
        case "forced-slot" | "forced-slot-group":
            group = [p for p in paths if len(p.word) == len(cells)]
            if (
                len(group) != needed
                or len({p.word for p in group}) != needed
                or len({c for p in group for c in p.cells}) != needed * len(cells)
            ):
                raise ValueError("invalid length evidence")
        case "forced-cell":
            if len(choices) != 1 and sum(target in p.cells for p in prune(paths)) != 1:
                raise ValueError("invalid cell evidence")
        case "disjoint-elimination":
            if needed != 1 or sum(len(p.word) == len(cells) for p in prune(paths)) != 1:
                raise ValueError("invalid length elimination")
        case "cell-overlap" if "witness" in move:
            witness = move["witness"]
            others = [p for p in paths if witness in p.cells]
            # Recheck with cell sets, independent of the app's bit masks.
            survivors = [
                p
                for p in choices
                if witness in p.cells or any(set(p.cells).isdisjoint(q.cells) for q in others)
            ]
            if (
                len(choices) <= 1
                or not others
                or len(survivors) != 1
                or survivors[0].word != word
                or set(survivors[0].cells) != set(cells)
            ):
                raise ValueError("invalid cell-overlap evidence")
        case _:
            raise ValueError(f"unverified proof rule: {move['rule']}")


def audit(
    grid: WordGrid, proof: Proof, paths: tuple[WordPath, ...], solution: tuple[WordPath, ...]
) -> None:
    # Every prefix must be a subset of the unique cover. Equivalent traversals
    # are one choice, but still validate the submitted ordering and spelling.
    unused = {(p.word, p.mask) for p in solution}
    counts = Counter(grid.word_lengths)
    for move in proof["steps"]:
        cells = tuple(move["path"])
        word = spell_path(grid, cells)
        mask = sum(1 << cell for cell in cells)
        unused.remove((word, mask))
        check_evidence(move, paths, counts[len(word)], word)
        counts[len(word)] -= 1
        paths = tuple(
            p for p in paths if counts[len(p.word)] and p.word != word and not p.mask & mask
        )
    if (proof["kind"] == "solved") != (not unused):
        raise ValueError("incomplete or mislabelled proof")


def measure(seeds: range) -> None:
    start = perf_counter()
    outcomes: Counter[str] = Counter()
    rules: Counter[str] = Counter()
    shapes: Counter[tuple[int, ...]] = Counter()
    path_counts: list[int] = []
    for seed in seeds:
        grid = construct_unique_grid(seed=seed, budget=SearchBudget(BUDGET))
        proof = trace(grid)
        (solution,) = iter_solutions(grid, v3_vocabulary(), budget=SearchBudget(BUDGET))
        paths = vocabulary_paths(grid, v3_vocabulary(), budget=SearchBudget(BUDGET))
        audit(grid, proof, paths, solution)
        path_counts.append(len(paths))
        outcomes[proof["kind"]] += 1
        rules.update(step["rule"] for step in proof["steps"])
        shapes.update(shape(p) for p in solution)
        if proof["kind"] != "solved":
            print(seed, proof["kind"], "after", len(proof["steps"]), "steps")
    bends = Counter[int]()
    for turns, count in shapes.items():
        bends[sum(t != 0 for t in turns)] += count
    print(seeds, outcomes, rules, "seconds", round(perf_counter() - start, 2))
    print("mean paths", mean(path_counts), "shapes", len(shapes), "turns per word", bends)


if __name__ == "__main__":
    signal.alarm(120)
    measure(FIXED)
    measure(HELD_OUT)
