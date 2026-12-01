"""Tests for the daily-publishing and verification tools."""

from __future__ import annotations

import io
import json
from collections.abc import Generator
from contextlib import contextmanager, redirect_stdout
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Self
from unittest.mock import patch

import pytest
from tools import generate as generate_tool
from tools import publish, verify
from tools.generate import id_for_day, seed_from_date

from helpers import marks_board
from queens_engine import (
    MIN_LEVEL,
    RAMP_ATTEMPTS,
    RAMP_START,
    STAR_LAYOUT_WINDOW_DAYS,
    Board,
    DifficultyTarget,
    GenerationConfig,
    GenerationError,
    Puzzle,
    PuzzleType,
    dumps_puzzle,
    generate_puzzle,
    generate_ramped,
    load_puzzle,
    parse_puzzle,
    rulebook_for,
    rulebooks,
    score_difficulty,
    star_layout,
    target_for,
)
from queens_engine.track_sizes import TRACK_SIZES_START

#: The board size windowing tests publish at. 5x5 is the fastest thing the
#: generator makes and none of these tests care about the size. The companion
#: keeps its real 9x9: Star Battle is only feasible at 8x8 and 9x9, so there is
#: nothing smaller to pin it to.
SMALL_SIZE = 5
TEST_TODAY = date(2026, 10, 10)


@contextmanager
def cheap_publish() -> Generator[None]:
    """Run `publish` on a tiny board, so windowing tests stay quick.

    The ramp makes a real publish expensive on purpose: a 9x9 Friday searches for a
    band it hits only about one time in twelve, so a real run costs seconds. That
    is right for the daily pipeline and wrong for a test whose subject is *which
    days get filled in*. Generation is pinned to the smallest board instead; the
    ramp is covered on its own terms in `test_ramp.py`.
    """

    def always_small(_day: date) -> DifficultyTarget:
        return DifficultyTarget(size=SMALL_SIZE, level=MIN_LEVEL)

    with patch.object(publish, "target_for", side_effect=always_small):
        yield


