"""Check public Galaxies proofs independently of discovery order and exact search."""

from typing import Any

from .galaxies import Board, Domains, boundaries, pairs, partner, validate, well_formed

type Step = dict[str, Any]
BINARY = 2


def require(condition: bool) -> None:
    if not condition:
        raise ValueError("Invalid Galaxies deduction")


def number(step: Step, key: str) -> int:
    value = step[key]
    if type(value) is not int or value < 0:
        raise ValueError(f"Invalid {key}")
    return value


class _Replay:
    def __init__(self, size: int, centres: Board):
        self.size = size
        self.centres = centres
        self.domains = [set(range(len(centres))) for _ in range(size**2)]
        self.fixed: dict[int, int] = {}
        self.removed: list[dict[int, int]] = [{} for _ in self.domains]
        self.links: list[set[int]] = [set() for _ in self.domains]
        for a, b in pairs(size):
            self.links[a].add(b)
            self.links[b].add(a)

    def proof(self, cell: int) -> list[int]:
        return [self.fixed[cell]] if cell in self.fixed else list(self.removed[cell].values())

    def exclusion(self, cell: int, owner: int) -> int:
        require(owner not in self.domains[cell])
        if owner in self.removed[cell]:
            return self.removed[cell][owner]
        return self.fixed[cell]

    def cut(self, step: Step, start: int, gates: set[int]) -> list[int]:
        # Flood from the stranded cell. Every way out must be accounted for
        # by a previous exclusion or by one of the proposed bridge cells.
        k = number(step, "owner")
        x, y = self.centres[k]
        seen = {start}
        todo = [start]
        frontier: set[int] = set()
        while todo:
            for i in self.links[todo.pop()] - seen:
                if i in gates or k not in self.domains[i]:
                    frontier.add(i)
                else:
                    seen.add(i)
                    todo.append(i)
        require(y // 2 * self.size + x // 2 not in seen and step["frontier"] == sorted(frontier))
        return [self.exclusion(i, k) for i in sorted(frontier - gates)]

    def owned(self, cell: int, k: int) -> int:
        require(cell in self.fixed and self.domains[cell] == {k})
        return self.fixed[cell]

    def requirement(self, gate: Step) -> list[int]:
        i, k = number(gate, "source"), number(gate, "owner")
        cell, other = number(gate, "cell"), number(gate, "opposite")
        require(other == partner(self.size, self.centres[k], cell))
        require(k in self.domains[cell] and k in self.domains[other])
        if i in {cell, other}:
            require(gate["frontier"] == [])
            return []
        return self.cut(gate, i, {cell, other})

    def competition(self, step: Step) -> list[int]:
        a, b = step["required"]
        i, j = number(a, "source"), number(b, "source")
        require(a["cell"] == b["cell"] == step["cell"])
        require(step["owner"] not in {a["owner"], b["owner"]})
        require(len(self.domains[i]) == len(self.domains[j]) == BINARY)
        reasons = self.proof(i)
        gates: list[Step] = [a, b]
        if step["clash"] is None:
            require(i == j and self.domains[i] == {a["owner"], b["owner"]})
        else:
            c, d = step["clash"]
            require(i != j and c["source"] == i and d["source"] == j)
            require(self.domains[i] == {a["owner"], c["owner"]})
            require(self.domains[j] == {b["owner"], d["owner"]})
            require(c["cell"] == d["cell"] and c["owner"] != d["owner"])
            reasons += self.proof(j)
            gates.extend([c, d])
        for gate in gates:
            reasons += self.requirement(gate)
        return list(dict.fromkeys(reasons))

    def candidate(self, step: Step, index: int) -> None:
        i, k = number(step, "cell"), number(step, "owner")
        rule = step["rule"]
        require(0 <= i < len(self.domains) and i not in self.fixed and k in self.domains[i])
        x, y = self.centres[k]
        other = partner(self.size, (x, y), i)
        reasons: list[int] = []
        match rule:
            case "footprint":
                require((x - 1) // 2 <= i % self.size <= x // 2)
                require((y - 1) // 2 <= i // self.size <= y // 2)
            case "only":
                require(self.domains[i] == {k})
                reasons = self.proof(i)
            case "mirror":
                require(other == step["source"])
                reasons = [self.owned(other, k)]
            case "outside":
                require(other < 0)
            case "blocked":
                require(other >= 0 and other == step["opposite"])
                reasons = [self.exclusion(other, k)]
            case "disconnected":
                reasons = self.cut(step, i, set())
            case "competition":
                reasons = self.competition(step)
            case "bridge":
                target = number(step, "target")
                require(other >= 0 and other == step["opposite"] and k in self.domains[other])
                require(target not in {i, other})
                reasons = [self.owned(target, k), *self.cut(step, target, {i, other})]
            case _:
                raise ValueError(f"Unknown deduction {rule}")
        require(step["because"] == reasons)
        if rule in {"outside", "blocked", "disconnected", "competition"}:
            self.domains[i].remove(k)
            require(bool(self.domains[i]))
            self.removed[i][k] = index
        else:
            self.domains[i] = {k}
            self.fixed[i] = index

    def edges(self, steps: list[Step]) -> None:
        expected: dict[tuple[int, int], str] = {}
        for a, b in pairs(self.size):
            left, right = self.domains[a], self.domains[b]
            if a in self.fixed and b in self.fixed:
                expected[a, b] = "same" if left == right else "different"
            elif left.isdisjoint(right):
                expected[a, b] = "disjoint"
        for step in steps:
            a, b = number(step, "a"), number(step, "b")
            require((a, b) in expected and expected.pop((a, b)) == step["rule"])
            require(step["left"] == sorted(self.domains[a]))
            require(step["right"] == sorted(self.domains[b]))
            require(step["because"] == self.proof(a) + self.proof(b))
        require(not expected)


def replay(size: int, centres: Board, trace: dict[str, Any]) -> Domains:
    """Reject missing premises, illegal transitions and false claims of completion."""
    require(well_formed(size, centres))
    state = _Replay(size, centres)
    steps: list[Step] = trace["steps"]
    end = next((i for i, step in enumerate(steps) if "a" in step), len(steps))
    for index, step in enumerate(steps[:end]):
        state.candidate(step, index)
    require(trace["domains"] == [sorted(d) for d in state.domains])
    require(all((i in state.fixed) == (len(d) == 1) for i, d in enumerate(state.domains)))
    state.edges(steps[end:])
    if len(state.fixed) == size**2:
        labels = tuple(next(iter(d)) for d in state.domains)
        require(trace["status"] == "complete")
        require(validate(size, centres, boundaries(size, labels)) == labels)
    else:
        require(trace["status"] == "stalled")
    return state.domains
