"""Offline-only checks for the Nurikabe proof experiment."""

from collections import Counter
from typing import Any

import pytest
from tools import nurikabe_study as study

from queens_engine import PuzzleType, load_puzzle, rulebook_for
from queens_engine.nurikabe import NurikabeGrid, NurikabeSearchLimitError, solve

requires_app = pytest.mark.skipif(
    not (study.ROOT / "app/node_modules/vite").exists(), reason="app dependencies not installed"
)


@pytest.fixture
def grid() -> NurikabeGrid:
    board = load_puzzle(study.ROOT / "app/public/puzzles/2026-10-19-nurikabe.json").board
    assert isinstance(board, NurikabeGrid)
    return board


@requires_app
def test_real_walk_replaces_trials_and_rejects_missing_alternatives(grid: NurikabeGrid) -> None:
    seen: set[tuple[int, ...]] = set()
    rows = study.measure({"a": grid, "repeat": grid}, Counter(), seen, trace=True)
    row = rows["a"]
    assert row["current"]["trials"] == 2
    assert row["experiment"]["direct"] and row["selected"]
    assert not rows["repeat"]["selected"]
    assert row["proof"] == rows["repeat"]["proof"]
    steps = row["proof"]["steps"]
    covers = [s for s in steps if s["rule"] == "square-cover"]
    assert [(s["cell"], s["value"], len(s["covers"])) for s in covers] == [(30, 2, 4), (37, 1, 3)]
    assert "R5C3" in covers[0]["reason"] and "needs land" in covers[0]["reason"]
    assert "edge" in covers[1]["reason"] and "sea" in covers[1]["reason"]
    answer = solve(grid).solutions[0]
    marks = [2 if clue else 0 for clue in grid.clues]
    for step in steps[: steps.index(covers[0])]:
        marks[step["cell"]] = step["value"]
    with pytest.raises(ValueError, match="do not agree"):
        study.verify_cover(grid, marks, {**covers[0], "cell": 16})
    covers[0]["covers"].pop()
    with pytest.raises(ValueError, match="Incomplete"):
        study.verify_walk(grid, answer, row["proof"])


def test_a_stalled_prefix_cannot_pass_even_with_unique_answer(
    grid: NurikabeGrid,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    answer = solve(grid).solutions[0]
    result: dict[str, Any] = {
        "exact": {"kind": "unique", "cells": [v + 1 for v in answer]},
        "current": {"solved": False, "steps": []},
        "experiment": {"solved": False, "steps": []},
    }

    def fake_walks(_grids: list[NurikabeGrid]) -> list[dict[str, Any]]:
        return [result]

    monkeypatch.setattr(study, "walks", fake_walks)
    rows = study.measure({"test": grid}, Counter(), set())
    summary = study.summarize(rows)
    assert summary["experiment"]["stalls"] == ["test"]
    assert summary["selected"] == []
    result["experiment"]["solved"] = True
    with pytest.raises(ValueError, match="completion"):
        study.measure({"test": grid}, Counter(), set())
    result["exact"]["kind"] = "limit"
    with pytest.raises(ValueError, match="disagree"):
        study.measure({"test": grid}, Counter(), set())


def test_inconclusive_pilot_never_reaches_public_screen(monkeypatch: pytest.MonkeyPatch) -> None:
    grid = study.pilot(1000)
    assert grid is not None and grid.size == 9 and grid == study.pilot(1000)

    def exhausted(_grid: NurikabeGrid) -> None:
        raise NurikabeSearchLimitError

    monkeypatch.setattr(study, "solve", exhausted)
    failures: Counter[str] = Counter()
    assert study.measure({"pilot": grid}, failures, set()) == {}
    assert failures == {"pilotExactLimit": 1}


def test_wrong_mark_rejected_before_stall(grid: NurikabeGrid) -> None:
    answer = solve(grid).solutions[0]
    wrong = {"cell": 0, "value": 2 - answer[0], "rule": "trial"}
    with pytest.raises(ValueError, match="incorrect"):
        study.verify_walk(grid, answer, {"solved": False, "steps": [wrong]})


@requires_app
def test_nine_by_nine_preview_does_not_change_daily_contract_or_imply_challenge() -> None:
    # An intentionally simple control. Sixteen singletons leave one connected sea.
    grid = NurikabeGrid(9, tuple((r % 2) * (c % 2) for r in range(9) for c in range(9)))
    row = study.measure({"control": grid}, Counter(), set())["control"]
    assert row["current"]["direct"] and row["experiment"]["direct"]
    assert not row["selected"]
    with pytest.raises(ValueError, match="7x7"):
        rulebook_for(PuzzleType.NURIKABE).parse_board({"size": 9, "clues": list(grid.clues)})