class TestPublishWindow:
    @pytest.fixture(scope="class", autouse=True)
    @staticmethod
    def reuse_archived_companions() -> Generator[None]:
        # Keep cheap real Queens publishing; companions only exercise scheduling and file IO.
        archive = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
        generate = publish._generate  # pyright: ignore[reportPrivateUsage]

        def archived(
            puzzle_type: PuzzleType,
            day_id: str,
            seed: int,
            avoid_layouts: set[tuple[tuple[int, ...], ...]] | None = None,
            *,
            avoid_nurikabe_layouts: set[tuple[int, ...]] | None = None,
            avoid_enclosure_layouts: set[tuple[int, ...]] | None = None,
        ) -> tuple[Puzzle, float | None]:
            del avoid_nurikabe_layouts, avoid_enclosure_layouts
            if rulebook_for(puzzle_type).on_ramp:
                return generate(puzzle_type, day_id, seed, avoid_layouts)
            puzzle = load_puzzle(archive / f"{day_id}.json")
            assert puzzle.puzzle_type is puzzle_type
            return puzzle, None

        with patch.object(publish, "_generate", side_effect=archived):
            yield

    def test_existing_dates_are_skipped(self, tmp_path: Path) -> None:
        today = TEST_TODAY
        existing = today.isoformat()
        (tmp_path / f"{existing}.json").write_text("{}", encoding="utf-8")

        lines = "\n".join(_run_publish(tmp_path, today, 1))

        assert f"skip   {existing} (already published)" in lines
        assert f"publish {(today + timedelta(days=1)).isoformat()}" in lines
        assert sorted(p.name for p in tmp_path.glob("*.json")) == [f"{existing}.json"]

    def test_empty_directory_starts_today(self, tmp_path: Path) -> None:
        today = TEST_TODAY

        lines = "\n".join(_run_publish(tmp_path, None, 1))

        # Every published family for today and for tomorrow's lead day. Counted
        # from the registry rather than written as two, so a third family arriving
        # does not quietly fail a test that was never about the number.
        assert lines.count("publish ") == len(PUBLISHED) * 2
        assert today.isoformat() in lines
        assert (tmp_path / f"{today.isoformat()}.json").exists() is False

    def test_check_fails_without_publishing_when_a_slot_is_missing(
        self, tmp_path: Path, capsys: pytest.CaptureFixture[str]
    ) -> None:
        with patch.object(publish, "ARCHIVE_START", TEST_TODAY):
            lines = _run_publish(tmp_path, None, 0, check=True, expected_exit=1)

        assert lines == []
        assert f"error: {TEST_TODAY} is incomplete" in capsys.readouterr().err
        assert not list(tmp_path.glob("*.json"))

    def test_check_passes_through_the_lead_horizon(self, tmp_path: Path) -> None:
        with patch.object(publish, "ARCHIVE_START", TEST_TODAY):
            _run_publish(tmp_path, TEST_TODAY, 1, dry_run=False)
            lines = _run_publish(tmp_path, None, 1, check=True)

        assert f"archive complete through {(TEST_TODAY + timedelta(days=1)).isoformat()}" in lines

    def test_check_detects_a_deleted_first_day(
        self, tmp_path: Path, capsys: pytest.CaptureFixture[str]
    ) -> None:
        # With the lower bound taken from the files, deleting every puzzle for
        # the first day would move the minimum to the next day and hide the gap.
        with patch.object(publish, "ARCHIVE_START", TEST_TODAY):
            _run_publish(tmp_path, TEST_TODAY, 1, dry_run=False)
            for identifier in publish._ids_for_day(TEST_TODAY):  # pyright: ignore[reportPrivateUsage]
                (tmp_path / f"{identifier}.json").unlink(missing_ok=True)
            _run_publish(tmp_path, None, 1, check=True, expected_exit=1)

        assert f"error: {TEST_TODAY} is incomplete" in capsys.readouterr().err

    def test_a_day_is_skipped_per_puzzle_not_wholesale(self, tmp_path: Path) -> None:
        """A committed Queens board must not stop its Star Battle companion
        from being filled in, which is what makes this safe to run against a
        directory that was published before companions existed."""
        today = TEST_TODAY
        queens = today.isoformat()
        (tmp_path / f"{queens}.json").write_text("{}", encoding="utf-8")

        lines = "\n".join(_run_publish(tmp_path, today, 0))

        assert f"skip   {queens} (already published)" in lines
        assert f"publish {queens}-star" in lines

    def test_publishes_both_puzzles_of_a_day(self, tmp_path: Path) -> None:
        today = TEST_TODAY

        _run_publish(tmp_path, today, 0, dry_run=False)

        queens = json.loads((tmp_path / f"{today.isoformat()}.json").read_text(encoding="utf-8"))
        star = json.loads((tmp_path / f"{today.isoformat()}-star.json").read_text(encoding="utf-8"))
        assert queens["type"] == "queens"
        assert queens["id"] == today.isoformat()
        assert star["type"] == "star-battle"
        # The companion's id carries the suffix, so a solve recorded against one
        # of the day cannot be taken as a solve of the other.
        assert star["id"] == f"{today.isoformat()}-star"
        assert marks_board(parse_puzzle(star)).puzzle_type is PuzzleType.STAR_BATTLE

    def test_star_boards_report_no_difficulty(self, tmp_path: Path) -> None:
        """A star board is unique but not logic-gated, so it has no score to
        report; printing one would mean something weaker than the same number on
        a Queens board."""
        today = TEST_TODAY

        lines = _run_publish(tmp_path, today, 0, dry_run=False)

        # The publisher does not name the family on the line it prints, so the
        # claim is stated over all of them: a unique but unrated board says so
        # instead of printing a number, and exactly the rated one prints a score.
        scored = [line for line in lines if " score " in line]
        unrated = [line for line in lines if "(unique," in line]
        assert len(scored) == 1
        assert len(unrated) == len(PUBLISHED) - 1
        assert any("(unique, direct deductions)" in line for line in unrated)
        for line in unrated:
            assert "score" not in line

    def test_rerunning_publishes_nothing_new(self, tmp_path: Path) -> None:
        today = TEST_TODAY

        _run_publish(tmp_path, today, 0, dry_run=False)
        before = {p.name: p.read_text(encoding="utf-8") for p in tmp_path.glob("*.json")}
        # No --start, so the window resumes after the last committed day, which
        # is past the lead horizon: there is nothing left to do.
        again = _run_publish(tmp_path, None, 0, dry_run=False)

        assert "publish " not in "\n".join(again)
        after = {p.name: p.read_text(encoding="utf-8") for p in tmp_path.glob("*.json")}
        assert after == before

    def test_resumes_at_the_half_published_day_rather_than_past_it(self, tmp_path: Path) -> None:
        # The scheduled run passes no --start. If the newest committed day has
        # only one of its two puzzles, resuming after the newest day steps over
        # the gap and the missing companion is never filled in.
        today = TEST_TODAY
        yesterday = today - timedelta(days=1)
        _run_publish(tmp_path, yesterday, 0, dry_run=False)
        # A run that died between the day's two puzzles.
        (tmp_path / f"{today.isoformat()}-star.json").unlink()

        lines = _run_publish(tmp_path, None, 0, dry_run=False)

        # Exactly the one file that was missing, and nothing else touched.
        assert [line for line in lines if line.startswith("publish ")] == [
            f"publish {today.isoformat()}-star"
        ]
        assert (tmp_path / f"{today.isoformat()}-star.json").exists()
        assert (tmp_path / f"{today.isoformat()}.json").exists()

    def test_rerun_resumes_from_the_last_committed_day(self, tmp_path: Path) -> None:
        today = TEST_TODAY
        _run_publish(tmp_path, today, 0, dry_run=False)

        lines = _run_publish(tmp_path, None, 3, dry_run=True)

        queued = [line for line in lines if line.startswith("publish ")]
        # Nothing is republished, and the window picks up at the day after,
        # offering each day's puzzles together — one per published family.
        assert queued == [
            f"publish {identifier} (dry run)"
            for offset in (1, 2, 3)
            for book in rulebooks()
            if book.published
            for identifier in book.daily_ids(today + timedelta(days=offset))
        ]


def _write_queens(tmp_path: Path, day: str) -> Path:
    """A real pre-ramp Queens board in canonical form, so replay and the ramp pass.

    Pre-ramp dates carry no band and skip the ramp check, leaving the canonical
    form as the only thing under test.
    """
    puzzle = generate_puzzle(
        seed=seed_from_date(day),
        puzzle_id=day,
        config=GenerationConfig(size=SMALL_SIZE, puzzle_type=PuzzleType.QUEENS),
    )
    path = tmp_path / f"{day}.json"
    path.write_text(dumps_puzzle(puzzle), encoding="utf-8")
    return path


