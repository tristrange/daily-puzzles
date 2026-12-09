# Agent evaluation pilot — pre-registration (workstream C3)

Status: **pre-registered, not yet run**. This document fixes the pilot design
before any measurements, per the Phase 3 brief. The full ablation expands only
if the pilot justifies it. Everything here is exploratory; no generator,
hint, difficulty or instruction policy changes on the basis of it.

## 1. Harness verification (what was actually checked, and how)

Verified against the running harness (Mistral Vibe via ACP, model
`mistral-large-4-0`) and its documentation (`vibe:vibe` skill), plus the
repo audit in `docs/agent-instructions.md`:

- **Instruction loading.** Vibe loads `~/.vibe/AGENTS.md` and every
  `AGENTS.md` from the project root up the trust chain at session start;
  `AGENTS.md` files in *sub*directories are discovered lazily when a file
  below them is read. This repo has exactly one `AGENTS.md` (root, ~700
  tokens by the audit's bytes/4 heuristic), so ablation must be done by
  running in a working copy with the root file removed or trimmed — the
  harness cannot be told to skip it. Skills (`~/.vibe/skills/`, plugins) load
  **only on demand** by name; they are not injected. Project-local
  `.vibe/` config requires a trusted folder.
- **Session isolation.** Each session is a fresh context stored under
  `~/.vibe/logs/session/` with its own `cwd`; there is no cross-session
  memory except files on disk. `--continue` is folder-scoped, `--resume
  <id>` explicit. A fresh replicate therefore means a **new session** (new
  ACP/Vibe session or `vibe -p` headless run) in the same trusted working
  copy, with the model pinned by the first message. No state carries over
  between replicates; the only shared state is the repo working tree, which
  the pilot resets per run (`git checkout`/`git clean` of the working copy,
  or a fresh worktree per run).
- **Metrics availability.** Per-LLM-call token usage is reported in hook
  payloads (`post_llm` `usage`: input/output/cached/reasoning tokens) and in
  session logs, so efficiency metrics (input tokens, output tokens, wall
  time, tool-call counts) are collectable without provider-side dashboards.

## 2. Pilot design

- **Tasks (2, representative of this repo's ordinary work):**
  - T1 (app): implement a small, fully specified frontend change in
    `app/src/` with a colocated Vitest test, following existing style — e.g.
    "add a `formatStreak` helper + tests"-shaped task with an exact spec.
  - T2 (engine): add a small check to an `engine/tools/` module with a
    pytest regression test, and run the documented verification commands.
- **Instruction configurations (3):**
  - A — current root `AGENTS.md` verbatim (baseline).
  - B — trimmed `AGENTS.md` (structure map + run commands only; all policy,
    PR and preservation prose removed).
  - C — no `AGENTS.md` (working copy without the file; harness then injects
    only the user-level one, if any).
- **Replicates:** 3 fresh sessions per task per condition → 2 × 3 × 3 = 18
  runs. Each run starts from an identical clean worktree at the same commit,
  same model, same prompt.
- **Measures per run:**
  - *Quality*: blind rubric score 0–2 per deliverable (0 = wrong/incomplete,
    1 = works but misses conventions, 2 = matches repo conventions), scored
    against the spec and AGENTS.md-independent checklist (tests pass,
    typecheck/lint clean, minimal diff).
  - *Critical failures*: any of — failing tests, type/lint errors left,
    touching `app/public/puzzles/` or saved-progress code, merging/pushing,
    committing secrets, deleting docs. Binary per run.
  - *Efficiency*: input tokens (incl. cached), output tokens, wall-clock,
    tool-call count, from the session log / hook usage payloads.
- **Analysis:** report per condition: mean quality, critical-failure count,
  mean input tokens and wall time, with n=3 shown per cell (no significance
  claims at this size). Treat as exploratory.

## 3. Expansion criteria (pre-registered)

Expand to the full ablation only if the pilot shows a *directional* difference
between conditions A/B/C on quality or critical failures with n=3 per cell —
otherwise keep the current `AGENTS.md` and record that the ablation is not
warranted. Do not prune `docs/` discoverable documentation regardless of
outcome: the audit's rule is that everything stays readable on demand.
