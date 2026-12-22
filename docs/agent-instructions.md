# Agent instruction inventory and enforcement gaps (workstream C1/C2)

> Historical December inventory. For the completed evaluation and subsequent
> maintenance decision see [history](history.md). Sizes below describe the audit revision.

Audit of every agent-facing text in the repository, classified by how it is
loaded and whether its claims are already mechanically enforced. Token counts
are estimated as bytes/4 (stated heuristic, not a tokenizer run). The goal is
to minimize *automatically injected* context, not to delete documentation:
everything below stays readable on demand.

## 1. What is actually loaded automatically

| File | Bytes | ~tokens | Audience | Loading |
| --- | ---: | ---: | --- | --- |
| `AGENTS.md` (repo root) | 2,784 | ~700 | agents | auto-injected by agent harnesses on every session |
| user-level `~/.vibe` config / skills | outside repo | — | agents | on-demand only (a skill loads when named) |

Everything else in the repo is **discoverable**, not injected: an agent reads
it only when the task points there. The largest discoverable texts:

| File | Bytes | ~tokens | Role |
| --- | ---: | ---: | --- |
| `docs/journal.md` | 153,974 | ~38k | historical engineering log; reference only |
| `docs/app.md` | 43,979 | ~11k | app architecture reference |
| `docs/puzzle-model.md` | 37,463 | ~9k | domain model reference |
| `engine/README.md` | 19,985 | ~5k | engine layout reference |
| `README.md` | 16,771 | ~4k | human + agent orientation |
| `docs/leaderboard-setup.md` | 16,697 | ~4k | backend setup (contains the secret-handling rules) |
| `docs/audit-2026-12.md` | 15,134 | ~3.8k | the December 2026 audit |
| `docs/superpowers/**` (plans/specs) | ~90k total | ~22k | historical design records; on-demand only |
| `app/README.md`, `conformance/README.md`, `docs/{engine,app,pipeline,enclosure,archive-verification-performance}.md` | <12k each | <3k each | focused references |

Nested instruction files: none — there is exactly one `AGENTS.md` (repo root).
No `CLAUDE.md`, no `SKILL.md` inside the repo. Agent skills live in
`~/.vibe/skills/` (outside the repo) and load only when named.

## 2. Classification of `AGENTS.md` claims

`AGENTS.md` is the only auto-injected file (~700 tokens), so its contents are
the only prose every agent pays for unconditionally.

| Claim in AGENTS.md | Class | Enforcement |
| --- | --- | --- |
| Project structure map | redundant-with-repo but cheap orientation | files exist; layout drift is visible immediately |
| Node/Python versions, commands | mechanically pinned | `.nvmrc`, `engine/pyproject.toml`, CI `setup-node`/`setup-uv` |
| `npm test` / `typecheck` / `lint` / `build` exist | mechanically enforced | `app/package.json` scripts run them in CI |
| engine pytest/ruff/pyright commands | mechanically enforced | `ci.yml` engine jobs |
| `tools.verify --dir ../app/public/puzzles` + `tools.schema_ids --check` for engine/schema/puzzle changes | mechanically enforced when run; routing itself is prose | `ci.yml` archive job runs both on every engine-touching change |
| two-space/single-quote TS, 4-space Python, ruff 100 cols | mechanically enforced | `oxlint`, `ruff check`/`format --check` in CI; Prettier not used |
| Vitest beside code, pytest in `engine/tests`, no coverage threshold | convention, enforced by layout tests partially | file layout is convention; no threshold is a fact about config |
| preserve published puzzles/IDs/progress/leaderboard/offline | **mechanically enforced** | `tools.verify` replay, `tools.schema_ids`, conformance id-cases, backup import tests |
| never commit service-role keys / Turnstile secrets / `VITE_`-exposed secrets | **prose-only — GAP** | no secret scanner in CI (see §3) |
| concise imperative commits, PR conventions, never merge own PRs | irreducible judgment / social | harness-level, not repo-enforceable |
| commit small docs/CI/one-liners directly to main, else PR | irreducible judgment | policy, not checkable |

## 3. Enforcement gap analysis (brief's guardrail priorities vs. what exists)

| Guardrail | Existing enforcement | Gap |
| --- | --- | --- |
| Published puzzle immutability | `tools.verify --dir` replay in CI; publish workflow never rewrites committed files | none material |
| Puzzle ID stability | `conformance/id-cases/` pinned from both engine and app; `tools.schema_ids --check` | none |
| Deterministic replay | `verify_replay` per file in CI archive job; `PYTHONHASHSEED` determinism tests in engine suite | none |
| Python/TypeScript agreement | conformance suites, `solution-hashes.json`, `trio-baseline.json`, `hint-baseline.json`, `band-cases`, `hint-cases` asserted from both sides | none for word-paths app-side exact solver (by design; pinned via `conformance/word-paths/`) |
| Historical save compatibility | `backup.test.ts` (legacy stats-only arrays), per-progress-module tests | **wordProgress key migration for old vocabulary versions is still a known unenforced gap** (audit C11) |
| Preview isolation | `PuzzleOrigin.test.tsx`, preview pages write no progress; now also e2e `gameplay.spec.ts` preview test (PR #240) | none material |
| First-solve preservation | `stats.test.ts` (earliest wins, merge keeps first), locked writes since PR #229 | none |
| Game registry completeness | `Record<PuzzleType, …>` tables make a new family a compile error; `games.test.ts` | none |
| Secret handling | docs rule only; CI references `secrets.SUPABASE_SECRET_KEY` but nothing scans the repo/history for leaks | **GAP: no automated secret scan** (audit found none leaked today; a CI grep/gitleaks job would make it mechanical) |
| Publication gate integrity | `publish.yml` (timeout, no rewrite), `monitor-publish.yml`, fail-closed CI gates | none |
| Expensive tests separated from CI | `generator_sweep` marker deselected in CI; new `tools/benchmark.py` and Playwright full matrix are workflow/command-separated (`browser-tests.yml` full job is main-only) | none; keep it that way |
| Leaderboard abuse protection / catalog monitoring | per-identity rate limit + optional Turnstile; catalog sync is warning-only | **GAP (backend, approval-gated)**: audit C9 defense-in-depth |

Confirmed, not speculative: every "GAP" above was verified against the current
workflows and tests at commit `ee45ce6`.

## 4. Recommendations (for review, not yet applied)

1. Keep `AGENTS.md` as the single small auto-injected file; it is already
   close to minimal (~700 tokens). The one prose-only security rule (secrets)
   is the strongest candidate for a mechanical guardrail: a cheap CI step that
   fails on `service_role`/`eyJ`-style JWT patterns in tracked files (no new
   dependency; ~20 lines of Python in `.github/scripts/`).
2. Do not prune `docs/journal.md` or `docs/superpowers/` — they are
   discoverable history, not injected context. If token pressure appears in
   transcripts, the lever is `docs/journal.md` (38k tokens) being summarised,
   not deletion of normative docs.
3. Word Paths progress-key migration and the download-cache cap (audit C11)
   remain open behavior gaps; they belong in the engineering backlog, not in
   instruction text.