class TestVerify:
    def test_rejects_a_valid_small_envelope_under_a_large_filename(self, tmp_path: Path) -> None:
        fixture = (
            Path(__file__).resolve().parents[2] / "conformance/id-cases/tracks-small.accept.json"
        )
        (tmp_path / "2026-10-17-tracks-large.json").write_bytes(fixture.read_bytes())
        assert verify.main(["--dir", str(tmp_path)]) == 1
        assert "filename" in _capture_verify(tmp_path)

    def test_flags_a_broken_puzzle_file(self, tmp_path: Path) -> None:
        (tmp_path / "2026-05-11.json").write_text("{not json", encoding="utf-8")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 1

    def test_skips_non_date_files(self, tmp_path: Path) -> None:
        (tmp_path / "notes.txt").write_text("hi", encoding="utf-8")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 0
        assert "0 puzzles verified" in _capture_verify(tmp_path)

    def test_accepts_a_canonically_written_file(self, tmp_path: Path) -> None:
        """The counterpart to the test below, so the check is not simply always-fail."""
        _write_queens(tmp_path, "2026-05-11")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 0
        assert "1 puzzles verified" in _capture_verify(tmp_path)

    def test_rejects_a_file_that_replays_but_is_not_canonical(self, tmp_path: Path) -> None:
        """Identical puzzle, reformatted bytes.

        The seed still regenerates the same board, so every replay check passes
        and the archive is quietly no longer byte-stable. That is the property the
        next schema migration will rely on, and one committed file was already in
        this state.
        """
        path = _write_queens(tmp_path, "2026-05-11")
        path.write_text(json.dumps(json.loads(path.read_text()), indent=2), encoding="utf-8")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 1
        assert "not in canonical form" in _capture_verify(tmp_path)

    def test_rejects_a_star_board_that_repeats_a_recent_layout(self, tmp_path: Path) -> None:
        """A duplicate can reach the archive with a replay-valid seed and no
        trip through publish; verification of the committed files must catch it."""
        self._write_star(tmp_path, "2026-10-05-star", 2)
        self._write_star(tmp_path, "2026-10-06-star", 2)

        result = verify.main(["--dir", str(tmp_path)])
        captured = _capture_verify(tmp_path)

        assert result == 1
        assert "2026-10-06-star.json: FAILED" in captured
        assert "repeats the solution layout published on 2026-10-05" in captured

    def test_accepts_a_star_board_with_a_distinct_recent_layout(self, tmp_path: Path) -> None:
        """The counterpart to the rejection above, so the check is not always-fail."""
        first = self._write_star(tmp_path, "2026-10-05-star", 2)
        second = self._write_star(tmp_path, "2026-10-06-star", 18)
        assert star_layout(marks_board(first)) != star_layout(marks_board(second))

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 0

    def test_accepts_a_star_layout_repeated_fifteen_days_apart(self, tmp_path: Path) -> None:
        """Same seed, same arrangement, but the boards sit `WINDOW_DAYS + 1`
        apart, which is outside the fourteen-day window and therefore legal."""
        self._write_star(tmp_path, "2026-09-15-star", 2)
        self._write_star(tmp_path, "2026-09-30-star", 2)

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 0

    def test_rejects_a_repeat_hidden_behind_an_out_of_window_board(self, tmp_path: Path) -> None:
        """The in-window comparison must not stop at the oldest entry.

        Once any board more than fourteen days old is in the archive, an
        ascending scan meets that old entry first and would give up before ever
        comparing against layouts published yesterday, silently accepting a
        duplicate. The scan runs newest-first, so the recent board here is still
        caught.
        """
        self._write_star(tmp_path, "2026-09-15-star", 2)  # outside Oct window
        self._write_star(tmp_path, "2026-09-30-star", 18)
        self._write_star(tmp_path, "2026-10-01-star", 18)  # repeats 09-30

        result = verify.main(["--dir", str(tmp_path)])
        captured = _capture_verify(tmp_path)

        assert result == 1
        assert "2026-10-01-star.json: FAILED" in captured
        assert "repeats the solution layout published on 2026-09-30" in captured

    def test_ignores_repeats_between_retired_size_star_boards(self, tmp_path: Path) -> None:
        """Historical 8x8 star boards repeated their two mirror layouts by
        design — the degeneracy the 9x9 size change retired. Layouts are
        row-counted, so they can never match a current board, and verification
        must not reopen the archive that predates the fix."""
        for day_id in ("2026-09-27-star", "2026-09-28-star"):
            puzzle = generate_puzzle(
                seed=7,
                puzzle_id=day_id,
                config=GenerationConfig(
                    size=8, stars_per_row=2, puzzle_type=PuzzleType.STAR_BATTLE
                ),
            )
            (tmp_path / f"{day_id}.json").write_text(dumps_puzzle(puzzle), encoding="utf-8")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 0

    def _write_star(self, out_dir: Path, day_id: str, seed: int) -> Puzzle:
        """A real Star Battle board on disk, so `verify_replay` passes.

        The seeds are 2 and 18 rather than small round numbers, and that is a
        measured choice rather than taste. The Star Battle generator is
        rejection-heavy at 9x9 — it redraws until the board is unique — and the
        cost varies by orders of magnitude across seeds: 2 and 18 take about
        0.13s each, while 7 and 8 take 7.6s and 9.5s. Nothing here is testing
        generation speed, only the repeat window, so it should not pay for a slow
        draw. They are kept distinct because these tests need both cases: the same
        seed twice is the repeat being detected, two seeds is the layout being
        accepted as new.
        """
        puzzle = rulebook_for(PuzzleType.STAR_BATTLE).generate(seed=seed, puzzle_id=day_id)
        (out_dir / f"{day_id}.json").write_text(dumps_puzzle(puzzle), encoding="utf-8")
        return puzzle


