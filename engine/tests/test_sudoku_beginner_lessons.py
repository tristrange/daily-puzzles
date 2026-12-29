import json
from pathlib import Path
from typing import cast

import pytest
from tools.sudoku_beginner_lessons import (
    DATA,
    REPORT,
    Certificate,
    certify,
    read_catalog,
    verify,
)

from queens_engine.sudoku import PEERS, UNITS
from queens_engine.sudoku_deduce import single


def test_committed_beginner_lessons_match_exact_solutions_and_full_replay() -> None:
    verify(DATA, REPORT)
    certificates = json.loads(REPORT.read_text())["lessons"]
    assert [item["id"] for item in certificates] == [item[0] for item in read_catalog(DATA)]
    assert len(certificates) == 6
    for item in certificates:
        assert item["step"]["after"].bit_count() == 1
        assert item["step"]["rule"] in ("naked-single", "hidden-single")
        # The placed digit matches the unique solution.
        digit = item["step"]["after"].bit_length()
        assert item["unique_solution"][item["step"]["cell"]] == digit


def test_naked_singles_have_eight_placed_peers_excluding_every_other_digit() -> None:
    verify(DATA, REPORT)
    certificates = cast(list[Certificate], json.loads(REPORT.read_text())["lessons"])
    naked = [item for item in certificates if item["step"]["rule"] == "naked-single"]
    assert len(naked) == 3
    for item in naked:
        masks = item["candidates"]
        cell = item["step"]["cell"]
        answer = item["step"]["after"].bit_length()
        placed = {masks[peer].bit_length() for peer in PEERS[cell] if single(masks[peer])}
        assert len(placed) == 8
        assert answer not in placed
        excluded = {
            digit
            for digit in range(1, 10)
            if (item["step"]["before"] & ~item["step"]["after"]) & (1 << (digit - 1))
        }
        assert placed == excluded


def test_hidden_singles_have_other_candidates_and_unique_unit_position() -> None:
    verify(DATA, REPORT)
    certificates = cast(list[Certificate], json.loads(REPORT.read_text())["lessons"])
    hidden = [item for item in certificates if item["step"]["rule"] == "hidden-single"]
    assert len(hidden) == 3
    units = [list(unit) for unit in UNITS]
    for item in hidden:
        # The target cell really holds other candidates besides the answer.
        assert item["step"]["before"].bit_count() >= 2
        masks = item["candidates"]
        bit = item["step"]["after"]
        answer = bit.bit_length()
        group = item["step"]["group"]
        assert group in units
        places = [cell for cell in group if masks[cell] & bit]
        assert places == [item["step"]["cell"]]
        # Visible evidence in the rest of the unit: a placed digit other than
        # the answer, or visible candidate notes that exclude the answer.
        for other in group:
            if other == item["step"]["cell"]:
                continue
            if single(masks[other]):
                assert masks[other].bit_length() != answer
            else:
                assert masks[other] != 0
                assert not masks[other] & bit


def test_comparison_rejects_changed_certificates_and_never_writes(tmp_path: Path) -> None:
    report = tmp_path / "report.json"
    document = json.loads(REPORT.read_text())
    document["lessons"][0]["step"]["after"] = 511
    report.write_text(json.dumps(document))
    before = report.read_bytes()
    with pytest.raises(ValueError, match="certificates differ"):
        verify(DATA, report)
    assert report.read_bytes() == before
    verify(DATA, report, write_report=True)
    assert json.loads(report.read_text()) == json.loads(REPORT.read_text())


def test_catalog_preserves_ordered_ids_and_requires_distinct_boards(tmp_path: Path) -> None:
    catalog = read_catalog(DATA)
    assert len(catalog) == 6
    assert [item[0] for item in catalog] == [
        "naked-singles",
        "naked-singles-2",
        "naked-singles-3",
        "hidden-singles",
        "hidden-singles-2",
        "hidden-singles-3",
    ]
    assert len({tuple(item[2]) for item in catalog}) == 6
    positions = json.loads(DATA.read_text())
    positions["naked-singles"][2]["givens"] = positions["naked-singles"][1]["givens"]
    data = tmp_path / "givens.json"
    data.write_text(json.dumps(positions))
    with pytest.raises(ValueError, match="distinct source boards"):
        read_catalog(data)


def test_hidden_single_certify_rejects_single_candidate_target() -> None:
    catalog = read_catalog(DATA)
    identifier, seed, givens, _cue = next(item for item in catalog if item[0] == "hidden-singles")
    # Requesting the wrong rule for this fixture must fail: the replay finds
    # a naked-single first (checked before hidden-single), not the advertised
    # hidden-single, so the hidden-single rule is never reached.
    with pytest.raises(ValueError, match="missing teaching deduction"):
        certify(identifier, seed, givens, "x-wing")
