"""Independent public-rule replay, ablations and placement oracle. No engine imports."""

import re
from itertools import combinations

from ortools.sat.python import cp_model


def require(condition, message):
    if not condition:
        raise ValueError(message)


class Proof:
    def __init__(self, board):
        n = board.size
        self.cells = set(range(n * n))
        self.trees = set(board.trees)
        self.lines = {}
        for i in range(n):
            self.lines[f"Row {i + 1}"] = set(range(i * n, (i + 1) * n)), board.rows[i]
            self.lines[f"Column {i + 1}"] = set(range(i, n * n, n)), board.cols[i]
        self.touch, self.near = {}, {}
        for a in self.cells:
            self.touch[a], self.near[a] = set(), set()
            for b in self.cells:
                dx, dy = abs(a % n - b % n), abs(a // n - b // n)
                if max(dx, dy) == 1:
                    self.touch[a].add(b)
                if dx + dy == 1:
                    self.near[a].add(b)
        self.allowed = {a for a in self.cells - self.trees if self.near[a] & self.trees}

    def exact(self):
        """One edge per tree, at most one per site. Block sites, never edge choices."""
        model = cp_model.CpModel()
        sites = {a: model.new_bool_var(str(a)) for a in self.allowed}
        edges = {
            (t, a): model.new_bool_var(f"{t}-{a}")
            for t in self.trees
            for a in self.near[t] & self.allowed
        }
        for t in self.trees:
            model.add_exactly_one(v for (tree, _), v in edges.items() if tree == t)
        for a, site in sites.items():
            model.add(site == sum(v for (_, cell), v in edges.items() if cell == a))
            for b in self.touch[a] & self.allowed:
                if a < b:
                    model.add_at_most_one(site, sites[b])
        for line, count in self.lines.values():
            model.add(sum(sites[a] for a in line & self.allowed) == count)
        solver = cp_model.CpSolver()
        solver.parameters.num_search_workers = 1
        solver.parameters.max_deterministic_time = 1
        require(
            solver.solve(model) in (cp_model.OPTIMAL, cp_model.FEASIBLE), "no witness"
        )
        answer = {a for a, site in sites.items() if solver.value(site)}
        model.add_bool_or(sites[a].Not() for a in answer)
        require(solver.solve(model) == cp_model.INFEASIBLE, "multiple or inconclusive")
        return answer

    def open(self, tents, grass):
        return (
            self.allowed - tents - grass - set().union(*(self.touch[t] for t in tents))
        )

    def pairable(self, tents):
        # Exhaust distinct assignments from the smallest domains first.
        domains = sorted((self.near[a] & self.trees for a in tents), key=len)

        def assign(i, free):
            return i == len(domains) or any(
                assign(i + 1, free - {t}) for t in domains[i] & free
            )

        return assign(0, self.trees)

    def patterns(self, name, tents, available, matching=True, reach=True):
        line, count = self.lines[name]
        fixed = line & tents
        valid = []
        for option in combinations(line & available, count - len(fixed)):
            extra = set(option)
            if any(self.touch[a] & extra for a in extra):
                continue
            placed = tents | extra
            if matching and not self.pairable(placed):
                continue
            if reach:
                future = available - line - set().union(*(self.touch[a] for a in extra))
                if any(not (self.near[t] & (placed | future)) for t in self.trees):
                    continue
            valid.append(fixed | extra)
        require(valid, f"no pattern on {name}")
        return valid

    def waves(self, matching=True, reach=True):
        """Close singles and quotas, then take ALL line agreements simultaneously."""
        tents, grass, waves = set(), set(), 0
        while len(tents) < len(self.trees):
            available = self.open(tents, grass)
            yes, no = set(), set()
            for tree in self.trees:
                options = self.near[tree] & (available | tents)
                if len(options) == 1:
                    yes.update(options - tents)
            for line, count in self.lines.values():
                need = count - len(line & tents)
                if need == 0:
                    no.update(line & available)
                elif need == len(line & available):
                    yes.update(line & available)
            if not yes and not no:
                for name, (line, _) in self.lines.items():
                    choices = self.patterns(name, tents, available, matching, reach)
                    yes.update(available & set.intersection(*choices))
                    no.update((line & available) - set.union(*choices))
                if not yes and not no:
                    return None
                waves += 1
            require(not (yes & no), "conflicting deductions")
            tents.update(yes)
            grass.update(no)
        return waves

    def explain(self, hint, tents, grass):
        a, value = hint["cell"], hint["value"]
        support, reason = set(hint["support"]), hint["reason"]
        require(support and support <= self.cells and reason, "missing evidence")
        require(
            a in self.cells - self.trees - tents - grass and value in (1, 2), "bad move"
        )
        available = self.open(tents, grass)
        if hint.get("rule") == "adjacent-line":
            name = hint["name"]
            line, count = self.lines[name]
            need = count - len(line & tents)
            blocked = line & self.touch[a] & available
            require(value == 2 and a in available - line and support == line, reason)
            require(blocked == set(hint["blocked"]) and need == hint["need"], reason)
            # Ignore all pairing restrictions. Enumerate subsets instead of runs.
            left = (line & available) - blocked
            maximum = max(
                k
                for k in range(len(left) + 1)
                for p in combinations(left, k)
                if all(not (self.touch[b] & set(p)) for b in p)
            )
            require(maximum == hint["capacity"] < need, reason)
            require(
                all(
                    p & blocked
                    for p in self.patterns(name, tents, available, False, False)
                ),
                reason,
            )
        elif reason.startswith("A tent must"):
            require(
                value == 2 and a not in self.allowed and support == self.near[a], reason
            )
        elif reason.startswith("Tents cannot"):
            require(value == 2 and support == self.touch[a] & tents, reason)
        elif reason.startswith("The tree at"):
            tree = next(t for t in self.trees if support == {t} | self.near[t])
            require(value == 1 and self.near[tree] & (available | tents) == {a}, reason)
        else:
            name = reason.split(" needs")[0].split(" already")[0]
            line, count = self.lines[name]
            require(line <= support and a in line & available, reason)
            if hint.get("rule") == "line-arrangements":
                choices = self.patterns(name, tents, available)
                require(f"{name} needs {count} tent" in reason, reason)
                require(
                    int(re.search(r"(\d+) possible arrangement", reason)[1])
                    == len(choices),
                    reason,
                )
                # Even forgetting marks outside the highlight must justify the action.
                shown = tents & support
                evidence = self.patterns(name, shown, self.open(shown, grass & support))
                require(
                    all((a in p) == (value == 1) for p in choices + evidence), reason
                )
                axis = "column" if name.startswith("Row") else "row"
                pos = {cell: i + 1 for i, cell in enumerate(sorted(line))}
                use = "every" if value == 1 else "no"
                require(
                    f"{axis.title()} {pos[a]} is used in {use} arrangement" in reason,
                    reason,
                )
                if len(choices) <= 4:
                    listed = reason.split(f"Possible tent {axis}s: ")[1].split(".")[0]
                    require(
                        set(listed.split("; "))
                        == {", ".join(str(pos[x]) for x in sorted(p)) for p in choices},
                        reason,
                    )
                return name, len(choices)
            need = count - len(line & tents)
            require(need == (len(line & available) if value == 1 else 0), reason)
        return None

    def verify(self, replay, *, probe=False):
        require(
            replay["status"] == "solved" or (probe and replay["status"] == "none"),
            "public stall or contradiction",
        )
        tents, grass, lines = set(), set(), []
        for hint in replay["hints"]:
            require(
                probe or hint.get("rule") != "adjacent-line", "prototype in baseline"
            )
            step = self.explain(hint, tents, grass)
            if step:
                lines.append(step)
            (tents if hint["value"] == 1 else grass).add(hint["cell"])
        require(
            replay["game"]
            == [int(a in tents) + 2 * int(a in grass) for a in range(len(self.cells))],
            "Apply mismatch",
        )
        if replay["status"] == "none":
            return tents, lines
        require(
            len(tents) == len(self.trees) and self.pairable(tents),
            "incomplete matching",
        )
        require(
            all(len(tents & line) == n for line, n in self.lines.values()), "bad counts"
        )
        require(all(not (self.touch[a] & tents) for a in tents), "touching")
        return tents, lines
