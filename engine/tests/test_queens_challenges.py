"""Independently replay the app's public moves, including every three-group proof."""

import json
from hashlib import sha256
from itertools import combinations, product
from pathlib import Path
from typing import NamedTuple

from queens_engine.board import Board, PuzzleType
from queens_engine.deduce import first_forced_move
from queens_engine.queens_pressure import pressure
from queens_engine.solver import count_solutions

ROOT = Path(__file__).resolve().parents[2]


# IDs bind to immutable region maps, even if a future edit preserves the trace.
LAYOUTS = {
    "queens-challenge-v1-1": "92c2dcfb09c4b54c5215943a3c38a1373733cda07c38f5ae79536148a5e27f49",
    "queens-challenge-v1-2": "5abb7594feb7ec46f4fdc588145590bd04d67e29c8700a5e34baf147e3481d4b",
    "queens-challenge-v1-3": "f3a8407efdd9b08293e3e01dfe1df3607f6dc6b039a820daf4703d81662a3ca1",
}


class Triple(NamedTuple):
    sources: list[tuple[str, int]]
    support: list[int]


def verify_triple(
    board: Board, queens: set[int], marks: set[int], target: int, proof: Triple
) -> None:
    n = board.size

    def compatible(i: int, j: int) -> bool:
        r, c = divmod(i, n)
        y, x = divmod(j, n)
        return (
            r != y
            and c != x
            and board.regions[i] != board.regions[j]
            and max(abs(r - y), abs(c - x)) > 1
        )

    live = [i for i in range(n * n) if i not in marks and all(compatible(i, q) for q in queens)]
    assert target in live
    assert len({kind for kind, _ in proof.sources}) == 1
    assert len({index for _, index in proof.sources}) == len(proof.sources) == 3
    options: list[list[int]] = []
    for kind, index in proof.sources:
        labels = {
            "row": [i // n for i in range(n * n)],
            "column": [i % n for i in range(n * n)],
            "region": list(board.regions),
        }[kind]
        assert labels[target] != index
        cells = [i for i in live if labels[i] == index and compatible(i, target)]
        assert 1 <= len(cells) <= 4
        options.append(cells)
    assert proof.support == [cell for group in options for cell in group]
    for a, b in combinations(options, 2):
        assert any(compatible(i, j) for i, j in product(a, b))
    for placement in product(*options):
        assert not all(compatible(i, j) for i, j in combinations(placement, 2))


def test_challenge_paths() -> None:
    boards = json.loads((ROOT / "app/src/data/queens-challenge-v1.json").read_text())
    traces = json.loads((ROOT / "engine/tests/fixtures/queens-challenges.json").read_text())
    assert len(boards) == len(traces) == 3
    for data in boards:
        n = data["size"]
        board = Board(n, tuple(data["regions"]), (1,) * n, PuzzleType.QUEENS)
        assert sha256(bytes(board.regions)).hexdigest() == LAYOUTS[data["id"]]
        assert n in (10, 11)
        assert min(board.regions.count(i) for i in range(n)) >= 4
        assert count_solutions(board, limit=2) == 1
        queens: set[int] = set()
        marks: set[int] = set()
        triples = 0
        for rule, cell, *evidence in traces[data["id"]]:
            assert cell not in queens | marks
            move = first_forced_move(board, queens=queens, marks=marks)
            if move:
                assert (move.rule, move.cell) == (rule, cell)
            elif rule == "triple":
                assert pressure(board, queens, marks) is None
                verify_triple(board, queens, marks, cell, Triple(*evidence))
                triples += 1
            else:
                assert pressure(board, queens, marks) == (rule, cell)
            (queens if move and move.action == "queen" else marks).add(cell)
        assert triples > 0
        assert len(queens) == n
