"""Post-freeze evidence checks. No change to the protocol, rankings or CSVs."""

import json
import re
import subprocess
from collections import Counter
from dataclasses import asdict
from itertools import groupby

from queens_engine.tents import candidate

from proof import Proof, require
from study import SIDE, archive
from summarize import read


def check_text(hint, proof, tents, grass):
    """Check quantities and references beyond the frozen action checks."""
    text = hint["reason"]
    support = set(hint["support"])
    if hint.get("rule") == "adjacent-line":
        name = hint["name"]
        line, _ = proof.lines[name]
        cells = sorted(line)
        axis = "columns" if name.startswith("Row") else "rows"
        blocked = set(hint["blocked"])
        positions = ", ".join(str(i) for i, a in enumerate(cells, 1) if a in blocked)
        require(f"{name} still needs {hint['need']}." in text, text)
        require(f"({axis}) {positions}, including diagonal neighbours." in text, text)
        require(any(a not in proof.near[hint["cell"]] for a in blocked), text)
        left = proof.open(tents, grass) - blocked
        runs = [
            len(list(g)) for free, g in groupby(cells, key=left.__contains__) if free
        ]
        if runs:
            sizes = ", ".join(map(str, runs))
            caps = " + ".join(str((k + 1) // 2) for k in runs)
            require(
                f"lengths {sizes}." in text and f"at most {caps} in total." in text,
                text,
            )
        else:
            require("No sites would remain." in text, text)
        require(f"room for {hint['capacity']} at most" in text, text)
        return "adjacent"
    if hint.get("rule") == "line-arrangements":
        require(
            text.endswith("place a tent." if hint["value"] == 1 else "mark grass."),
            text,
        )
        return "arrangement"
    if text.startswith("The tree"):
        row, col = divmod(
            next(t for t in proof.trees if support == {t} | proof.near[t]), SIDE
        )
        require(
            text.startswith(
                f"The tree at row {row + 1}, column {col + 1} has only one"
            ),
            text,
        )
        return "tree"
    if text.startswith(("Row", "Column")):
        name, verb, number = re.match(
            r"(\w+ \d+) (already has its|needs) (\d+) ", text
        ).groups()
        line, count = proof.lines[name]
        require((verb == "needs") == (hint["value"] == 1), text)
        require(
            int(number) == (count - len(line & tents) if verb == "needs" else count),
            text,
        )
        return "quota"
    if text.startswith("Tents cannot"):
        return "multiple touching" if len(support) > 1 else "one touching"
    require(text.startswith("A tent must"), text)
    return "no tree"


def inspect_trace(proof, replay):
    counts = Counter()
    tents, grass = set(), set()
    for hint in replay["hints"]:
        # Public trees and clues stay visible. Erase every mark outside the
        # highlight and re-derive the action and all listed alternatives.
        support = set(hint["support"])
        shown = tents & support, grass & support
        proof.explain(hint, *shown)
        counts[check_text(hint, proof, *shown)] += 1
        (tents if hint["value"] == 1 else grass).add(hint["cell"])
    return counts


def audit(node):
    def run(grid, probe):
        node.stdin.write(json.dumps({**asdict(grid), "probe": probe}) + "\n")
        node.stdin.flush()
        return json.loads(node.stdout.readline())

    historical = {name: grid for name, _, grid in archive()}
    counts = {"public": Counter(), "probe": Counter()}
    for group in ("archive", "fixed", "held"):
        for row in read(group):
            if row["kind"] == "total":
                continue
            grid = (
                historical[row["name"]]
                if group == "archive"
                else candidate(row["draw"], size=SIDE)
            )
            before = run(grid, False)
            probe = row["kind"] == "probe"
            replay = before
            if probe:
                require(before["status"] == "none", "probe was not a public stall")
                replay = run(grid, True)
                n = len(before["hints"])
                require(replay["hints"][:n] == before["hints"], "changed public prefix")
                if n < len(replay["hints"]):
                    require(
                        replay["hints"][n]["rule"] == "adjacent-line", "unexpected move"
                    )
            require(
                replay["status"] == row["status"]
                and len(replay["hints"]) == row["actions"],
                "replay drift",
            )
            counts["probe" if probe else "public"].update(
                inspect_trace(Proof(grid), replay)
            )
    for group, values in counts.items():
        print(group, values.total(), values)


if __name__ == "__main__":
    with subprocess.Popen(
        ["node", "replay.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as node:
        audit(node)
        node.stdin.close()
        require(node.wait() == 0, "node failure")