class TestVerifyRamp:
    """The ramp check has to fail verification, not merely note a problem.

    A mismatch that only prints a label lets the daily pipeline commit and deploy
    a board that breaks the week, which is exactly what the check is for.

    Reuse committed boards with honest bands so replay still runs for real.
    Searching for a new board per metadata assertion only repeats generator tests.
    """

    MONDAY = "2026-10-12"
    TUESDAY = "2026-10-13"
    WEDNESDAY = "2026-10-14"
    MEDIUM = 2

    def _write(self, tmp_path: Path, day: str, size: int, level: int) -> Path:
        archive = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
        fixtures = {(7, 2): "2026-10-12", (8, 2): "2026-10-13", (8, 3): "2026-10-14"}
        puzzle = load_puzzle(archive / f"{fixtures[size, level]}.json")
        assert marks_board(puzzle).size == size and puzzle.difficulty == level
        path = tmp_path / f"{day}.json"
        path.write_text(dumps_puzzle(replace(puzzle, id=day)), encoding="utf-8")
        return path

    def test_accepts_a_published_ramp(self, tmp_path: Path) -> None:
        self._write(tmp_path, self.MONDAY, 7, self.MEDIUM)
        self._write(tmp_path, self.TUESDAY, 8, self.MEDIUM)

        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_rejects_a_post_ramp_day_with_no_band(
        self, tmp_path: Path, capsys: pytest.CaptureFixture[str]
    ) -> None:
        # The schema keeps `difficulty` optional so pre-ramp files still parse, so
        # nothing but this check stops a new file shipping without one.
        path = self._write(tmp_path, self.MONDAY, 7, self.MEDIUM)
        data = json.loads(path.read_text(encoding="utf-8"))
        del data["difficulty"]
        path.write_text(json.dumps(data), encoding="utf-8")

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 1
        assert "no difficulty recorded" in capsys.readouterr().out

    def test_rejects_a_board_of_the_wrong_size(
        self, tmp_path: Path, capsys: pytest.CaptureFixture[str]
    ) -> None:
        # A Monday board that is 8x8, where the target is 7x7.
        self._write(tmp_path, self.MONDAY, 8, self.MEDIUM)

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 1
        assert "expected 7x7" in capsys.readouterr().out

    def test_rejects_a_band_above_the_target(
        self, tmp_path: Path, capsys: pytest.CaptureFixture[str]
    ) -> None:
        # A Tuesday wants 8x8 Medium, so a Hard board of the right size is over the
        # target while its size still matches.
        self._write(tmp_path, self.TUESDAY, 8, 3)

        result = verify.main(["--dir", str(tmp_path)])

        assert result == 1
        assert "above Medium" in capsys.readouterr().out

    def test_accepts_a_band_below_the_target(self, tmp_path: Path) -> None:
        # Wednesday targets Hard; an honest Medium board is a valid fallback.
        self._write(tmp_path, self.WEDNESDAY, 8, self.MEDIUM)

        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_leaves_a_pre_ramp_file_alone(self, tmp_path: Path) -> None:
        # Everything before RAMP_START was published when every board was 8x8 with
        # no band recorded, so there is nothing to check and nothing to complain
        # about: its size is history, not a claim.
        day = (RAMP_START - timedelta(days=1)).isoformat()
        result = generate_ramped(
            seed=seed_from_date(day),
            puzzle_id=day,
            target=DifficultyTarget(size=SMALL_SIZE, level=MIN_LEVEL),
            max_attempts=RAMP_ATTEMPTS[SMALL_SIZE],
        )
        (tmp_path / f"{day}.json").write_text(dumps_puzzle(result.puzzle), encoding="utf-8")

        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_never_checks_a_star_companion(self, tmp_path: Path) -> None:
        # Star Battle is off the ramp, so its 9x9 size is not a violation even on
        # a day whose Queens target is 7x7, and it records no band. The board has
        # to be a real Star Battle board for this to be testing the exemption: a
        # queens board under a -star name is a mislabelled file, which is the next
        # test. This one used to build its board with `generate_ramped`, which meant
        # it only passed while the ramp check was reading the filename.
        day = self.MONDAY
        star_id = f"{day}-star"
        # Seed 2 is a quick real 9x9 draw; this checks ramp exemption.
        puzzle = rulebook_for(PuzzleType.STAR_BATTLE).generate(seed=2, puzzle_id=star_id)
        assert puzzle.difficulty is None
        (tmp_path / f"{star_id}.json").write_text(dumps_puzzle(puzzle), encoding="utf-8")

        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_rejects_a_file_whose_name_and_type_disagree(self, tmp_path: Path) -> None:
        # The bug this closes: ramp eligibility was read off the filename, so a
        # Queens board named `-star` was exempt from the ramp. A Monday targets
        # Medium at 7x7, and this board is a genuine 7x7 Hard, so it is wrong
        # twice over — the size is right for the day but the band is not, and the
        # name is not the type. The band is recorded honestly so `verify_replay`
        # passes and the name/type check is the thing under test.
        day = self.MONDAY
        board = generate_puzzle(
            seed=1,
            puzzle_id=f"{day}-star",
            config=GenerationConfig(size=SMALL_SIZE + 2, puzzle_type=PuzzleType.QUEENS),
        )
        difficulty = score_difficulty(marks_board(board))
        mislabelled = replace(board, id=f"{day}-star", difficulty=difficulty.level)
        assert difficulty.level > target_for(date.fromisoformat(day)).level
        (tmp_path / f"{day}-star.json").write_text(dumps_puzzle(mislabelled), encoding="utf-8")

        assert verify.main(["--dir", str(tmp_path)]) == 1


