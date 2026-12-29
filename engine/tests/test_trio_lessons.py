import json
from copy import deepcopy
from pathlib import Path

import pytest
from tools import trio_lessons
from tools.trio_lessons import (
    DATA,
    REPORT,
    Exercise,
    Technique,
    check_causality,
    check_witness,
    geometry,
    read_catalog,
    verify,
)

from queens_engine.trio import LINES, Relation, TrioGrid, TrioSearchLimitError, deduce


def test_frozen_course_has_proved_varied_positions_and_complete_answer_sets() -> None:
    verify()
    catalog = read_catalog(DATA)
    lessons = json.loads(REPORT.read_text())["lessons"]
    assert len(lessons) == 21
    assert len({lesson["source"] for lesson in lessons}) == 21
    assert [lesson["id"] for lesson in lessons] == [
        exercise["id"] for technique in catalog for exercise in technique["exercises"]
    ]
    assert any(len(lesson["examples"]) > 1 for lesson in lessons)
    for lesson in lessons[-4:]:
        assert all(example["after"].bit_count() == 2 for example in lesson["examples"])
        assert all(3 <= len(example["witness"]) <= 5 for example in lesson["examples"])


def _technique(document: list[Technique], technique_id: str) -> Technique:
    return next(item for item in document if item["id"] == technique_id)


def _exercise_context(
    catalog: list[Technique], technique_id: str, exercise_index: int = 0
) -> tuple[TrioGrid, list[int], Exercise]:
    """Rebuild the certified prepared position for one catalog exercise."""
    exercise = _technique(catalog, technique_id)["exercises"][exercise_index]
    grid = geometry(exercise["board"])
    logic = deduce(grid)
    masks = [1 << (value - 1) if value else 7 for value in grid.givens]
    for step in logic.steps[: exercise["prefix"]]:
        assert masks[step.cell] == step.before
        masks[step.cell] = step.after
    return grid, masks, exercise


def test_beginner_techniques_reject_witnesses_outside_their_named_rule() -> None:
    catalog = read_catalog(DATA)
    grid, masks, quotas = _exercise_context(catalog, "line-quotas")
    example = quotas["examples"][0]
    with pytest.raises(ValueError, match="no-three witness must use only the no-three rule"):
        check_witness(grid, masks, quotas["goal"], example, "no-three-runs")
    with pytest.raises(ValueError, match="link witness must use only link clues"):
        check_witness(grid, masks, quotas["goal"], example, "link-clues")
    grid, masks, runs = _exercise_context(catalog, "no-three-runs")
    example = runs["examples"][0]
    with pytest.raises(ValueError, match="line quota witness must use only line counts"):
        check_witness(grid, masks, runs["goal"], example, "line-quotas")
    with pytest.raises(ValueError, match="link witness must use only link clues"):
        check_witness(grid, masks, runs["goal"], example, "link-clues")
    grid, masks, links = _exercise_context(catalog, "link-clues")
    example = links["examples"][0]
    with pytest.raises(ValueError, match="line quota witness must use only line counts"):
        check_witness(grid, masks, links["goal"], example, "line-quotas")
    with pytest.raises(ValueError, match="no-three witness must use only the no-three rule"):
        check_witness(grid, masks, links["goal"], example, "no-three-runs")
    # Each beginner technique accepts its own exercises and uses only its named rule.
    families = {
        "line-quotas": {"row-count", "column-count"},
        "no-three-runs": {"no-three"},
        "link-clues": {"same", "different"},
    }
    for technique_id, family in families.items():
        technique = _technique(catalog, technique_id)
        assert len(technique["exercises"]) == 3
        for index, exercise in enumerate(technique["exercises"]):
            grid, masks, prepared = _exercise_context(catalog, technique_id, index)
            assert prepared["id"] == exercise["id"]
            for example in prepared["examples"]:
                rules = {action["rule"] for action in example["witness"]}
                assert rules <= family
                check_witness(grid, masks, prepared["goal"], example, technique_id)


def test_bad_reasoning_or_omitted_valid_answers_never_replace_a_report(tmp_path: Path) -> None:
    original = json.loads(DATA.read_text())
    bad_witness = deepcopy(original)
    witness = _technique(bad_witness, "quota-no-three")["exercises"][0]["examples"][0]["witness"]
    witness[0]["remove"] = 1
    missing_answer = deepcopy(original)
    _technique(missing_answer, "quota-no-three")["exercises"][1]["examples"].pop()
    partial_rule = deepcopy(original)
    example = _technique(partial_rule, "candidate-chains")["exercises"][1]["examples"][1]
    example["witness"][0]["remove"] = 2
    data, report = tmp_path / "lessons.json", tmp_path / "report.json"
    report.write_text("previous report")
    for document, message in [
        (bad_witness, "premises"),
        (missing_answer, "every supported exclusion"),
        (partial_rule, "full restriction"),
    ]:
        data.write_text(json.dumps(document))
        with pytest.raises(ValueError, match=message):
            verify(data, report, write_report=True)
        assert report.read_text() == "previous report"


