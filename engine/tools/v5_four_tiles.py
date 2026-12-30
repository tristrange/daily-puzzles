"""One additional pair per matched screen board. Diagnostic only, outside the schema."""

import json
from dataclasses import replace
from pathlib import Path
from time import monotonic
from typing import Any

from queens_engine.enclosure import EnclosureGrid, Mechanics
from queens_engine.enclosure_gen_v4 import MIN_GAIN, MIN_PORTAL_GAIN
from queens_engine.enclosure_gen_v5 import (
    SOLVER_WORK,
    _tile_candidates,  # pyright: ignore[reportPrivateUsage]
)
from queens_engine.enclosure_solver import OptimalResult, solve_optimal
from queens_engine.prng import Prng

SCREEN = Path(__file__).resolve().parents[2] / "docs/measurements/enclosure-v5-screen.jsonl"


def probe(row: dict[str, Any], deadline: float) -> dict[str, Any]:
    if row["status"] != "ok":
        return {"status": "source_" + row["status"]}
    original = Mechanics(2, tuple((c, d) for c, d in row["tiles"]), tuple(row["portal"]))
    grid = EnclosureGrid(
        row["size"], tuple(row["water"]), row["horse"], row["budget"], mechanics=original
    )

    def solve(board: EnclosureGrid) -> OptimalResult | None:
        left = deadline - monotonic()
        if left <= 0:
            raise TimeoutError("diagnostic budget spent")
        proof = solve_optimal(board, max_deterministic_time=SOLVER_WORK, max_time_seconds=left)
        return proof if isinstance(proof, OptimalResult) else None

    base = solve(grid)
    if base is None or base.score != row["score"]:
        return {"status": "source_unverified"}
    rng = Prng(row["seed"])
    tiles = list(original.tiles)
    for delta in (5, -5):
        cells = _tile_candidates(grid, base, delta, set(dict(tiles)))
        if not cells:
            return {"status": "no_candidate"}
        tiles.append((rng.shuffled(cells)[0], delta))
    mechanics = replace(original, tiles=tuple(sorted(tiles)))

    def score(rules: Mechanics) -> int | None:
        proof = solve(replace(grid, mechanics=rules))
        return proof.score if proof else None

    full = score(mechanics)
    without = [
        score(replace(mechanics, tiles=tuple(t for t in mechanics.tiles if t != tile)))
        for tile in mechanics.tiles
    ]
    plain = score(replace(mechanics, portal=())) if grid.portal else None
    gain = full - plain if full is not None and plain is not None else None
    regrets = [
        full - ablated - min(delta, 0) if full is not None and ablated is not None else None
        for (_, delta), ablated in zip(mechanics.tiles, without, strict=True)
    ]
    status = "strict"
    if None in regrets or (grid.portal and gain is None):
        status = "unproved"
    elif not all(
        r is not None and MIN_GAIN <= r < abs(d)
        for r, (_, d) in zip(regrets, mechanics.tiles, strict=True)
    ):
        status = "weak_tile"
    elif gain is not None and gain < MIN_PORTAL_GAIN:
        status = "weak_portal"
    return {
        "status": status,
        "tiles": mechanics.tiles,
        "score": full,
        "without": without,
        "regrets": regrets,
        "gain": gain,
    }


if __name__ == "__main__":
    end = monotonic() + 60
    for line in SCREEN.read_text().splitlines():
        source = json.loads(line)
        start = monotonic()
        try:
            result: dict[str, Any] = probe(source, end)
        except Exception as error:
            result = {"status": "error", "error": repr(error)}
        result.update(
            seed=source["seed"], variant=source["variant"], seconds=round(monotonic() - start, 3)
        )
        print(json.dumps(result, separators=(",", ":")), flush=True)
