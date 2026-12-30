"""Small positive and negative controls for the offline study."""

import json
import subprocess
from dataclasses import asdict

import pytest
from queens_engine.tents import TentsGrid, TentsSearchLimitError, candidate, solutions
from queens_engine.tents_gen import solves_by_line_patterns

from audit import inspect_trace
from proof import Proof
from summarize import qualifies


def test_sites_not_assignments():
    ring = TentsGrid(3, (1, 3, 5, 7), (2, 0, 2), (2, 0, 2))
    assert Proof(ring).exact() == {0, 2, 6, 8}
    assert not Proof(
        TentsGrid(5, (1, 17, 23), (2, 0, 0, 1, 0), (1, 0, 1, 1, 0))
    ).pairable({0, 2, 18})


def test_ambiguous_impossible_and_exhausted():
    ambiguous = TentsGrid(3, (1, 7), (1, 0, 1), (1, 0, 1))
    with pytest.raises(ValueError, match="multiple"):
        Proof(ambiguous).exact()
    with pytest.raises(ValueError, match="no witness"):
        Proof(TentsGrid(3, (1, 7), (0, 2, 0), (1, 0, 1))).exact()
    with pytest.raises(TentsSearchLimitError):
        solutions(ambiguous, budget=1)
    with pytest.raises(TentsSearchLimitError):
        solves_by_line_patterns(ambiguous, budget=0)


def test_real_stall_only_resumes_with_verified_adjacent_line():
    grid = candidate(1510419565, size=10)  # fixed seed 1, attempt 33
    assert not solves_by_line_patterns(grid)
    inputs = "".join(
        json.dumps({**asdict(grid), "probe": flag}) + "\n" for flag in (False, True)
    )
    output = subprocess.run(
        ["node", "replay.mjs"], input=inputs, text=True, capture_output=True, check=True
    )
    before, after = map(json.loads, output.stdout.splitlines())
    proof = Proof(grid)
    assert before["status"] == "none"
    with pytest.raises(ValueError, match="stall"):
        proof.verify(before)
    assert after["status"] == "solved"
    assert after["hints"][: len(before["hints"])] == before["hints"]
    move = after["hints"][len(before["hints"])]
    assert (
        move["name"],
        move["cell"],
        move["blocked"],
        move["need"],
        move["capacity"],
    ) == ("Row 3", 11, [20, 22], 3, 2)
    assert proof.verify(after, probe=True)[0] == proof.exact()
    with pytest.raises(ValueError, match="prototype"):
        proof.verify(after)
    reason = move["reason"]
    move["reason"] = reason.replace("1 + 1", "1 + 2")
    with pytest.raises(ValueError, match="Row 3"):
        inspect_trace(proof, after)
    move["reason"] = reason
    move["capacity"] = 1
    with pytest.raises(ValueError, match="Row 3"):
        proof.verify(after, probe=True)


def test_gate_rejects_repeated_lines_omissions_and_probe_leakage():
    row = {
        "kind": "candidate",
        "status": "solved",
        "extra": 0,
        "waves": 2,
        "spacing": 1,
        "distinct": 3,
        "omitted": 0,
    }
    assert qualifies(row, "primary") and not qualifies(row, "deep")
    for change in (
        {"kind": "probe"},
        {"extra": 1},
        {"status": "none"},
        {"distinct": 2},
        {"waves": 1},
        {"spacing": 0},
        {"omitted": 1},
    ):
        assert not qualifies(row | change, "primary")


def test_correct_action_with_misleading_evidence_fails():
    grid = candidate(3506550201, size=10)  # fixed seed 1, first v1 admission
    output = subprocess.run(
        ["node", "replay.mjs"],
        input=json.dumps(asdict(grid)) + "\n",
        text=True,
        capture_output=True,
        check=True,
    )
    trace = json.loads(output.stdout)
    proof = Proof(grid)
    assert inspect_trace(proof, trace)["arrangement"] == 4
    line = next(h for h in trace["hints"] if h.get("rule") == "line-arrangements")
    reason = line["reason"]
    line["reason"] = reason.replace(
        "2 possible arrangements", "3 possible arrangements"
    )
    with pytest.raises(ValueError, match="Column 1"):
        inspect_trace(proof, trace)
    line["reason"] = reason
    line["support"] = [line["cell"]]
    with pytest.raises(ValueError, match="Column 1"):
        inspect_trace(proof, trace)
