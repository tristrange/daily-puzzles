"""Public exports are immutable even if a future app walk or recipe changes."""

import json

import pytest
from tools import harder_previews as previews
from tools import killer45_qualification as killer
from tools import nurikabe_study as nuri


def test_frozen_public_data_and_holdout_provenance() -> None:
    batches = {
        game: json.loads((previews.DATA / f"{game}-harder-v1.json").read_text())
        for game in ("killer-sudoku", "nurikabe")
    }
    assert killer.digest(batches) == previews.BATCH_DIGEST
    assert set(previews.KILLER) <= set(killer.COHORTS["holdout"])
    results = json.loads((nuri.ROOT / "docs/measurements/nurikabe-study.json").read_text())
    assert set(map(str, previews.NURIKABE)) <= set(results["held-out"]["daily"]["selected"])


@pytest.mark.skipif(
    not (nuri.ROOT / "app/node_modules/vite").exists(), reason="run npm ci in app first"
)
def test_recertify_both_files(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.argv", ["harder_previews"])
    previews.main()


def test_correct_mark_alone_is_insufficient_for_a_direct_proof() -> None:
    board = json.loads((previews.DATA / "nurikabe-harder-v1.json").read_text())[0]
    grid = nuri.NurikabeGrid(board["size"], tuple(board["clues"]))
    land = {i for i, clue in enumerate(grid.clues) if clue}
    step = {"kind": "deduction", "cell": 7, "rule": "completed-island", "value": 1, "support": [0]}
    assert previews.proves_island_step(grid, land, set(), step)
    for change in ({"support": [28]}, {"kind": "trial"}, {"rule": "square-cover"}, {"value": 2}):
        assert not previews.proves_island_step(grid, land, set(), {**step, **change})
