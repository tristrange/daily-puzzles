"""Tests for the bounded Rule-of-45 prototype and its recorded parity corpus.

The hand-verified cases pin the evidence arithmetic, not just the conclusion:
preview 3's box subtotal (45 - 25 = 20, leaving 1 for the 21 cage's outside
cell) and preview 2's cross-cage row subtotal (45 - 30 = 15 across two cages,
which with the placed 2 forces 9, then 6, then 4). The baseline replay then
re-derives every recorded position from the archive, re-certifies each
solution, and checks the recorded moves both match the engine and never
contradict the certified solution.
"""

from __future__ import annotations

import json
from itertools import permutations, product
from typing import Any

import pytest
from tools.killer45_baseline import BASELINE_PATH, ROOT, load_boards, move_tuple, prefix_state
from tools.killer45_benchmark import lenient_board

from queens_engine.killer_forty_five import FortyFiveMove, forty_five_moves
from queens_engine.killer_sudoku import Cage, KillerGrid, solve
from queens_engine.killer_sudoku_gen import deduce
from queens_engine.sudoku import BOXES, COLUMNS, ROWS, UNITS

BOARDS = {board_id: (cages, givens) for board_id, cages, givens in load_boards()}
BASELINE: Any = json.loads(BASELINE_PATH.read_text(encoding="utf-8"))
BOARD_IDS = sorted(set(BASELINE) - {"meta"})


def solution_of(board_id: str) -> tuple[int, ...]:
    cages, givens = BOARDS[board_id]
    result = solve(KillerGrid(givens, cages, "hard"))
    assert len(result.solutions) == 1
    return result.solutions[0]


def test_hand_verified_box_subtotal() -> None:
    """Preview 3, box 3: inside cages total 7 + 3 + 15 = 25.

    The 21 cage's in-box cells (6, 15, 24) must total 45 - 25 = 20, so its only
    outside cell (cell 5) must be 21 - 20 = 1.
    """
    cages, givens = BOARDS["killer-preview-3"]
    solution = solution_of("killer-preview-3")
    move = forty_five_moves(cages, givens)[0]
    assert move.kind == "place"
    assert (move.unit_kind, move.unit_index, move.side) == ("box", 2, "innie")
    assert move.cage_indexes == (3,)
    assert cages[3].total == 21
    assert move.inside_total == 7 + 3 + 15 == 25
    assert move.combined_total == 45 - 25 == 20
    assert move.target_cells == (6, 15, 24)
    assert (move.cell, move.digit) == (5, 1)
    assert solution[5] == 1
    assert sum(solution[cell] for cell in (6, 15, 24)) == 20


def test_hand_verified_cross_cage_subtotal() -> None:
    """Preview 2, row 1: inside cages total 23 + 7 = 30.

    The two crossing cages' in-row cells (5 and 8) must total 45 - 30 = 15.
    Cage 3 totals 11 with a placed 2 outside the row, so cell 8 is 9; then
    cell 5 is 15 - 9 = 6, and cage 1 (total 10) leaves cell 14 = 4.
    """
    cages, givens = BOARDS["killer-preview-2"]
    solution = solution_of("killer-preview-2")
    assert givens[17] == 2
    moves = forty_five_moves(cages, givens)
    move = moves[0]
    assert move.kind == "place"
    assert (move.unit_kind, move.unit_index, move.side) == ("row", 0, "innie")
    assert move.cage_indexes == (1, 3)
    assert move.inside_total == 23 + 7 == 30
    assert move.combined_total == 45 - 30 == 15
    assert move.target_cells == (5, 8)
    assert (move.cell, move.digit) == (5, 6)
    assert solution[8] == 11 - 2 == 9
    assert solution[5] == 15 - 9 == 6
    assert solution[14] == 10 - 6 == 4
    # The same subtotal also forces the crossing cages' outside cells.
    placed = {(m.cell, m.digit) for m in moves if m.kind == "place"}
    assert (14, 4) in placed


def public_assignments(cage: Cage, cells: tuple[int, ...]) -> list[dict[int, int]]:
    """Independent small-cage oracle: permute whole cages, including placed cells."""
    blocked = {
        cell: {cells[p] for unit in UNITS if cell in unit for p in unit if p != cell}
        for cell in cage.cells
    }
    return [
        assignment
        for digits in permutations(range(1, 10), len(cage.cells))
        if sum(digits) == cage.total
        for assignment in [dict(zip(cage.cells, digits, strict=True))]
        if all(d not in blocked[c] and cells[c] in (0, d) for c, d in assignment.items())
    ]


