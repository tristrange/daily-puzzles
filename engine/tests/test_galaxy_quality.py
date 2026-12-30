import subprocess
from unittest.mock import patch

import pytest
from tools import galaxy_quality as study
from tools.galaxy_packing import has_island

from queens_engine.galaxies import solve
from test_galaxies_logic import require_node


def test_free_shapes_ignore_position_rotation_and_reflection():
    zigzag = study.shape_key(9, {0, 1, 10, 11})
    assert zigzag == study.shape_key(9, {13, 14, 21, 22})
    assert zigzag == study.shape_key(9, {5, 13, 14, 22})
    assert zigzag != study.shape_key(9, {0, 1, 9, 10})


def test_packing_prunes_only_small_components_even_at_row_seams():
    def island(*cells: int) -> bool:
        return has_island(sum(1 << i for i in cells))

    assert not island(0, 1, 2, 10)  # star
    assert not island(8, 17, 26, 35, 45, 46, 47, 48)  # disjoint paths
    assert island(0, 1, 2, 10, 80)
    assert island(7, 8, 9, 10)
    assert island(1, 10, 11)


def test_disjoint_holdout():
    held = list(study.seeds("held-out"))
    assert len(set(held)) == 32
    assert set(held).isdisjoint(study.seeds("fixed"))


def test_unique_stall_is_recorded_and_rejected_before_retry():
    require_node()
    result = study.experiment(3977783418, limit=147)
    stalled, accepted = result["checks"]
    assert solve(9, stalled["centres"], budget=2000).status == "unique"
    assert stalled["attempt"] == 3 and stalled["status"] == "stalled"
    assert stalled["free"] == 18 and len(stalled["lengths"]) == 39
    assert result["rejected"]["stalled"] == 1
    assert accepted["attempt"] == 147 and accepted["status"] == "complete"
    assert result["status"] == "accepted"


def test_seed_replay_requires_actual_advanced_draws():
    require_node()
    result = study.experiment(0, limit=63)
    assert result["status"] == "accepted"
    assert sum(result["rejected"].values()) == 62
    accepted = result["checks"][-1]
    assert accepted["attempt"] == 63
    assert accepted["centres"] == (
        (11, 2),
        (3, 5),
        (16, 5),
        (8, 6),
        (13, 8),
        (1, 11),
        (5, 11),
        (17, 12),
        (12, 13),
        (4, 15),
        (10, 15),
        (8, 17),
    )
    assert accepted["shapes"] == 11
    assert accepted["sizes"] == [4, 4, 5, 6, 6, 6, 6, 7, 8, 9, 10, 10]
    assert accepted["baseline_free"] == 28 and accepted["free"] == 0
    assert accepted["techniques"]["bridge"] and accepted["techniques"]["competition"]
    assert len(accepted["lengths"]) == accepted["rules"]["different"] == 68


def test_exhaustion_and_timeout_never_return_a_board():
    result = study.experiment(0, limit=1)
    assert result["status"] == "exhausted" and not result["checks"]
    with (
        patch.object(study, "walk", side_effect=subprocess.TimeoutExpired("node", 15)),
        pytest.raises(subprocess.TimeoutExpired),
    ):
        study.experiment(0, limit=63)


def test_inconclusive_search_never_reaches_hint_discovery():
    with patch.object(study, "BUDGET", 0), patch.object(study, "walk") as walk:
        result = study.experiment(0, limit=10)
        assert result["status"] == "exhausted"
        assert result["rejected"]["inconclusive"] > 0
        walk.assert_not_called()
