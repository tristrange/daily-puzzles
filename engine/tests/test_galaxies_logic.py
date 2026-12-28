import json
import shutil
import subprocess
from itertools import combinations

import pytest
from tools.galaxies import ROOT
from tools.galaxy_logic import Case, traces

from queens_engine.galaxies import Board, solve
from queens_engine.galaxies_logic import replay
from test_galaxies import oracle

FIXTURES = ROOT / "conformance/galaxies/logic.json"


def test_whole_trace_preserves_every_independently_enumerated_partition():
    for row in json.loads(FIXTURES.read_text()):
        board, trace = row["board"], row["trace"]
        clues: Board = tuple(map(tuple, board["centres"]))
        domains = replay(board["size"], clues, trace)
        answers = oracle(board["size"], clues)
        assert answers
        for labels in answers:
            assert all(k in d for k, d in zip(labels, domains, strict=True))
        assert (len(answers) == 1) == (trace["status"] == "complete")


@pytest.mark.parametrize("damage", ["claim", "link", "repeat", "remove", "edge", "outside"])
def test_rejects_damaged_proofs(damage: str):
    row = json.loads(FIXTURES.read_text())[0]
    trace = row["trace"]
    steps = trace["steps"]
    match damage:
        case "claim":
            trace["status"] = "complete"
        case "link":
            next(s for s in steps if s["rule"] == "only")["because"] = [999]
        case "repeat":
            steps.insert(0, steps[0])
        case "remove":
            steps.pop()
        case "edge":
            next(s for s in steps if s["rule"] == "same")["rule"] = "different"
        case "outside":
            next(s for s in steps if s["rule"] == "outside")["owner"] = 0
        case _:
            raise AssertionError(damage)
    with pytest.raises(ValueError):
        replay(3, tuple(map(tuple, row["board"]["centres"])), trace)


def require_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Live app traces require Node 22.12+")
    version = subprocess.check_output([node, "--version"], text=True).strip().lstrip("v")
    if tuple(map(int, version.split(".")[:2])) < (22, 12):
        pytest.skip("Live app traces require Node 22.12+")


def test_all_satisfiable_two_by_two_clue_sets_against_app():
    require_node()
    points = [(x, y) for x in range(1, 4) for y in range(1, 4)]
    boards = [c for k in range(1, 5) for c in combinations(points, k) if oracle(2, c)]
    reports = traces([Case("small", 2, c) for c in boards])
    for clues, trace in zip(boards, reports, strict=True):
        domains = replay(2, clues, trace)
        for labels in oracle(2, clues):
            assert all(k in d for k, d in zip(labels, domains, strict=True))


def test_live_bridge_and_competition():
    require_node()
    cases: list[Case] = []
    for day in ("11-01", "10-07", "12-26"):
        data = json.loads((ROOT / f"app/public/puzzles/2026-{day}-galaxies.json").read_text())
        board = data["board"]
        cases.append(Case(day, board["size"], tuple(map(tuple, board["centres"]))))
    reports = traces(cases)
    assert [t["status"] for t in reports] == ["complete"] * 3
    for case, trace in zip(cases, reports, strict=True):
        domains = replay(case.size, case.centres, trace)
        proof = solve(case.size, case.centres)
        assert proof.status == "unique"
        assert all(k in d for k, d in zip(proof.solutions[0], domains, strict=True))
    bridge = next(s for s in reports[0]["steps"] if s["rule"] == "bridge")
    bridge["frontier"].pop()
    with pytest.raises(ValueError):
        replay(cases[0].size, cases[0].centres, reports[0])
    clash = next(s for s in reports[1]["steps"] if s.get("clash"))
    clash["clash"][1]["cell"] = 0
    with pytest.raises(ValueError):
        replay(cases[1].size, cases[1].centres, reports[1])