class TestGenerateId:
    def test_full_sized_id_selects_the_board_without_an_extra_flag(self) -> None:
        for name in ("small", "medium", "large"):
            identifier = f"2026-10-17-tracks-{name}"
            assert id_for_day(identifier, PuzzleType.TRAIN_TRACKS) == identifier
            with pytest.raises(ValueError):
                id_for_day(identifier, PuzzleType.QUEENS)

    """`--date` names a day and `--type` names a suffix, so the id is derived.

    The bug: `--date 2026-10-04 --type star-battle --out app/public/puzzles`
    wrote `2026-10-04.json` — the file the day's Queens puzzle owns — and
    `--out` overwrote it with a board of the wrong type under the wrong name,
    which the verifier then rejected.
    """

    def test_the_type_chooses_the_suffix(self) -> None:
        assert id_for_day("2026-10-04", PuzzleType.QUEENS) == "2026-10-04"
        assert id_for_day("2026-10-04", PuzzleType.STAR_BATTLE) == "2026-10-04-star"

    def test_a_matching_full_id_is_accepted(self) -> None:
        assert id_for_day("2026-10-04-star", PuzzleType.STAR_BATTLE) == "2026-10-04-star"

    def test_another_types_suffix_beside_the_wrong_type_is_a_contradiction(self) -> None:
        # Both flags name a type and they disagree, so neither is quietly dropped.
        with pytest.raises(ValueError, match="star-battle"):
            id_for_day("2026-10-04-star", PuzzleType.QUEENS)

    @pytest.mark.parametrize("value", ["20261004", "2026-W42-1", "not-a-date", "2026-13-01"])
    def test_a_date_that_is_not_canonical_is_rejected(self, value: str) -> None:
        # A seed is hashed from the id, so an id spelled two ways produces two
        # different boards for one day, and the app cannot route the loose one.
        with pytest.raises(ValueError):
            id_for_day(value, PuzzleType.QUEENS)

    def test_generate_walks_past_a_seed_whose_budget_is_exhausted(self, tmp_path: Path) -> None:
        # A GenerationError from one seed is a normal miss: the --logic-only
        # loop must bump the seed and keep walking (as publish does) instead
        # of failing the whole command on the first bad seed.
        real = rulebook_for(PuzzleType.QUEENS)
        attempts: list[int] = []

        class FlakyBook:
            logic_only = True
            rated = True
            render = real.render

            def generate(
                self,
                *,
                seed: int,
                puzzle_id: str,
                size: int | None = None,
                stars_per_row: int | None = None,
            ) -> Puzzle:
                attempts.append(seed)
                if len(attempts) == 1:
                    raise GenerationError(f"no unique board found for seed {seed}")
                return real.generate(seed=seed, puzzle_id=puzzle_id, size=size or 5)

            def deduce(self, board: Board, *, allow_guesses: bool) -> SimpleNamespace:
                return SimpleNamespace(solved=True)

        args = [
            "--date",
            "2026-10-04",
            "--type",
            "queens",
            "--size",
            "5",
            "--logic-only",
            "--out",
            str(tmp_path),
        ]
        with patch.object(generate_tool, "rulebook_for", return_value=FlakyBook()):
            assert generate_tool.main(args) == 0
        assert len(attempts) == 2 and attempts[0] != attempts[1]
        assert (tmp_path / "2026-10-04.json").exists()

    def test_the_seed_comes_from_the_derived_id(self, tmp_path: Path) -> None:
        # Generating the companion twice must give the same board, and generating
        # it must not disturb the day's Queens file.
        args = ["--date", "2026-10-04", "--type", "star-battle", "--out", str(tmp_path)]
        # The ID contract is the subject here, not the hint gate; mocking it keeps
        # this test runnable without the app's Node dependencies.
        with patch.object(generate_tool, "star_hints_solve", return_value=True):
            assert generate_tool.main(args) == 0
        assert (tmp_path / "2026-10-04-star.json").exists()
        assert not (tmp_path / "2026-10-04.json").exists()
        first = (tmp_path / "2026-10-04-star.json").read_text(encoding="utf-8")
        (tmp_path / "2026-10-04-star.json").unlink()

        with patch.object(generate_tool, "star_hints_solve", return_value=True):
            assert generate_tool.main(args) == 0
        assert (tmp_path / "2026-10-04-star.json").read_text(encoding="utf-8") == first
        assert verify.main(["--dir", str(tmp_path)]) == 0


