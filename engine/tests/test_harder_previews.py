"""Public exports are immutable even if a future app walk or recipe changes."""

import json
from itertools import groupby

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


def test_nurikabe_challenges_are_frozen_clues_and_preserve_ambiguity_detection() -> None:
    boards = json.loads((previews.DATA / "nurikabe-challenge-v2.json").read_text())
    assert killer.digest(boards) == (
        "d2f6868d6088f13ef5105624b74d4dd2661394063b7cd6a242db8c102b7e80f2"
    )
    for i, board in enumerate(boards, 1):
        assert set(board) == {"id", "size", "clues"}
        assert board["id"] == f"nurikabe-preview-v2-{i}"
        assert board["size"] == 9 and 1 not in board["clues"]
    clues = list(boards[2]["clues"])
    clues[2] = 3
    ambiguous = nuri.NurikabeGrid(9, tuple(clues))
    result = nuri.solve(ambiguous)
    assert len(set(result.solutions)) == 2
    assert all(nuri.is_solution(ambiguous, cells) for cells in result.solutions)
    with pytest.raises(nuri.NurikabeSearchLimitError):
        nuri.solve(ambiguous, max_nodes=result.nodes - 1)


@pytest.mark.skipif(
    not (nuri.ROOT / "app/node_modules/vite").exists(), reason="run npm ci in app first"
)
def test_challenge_walks_repeatedly_exhaust_local_moves_and_distance_checks() -> None:
    boards = json.loads((previews.DATA / "nurikabe-challenge-v2.json").read_text())
    grids = [nuri.NurikabeGrid(b["size"], tuple(b["clues"])) for b in boards]
    # All older previews and published games are smaller. Compare both clue
    # layouts and complete partitions across the eight square symmetries.
    for filename in ("nurikabe-previews.json", "nurikabe-harder-v1.json"):
        assert all(b["size"] < 9 for b in json.loads((previews.DATA / filename).read_text()))
    seen_clues: set[tuple[int, ...]] = set()
    seen_answers: set[tuple[int, ...]] = set()
    for grid, row in zip(grids, nuri.walks(grids), strict=True):
        previews.check_nurikabe(grid, row)
        seen_clues.add(nuri.canonical_layout(grid.size, grid.clues))
        seen_answers.add(nuri.canonical_layout(grid.size, row["exact"]["cells"]))
        # The app tries these rules only after the simple rules and unreachable
        # cells run out. Count separate runs so a long forced corridor counts once.
        rules = [step["rule"] for step in row["current"]["steps"]]
        advanced = [rule in nuri.SHAPE_RULES or rule == "sea-connection" for rule in rules]
        assert advanced.index(True) <= 16
        assert sum(hit for hit, _ in groupby(advanced)) >= 12
    assert len(seen_clues) == len(seen_answers) == len(grids) == 3
