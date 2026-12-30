"""Generate sample v5 board visuals as local test fixtures.

Renders ASCII art and JSON for a few v5 boards. Output goes to
engine/tests/fixtures/enclosure_v5/ — local fixtures only, not app/public.
"""

from __future__ import annotations

import json
from pathlib import Path

from queens_engine.enclosure import EnclosureGrid
from queens_engine.enclosure_gen_v5 import generate_v5_with_report

FIXTURE_DIR = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "enclosure_v5"


def render_board(grid: EnclosureGrid, walls: tuple[int, ...] = ()) -> str:
    """Render an enclosure board as ASCII art.

    Legend:
      ~ = water
      H = horse
      # = wall (player-placed or optimal)
      + = cherry (positive tile)
      - = bee (negative tile)
      O = portal endpoint
      . = grass
    """
    n = grid.size
    water = set(grid.water)
    wall_set = set(walls)
    tiles = dict(grid.mechanics.tiles) if grid.mechanics else {}
    portal = set(grid.portal)

    rows: list[str] = []
    for row in range(n):
        cells: list[str] = []
        for col in range(n):
            c = row * n + col
            if c in water:
                cells.append(" ~")
            elif c == grid.horse:
                cells.append(" H")
            elif c in wall_set:
                cells.append(" #")
            elif c in portal:
                cells.append(" O")
            elif c in tiles:
                cells.append(" +" if tiles[c] > 0 else " -")
            else:
                cells.append(" .")
        rows.append("".join(cells))
    return "\n".join(rows)


def generate_fixtures() -> None:
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)

    configs = [
        ("dual_bee", False, False, "dual_bee_classic"),
        ("dual_bee", True, True, "dual_bee_winding_portal"),
        ("cherry_bee", False, False, "cherry_bee_classic"),
        ("cherry_bee", True, True, "cherry_bee_winding_portal"),
    ]

    seed = 3147769262
    manifest: list[dict[str, str | int]] = []

    for tile_set, winding, portal, name in configs:
        try:
            report = generate_v5_with_report(
                seed, tile_set=tile_set, winding=winding, portal=portal
            )
        except Exception as e:
            print(f"SKIP {name}: {e}")
            continue

        grid = report.grid
        result = report.result

        # Board without solution
        empty_render = render_board(grid)
        # Board with optimal walls
        optimal_render = render_board(grid, result.walls)

        # JSON data
        board_data = {
            "name": name,
            "seed": seed,
            "tile_set": tile_set,
            "winding": winding,
            "portal": portal,
            "size": grid.size,
            "water": list(grid.water),
            "horse": grid.horse,
            "wall_budget": grid.wall_budget,
            "optimal_score": result.score,
            "optimal_walls": list(result.walls),
            "tiles": [list(t) for t in grid.mechanics.tiles] if grid.mechanics else [],
            "portal_cells": list(grid.portal),
            "tile_regrets": list(report.tile_regrets),
            "portal_gain": report.portal_gain,
            "changed_cells": report.changed_cells,
            "attempts": report.attempts,
            "greedy": report.greedy,
            "reverse": report.reverse,
            "beam": report.beam_score,
            "strategy": report.strategy,
        }

        # Write fixtures
        (FIXTURE_DIR / f"{name}.txt").write_text(
            f"# {name}\n"
            f"# seed={seed} tile_set={tile_set} winding={winding} portal={portal}\n"
            f"# score={result.score} attempts={report.attempts} "
            f"regrets={report.tile_regrets} portal_gain={report.portal_gain}\n"
            f"#\n"
            f"# Board (no walls):\n{empty_render}\n"
            f"#\n"
            f"# Optimal solution (score={result.score}):\n{optimal_render}\n"
        )
        (FIXTURE_DIR / f"{name}.json").write_text(json.dumps(board_data, indent=2) + "\n")

        manifest.append({"name": name, "score": result.score, "attempts": report.attempts})
        print(f"WROTE {name}: score={result.score} attempts={report.attempts}")

    (FIXTURE_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"\nFixtures written to {FIXTURE_DIR}")


if __name__ == "__main__":
    generate_fixtures()
