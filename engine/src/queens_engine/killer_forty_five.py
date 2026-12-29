"""Bounded Rule-of-45 deductions derived from visible information only.

Prototype for teachable Killer Sudoku hints (innies, outies and cross-cage
subtotals). Every move follows from published cage totals, the fact that each
row, column and box totals 45, and the digits currently placed on the board.
The hidden solution is never consulted and no search selects among moves:
enumeration only checks which cage assignments remain consistent with those
public facts, so a digit shared by every surviving assignment is forced and a
combination no surviving assignment uses is impossible.

The scan is deterministic and bounded. Units are visited rows, then columns,
then boxes. A unit with one crossing cage yields single-cage innie/outie
moves; a unit with two crossing cages yields combined cross-cage moves; wider
units are skipped. Per-cage assignment enumeration is capped, and a cage over
the cap is skipped rather than guessed about. States whose placed digits
contradict the 45 rule yield no move here; naming contradictions belongs to
the caller, which checks visible conflicts before asking for deductions.
"""

from __future__ import annotations

from dataclasses import dataclass

from .killer_sudoku import Cage
from .sudoku import ALL, BOXES, CELL_COUNT, COLUMNS, PEERS, ROWS, SIDE

UNIT_KINDS = (("row", ROWS), ("column", COLUMNS), ("box", BOXES))
UNIT_TOTAL = 45
ASSIGNMENT_CAP = 20_000
MAX_CROSSING_CAGES = 2


class _AssignmentCapError(Exception):
    """Enumeration grew past the bound; the cage is skipped, never guessed."""


@dataclass(frozen=True)
class FortyFiveMove:
    """One bounded 45-rule deduction with its public evidence."""

    kind: str  # "place" (after is a single digit) or "restrict" (candidates shrink)
    unit_kind: str  # "row" | "column" | "box"
    unit_index: int
    side: str  # "innie" | "outie"
    cage_indexes: tuple[int, ...]  # crossing cages the subtotal constrains
    target_cells: tuple[int, ...]  # open cells whose combined total is constrained
    combined_total: int  # subtotal the 45 rule gives all target cells, placed included
    target_total: int  # required combined total of the open target_cells
    inside_total: int  # sum of cages entirely inside the unit
    touching_total: int  # sum of cages touching the unit
    cell: int
    before: int  # candidate mask from cage feasibility alone
    after: int  # candidate mask once the 45 subtotal is applied
    support: tuple[int, ...]  # highlighted group: the unit plus involved cages

    @property
    def digit(self) -> int:
        return self.after.bit_length() if self.kind == "place" else 0


@dataclass(frozen=True)
class _CageAssignments:
    """Digit assignments for a cage's open cells, from visible information only."""

    cage_index: int
    open_cells: tuple[int, ...]
    assignments: tuple[tuple[int, ...], ...]

    def cell_masks(self, assignments: tuple[tuple[int, ...], ...] | None = None) -> dict[int, int]:
        masks = dict.fromkeys(self.open_cells, 0)
        for assignment in self.assignments if assignments is None else assignments:
            for cell, digit in zip(self.open_cells, assignment, strict=True):
                masks[cell] |= 1 << (digit - 1)
        return masks


def _enumerate_cage(cage: Cage, cage_index: int, cells: tuple[int, ...]) -> _CageAssignments | None:
    """Assign digits to the cage's open cells using only placed digits and peers.

    Mirrors the feasibility enumeration the app's cage inspection uses: open
    cells avoid digits placed in their row, column or box, digits never repeat
    within the cage, and the open cells total the remaining sum. Returns None
    when the entries are contradictory or the enumeration exceeds its cap.
    """
    open_cells = tuple(sorted(cell for cell in cage.cells if not cells[cell]))
    filled = [cell for cell in cage.cells if cells[cell]]
    remaining = cage.total - sum(cells[cell] for cell in filled)
    used = 0
    for cell in filled:
        bit = 1 << (cells[cell] - 1)
        if used & bit or remaining < 0:
            return None
        used |= bit
    if not open_cells:
        return _CageAssignments(cage_index, (), ((),)) if remaining == 0 else None
    allowed: list[int] = []
    for cell in open_cells:
        mask = ALL & ~used
        for peer in PEERS[cell]:
            value = cells[peer]
            if value:
                mask &= ~(1 << (value - 1))
        allowed.append(mask)
    if any(not mask for mask in allowed):
        return _CageAssignments(cage_index, open_cells, ())
    # Suffix bounds ignore occupancy, so they over-approximate the reachable
    # sums and pruning on them never discards a real assignment.
    suffix_min = [0] * (len(open_cells) + 1)
    suffix_max = [0] * (len(open_cells) + 1)
    for index in range(len(open_cells) - 1, -1, -1):
        low = allowed[index] & -allowed[index]
        suffix_min[index] = suffix_min[index + 1] + low.bit_length()
        suffix_max[index] = suffix_max[index + 1] + allowed[index].bit_length()
    assignments: list[tuple[int, ...]] = []
    chosen = [0] * len(open_cells)

    def visit(index: int, total: int, occupied: int) -> None:
        if len(assignments) >= ASSIGNMENT_CAP:
            raise _AssignmentCapError
        if total + suffix_min[index] > remaining or total + suffix_max[index] < remaining:
            return
        if index == len(open_cells):
            if total == remaining:
                assignments.append(tuple(chosen))
            return
        mask = allowed[index] & ~occupied
        while mask:
            bit = mask & -mask
            mask ^= bit
            digit = bit.bit_length()
            if total + digit > remaining:
                continue
            chosen[index] = digit
            visit(index + 1, total + digit, occupied | bit)
        chosen[index] = 0

    try:
        visit(0, 0, used)
    except _AssignmentCapError:
        return None
    return _CageAssignments(cage_index, open_cells, tuple(assignments))