#: Every daily slot, including games that publish several variants.
PUBLISHED: tuple[str, ...] = tuple(
    identifier
    for book in rulebooks()
    if book.published
    for identifier in book.daily_ids(TEST_TODAY)
)


def _run_publish(
    out_dir: Path,
    start: date | None,
    lead: int,
    *,
    dry_run: bool = True,
    check: bool = False,
    clock: date = TEST_TODAY,
    expected_exit: int = 0,
) -> list[str]:

    args = ["--out", str(out_dir), "--lead", str(lead)]
    if dry_run:
        args.append("--dry-run")
    if check:
        args.append("--check")
    if start is not None:
        args += ["--start", start.isoformat()]
    buffer = io.StringIO()

    class FrozenDate(date):
        @classmethod
        def today(cls) -> Self:
            return cls(clock.year, clock.month, clock.day)

    with (
        cheap_publish(),
        redirect_stdout(buffer),
        patch.object(publish, "date", FrozenDate),
        patch.object(publish, "tracks_hints_solve", return_value=True),
    ):
        exit_code = publish.main(args)
    assert exit_code == expected_exit
    return buffer.getvalue().splitlines()


def _capture_verify(out_dir: Path) -> str:
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        verify.main(["--dir", str(out_dir)])
    return buffer.getvalue()


class TestDailyTrackSlots:
    @pytest.mark.parametrize(
        "day,names",
        [
            (date(2026, 9, 25), ("2026-09-25-tracks",)),
            (
                date(2026, 9, 26),
                (
                    "2026-09-26-tracks-small",
                    "2026-09-26-tracks-medium",
                    "2026-09-26-tracks-large",
                ),
            ),
        ],
    )
    def test_publishes_the_required_slots_on_each_side_of_archive_start(
        self, tmp_path: Path, day: date, names: tuple[str, ...]
    ) -> None:
        book = rulebook_for(PuzzleType.TRAIN_TRACKS)
        with patch.object(publish, "rulebooks", return_value=(book,)):
            _run_publish(tmp_path, day, 0, dry_run=False, clock=day)
        assert {p.stem for p in tmp_path.glob("*.json")} == set(names)
        for name in names:
            data = json.loads((tmp_path / f"{name}.json").read_text())
            assert data["id"] == name
            assert data["generatorVersion"] == 3
            assert all(c >= 1 for c in (*data["board"]["rowClues"], *data["board"]["colClues"]))
        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_interrupted_run_resumes_without_rewriting_small(self, tmp_path: Path) -> None:
        book = rulebook_for(PuzzleType.TRAIN_TRACKS)
        day = date(2026, 10, 17)
        original = publish._generate  # pyright: ignore[reportPrivateUsage]

        def interrupted(
            puzzle_type: PuzzleType,
            day_id: str,
            seed: int,
            avoid_layouts: set[tuple[tuple[int, ...], ...]] | None = None,
            *,
            avoid_nurikabe_layouts: set[tuple[int, ...]] | None = None,
            avoid_enclosure_layouts: set[tuple[int, ...]] | None = None,
        ) -> tuple[Puzzle, float | None]:
            del avoid_nurikabe_layouts, avoid_enclosure_layouts
            if day_id.endswith("-medium"):
                raise RuntimeError("interrupted")
            return original(puzzle_type, day_id, seed, avoid_layouts)

        with patch.object(publish, "rulebooks", return_value=(book,)):
            with patch.object(publish, "_generate", side_effect=interrupted):
                _run_publish(tmp_path, day, 0, dry_run=False, clock=day, expected_exit=1)
            small = tmp_path / "2026-10-17-tracks-small.json"
            before = small.read_bytes()
            lines = _run_publish(tmp_path, None, 0, dry_run=False, clock=day)
            assert small.read_bytes() == before
            assert [line for line in lines if line.startswith("publish ")] == [
                "publish 2026-10-17-tracks-medium",
                "publish 2026-10-17-tracks-large",
            ]
            all_bytes = {p.name: p.read_bytes() for p in tmp_path.glob("*.json")}
            again = _run_publish(tmp_path, None, 0, dry_run=False, clock=day)
            assert not any(line.startswith("publish ") for line in again)
            assert {p.name: p.read_bytes() for p in tmp_path.glob("*.json")} == all_bytes

    def test_interrupted_write_resumes_without_a_partial_published_slot(
        self, tmp_path: Path
    ) -> None:
        book = rulebook_for(PuzzleType.TRAIN_TRACKS)
        day = date(2026, 10, 17)
        original = Path.write_text

        def interrupted_write(
            path: Path,
            data: str,
            encoding: str | None = None,
            errors: str | None = None,
            newline: str | None = None,
        ) -> int:
            if path.name.startswith("2026-10-17-tracks-medium"):
                original(path, data[:10], encoding=encoding, errors=errors, newline=newline)
                raise OSError("interrupted write")
            return original(path, data, encoding=encoding, errors=errors, newline=newline)

        with patch.object(publish, "rulebooks", return_value=(book,)):
            with (
                patch.object(Path, "write_text", new=interrupted_write),
                pytest.raises(OSError, match="interrupted write"),
            ):
                _run_publish(tmp_path, day, 0, dry_run=False, clock=day)
            small = tmp_path / "2026-10-17-tracks-small.json"
            before = small.read_bytes()
            assert not (tmp_path / "2026-10-17-tracks-medium.json").exists()
            lines = _run_publish(tmp_path, None, 0, dry_run=False, clock=day)
        assert small.read_bytes() == before
        assert [line for line in lines if line.startswith("publish ")] == [
            "publish 2026-10-17-tracks-medium",
            "publish 2026-10-17-tracks-large",
        ]
        assert not list(tmp_path.glob("*.tmp"))
        assert verify.main(["--dir", str(tmp_path)]) == 0

    def test_resume_only_the_missing_medium_slot(self, tmp_path: Path) -> None:
        book = rulebook_for(PuzzleType.TRAIN_TRACKS)
        day = date(2026, 10, 17)
        with patch.object(publish, "rulebooks", return_value=(book,)):
            _run_publish(tmp_path, day, 0, dry_run=False, clock=day)
            (tmp_path / "2026-10-17-tracks-medium.json").unlink()
            before = {p.name: p.read_bytes() for p in tmp_path.glob("*.json")}
            lines = _run_publish(tmp_path, None, 0, dry_run=False, clock=day)
        assert [line for line in lines if line.startswith("publish ")] == [
            "publish 2026-10-17-tracks-medium",
        ]
        assert all((tmp_path / name).read_bytes() == raw for name, raw in before.items())

    def test_exhaustion_never_falls_back_to_another_size(self) -> None:
        book = rulebook_for(PuzzleType.TRAIN_TRACKS)
        identifier = "2026-10-17-tracks-large"
        with (
            patch.object(book, "generate", side_effect=GenerationError("budget")) as generate,
            pytest.raises(RuntimeError, match="32 seed bumps"),
        ):
            publish._generate(PuzzleType.TRAIN_TRACKS, identifier, 2**32 - 2)  # pyright: ignore[reportPrivateUsage]
        assert generate.call_count == 32
        assert all(call.kwargs["puzzle_id"] == identifier for call in generate.call_args_list)
        assert [call.kwargs["seed"] for call in generate.call_args_list[:4]] == [
            2**32 - 2,
            2**32 - 1,
            0,
            1,
        ]


