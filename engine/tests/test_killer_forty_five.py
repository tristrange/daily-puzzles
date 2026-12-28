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
from typing import Any

import pytest
from tools.killer45_baseline import BASELINE_PATH, load_boards, move_tuple, prefix_state

from queens_engine.killer_forty_five import forty_five_moves
from queens_engine.killer_sudoku import KillerGrid, solve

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


def test_rejects_malformed_cells() -> None:
    cages, givens = BOARDS["killer-preview-1"]
    with pytest.raises(ValueError):
        forty_five_moves(cages, givens[:-1])
    with pytest.raises(ValueError):
        forty_five_moves(cages, tuple(value + 10 for value in givens))


def test_baseline_covers_every_archive_board() -> None:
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
