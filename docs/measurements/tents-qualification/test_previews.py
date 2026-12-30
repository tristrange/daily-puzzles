"""Independent evidence check for the three shipped qualified Tents previews."""

import csv
import json
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from queens_engine.tents import candidate, solutions

from audit import inspect_trace
from proof import Proof
from study import SIDE, seeds
from summarize import qualifies, signature

HERE = Path(__file__).resolve().parent
APP_DATA = HERE.parents[2] / "app/src/data/tents-previews.json"
REPLAY = HERE / "replay.mjs"
EXPECTED = ("tents-preview-10", "tents-preview-11", "tents-preview-12")


def held_rows():
    with (HERE / "held.csv").open() as source:
        return list(csv.DictReader(source))


def numeric(row):
    result = dict(row)
    for key in (
        "seed",
        "attempt",
        "draw",
        "rank",
        "extra",
        "waves",
        "spacing",
        "matching",
        "reach",
        "actions",
        "arrangements",
        "distinct",
        "overlap",
        "omitted",
    ):
        result[key] = int(result[key])
    return result


def test_qualified_previews_match_held_evidence_and_shipped_public_proof():
    boards = json.loads(APP_DATA.read_text())
    assert len(boards) == 12
    assert tuple(board["id"] for board in boards[9:]) == EXPECTED
    roots = seeds("held")
    rows = [numeric(row) for row in held_rows() if row["kind"] == "candidate"]
    shapes = set()
    with subprocess.Popen(
        ["node", str(REPLAY)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as node:
        for board in boards[9:]:
            assert set(board) == {
                "id",
                "size",
                "trees",
                "rowClues",
                "colClues",
                "source",
            }
            source = board["source"]
            assert source["version"] == 1
            assert source["study"] == "docs/measurements/tents-qualification/held.csv"
            assert source["protocol"] == "tents-study-v1"
            assert source["criteria"] == "deep"
            assert roots[source["heldIndex"]] == source["seed"]
            row = next(
                item
                for item in rows
                if item["seed"] == source["seed"]
                and item["draw"] == source["draw"]
                and item["attempt"] == source["attempt"]
                and item["rank"] == source["admission"]
            )
            assert qualifies(row, "deep")
            grid = candidate(row["draw"], size=SIDE)
            assert grid is not None
            assert grid.size == board["size"] == 10
            assert grid.trees == tuple(board["trees"])
            assert grid.rows == tuple(board["rowClues"])
            assert grid.cols == tuple(board["colClues"])
            assert len(grid.trees) == 18
            assert signature(grid) not in shapes
            shapes.add(signature(grid))
            answers = solutions(grid)
            assert len(answers) == 1
            proof = Proof(grid)
            exact = proof.exact()
            assert exact == set(answers[0])
            node.stdin.write(json.dumps({**asdict(grid), "probe": False}) + "\n")
            node.stdin.flush()
            replay = json.loads(node.stdout.readline())
            assert replay["status"] == "solved"
            assert not any(hint.get("rule") == "adjacent-line" for hint in replay["hints"])
            tents, lines = proof.verify(replay)
            assert len(tents) == len(proof.trees) == 18
            assert replay["answer"] == sorted(exact)
            waves = proof.waves()
            assert waves == row["waves"] == 5
            assert int(proof.waves(False, False) is None) == row["spacing"] == 1
            assert int(proof.waves(False, True) is None) == row["matching"]
            assert int(proof.waves(True, False) is None) == row["reach"]
            assert len(replay["hints"]) == row["actions"] == 82
            assert len(lines) == row["arrangements"]
            assert len({name for name, _ in lines}) == row["distinct"]
            assert sum(count > 1 for _, count in lines) == row["overlap"]
            assert sum(count > 4 for _, count in lines) == row["omitted"] == 0
            sequence = " ".join(
                name[0] + name.split()[1] + "/" + str(count) for name, count in lines
            )
            assert sequence == row["sequence"]
            assert inspect_trace(proof, replay)
        node.stdin.close()
        assert node.wait() == 0
