"""Summarize M4.4 daily runs and export a stratified playtest set."""

import json
import sys
from pathlib import Path
from typing import Any

from queens_engine.enclosure import EnclosureGrid, Mechanics, evaluate
from queens_engine.enclosure_solution import validate_solution

ROOT = Path(__file__).resolve().parents[2]


def analyze(row: dict[str, Any]) -> None:
    g = row["grid"]
    m = g["mechanics"]
    grid = EnclosureGrid(
        g["size"],
        tuple(g["water"]),
        g["horse"],
        g["wall_budget"],
        g["optimal_score"],
        Mechanics(2, tuple((c, d) for c, d in m["tiles"]), tuple(m["portal"])),
    )
    validate_solution(row["solution"], row["id"], grid)

    row["area"] = len(evaluate(grid, row["solution"]["walls"]).reachable)
    row["gap"] = g["optimal_score"] - max(row["beam"], row["greedy"], row["reverse"])
    assert row["gap"] >= 0
    row["category"] = ("portal" if m["portal"] else "") + "".join(
        "cherry" if d > 0 else "bee" for _, d in m["tiles"]
    )


def export(rows: list[dict[str, Any]]) -> None:
    previews: list[dict[str, Any]] = []
    solutions: list[dict[str, Any]] = []
    for i, r in enumerate(rows, 1):
        g = r["grid"]
        previews.append(
            {
                "size": g["size"],
                "water": g["water"],
                "horse": g["horse"],
                "wallBudget": g["wall_budget"],
                "optimalScore": g["optimal_score"],
                "mechanics": g["mechanics"],
                "seed": r["seed"],
                "recipeVersion": 4,
            }
        )
        solutions.append({**r["solution"], "id": f"2000-03-{i:02}-enclosure"})
    for name, data in (("Previews", previews), ("Solutions", solutions)):
        path = ROOT / f"app/src/domain/enclosureV4{name}.json"
        path.write_text(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
    for row in rows:
        if "failed" not in row:
            analyze(row)
    (ROOT / "docs/measurements/enclosure-m44.jsonl").write_text(
        "".join(json.dumps(row, separators=(",", ":")) + "\n" for row in rows)
    )
    if sys.argv[2:]:
        export([rows[int(index) - 1] for index in sys.argv[2:]])
