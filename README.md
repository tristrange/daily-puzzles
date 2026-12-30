# Daily Puzzles

Eleven daily puzzle games, built as a portfolio and learning
project. A Python engine generates and verifies original boards; a React and
TypeScript app plays them in the browser. The site is hosted on GitHub Pages.

**[Play Daily Puzzles](https://tristrange.github.io/daily-puzzles/)** ·
[Rules](https://tristrange.github.io/daily-puzzles/#/how-to-play) ·
[Archive](https://tristrange.github.io/daily-puzzles/#/archive)

Playing needs no account or backend connection. Progress, settings and personal
stats stay in your browser. Optional anonymous leaderboards use a separate
Supabase backend.

## Games

| Game | Daily board | Rules in brief |
| --- | --- | --- |
| **Queens** | Variable size | One queen in each row, column and coloured region. Queens cannot touch, including diagonally; sharing a longer diagonal is allowed. |
| **Star Battle** | 9×9, two stars per group | Two stars in each row, column and region. Stars cannot touch, including diagonally. |
| **Train Tracks** | Small 8×8, Medium 10×10 and Large 12×12 | Connect the two edge endpoints with one unbranched track, matching row and column counts. All three sizes publish every day. |
| **Word Paths** | 5×5 or 6×6, English | Trace orthogonal words of the listed lengths, using every letter once without overlap. |
| **Trio** | 9×9 | Place three suns, moons and stars in every row and column. No three identical symbols consecutively; respect adjacent same/different clues. |
| **Tents** | 10×10, 18 tents | Pair trees with orthogonally adjacent tents, match row/column counts and keep tents apart, including diagonally. Each tree and tent must have a one-to-one pairing. |
| **Nurikabe** | 7×7 | Shade one connected sea around numbered islands. Each island has its clue's area; no 2×2 sea squares. |
| **Sudoku** | Easy, Medium and Hard, all 9×9 | Fill each row, column and 3×3 box with 1–9 exactly once. All three levels publish every day. |
| **Killer Sudoku** | Easy, Medium and Hard, all 9×9 | Follow Sudoku rules and match each cage total without repeating a digit in the cage. |
| **Horse Enclosure** | 8×8 | Place walls to keep the horse from escaping and maximize reachable grass. Submit and improve your score. |
| **Galaxies** | Alternating 7×7 and 9×9 | Draw boundaries around connected galaxies with one centre and half-turn symmetry. |

## Playing

Choose a game on Today or revisit an earlier date in Archive. A first visit
introduces the rules. Resume saved attempts, try explained hints or practise
in [Learn](https://tristrange.github.io/daily-puzzles/#/learn). Customize the
appearance and game order. Stats includes first solves, Puzzle Passport and
[portable backups](docs/app.md#persistence-and-backup). **Keep exports private**
because they can carry your anonymous leaderboard session.

For offline play, open the site online first and download the boards you need.
On iPhone use Safari → Share → Add to Home Screen, then open the installed
app online too. Safari and the installed app can have separate saves and
downloads. See [offline and update behavior](app/README.md#offline-support).

## Local development

Use **Node.js 22.12+** (CI uses Node 26). Python work additionally requires
**Python 3.13+** and **uv**. The app can run against committed puzzle data without
starting Python or configuring Supabase.

From the repository root:

```sh
cd app
npm ci
npm run dev
```

Open the URL Vite prints and choose a daily game. For Sudoku practice, append
`#/preview/sudoku?board=1`. For the Killer Sudoku preview, use
`#/preview/killer-sudoku`.

App checks and production preview, from `app/`:

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm run preview
```

Engine setup and checks, from `engine/`:

```sh
uv sync --frozen
uv run pytest -q -m 'not generator_sweep'
uv run pyright
uv run ruff check .
uv run ruff format --check .
uv run python -m tools.verify --dir ../app/public/puzzles --jobs 2
uv run python -m tools.schema_ids --check
uv run python -m tools.enclosure_solutions --check
```

Run archive and schema checks for engine, schema and published data changes.
For the full engine suite including the slower generator sweep use
`uv run pytest -q`. See [browser checks](app/e2e/README.md) for Playwright.

## Documentation

- [Galaxies practice, certification and replay](docs/galaxies.md) · [Star Battle public-rule deductions](docs/star-battle-joint-pair.md)
- [Product requirements and Galaxies preview](SPEC.md) · [contribution policy](AGENTS.md)
- [Qualified Tents previews](docs/tents-preview-qualification.md) · [Tents qualification study](docs/measurements/tents-qualification/README.md)
- [App setup and offline operations](app/README.md) · [gameplay, hints and saves](docs/app.md)
- [Engine tools and recipes](engine/README.md) · [solver and ratings](docs/engine.md) · [Horse Enclosure](docs/enclosure.md)
- [Puzzle contract](docs/puzzle-model.md) · [shared fixtures](conformance/README.md)
- [Publishing, CI and Pages](docs/pipeline.md) · [leaderboard operations](docs/leaderboard-setup.md)
- [Verification gaps](docs/verification-gaps.md) · [historical reports and plans](docs/history.md)
