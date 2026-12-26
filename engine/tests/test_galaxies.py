import json
from itertools import combinations, product
from pathlib import Path

import pytest
from tools.galaxies import ROOT, collection

from queens_engine.galaxies import Board, Partition, boundaries, solve, validate
from queens_engine.galaxies_gen import GenerationExhaustedError, generate, rectangular


def oracle(n: int, centres: Board) -> set[Partition]:
    # Enumerate assignments, with no solver domains, reflection table or wall traversal.
    cells = list(product(range(n), repeat=2))

    def legal(labels: Partition) -> bool:
        for k, (x, y) in enumerate(centres):
            region = {p for p, v in zip(cells, labels, strict=True) if v == k}
            footprint = set(product({(y - 1) // 2, y // 2}, {(x - 1) // 2, x // 2}))
            if not footprint <= region or {(y - r - 1, x - c - 1) for r, c in region} != region:
                return False
            reached = footprint
            while reached != region:
                more = {
                    p
                    for p in region - reached
                    if any(abs(p[0] - r) + abs(p[1] - c) == 1 for r, c in reached)
                }
                if not more:
                    return False
                reached |= more
        return True

    return {labels for labels in product(range(len(centres)), repeat=n * n) if legal(labels)}


def test_exhaustive():
    for k in range(1, 5):
        for centres in combinations([(x, y) for x in range(1, 4) for y in range(1, 4)], k):
            assert set(solve(2, centres).solutions) == oracle(2, centres)
    for clues in (((1, 3), (3, 3), (5, 3)), ((2, 2), (5, 3), (2, 5)), ((2, 3), (4, 3))):
        expected = oracle(3, clues)
        proof = solve(3, clues)
        assert set(proof.solutions) <= expected
        assert len(set(proof.solutions)) == min(2, len(expected))


def test_cutoff_even_after_one_witness():
    clues = ((1, 3), (3, 3), (5, 3))
    assert solve(3, clues, budget=0).status == "inconclusive"
    partial = solve(3, clues, budget=2)
    assert partial.status == "inconclusive" and len(partial.solutions) == 1
    assert solve(3, clues).status == "multiple"
    assert solve(2, ((1, 1),)).status == "none"
    assert solve(2, ((1, 1), (2, 2))).status == "none"
    with pytest.raises(ValueError):
        solve(2, ((4, 2),))


def test_cases():
    for row in json.loads((ROOT / "conformance/galaxies/cases.json").read_text()):
        result = validate(row["size"], tuple(map(tuple, row["centres"])), set(row["walls"]))
        assert (result is not None) == row["valid"], row["name"]


def canonical(n: int, centres: Board) -> Board:
    # Ignore rotations, reflections and clue order when comparing templates.
    variants: list[Board] = []
    for _ in range(4):
        variants.append(tuple(sorted(centres)))
        variants.append(tuple(sorted((y, x) for x, y in centres)))
        centres = tuple((2 * n - y, x) for x, y in centres)
    return min(variants)


def test_replay():
    boards, reports = collection()
    for path, rows in (
        (Path("app/src/domain/galaxyPractice.json"), boards),
        (Path("conformance/galaxies/certificates.json"), reports),
    ):
        assert json.loads((ROOT / path).read_text()) == json.loads(json.dumps(rows))
    layouts: set[Board] = set()
    for board, row in zip(
        json.loads(json.dumps(boards)), json.loads(json.dumps(reports)), strict=True
    ):
        n = board["size"]
        centres: Board = tuple(map(tuple, board["centres"]))
        layouts.add(canonical(n, centres))
        labels = tuple(row["solutions"][0])
        assigned = [i for step in row["steps"] for i in step["cells"]]
        assert sorted(assigned + row["unresolved"]) == list(range(len(labels)))
        if row["seed"] is not None:
            regions = [{i for i, v in enumerate(labels) if v == k} for k in range(len(centres))]
            assert sum(not rectangular(n, cells) for cells in regions) * 2 > len(regions)
            assert {x % 2 + y % 2 for x, y in centres} == {0, 1, 2}
    assert len(layouts) == len(boards)
    b = generate(7, 26)
    assert validate(7, b.centres, boundaries(7, b.proof.solutions[0])) == b.proof.solutions[0]


def test_generation_limits():
    with pytest.raises(GenerationExhaustedError):
        generate(7, 1)
    for seed in (-1, 2**32, True):
        with pytest.raises(ValueError):
            generate(7, seed)