def _target_sum(
    assignment: tuple[int, ...], open_cells: tuple[int, ...], targets: frozenset[int]
) -> int:
    return sum(digit for cell, digit in zip(open_cells, assignment, strict=True) if cell in targets)


@dataclass(frozen=True)
class _UnitScan:
    """One unit's public facts, bundled so the side scan stays readable."""

    cages: tuple[Cage, ...]
    states: dict[int, _CageAssignments]
    crossing: tuple[int, ...]
    unit: tuple[int, ...]
    unit_kind: str
    unit_index: int
    inside_total: int
    touching_total: int
    cells: tuple[int, ...]


def _side_moves(scan: _UnitScan, side: str) -> list[FortyFiveMove] | None:
    cages, states, crossing = scan.cages, scan.states, scan.crossing
    within = frozenset(scan.unit)
    if side == "innie":
        combined_total = UNIT_TOTAL - scan.inside_total
        target_all = [cell for index in crossing for cell in cages[index].cells if cell in within]
    else:
        combined_total = scan.touching_total - UNIT_TOTAL
        target_all = [
            cell for index in crossing for cell in cages[index].cells if cell not in within
        ]
    placed = sum(scan.cells[cell] for cell in target_all if scan.cells[cell])
    open_target = frozenset(cell for cell in target_all if not scan.cells[cell])
    required = combined_total - placed
    if not open_target:
        return [] if required == 0 else None

    surviving: dict[int, tuple[tuple[int, ...], ...]] = {}
    if len(crossing) == 1:
        state = states[crossing[0]]
        surviving[crossing[0]] = tuple(
            assignment
            for assignment in state.assignments
            if _target_sum(assignment, state.open_cells, open_target) == required
        )
    else:
        first, second = crossing
        first_state, second_state = states[first], states[second]
        first_sums = {
            _target_sum(assignment, first_state.open_cells, open_target)
            for assignment in first_state.assignments
        }
        second_sums = {
            _target_sum(assignment, second_state.open_cells, open_target)
            for assignment in second_state.assignments
        }
        surviving[first] = tuple(
            assignment
            for assignment in first_state.assignments
            if required - _target_sum(assignment, first_state.open_cells, open_target)
            in second_sums
        )
        surviving[second] = tuple(
            assignment
            for assignment in second_state.assignments
            if required - _target_sum(assignment, second_state.open_cells, open_target)
            in first_sums
        )

    if any(not kept for kept in surviving.values()):
        return None  # The placed digits contradict this subtotal.
    if all(len(surviving[index]) == len(states[index].assignments) for index in crossing):
        return []

    support = tuple(
        sorted(set(scan.unit) | {cell for index in crossing for cell in cages[index].cells})
    )
    moves: list[FortyFiveMove] = []
    for index in crossing:
        state = states[index]
        before_masks = state.cell_masks()
        after_masks = state.cell_masks(surviving[index])
        for cell in state.open_cells:
            before, after = before_masks[cell], after_masks[cell]
            if after == before:
                continue
            moves.append(
                FortyFiveMove(
                    kind="place" if after & (after - 1) == 0 else "restrict",
                    unit_kind=scan.unit_kind,
                    unit_index=scan.unit_index,
                    side=side,
                    cage_indexes=crossing,
                    target_cells=tuple(sorted(open_target)),
                    combined_total=combined_total,
                    target_total=required,
                    inside_total=scan.inside_total,
                    touching_total=scan.touching_total,
                    cell=cell,
                    before=before,
                    after=after,
                    support=support,
                )
            )
    return moves


def forty_five_moves(cages: tuple[Cage, ...], cells: tuple[int, ...]) -> tuple[FortyFiveMove, ...]:
    """All bounded 45-rule moves available from the visible state, in scan order."""
    if len(cells) != CELL_COUNT or any(
        type(value) is not int or not 0 <= value <= SIDE for value in cells
    ):
        raise ValueError(f"cells must contain {CELL_COUNT} integers from 0 to {SIDE}")
    moves: list[FortyFiveMove] = []
    for unit_kind, units in UNIT_KINDS:
        for unit_index, unit in enumerate(units):
            within = frozenset(unit)
            inside = [
                index
                for index, cage in enumerate(cages)
                if all(cell in within for cell in cage.cells)
            ]
            crossing = tuple(
                index
                for index, cage in enumerate(cages)
                if any(cell in within for cell in cage.cells)
                and not all(cell in within for cell in cage.cells)
            )
            if not crossing or len(crossing) > MAX_CROSSING_CAGES:
                continue
            inside_total = sum(cages[index].total for index in inside)
            touching_total = inside_total + sum(cages[index].total for index in crossing)
            states: dict[int, _CageAssignments] = {}
            for index in crossing:
                state = _enumerate_cage(cages[index], index, cells)
                if state is None or not state.assignments:
                    break
                states[index] = state
            else:
                scan = _UnitScan(
                    cages=cages,
                    states=states,
                    crossing=crossing,
                    unit=unit,
                    unit_kind=unit_kind,
                    unit_index=unit_index,
                    inside_total=inside_total,
                    touching_total=touching_total,
                    cells=cells,
                )
                for side in ("innie", "outie"):
                    found = _side_moves(scan, side)
                    if found is None:
                        return ()
                    moves.extend(found)
    return tuple(moves)


def first_forty_five_move(cages: tuple[Cage, ...], cells: tuple[int, ...]) -> FortyFiveMove | None:
    """The first move in scan order; direct rules are meant to be tried first."""
    moves = forty_five_moves(cages, cells)
    return moves[0] if moves else None
