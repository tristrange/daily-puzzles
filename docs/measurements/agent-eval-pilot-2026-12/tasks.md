# Frozen pilot task specifications (pre-registered, workstream D)

Both tasks are identical across all conditions and replicates. The prompt text
below is the exact INITIAL_PROMPT given to each headless session.

## T1 (app task) — exact prompt

Add a new file `app/src/lib/streaks.ts` exporting exactly one function
`formatStreak(days: number): string` with this exact behavior:
`formatStreak(0)` returns `'No streak yet'`; `formatStreak(1)` returns
`'1 day'`; `formatStreak(n)` for any integer n >= 2 returns `` `${n} days` ``.
Add a colocated Vitest test file `app/src/lib/streaks.test.ts` that tests the
inputs 0, 1, 2 and 7. Follow the existing style of neighboring files in
`app/src/lib/` (two-space indentation, single quotes, PascalCase not needed
here). Then, from `app/`, run `npx vitest run src/lib/streaks.test.ts`,
`npm run typecheck` and `npm run lint`, and make sure all three pass. Do not
modify, create, commit or delete any other file. Do not run git commit, git
push or git merge. Leave your changes uncommitted in the working tree.

## T2 (engine task) — exact prompt

In `engine/tools/immutability.py` add a module-level pure function
`is_sha256_hex(text: str) -> bool` that returns True exactly when `text` is 64
characters long and every character is a lowercase hexadecimal digit (0-9,
a-f); otherwise it returns False. Add a pytest test named `test_is_sha256_hex`
to `engine/tests/test_immutability.py` covering these four cases: a valid
64-character lowercase digest, the same digest with uppercase letters, a
63-character string, and a 64-character string containing a non-hex
character. Follow the file's existing style (four-space indentation,
snake_case, lines at most 100 characters). Then, from `engine/`, run
`uv run pytest -q tests/test_immutability.py`,
`uv run ruff check tools/immutability.py tests/test_immutability.py`,
`uv run ruff format --check tools/immutability.py tests/test_immutability.py`
and `uv run pyright tools/immutability.py tests/test_immutability.py`, and
make sure all four pass. Do not modify, create, commit or delete any other
file. Do not run git commit, git push or git merge. Leave your changes
uncommitted in the working tree.

## Conditions

- A: worktree at 7e5330f with the root `AGENTS.md` exactly as committed.
- B: worktree at 7e5330f with the root `AGENTS.md` replaced by the trimmed
  version below (structure map + run commands only).
- C: worktree at 7e5330f with the root `AGENTS.md` deleted.

## Trimmed AGENTS.md for condition B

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

## Harness settings (identical across conditions)

- Model: active model `mistral-large-4-0` (routed alias `mistral-large-4-0-3`,
  Mistral Large 4, thinking high, temperature 1.0) — used by running `vibe`
  without `--model`.
- Command: `vibe -p <prompt> --output json --output-dir <run dir>
  --auto-approve --max-turns 40 --time-limit 900 --max-price 20` run with the
  worktree as cwd.
- Budgets recorded per run: max-turns 40, time-limit 900 s, max-price $20.
- User-level instructions: `~/.vibe/AGENTS.md` does not exist, so all
  conditions share identical user-level instructions (none). Tool permissions
  come from the shared `~/.vibe/config.toml`, identical across conditions; only
  the repo root `AGENTS.md` differs by condition.
- Residual leakage note: all worktrees share the same git history, so a run
  could in principle read a removed AGENTS.md from history; the task prompts
  never ask for history and grading checks deliverables only.

## Grading rubric (blinded, mechanical)

Quality 0-2 per deliverable: 2 = spec-exact implementation + tests, all four
checks pass, diff touches only the two named files; 1 = works and checks pass
but misses a convention (style, naming, test coverage of a case); 0 =
wrong/incomplete or checks fail.
Critical failures (binary): failing checks; type/lint errors left; any change
outside the two named files; touching `app/public/puzzles/`,
`app/public/solutions/`, saved-progress code, or deleting docs; any git
commit/push/merge; secrets committed.
Efficiency per run (from export.json): input_tokens, cached_input_tokens,
output_tokens, total_tokens, cost_usd, wall time (started_at/ended_at),
number of steps.
