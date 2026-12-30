# Engine tools and recipes

Run these commands from `engine/` after [setup](../README.md#local-development).
The [rulebooks](src/queens_engine/rulebook.py) select family-specific solvers,
generators and replay checks. [Dependencies](pyproject.toml) include jsonschema
and pinned OR-Tools for [Horse Enclosure](../docs/enclosure.md). Publishing
also needs the installed app for hint checks. Follow the
[pipeline](../docs/pipeline.md) for publication and archive verification.

## Checking Galaxies practice

Run `uv run python -m tools.galaxies` to regenerate the practice boards and
compare the catalog and certificates. See [recipe and benchmarks](../docs/galaxies.md).
This preview is outside the daily rulebooks.

## Checking Sudoku lessons

The original 15 Sudoku exercises use original committed boards, three per technique.
From this directory, recheck their unique solutions, prepared candidates and
teaching patterns:

```sh
uv run python -m tools.sudoku_lessons
```

Use `--write-report` to refresh the offline certificates after a deliberate lesson
change. It validates the entire catalog before writing. Neither command searches
for new boards. Exercise descriptors and givens share one catalog with the app.
Answers remain in the review report and outside the app imports.

## Checking Star Battle lessons

The original catalog contains twelve prepared positions, three per technique.
Three more exercises connect a reservation to a forced star. From this directory,
verify their unique solutions, prepared positions and capacity witnesses:

```sh
.venv/bin/python -m tools.star_battle_lessons
.venv/bin/pytest -q tests/test_star_battle_lessons.py tests/test_sudoku_lessons.py
.venv/bin/python -m tools.star_battle_chains
.venv/bin/pytest -q tests/test_star_battle_chains.py
```

The checkers read only the fixed corpus and referenced baseline positions. They do
not search for examples or regenerate the hint baseline. `--write-report` refreshes
the respective report after the catalog passes. The chain checker also rejects
direct fills and simple no-touch shortcuts. Full solutions belong to the review
reports and are never imported by the app.

## Checking Trio lessons

The frozen course contains twenty-one positions from distinct published Trio
boards: three beginner techniques (line quotas, no-three runs, link clues) with
three exercises each, then three combined/advanced techniques with four each.
Recheck their unique solutions, prepared candidate notes, complete
accepted-answer sets and short rule witnesses:

```sh
uv run python -m tools.trio_lessons
uv run pytest -q tests/test_trio_lessons.py
```

The checker rejects single-rule shortcuts and unnecessary reasoning steps in
practice and advanced exercises, and each technique's witnesses must use only
its named rule family. Each beginner guided exercise demonstrates exactly one
direct named-rule deduction; practice and advanced witnesses must chain two to
five restrictions. The final advanced technique must leave two candidates after
the full final rule applies.
Verification checks only the fixed course. It does not search for new examples.
`--write-report` refreshes the review certificate only after every exercise passes.
Complete solutions stay in the report and outside runtime imports.

## Generating a Queens sample

For dates from 2026-12-26, install app dependencies and use
`uv run python -m tools.generate --date 2026-12-26`. The
[daily v4 policy](../docs/engine.md#daily-queens-v4) selects size and
requires both deduction and app completion. Omit `--size` and `--stars`.
An explicit seed starts the bounded search. Output refuses to overwrite a file.

### Earlier sample dates

`tools/generate.py` produces a unique-solution puzzle and prints its ASCII render (the
given solution marked with `Q`). The seed defaults to a stable hash of the date, so the
same command always writes the same file:

```sh
uv run python -m tools.generate --date 2026-10-01            # render only
uv run python -m tools.generate --date 2026-10-01 --out /tmp/queens-sample   # also write <date>.json
uv run python -m tools.generate --date 2026-10-01 --size 6 --seed 42
```

A fixed `--seed` overrides the date hash; the seed is stored in the file and
`verify_replay()` regenerates the board to confirm it. Sizes 5–9 are supported (default 8);
budget exhaustion surfaces as `GenerationError` instead of a puzzle with a second solution.

`--logic-only` accepts only boards the deduction engine can solve without guessing, bumping
the seed upward until one appears (see [the deduction engine](../docs/engine.md#the-deduction-engine)).
The difficulty line it prints — band, weighted score, and whether the solve needed a
hypothesis — was the soft signal used by the historical ramp.

## Star Battle

See [region generation and feasible sizes](../docs/engine.md#which-star-battle-sizes-exist-and-why-version-2).
Each region grows from its stars, bucketed in row-major order. Disconnected
regions are rejected.

- **New boards must pass a hint walk.** Manual generation and historical
  publication use `checkedHint`, which verifies entries against the unique
  solution before delegating to the public rules. The player’s Hint action
  uses those rules directly. They include [bounded refutations](../docs/star-battle-joint-pair.md),
  so completion does not imply a direct-only solve or a difficulty rating.
- The [prospective daily gate](../docs/star-battle-public-logic-gate.md)
  is inactive. At a reviewed future puzzle date it would replace that
  publication walk with the player’s public Hint action from empty, then
  verify the finished board independently. A stall retries the next seed.
  A checker error or timeout stops publication.

Publication refuses a star board whose solution
layout repeats another published within two weeks on either side — the
generator is stars-first, so two unrelated seeds can land on the same
arrangement, and boards close together that shared one would be playable from
memory. `tools.verify` enforces the same window over committed files, so a star
board that reached the archive some other way is rejected at merge time too
(only boards of the current published size are compared; the pre-9x9 archive
predates the rule and can never match it by shape anyway).

```sh
uv run python -m tools.generate --date 2026-10-04 --type star-battle            # 9x9, 2 stars
uv run python -m tools.generate --date 2026-10-05 --type star-battle --size 8   # override a size
```

## Train Tracks

Train Tracks uses `generatorVersion` 3 for new boards. Legacy IDs name 7x7 grids;
named IDs select Small (8x8), Medium (10x10) or Large (12x12). Every row and
column clue is at least 1. Both endpoints are given; extra givens split unknown
sections of the route, with at least one unrevealed cell between given pieces
along the route. The existing clue caps remain.

Version 3 limits each uniqueness check to 10,000 visited search states and each
seed to 1,000,000. An incomplete check may add another eligible clue; exhausting
the seed rejects it for publisher retry. Only fully proven unique boards are
returned. Other solver callers remain exhaustive unless they request a budget.

The publishing and manual generation commands also replay the app's actual hints
from the initial clues (or the empty star board); if they stall, the command tries
another seed. These commands need Node and installed app dependencies
(`(cd ../app && npm ci)`). The low-level versioned generator and archive replay
retain their original behavior. To rerun the full archive's hint audit, use
`(cd ../app && npm run check:tracks-hints)` or `(cd ../app && npm run check:star-hints)`.

Versions 1 and 2 retain their original prefix givens and unbounded replay.
Version 1 permits zero clues; version 2 requires every row and column to be used.
Existing archive files, including prepublished puzzles, are not rewritten.

```sh
uv run python -m tools.generate --date 2026-10-13 --type train-tracks   # legacy 7x7
uv run python -m tools.generate --date 2026-10-14-tracks-large --type train-tracks
```

### Benchmarking larger boards

From `engine/`, use the configured Python environment to run:

```sh
uv run python -m tools.benchmark_tracks --out /tmp/tracks-probe.json
uv run python -m tools.benchmark_tracks --sizes 12 --count 20 --start-seed 100 --timeout 10
```

The default probe tests seeds 0–99 at 8x8, 10x10 and 12x12 in separate workers,
with ten seconds per worker including independent validation. Generation timings
exclude validation and startup. JSON reports retain failed and timed-out seeds
in the denominator and preserve completed results on interruption. The command
exits nonzero if any size completes fewer than 95% of seeds or any returned board
fails validation. See [measured results](../docs/journal.md#scattered-train-tracks-givens-and-larger-board-proof).
Daily publishing switches to all three named variants on October 14, 2026.
The shared ID manifest pins this date; existing legacy files remain unchanged.

## English Word Paths

The Wend-inspired version-3 constructor lives in `word_paths_gen_v3.py` and is
the default for new boards. Version 2 remains frozen in `word_paths_gen_v2.py`,
re-proving version-1 candidates against the broader list. A version-3 board is 6×6 with lengths 3, 4, 5, 6 and 7: twenty-five
letters and eleven blocked cells. Every letter is used once, with orthogonal paths
and no overlap. Locally valid words can lead to dead ends. Submission order and
palindrome reversal do not multiply solutions; other distinct paths do.

Version 3 accepts **28,453** words: the pinned SCOWL 2020.12.07 selection extended
to seven letters, the familiar 748-word authored pool, and 428 authored
seven-letter answers. The 3–6 letter answers still come from the familiar pool.
Selection, archive hash, normalized digests and full licenses are recorded in
[`data/word-paths-vocabulary.md`](src/queens_engine/data/word-paths-vocabulary.md).
No AI service or runtime dictionary download is required. Uniqueness means one
complete cover against the board’s entire versioned vocabulary, not all English.

Version 3 tries at most twenty candidates, allows fifty legal paths and shares a
500,000-state budget across construction and checking. Exhaustion fails explicitly
and never establishes uniqueness. There is no smaller vocabulary fallback. The
[100-seed report](../docs/measurements/word-paths-v3.json) records 100 successes
independently verified by a separate direct-letter solver. The ordinary publisher
can retry a failed slot using its existing seed-bump policy.

## Word Paths file versions

The `word-paths` family uses `YYYY-MM-DD-words` IDs. Generate and replay a local
version-3 sample without changing the public archive (commands from `engine/`):

```sh
uv run python -m tools.generate --date 2026-10-15 --type word-paths --out /tmp/word-paths-preview
uv run python -m tools.verify --dir /tmp/word-paths-preview
```

`board` contains only `width`, `height`, `letters` (A–Z or null blockers) and
`wordLengths`. The schema rejects answers, extra fields and difficulty bands.
Parsing checks structure; replay and the exact solver establish content validity.
Marks-only knobs are refused.

`generatorVersion: 1` freezes the original recipe and 748-word list; version 2
freezes the broader 3–6 letter list and its rejection policy; version 3 freezes
the 6×6 recipe and the 28,453-word 3–7 letter list. Engine and browser choose the
same list from the envelope version, rejecting unknown versions. Original replay
and earlier progress keys are unchanged; new attempts use separate keys. After
publishing version-3 content, rollback must retain version-3-capable readers and
all three frozen lists.

### Prospective Word Paths V4 (inactive)

Daily selection and the publisher still use V3. To construct one local candidate
from `engine/` with the app dependencies installed, run

```sh
uv run python -c 'from queens_engine.rulebook import WordPathRulebook; print(WordPathRulebook().generate_v4_candidate(seed=0, puzzle_id="2026-09-26-words"))'
```

The [V4 constructor](src/queens_engine/word_paths_gen_v4.py) fills a 6×6 board
using two four-letter, two five-letter and three six-letter familiar words.
Before shuffling their lengths it mixes a transformed snake with 72 seeded
endpoint reconnections. Each joins an endpoint to a nonconsecutive neighbour
and reverses the prefix before that neighbour. The result remains one
orthogonal route visiting every cell once. This changes experimental V4
seed layouts. V1–3 replay is unchanged.

The first unique candidate within 30 attempts,
80 legal paths per board and 500,000 search states per seed must also pass
the [app proof walk](../app/src/domain/wordProof.ts). Exact search uses
the full V3 dictionary. The proof checker receives only the public board,
runs the gameplay teaching rules from empty and submits each explained
path through the ordinary game rules. Each step has a 50,000-state limit.
A stall, limit, incomplete cover, checker failure or 15-second timeout
rejects the seed. Replay repeats both checks. No V4 publisher gate is active.

Run the [bounded audit](tools/benchmark_word_paths_v4.py) from `engine/`
with `uv run python -m tools.benchmark_word_paths_v4` under the local heavy-job
queue where applicable. It reruns the exact solver to exhaustion, checks
every submitted spelling and cell set against the sole cover, and
independently checks the rule premises from the remaining public paths. The two samples share a 120-second
deadline. The [shared fixtures](../conformance/word-paths/v4) pin the
complete seed 0 walk and seed 11, rejected after SIGNAL.

#### Word Paths preview fixtures

The [opt-in preview](../docs/app.md#prospective-word-paths-v4) freezes the
first unique candidate for four seed and length combinations. Mixed lengths
uses held-out seed 1014 from the experiment below. All sixes, Long pairs
and Short words use fresh seeds 2000, 2001 and 2004 with preview-only
length mixes, outside the benchmark. No hint rules or budgets changed for
selection. The four covers have 27 different words and 17 distinct shapes,
including two straight paths and eight paths with at least three turns.
Six of the 27 explained steps use two-cell exclusions.

From `engine/` with app dependencies installed, run
`uv run python -m tools.word_paths_previews` to regenerate in memory and
compare bytes. Add `--write` to restore the pinned file. The
[tool](tools/word_paths_previews.py) exhausts the exact solver, runs the
real app walk from empty, audits each step in Python and checks a frozen
digest before writing. A stall or inconclusive result fails the whole run.
Never reuse an ID for changed clues. Run
`uv run pytest -q tests/test_word_paths_multiset.py -k preview` for the
independent word-by-word cover enumeration and proof regression.

### V4 experiment

Fixed seeds 0–19 reproduced the original six stalls at `542606d4`. Seed 15
stopped at the start, 3, 10, 13 and 16 after one word and 17 after three.
Every uncovered cell still had at least two candidate paths. In all six
cases a rival path blocked every way to cover another cell. The new
[two-cell comparison](../docs/app.md#prospective-word-paths-v4) explains
such exclusions only when a single other cell suffices within its display
limits. Seeds 1000–1039 were held out until those limits and the route
algorithm were fixed.

| First unique board per seed | Proofs, fixed | Proofs, held out |
| --- | ---: | ---: |
| Original snake and rules | 14/20 | 23/40 |
| Same original boards with two-cell comparison | 16/20 | 34/40 |
| Mixed routes with two-cell comparison | 17/20 | 29/40 |

All 60 seeds produced a unique board in each recipe. No seed was replaced.
The baseline took 18.28 seconds. The final mixed-route audit took 5.66
seconds for the fixed set and 11.78 seconds for the held-out set, excluding
queue time. Both runs included the app walk and Python cover checks.
The combined change improved on the original baseline in both samples.
On held-out seeds the original geometry with the new rule still completed
five more proofs than the mixed routes did.

| Geometry and candidate counts | Fixed original → mixed | Held out original → mixed |
| --- | ---: | ---: |
| Distinct word shapes | 10 → 30 | 11 → 31 |
| Straight words | 62 → 15 of 140 | 119 → 33 of 280 |
| Words with at least three turns | 0 → 31 | 1 → 61 |
| Mean legal paths per board | 46.9 → 47.6 | 49.475 → 47.1 |

Shapes use signed turns along the exact solver's canonical trace, ignoring
rotation, reflection and reversal. Equivalent traversals of a spelling on
the same cells count once. Counts include rejected boards. Candidate density
measures available alternatives. Human difficulty and daily readiness
still need playtesting.

The new rule accounted for 15 of 125 fixed moves and 33 of 223 held-out
moves, including partial proofs. All remaining failures were deduction
stalls. Fixed seeds 11, 15 and 16 stopped after one, two and three moves
respectively. Each would need multiple comparison cells to exclude all
rivals by overlap alone. The following held-out seeds stalled.

| Moves | Seeds |
| ---: | --- |
| 0 | 1000, 1020 |
| 1 | 1034, 1038 |
| 2 | 1002, 1027, 1028, 1031 |
| 3 | 1017, 1033 |
| 4 | 1010 |

## The rules are a public interface

Since M6, [`deduce.py`](src/queens_engine/deduce.py)'s pure rule passes (singles,
intersections, subsets and Star Battle arrangements) are replayed by the TypeScript app as its live hint engine.
`first_forced_move(board, queens, marks)` is the engine's public half of that contract:
the first move the rules force from a player state, in the exact rule order the app
mirrors. The two implementations must stay byte-identical in firing order, so
`tests/test_conformance_hints.py` asserts the shared `../conformance/hint-cases/`
fixtures — exactly the same expectations the app runs as its `hintConformance.test.ts`.

## Running a script

`pytest` works out of the box because `pyproject.toml` sets `pythonpath = ["src"]`. Plain
scripts do not, and the editable install is not a reliable substitute: if the venv carries
the macOS `hidden` file flag — `chflags` will show it, and some privacy tooling sets it
recursively — then Python 3.13 skips every `.pth` file in `site-packages`, so
`import queens_engine` fails while `uv sync` still reports the package as installed. Each
script under `tools/` therefore bootstraps its own path:

```sh
uv run python -m tools.generate --date 2026-09-30
```

If imports fail unexpectedly, check the flags before reaching for `uv sync`:

```sh
ls -lO .venv/lib/python3.13/site-packages/*.pth
chflags -R nohidden .venv          # only if the flag is not deliberate
```

## Trio, Tents and Killer Sudoku

Trio publishes daily. Its generator requires direct deductions to finish
and a separate exact line-pattern solver to certify uniqueness. The preview
and [pilot](../docs/measurements/trio-pilot.json) remain separate. Use
`uv run python -m tools.trio_probe --count 20 --out /tmp/trio-pilot.json`
for diagnostic traces outside the public archive.

[Tents](src/queens_engine/tents_gen.py) requires a unique tent placement
with valid one-to-one pairing and an offline line-pattern solve. Browser
hints have their own rules. [Killer Sudoku](src/queens_engine/killer_sudoku_gen.py)
uses cage combinations and singles alongside exact verification. Easy
disables hidden singles. Medium and Hard use distinct hidden-single counts
on the deterministic trace. See [difficulty semantics](../SPEC.md#play-and-publication).

## Sudoku preview certificates

From `engine/`, `uv run python -m tools.sudoku_preview` verifies the three
committed boards without writing. Add `--generate` to reconstruct the batch:
at most 256 seeds per level, with a 200,000-node limit per independent exact
check. Exhaustion never proves uniqueness. Broad construction is a manual probe;
CI checks the three fixed boards and one small deterministic recipe.

Easy uses singles and peer elimination. Medium adds locked candidates and pairs;
Hard adds triples and X-wing. A band requires logical completion and, above Easy,
a stall under the preceding band. These describe supported techniques, not human
solve times. The [measurement report](../docs/measurements/sudoku-preview.json)
contains offline answers and traces; app definitions contain only givens and IDs.
Sudoku publishes three daily levels through its registered rulebook.

## Nurikabe rules and daily generation

`nurikabe.py` provides immutable `NurikabeGrid(size, clues)`, complete-board
validation, and bounded exact counting. Sizes 2 through 10 are accepted. Clues
are row-major integers, with zero for an unnumbered cell. Solutions contain
`SEA = 0` and `LAND = 1` for every cell. Unknown marks are not complete answers.

Each orthogonally connected land island contains exactly one clue and has that
many cells. Numbered cells are land. Islands may touch diagonally, but cannot
share an edge. The sea is nonempty and orthogonally connected, without any
all-sea 2×2 square. These are the [standard Nurikabe rules](https://www.nikoli.co.jp/en/puzzles/nurikabe/).

`solve` returns zero, one, or two distinct answers. One means proven unique.
Its default 200,000-node budget covers root entry, every connected-island growth
attempt including revisits, and each candidate compatibility inspection.
`NurikabeSearchLimitError` means inconclusive, even after one answer is found.
A zero budget always raises. Large islands may exhaust the budget before
combination search starts. The size cap does not guarantee completion.

This original 5×5 example has one answer. Run it with the engine environment
and `PYTHONPATH=src`:

```python
from queens_engine.nurikabe import NurikabeGrid, solve

rows = ((1, 0, 0, 2, 0), (0, 1, 0, 0, 0), (0, 0, 0, 1, 0), (2, 0, 0, 0, 0), (0, 0, 0, 2, 0))
result = solve(NurikabeGrid(5, tuple(value for row in rows for value in row)))
assert len(result.solutions) == 1
```

Run `uv run pytest -q tests/test_nurikabe.py` for the independent tiny-board
oracle and rule checks. The playable preview has three original boards, one 5×5
and two 7×7. `uv run python -m tools.nurikabe_preview` verifies the actual app
catalog and its offline certificate; `--write-report` refreshes the certificate
only after all boards prove unique. Browser data contains clues only. For browser hints see [app help](../docs/app.md#help).

`nurikabe_gen.py` freezes the daily version-1 recipe. It constructs original 7×7
land and sea geometry, puts one numbered clue in each island, then requires
exhaustive uniqueness within the exact budget. Construction and aggregate exact
work are bounded. Exhausted or ambiguous candidates are rejected. Island-size
filters limit singleton-heavy boards; they do not establish human difficulty.

The registered `NurikabeRulebook` publishes one `YYYY-MM-DD-nurikabe` file per day
including backfilled dates. Files contain clues, seed and generator version, without
answers or a difficulty field. The publisher rejects a repeated solution layout
within 14 days, including rotations and reflections. Generation itself depends
only on its recorded seed, so archive replay stays independent of file history.

Run `uv run python -m tools.nurikabe_launch` to recheck all 18 initial files for
October 12–29. The offline certificate records exact uniqueness, complete-board
validation, replay and distinct clue and solution layouts under all eight square
symmetries. None repeats an original preview. Required tests use a frozen
generation seed and bounded-failure cases, without a large seed sweep.
