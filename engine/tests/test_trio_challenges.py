"""Pin public preview identities and check uniqueness independently of app hints."""

import hashlib
import json
from pathlib import Path

from queens_engine.trio import Relation, TrioGrid, deduce, solve

DATA = Path(__file__).parents[2] / "app/src/data/trio-challenges.json"
FROZEN = [
    ("3062ef29f5f2ab7d0fa29f3736ab5bdb1f7123884b45c76763b82d0cc779aaf3", 60),
    ("5aafe2710e45e96c0fc87a0f9ed4e6428db41d4452c4c17dc61773fc47f99cf4", 65),
    ("05e9f3a83909c1b4d557189402ef4462d6842999f5ccf6e65b9f045978be8d23", 61),
]


def test_frozen_challenges_are_unique_and_require_more_than_daily_rules() -> None:
    for index, (board, (digest, unresolved)) in enumerate(
        zip(json.loads(DATA.read_text()), FROZEN, strict=True), start=1
    ):
        assert board["id"] == f"trio-challenge-v1-{index}"
        assert set(board) == {"id", "givens", "relations"}
        assert hashlib.sha256(json.dumps(board, sort_keys=True).encode()).hexdigest() == digest
        grid = TrioGrid(
            tuple(board["givens"]), tuple(Relation(**edge) for edge in board["relations"])
        )
        assert deduce(grid).cells.count(0) == unresolved
        assert len(solve(grid).solutions) == 1
