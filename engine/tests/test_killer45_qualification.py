"""Small fixed regressions only. The prospective sweep is opt-in."""

import json
from copy import deepcopy
from dataclasses import replace
from pathlib import Path

import pytest
from tools.killer45_benchmark import ROOT, cage_layout, lenient_board
from tools.killer45_qualification import (
    COHORTS,
    Record,
    app_worker,
    attempt,
    audit,
    board,
    certify,
    check_split,
    compare,
    independent_solution,
)

from queens_engine.killer_forty_five import forty_five_moves
from queens_engine.killer_sudoku import KillerGrid
from queens_engine.killer_sudoku_gen import deduce

requires_app = pytest.mark.skipif(
    not (ROOT / "app/node_modules/vite").exists(), reason="run npm ci in app first"
)


def test_cohorts_are_disjoint_and_outside_prototype() -> None:
    assert COHORTS["fixed"] == range(10000, 10128)
    assert COHORTS["holdout"] == range(50000, 50256)


def test_search_exhaustion_and_multiple_are_distinct_rejections() -> None:
    grid, answer = lenient_board(10000, 4)
    assert certify(grid, answer, limit=0) == ("limit", 0)
    assert certify(grid, answer)[0] == "multiple"
    assert independent_solution(grid) is None


def test_independent_public_checks_reject_incorrect_subtotals_and_masks() -> None:
    grid, answer = lenient_board(236, 4)
    assert independent_solution(grid) == answer
    cells = list(grid.givens)
    move = next(m for m in forty_five_moves(grid.cages, grid.givens) if m.kind == "place")
    check_split(grid, cells, move)
    with pytest.raises(ValueError, match="geometry"):
        check_split(grid, cells, replace(move, target_total=move.target_total + 1))
    with pytest.raises(ValueError, match="unproved"):
        check_split(grid, cells, replace(move, before=move.after))


def test_restarts_have_a_hard_ceiling_and_skip_already_deduced_cells() -> None:
    def stalled(grid: KillerGrid) -> Record:
        assert set(board(grid)) == {"id", "givens", "level", "cages"}
        assert not grid.givens[62]
        # The first clue in permutation order has already been filled on early walks.
        if grid.givens.count(0) > 73:
            return {"steps": [{"cell": 62, "digit": 1}], "stop": "none"}
        return {"steps": [], "stop": "none"}

    result = attempt(10000, "adaptive", stalled)
    assert result["clues"][0] == 56
    assert len(result["history"]) == len(result["clues"]) == 8
    assert result["quality"] == "none"
    assert not result["accepted"]


@requires_app
def test_app_completes_from_public_clues_only_and_proof_tampering_fails() -> None:
    with app_worker() as walk:
        result = attempt(10000, "adaptive", walk)
        assert result["accepted"] and result["exact"] == "unique"
        assert result["clues"] == [62, 56, 63, 44]
        assert [m["unit"] for m in result["advanced"]] == ["box2", "box3", "box5", "box4"]
        answer, cages = cage_layout(10000)
        grid = KillerGrid(
            tuple(v if i in result["clues"] else 0 for i, v in enumerate(answer)), cages, "hard"
        )
        assert deduce(grid).cells.count(0) == 73
        trace = walk(grid)
    checked = audit(grid, trace)
    assert (checked.cage, checked.hidden, checked.remaining) == (67, 6, 0)
    split = trace["steps"][11]["proof"]
    assert split["targetCells"] == [54, 55] and split["targetTotal"] == 10
    assert split["cell"] == 54 and split["after"] == 1 << 7

    wrong = deepcopy(trace)
    wrong["steps"][11]["proof"]["targetTotal"] += 1
    with pytest.raises(ValueError, match="proof disagreement"):
        audit(grid, wrong)
    with pytest.raises(ValueError, match="incomplete"):
        audit(grid, {"steps": trace["steps"][:-1], "stop": "solved"})
    with pytest.raises(ValueError, match="45 used before direct"):
        audit(grid, {"steps": [{**trace["steps"][0], "proof": split}], "stop": "none"})


@requires_app
def test_notes_and_single_unit_completion_do_not_qualify() -> None:
    with app_worker() as walk:
        stalled = attempt(236, "control", walk)
        weak = attempt(236, "adaptive", walk)
    assert stalled["exact"] == "unique" and stalled["quality"] == "45-notes"
    assert len(stalled["advanced"]) == 3 and stalled["remaining"] == 70
    assert weak["quality"] == "one-unit" and weak["remaining"] == 0
    assert not stalled["accepted"] and not weak["accepted"]


def test_compare_rejects_missing_or_changed_trials(tmp_path: Path) -> None:
    first, repeat = tmp_path / "first", tmp_path / "repeat"
    control = json.dumps({"seed": 1, "arm": "control"}) + "\n"
    adaptive = json.dumps({"seed": 1, "arm": "adaptive", "accepted": False}) + "\n"
    first.write_text(control + adaptive)
    repeat.write_text(control)
    with pytest.raises(ValueError, match="incomplete"):
        compare(range(1, 2), first, repeat)
    repeat.write_text(control + adaptive.replace("false", "true"))
    with pytest.raises(ValueError, match="replay disagreement"):
        compare(range(1, 2), first, repeat)
