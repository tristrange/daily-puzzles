"""Recompute qualification, paired comparisons and sample separation from the CSVs."""

import csv
from collections import Counter
from pathlib import Path
from statistics import median

from queens_engine.tents import candidate

from proof import require
from study import SIDE, archive, seeds


def read(group):
    with Path(group + ".csv").open() as f:
        return [
            {k: int(v) if v.isdigit() else v for k, v in row.items()}
            for row in csv.DictReader(f)
        ]


def qualifies(row, arm):
    if (
        row["kind"] not in ("candidate", "archive")
        or row["status"] != "solved"
        or row["extra"]
    ):
        return False
    if arm == "first":
        return True
    return (
        row["waves"] >= (3 if arm == "deep" else 2)
        and row["spacing"]
        and row["distinct"] >= 3
        and (arm == "broad" or not row["omitted"])
    )


def describe(rows):
    if not rows:
        return
    print(
        "  n",
        len(rows),
        "wave distribution",
        dict(sorted(Counter(r["waves"] for r in rows).items())),
        "medians",
        {
            k: median(r[k] for r in rows)
            for k in ("waves", "actions", "arrangements", "distinct", "overlap")
        },
    )
    print(
        "  spacing stalls",
        sum(r["spacing"] for r in rows),
        "matching/reach stalls",
        dict(Counter((r["matching"], r["reach"]) for r in rows)),
        "both axes",
        sum("R" in r["sequence"] and "C" in r["sequence"] for r in rows),
        "any unlisted",
        sum(bool(r["omitted"]) for r in rows),
        "actions",
        sum(r["actions"] for r in rows),
        "arrangements",
        sum(r["arrangements"] for r in rows),
    )


def summarize(group, rows):
    print(group)
    totals = {r["seed"]: r for r in rows if r["kind"] == "total"}
    require(list(totals) == list(seeds(group)), "incomplete sample")
    print(
        "counts",
        {
            k: sum(r[k] for r in totals.values())
            for k in (
                "attempt",
                "opening",
                "nonunique",
                "limit",
                "offline_stall",
                "rank",
            )
        },
    )
    probes = [r for r in rows if r["kind"] == "probe"]
    print(
        "probes",
        Counter((r["status"], bool(r["extra"])) for r in probes),
        "extra steps",
        sum(r["extra"] for r in probes),
    )
    accepted = [r for r in rows if r["kind"] == "candidate"]
    first = {r["seed"]: r for r in accepted if r["rank"] == 1}
    for arm in ("first", "broad", "primary", "deep"):
        picks = {}
        fits = [r for r in accepted if qualifies(r, arm)]
        for row in fits:
            picks.setdefault(row["seed"], row)
        print(
            arm,
            "fits",
            len(fits),
            "yield at 1/4/8/12",
            [sum(r["rank"] <= cap for r in picks.values()) for cap in (1, 4, 8, 12)],
        )
        describe(list(picks.values()))
        costs = [picks.get(s, total)["attempt"] for s, total in totals.items()]
        print(
            "  raw attempts including misses (total, median, max)",
            sum(costs),
            median(costs),
            max(costs),
            "paired wave changes",
            dict(Counter(r["waves"] - first[s]["waves"] for s, r in picks.items())),
        )
        if arm == "primary":
            print("  matched baselines")
            describe([first[s] for s in picks])


def signature(grid):
    # A repeated puzzle would also repeat its trees under some square symmetry.
    n = grid.size
    points = [divmod(t, n) for t in grid.trees]
    return min(
        tuple(
            sorted(
                (n - 1 - i if flip else i, n - 1 - j if mirror else j)
                for i, j in coords
            )
        )
        for coords in (points, [(y, x) for x, y in points])
        for flip in (False, True)
        for mirror in (False, True)
    )


if __name__ == "__main__":
    history = read("archive")
    print("archive")
    describe(history)
    print(
        "archive fits",
        {
            arm: sum(bool(qualifies(r, arm)) for r in history)
            for arm in ("broad", "primary", "deep")
        },
    )
    shapes = [signature(grid) for _, _, grid in archive()]
    require(len(shapes) == len(history) == 98, "archive drift")
    for group in ("fixed", "held"):
        rows = read(group)
        summarize(group, rows)
        shapes.extend(
            signature(candidate(r["draw"], size=SIDE)) for r in rows if r["draw"] != ""
        )
    require(len(set(shapes)) == len(shapes), "reused tree geometry")
    print(len(shapes), "distinct tree patterns up to square symmetries")