def verify_public_move(
    move: FortyFiveMove,
    grid: KillerGrid,
    assignments: list[list[dict[int, int]]],
) -> None:
    """Rebuild the unit and test the Cartesian product of cage contributions."""
    unit = set({"row": ROWS, "column": COLUMNS, "box": BOXES}[move.unit_kind][move.unit_index])
    cages = grid.cages
    touching = [i for i, cage in enumerate(cages) if unit.intersection(cage.cells)]
    crossing = [i for i in touching if not unit.issuperset(cages[i].cells)]
    assert tuple(crossing) == move.cage_indexes
    assert 1 <= len(crossing) <= 2
    group = {c for i in crossing for c in cages[i].cells}
    assert set(move.support) == unit | group
    assert move.cell in group and not grid.givens[move.cell]
    assert move.inside_total == sum(cages[i].total for i in touching if i not in crossing)
    assert move.touching_total == sum(cages[i].total for i in touching)
    targets = group & unit if move.side == "innie" else group - unit
    total = 45 - move.inside_total if move.side == "innie" else move.touching_total - 45
    assert move.combined_total == total
    assert move.target_total == total - sum(grid.givens[c] for c in targets)
    assert set(move.target_cells) == {c for c in targets if not grid.givens[c]}

    # Keep placed cells in each sum, unlike the incremental scan under test.
    contributions = [
        {
            (sum(d for c, d in a.items() if c in targets), a.get(move.cell, 0))
            for a in assignments[i]
        }
        for i in crossing
    ]
    before = {d for part in contributions for _, d in part if d}
    after = {
        sum(d for _, d in pair)
        for pair in product(*contributions)
        if sum(subtotal for subtotal, _ in pair) == total
    }
    assert after and after < before
    assert move.before == sum(1 << (d - 1) for d in before)
    assert move.after == sum(1 << (d - 1) for d in after)
    assert move.kind == ("place" if len(after) == 1 else "restrict")


def test_public_proofs_without_a_solution() -> None:
    sample, _ = lenient_board(236, 4)
    grids = [
        KillerGrid(givens, cages, "hard")
        for key, (cages, givens) in BOARDS.items()
        if key.startswith("killer-")
    ]
    for grid in [sample, *grids]:
        assignments = [public_assignments(cage, grid.givens) for cage in grid.cages]
        moves = forty_five_moves(grid.cages, grid.givens)
        assert moves
        for move in moves:
            verify_public_move(move, grid, assignments)


def test_product_sample_is_unique_and_direct_logic_stalls() -> None:
    sample, _ = lenient_board(236, 4)
    fixture = ROOT / "app/e2e/fixtures/killer45-hard-sample.json"
    raw = json.loads(fixture.read_text(encoding="utf-8"))["board"]
    assert tuple(raw["givens"]) == sample.givens
    assert tuple(Cage(c["sum"], tuple(c["cells"])) for c in raw["cages"]) == sample.cages
    assert deduce(sample).cells == sample.givens
    moves = forty_five_moves(sample.cages, sample.givens)
    move = next(m for m in moves if m.kind == "place")
    assert (move.cell, move.digit) == (18, 2)
    result = solve(sample)
    assert len(result.solutions) == 1
    assert result.solutions[0][18] == 2

    # A locally feasible 2 in the same box blocks the required 2 at R3C1.
    cells = list(sample.givens)
    cells[2] = 2
    assert all(public_assignments(cage, tuple(cells)) for cage in sample.cages)
    assert not forty_five_moves(sample.cages, tuple(cells))


def test_rejects_malformed_cells() -> None:
    cages, givens = BOARDS["killer-preview-1"]
    with pytest.raises(ValueError):
        forty_five_moves(cages, givens[:-1])
    with pytest.raises(ValueError):
        forty_five_moves(cages, tuple(value + 10 for value in givens))


def test_baseline_covers_reviewed_snapshot() -> None:
    assert set(BASELINE) - {"meta"} == set(BOARDS)


@pytest.mark.parametrize("board_id", BOARD_IDS, ids=BOARD_IDS)
def test_baseline_replay_matches_and_stays_sound(board_id: str) -> None:
    cages, givens = BOARDS[board_id]
    solution = solution_of(board_id)
    recorded = BASELINE[board_id]
    assert recorded["solution"] == "".join(str(digit) for digit in solution)
    open_cells = [cell for cell in range(81) if not givens[cell]]
    for k, first, first_place in recorded["positions"]:
        cells = prefix_state(givens, solution, open_cells, k)
        moves = forty_five_moves(cages, cells)
        assert (move_tuple(moves[0]) if moves else None) == first
        place = next((move for move in moves if move.kind == "place"), None)
        assert (move_tuple(place) if place else None) == first_place
        for move in moves:
            digit = solution[move.cell]
            if move.kind == "place":
                assert move.digit == digit
            else:
                assert move.after & (1 << (digit - 1))