class TestStarLayoutRepeat:
    """A new star board must not replay a solution layout from the recent past.

    The generator is stars-first, so two unrelated seeds can land on the same
    arrangement; back-to-back published days that share one would be playable
    from memory, which is the 8x8 degeneracy `STAR_BATTLE_SIZE` was moved to
    9x9 to avoid. The repeat window is publish policy, so these tests drive
    `publish._generate` and `publish._nearby_star_layouts` directly.
    """

    ROW_BOARD = Board(
        size=8,
        regions=tuple(i // 8 for i in range(64)),
        region_capacity=(2,) * 8,
        puzzle_type=PuzzleType.STAR_BATTLE,
    )
    #: Typed stand-ins for "some layout" so the mocked `star_layout` matches
    #: the real signature; the actual values never reach a board.
    REPEAT_LAYOUT: tuple[tuple[int, ...], ...] = ((0, 0),)
    FRESH_LAYOUT: tuple[tuple[int, ...], ...] = ((1, 1),)
    COL_BOARD = Board(
        size=8,
        regions=tuple(i % 8 for i in range(64)),
        region_capacity=(2,) * 8,
        puzzle_type=PuzzleType.STAR_BATTLE,
    )
    BLOCK_BOARD = Board(
        size=8,
        regions=tuple((i // 16) * 2 + (i % 8) // 4 for i in range(64)),
        region_capacity=(2,) * 8,
        puzzle_type=PuzzleType.STAR_BATTLE,
    )

    def _star_puzzle(self, day_id: str, seed: int, board: Board = ROW_BOARD) -> Puzzle:
        return Puzzle(
            id=day_id,
            puzzle_type=PuzzleType.STAR_BATTLE,
            seed=seed,
            generator_version=2,
            board=board,
        )

    def _book(self, seeds: list[int]) -> SimpleNamespace:
        def fake_generate(*, seed: int, puzzle_id: str) -> Puzzle:
            seeds.append(seed)
            return self._star_puzzle(puzzle_id, seed)

        return SimpleNamespace(
            on_ramp=False, puzzle_type=PuzzleType.STAR_BATTLE, generate=fake_generate
        )

    def test_publish_bumps_a_seed_until_the_layout_stops_repeating(self) -> None:
        seeds: list[int] = []
        with (
            patch.object(publish, "rulebook_for", return_value=self._book(seeds)),
            patch.object(publish, "star_hints_solve", return_value=True),
            patch.object(
                publish,
                "star_layout",
                side_effect=[self.REPEAT_LAYOUT, self.REPEAT_LAYOUT, self.FRESH_LAYOUT],
            ),
        ):
            puzzle, score = publish._generate(  # pyright: ignore[reportPrivateUsage]
                PuzzleType.STAR_BATTLE, "2026-10-07-star", 7, {self.REPEAT_LAYOUT}
            )
        assert score is None
        assert puzzle.seed == 9
        assert seeds == [7, 8, 9]

    def test_publish_keeps_the_seed_when_the_layout_is_new(self) -> None:
        seeds: list[int] = []
        with (
            patch.object(publish, "rulebook_for", return_value=self._book(seeds)),
            patch.object(publish, "star_hints_solve", return_value=True),
            patch.object(publish, "star_layout", return_value=self.FRESH_LAYOUT),
        ):
            puzzle, _score = publish._generate(  # pyright: ignore[reportPrivateUsage]
                PuzzleType.STAR_BATTLE, "2026-10-07-star", 7
            )
        assert puzzle.seed == 7
        assert seeds == [7]

    def test_publish_gives_up_when_every_layout_repeats(self) -> None:
        seeds: list[int] = []
        with (
            patch.object(publish, "rulebook_for", return_value=self._book(seeds)),
            patch.object(publish, "star_layout", return_value=self.REPEAT_LAYOUT),
            pytest.raises(RuntimeError, match="no star-battle board"),
        ):
            publish._generate(  # pyright: ignore[reportPrivateUsage]
                PuzzleType.STAR_BATTLE, "2026-10-07-star", 7, {self.REPEAT_LAYOUT}
            )
        assert len(seeds) == publish.LOGIC_ONLY_TRIES

    def test_repeat_window_reads_star_files_on_either_side(self, tmp_path: Path) -> None:
        day = date(2026, 10, 10)
        past = day - timedelta(days=STAR_LAYOUT_WINDOW_DAYS)  # inclusive edge
        past_out = past - timedelta(days=1)  # outside the window
        last = day - timedelta(days=1)
        future = day + timedelta(days=1)  # a backfill must hold back
        future_edge = day + timedelta(days=STAR_LAYOUT_WINDOW_DAYS)  # inclusive edge
        future_out = future_edge + timedelta(days=1)  # outside the window

        for dated, board in (
            (past, self.COL_BOARD),
            (last, self.ROW_BOARD),
            (future, self.BLOCK_BOARD),
            (future_edge, self.COL_BOARD),
            (past_out, self.COL_BOARD),
            (future_out, self.ROW_BOARD),
        ):
            day_id = f"{dated.isoformat()}-star"
            (tmp_path / f"{day_id}.json").write_text(
                dumps_puzzle(self._star_puzzle(day_id, seed=7, board=board)), encoding="utf-8"
            )
        (tmp_path / "2026-10-08.json").write_text(
            dumps_puzzle(
                Puzzle(
                    id="2026-10-08",
                    puzzle_type=PuzzleType.QUEENS,
                    seed=7,
                    generator_version=1,
                    board=Board(
                        size=8,
                        regions=tuple(i // 8 for i in range(64)),
                        region_capacity=(1,) * 8,
                        puzzle_type=PuzzleType.QUEENS,
                    ),
                )
            ),
            encoding="utf-8",
        )

        recent = publish._nearby_star_layouts(  # pyright: ignore[reportPrivateUsage]
            tmp_path, day
        )

        # The queens file, the day twice-removed from the window on either side,
        # and the day itself (not yet on disk) all stay out; the fourteen-day
        # edges and everything between are in, from both directions.
        expected = {
            star_layout(
                marks_board(self._star_puzzle(past.isoformat() + "-star", 7, self.COL_BOARD))
            ),
            star_layout(
                marks_board(self._star_puzzle(last.isoformat() + "-star", 7, self.ROW_BOARD))
            ),
            star_layout(
                marks_board(self._star_puzzle(future.isoformat() + "-star", 7, self.BLOCK_BOARD))
            ),
        }
        assert recent == expected


def test_first_four_daily_track_batches_are_committed() -> None:
    corpus = Path(__file__).resolve().parents[2] / "app" / "public" / "puzzles"
    book = rulebook_for(PuzzleType.TRAIN_TRACKS)
    for offset in range(4):
        day = TRACK_SIZES_START + timedelta(days=offset)
        for identifier in book.daily_ids(day):
            puzzle = load_puzzle(corpus / f"{identifier}.json")
            assert puzzle.id == identifier
            assert puzzle.puzzle_type is PuzzleType.TRAIN_TRACKS


class TestDailyWordSlots:
    def test_archive_start_and_idempotent_resume(self, tmp_path: Path) -> None:
        book = rulebook_for(PuzzleType.WORD_PATHS)
        with patch.object(publish, "rulebooks", return_value=(book,)):
            before = _run_publish(
                tmp_path, date(2026, 9, 25), 0, dry_run=False, clock=date(2026, 9, 25)
            )
            assert not any(line.startswith("publish ") for line in before)
            assert not list(tmp_path.glob("*.json"))
            _run_publish(tmp_path, date(2026, 10, 15), 1, dry_run=False, clock=date(2026, 10, 15))
            held = (tmp_path / "2026-10-15-words.json").read_bytes()
            (tmp_path / "2026-10-16-words.json").unlink()
            resumed = _run_publish(tmp_path, None, 0, dry_run=False, clock=date(2026, 10, 16))
            assert [line for line in resumed if line.startswith("publish ")] == [
                "publish 2026-10-16-words"
            ]
            assert (tmp_path / "2026-10-15-words.json").read_bytes() == held
            again = _run_publish(tmp_path, None, 0, dry_run=False, clock=date(2026, 10, 16))
            assert not any(line.startswith("publish ") for line in again)
        assert verify.main(["--dir", str(tmp_path)]) == 0
