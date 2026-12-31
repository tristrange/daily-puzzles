"""Offline sampling only. No publisher integration or solution output."""

import json
import sys

from queens_engine.prng import Prng
from queens_engine.tracks import TrackGrid
from queens_engine.tracks_gen import (
    _build_scattered,  # pyright: ignore[reportPrivateUsage]
    _grow_route,  # pyright: ignore[reportPrivateUsage]
    _route_pieces,  # pyright: ignore[reportPrivateUsage]
    _scattered_positions,  # pyright: ignore[reportPrivateUsage]
)


def sample(seed: int) -> TrackGrid:
    rng = Prng(seed)
    side, min_length = 8, 24
    for _ in range(1000):
        route = _grow_route(side, side, rng, 28 + rng.below(20))
        if (
            len(route) < min_length
            or len({i // side for i in route}) != side
            or max(i % side for i in route) != side - 1
        ):
            continue
        pieces = _route_pieces(side, side, route, rng)
        if pieces is None:
            continue
        positions = _scattered_positions(route)[: 2 + rng.below(4)]
        return _build_scattered(side, side, pieces, route, positions)
    raise ValueError(f"No route for {seed}")


def clues(grid: TrackGrid) -> dict[str, int | list[int]]:
    return {
        "width": grid.width,
        "height": grid.height,
        "rowClues": list(grid.row_clues),
        "colClues": list(grid.col_clues),
        "givens": list(grid.givens),
    }


if __name__ == "__main__":
    pools = {"pilot": range(81000, 81500), "held": range(91000, 93000)}
    if sys.argv[1:] not in (["pilot"], ["held"]):
        raise SystemExit("usage: python -m tools.tracks_preview pilot|held")
    print(json.dumps([{"id": seed, "board": clues(sample(seed))} for seed in pools[sys.argv[1]]]))