def test_guided_beginner_requires_one_direct_step_and_practice_chains(tmp_path: Path) -> None:
    original = json.loads(DATA.read_text())
    padded = deepcopy(original)
    witness = _technique(padded, "line-quotas")["exercises"][0]["examples"][0]["witness"]
    witness.append(deepcopy(witness[0]))
    shortened = deepcopy(original)
    practice = _technique(shortened, "line-quotas")["exercises"][1]["examples"][0]
    practice_witness = practice["witness"]
    del practice_witness[1:]
    data, report = tmp_path / "lessons.json", tmp_path / "report.json"
    report.write_text("previous report")
    for document, message in [
        (padded, "one direct deduction"),
        (shortened, "chain two to five"),
    ]:
        data.write_text(json.dumps(document))
        with pytest.raises(ValueError, match=message):
            verify(data, report, write_report=True)
        assert report.read_text() == "previous report"


def test_advanced_techniques_still_reject_one_rule_shortcuts(tmp_path: Path) -> None:
    # A direct one-step deduction that certifies as a beginner guided exercise
    # must still be rejected when slotted into an advanced technique.
    source = "2026-09-28-trio"
    raw = json.loads((trio_lessons.ROOT / "app/public/puzzles" / f"{source}.json").read_text())
    document = deepcopy(json.loads(DATA.read_text()))
    _technique(document, "quota-no-three")["exercises"][0] = {
        "id": "trio-quota-no-three",
        "source": source,
        "board": {"givens": raw["board"]["givens"], "relations": raw["board"]["relations"]},
        "prefix": 5,
        "goal": {"line": 13, "remove": 1},
        "examples": [
            {
                "cell": 76,
                "witness": [
                    {"cell": 76, "remove": 1, "rule": "column-count", "group": list(LINES[13])}
                ],
            }
        ],
    }
    data, report = tmp_path / "lessons.json", tmp_path / "report.json"
    data.write_text(json.dumps(document))
    report.write_text("previous report")
    with pytest.raises(ValueError, match="one-rule shortcut"):
        verify(data, report, write_report=True)
    assert report.read_text() == "previous report"


def test_inconclusive_exact_search_leaves_content_and_report_untouched(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document = json.loads(DATA.read_text())
    exercise = document[0]["exercises"][0]
    exercise["board"] = {"givens": [0] * 81, "relations": []}
    source = tmp_path / "app/public/puzzles" / f"{exercise['source']}.json"
    source.parent.mkdir(parents=True)
    source.write_text(json.dumps({"board": {"size": 9, **exercise["board"]}}))
    data, report = tmp_path / "lessons.json", tmp_path / "report.json"
    data.write_text(json.dumps(document))
    report.write_text("previous report")
    before = data.read_bytes()
    monkeypatch.setattr(trio_lessons, "ROOT", tmp_path)
    with pytest.raises(TrioSearchLimitError):
        verify(data, report, write_report=True, max_attempts=0)
    assert data.read_bytes() == before
    assert report.read_text() == "previous report"


def test_unrelated_steps_do_not_become_necessary_when_their_followups_stop_working() -> None:
    grid = TrioGrid((0,) * 81, (Relation(10, 11, "same"),))
    prepared = [7] * 81
    for cell in (0, 3, 6):
        prepared[cell] = 1
    for cell in (9, 12, 15):
        prepared[cell] = 2
    prepared[10] = prepared[11] = 3
    actions: list[trio_lessons.Restriction] = [
        {"cell": 10, "remove": 2, "rule": "row-count", "group": list(LINES[1])},
        {"cell": 11, "remove": 2, "rule": "same", "group": [10, 11]},
        {"cell": 1, "remove": 1, "rule": "row-count", "group": list(LINES[0])},
    ]
    with pytest.raises(ValueError, match="unnecessary"):
        check_causality(grid, prepared, actions, target=1, bit=1)


def test_a_forced_symbol_cannot_be_disguised_as_a_two_candidate_lesson() -> None:
    grid = TrioGrid((0,) * 81, (Relation(9, 10, "same"),))
    prepared = [7] * 81
    prepared[3] = prepared[21] = 2
    prepared[12] = 3
    prepared[14] = prepared[17] = 1
    prepared[9] = 5
    example: trio_lessons.Example = {
        "cell": 10,
        "witness": [
            {"cell": 12, "remove": 2, "rule": "no-three", "group": [3, 12, 21]},
            {"cell": 9, "remove": 1, "rule": "row-count", "group": list(LINES[1])},
            {"cell": 10, "remove": 1, "rule": "same", "group": [9, 10]},
        ],
    }
    with pytest.raises(ValueError, match="full restriction"):
        check_witness(grid, prepared, {"line": 1, "remove": 1}, example, "candidate-chains")
