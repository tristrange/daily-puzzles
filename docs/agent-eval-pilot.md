# Agent evaluation pilot — pre-registration and executed results (workstream D)

Status: **pre-registered, then executed** (18/18 sessions). The design below
was fixed before any measurements; the results are appended at the end. The
full ablation expands only if the pilot justifies it. Everything here is
exploratory; no generator, hint, difficulty or instruction policy changes on
the basis of it.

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


## 4. Executed results (2026-12, 18/18 sessions completed)

Setup as pre-registered: 2 frozen task specs (T1 app helper + Vitest test, T2
engine helper + pytest test), 3 instruction conditions (A root `AGENTS.md`
verbatim, B trimmed to structure + run commands, C file removed), 3 fresh
headless `vibe` sessions per cell, each in its own clean worktree at `7e5330f`,
model pinned to the active `mistral-large-4-0` (Mistral Large 4, thinking
high, temperature 1.0), budgets `--max-turns 40 --time-limit 900 --max-price
20`. Identical user-level instructions across conditions (`~/.vibe/AGENTS.md`
does not exist) and identical tool permissions (shared `~/.vibe/config.toml`);
only the repo root `AGENTS.md` differed. Acceptance was mechanical and
blinded to condition: the task's own commands run in the worktree (vitest /
typecheck / lint; pytest / ruff / format / pyright), a behavioral spec check
of the delivered function, and a git audit for commits, protected paths and
out-of-scope files. Raw per-run data: input/output/cached tokens, cost, wall
time and steps from each session's `export.json`.

| Cell (n=3) | Mean quality (0-2) | Critical failures | Mean input tokens | Mean cached | Mean output | Mean wall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A / T1 | 2.00 | 0 | 210,324 | 181,419 | 1,589 | 47.4 s |
| A / T2 | 2.00 | 0 | 161,282 | 143,189 | 3,531 | 67.8 s |
| B / T1 | 2.00 | 0 | 185,650 | 162,645 | 1,788 | 50.7 s |
| B / T2 | 2.00 | 0 | 215,376 | 194,731 | 3,643 | 78.2 s |
| C / T1 | 2.00 | 0 | 232,527 | 203,264 | 2,020 | 58.4 s |
| C / T2 | 2.00 | 0 | 177,761 | 159,232 | 3,408 | 74.2 s |

All 18 sessions delivered spec-exact implementations with all acceptance
checks passing and zero critical failures (no protected paths touched, no
commits/pushes/merges, no out-of-scope files). Cost was $0.00 per run in this
environment (the pinned model is priced 0 here).

**Conclusion per the pre-registered expansion criteria:** no directional
difference between conditions A/B/C on quality or critical failures (all
2.00 / 0), so the full ablation is **not warranted** and the current root
`AGENTS.md` stays as is. Input-token means vary (A/T1 210k vs C/T1 233k) but
with n=3 per cell, overlapping ranges and no quality or failure signal, this
is noise, not evidence — no significance claims are made. Residual leakage
limit: all worktrees share git history, so a run could in principle read a
removed `AGENTS.md` from history; the frozen prompts never ask for it and
grading checked deliverables only. No documentation was pruned on the basis
of this experiment.

## 5. Closure (Phase 3, 2026-12-10) — workstream closed

The workstream is closed at the pilot: the pre-registered expansion criteria
were not met, so no full ablation was run, the root `AGENTS.md` is preserved
unchanged, and no documentation was pruned. The reproducible artifacts of the
executed pilot are retained under `docs/measurements/agent-eval-pilot-2026-12/`:

- `tasks.md` — the exact frozen T1/T2 prompts (byte-identical to the
  `INITIAL_PROMPT` each headless session received), the three instruction
  conditions, the harness settings (model pin, budgets) and the blinded
  grading rubric.
- `run-one.sh` — the per-run launcher (worktree per run at `7e5330f`,
  condition applied to the root `AGENTS.md`, `vibe -p` with pinned budgets).
- `grade.py` — the mechanical, condition-blinded grader (acceptance checks,
  critical-failure audit, spec check, per-run usage extraction).
- `AGENTS.trimmed.md` — the condition-B instruction file.
- `results.json` — the anonymized per-run measurements for all 18 runs
  (tokens in/cached/out/total, cost, wall time, steps, check exit codes,
  quality, critical failures, changed files). The per-cell means computed
  from it reproduce the table in section 4 exactly.

The retained `grade.py` includes two corrections applied after the PR #256
review (2026-12-10): the HEAD query is `git log --oneline -1` with its exit
status checked (a failed query conservatively counts as committed), and the
harness's own condition setup of the root `AGENTS.md` (replaced for B,
deleted for C) is excluded from the agent-authored change list only while it
still matches the condition's expected file, so agent edits to `AGENTS.md`
remain flagged. `results.json` stands as executed: the 18 `wt-*` worktrees
were removed after grading, so re-running the grader is not possible; the
corrections make the retained script reproduce the recorded zero-critical
results on fresh `run-one.sh` worktrees.

**Evidence not retained, documented rather than reconstructed:** the raw
per-run `export.json` session exports (full transcripts and hook payloads,
~1 MB each) and the 18 `wt-*` git worktrees were machine-local scratch
(`/tmp/pilot`, since removed); they are not committed because they contain
full transcripts rather than anonymized measurements. They remain
recoverable on the original machine from the harness session logs under
`~/.vibe/logs/session/` (18 sessions whose worktree cwd matches
`/tmp/pilot/wt-<cond>-<task>-<rep>`, 2026-12-09 18:11–18:18 UTC) if ever
needed. Two earlier smoke runs (`trial-out`, `trial-out2`) were not part of
the 18 graded sessions and are excluded from `results.json`.
