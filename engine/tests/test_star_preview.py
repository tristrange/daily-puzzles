"""Recheck immutable playtests directly from their public regions, outside publication."""

import hashlib
import json
from pathlib import Path

from queens_engine.board import Board, PuzzleType
from queens_engine.solver import iter_solutions

ASSET = Path(__file__).parents[2] / "app/src/data/star-battle-challenge-v1.json"
DIGEST = "599f9c70314247ef7c0ec8a93b3ce550428a04458a01e44b51d60a88bb8b5858"


def test_frozen_star_previews_have_one_solution_each() -> None:
    data = ASSET.read_bytes()
    assert hashlib.sha256(data).hexdigest() == DIGEST
    boards = json.loads(data)
    assert [b["id"] for b in boards] == [f"star-preview-v1-{n}" for n in (1, 2, 3)]
    for entry in boards:
        assert set(entry) == {"id", "size", "regions", "regionCapacity"}
        assert entry["size"] == 10 and entry["regionCapacity"] == [2] * 10
        board = Board(10, tuple(entry["regions"]), (2,) * 10, PuzzleType.STAR_BATTLE)
        # Demand exactly one solution without supplying any of the app's moves.
        (answer,) = iter_solutions(board)
        assert len(answer) == 20
