# Repository Guidelines

## Project structure

- `app/src/` contains React components, pages, rules, and storage. `app/public/` holds assets and puzzle JSON.
- `engine/src/queens_engine/` contains Python generators and solvers. Tests live in `engine/tests/`; publishing tools live in `engine/tools/`.
- `schema/` and `conformance/` contain shared formats and fixtures. `backend/leaderboard/` contains the optional leaderboard. Guides live in `docs/`.

## Development and verification

Use Node.js 22.12+ and, for engine work, Python 3.13+ and `uv`.

- From `app/`, run `npm ci` and `npm run dev` to start the site. Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` for app checks.
- From `engine/`, run `uv sync --frozen`, then `uv run pytest -q -m 'not generator_sweep'`, `uv run pyright`, `uv run ruff check .`, and `uv run ruff format --check .`.
- For changes to the engine, schema, or published puzzles, also run `uv run python -m tools.verify --dir ../app/public/puzzles --jobs 2` and `uv run python -m tools.schema_ids --check` from `engine/`.

## Style and tests

TypeScript uses two-space indentation, single quotes, and PascalCase components. Python uses four-space indentation and snake_case; Ruff enforces a 100-character line limit.

App tests use Vitest and live beside code as `*.test.ts` or `*.test.tsx`. Engine tests use pytest and live in `engine/tests/test_*.py`.
