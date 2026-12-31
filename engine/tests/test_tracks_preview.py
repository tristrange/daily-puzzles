"""Pin public clues and separately exhaust the route search from just those clues."""

import json
from pathlib import Path

from tools.tracks_preview import clues, sample

from queens_engine.tracks import TrackGrid, count_solutions


def test_challenge_boards() -> None:
    data = Path(__file__).parents[2] / "app/src/data/tracks-previews.json"
    boards = json.loads(data.read_text())
    for i, (entry, seed) in enumerate(zip(boards, (91216, 92747, 91837), strict=True), 1):
        expected = {"id": f"tracks-preview-v1-{i}", **clues(sample(seed))}
        assert entry == expected
        grid = TrackGrid(
            entry["width"],
            entry["height"],
            tuple(entry["rowClues"]),
            tuple(entry["colClues"]),
            tuple(entry["givens"]),
        )
        assert count_solutions(grid, limit=2, max_states=500_000) == 1
