# Phase 3 closure report (2026-12-10)

Reviewed main at closure start: `f7db7d0` (PRs #251–254 merged). This report
closes Phase 3: remaining review findings are fixed, the final reproducible
benchmark is recorded, the agent-evaluation workstream is closed, and the
maintenance backlog is triaged into focused proposals. Merging is left to the
maintainer.

## 1. Completed work

**First batch (merged, main `0540d5d`+):**

- A — browser regression: Playwright suite (chromium/webkit/iphone-emulated),
  committed engine-verified puzzle fixtures, `@smoke` subset in PR CI (PR #240).
- A4 — distinct `PuzzleCorruptError` for corrupted published files, offline
  fallbacks preserved (PR #241).
- B — quality lab: inventory (`docs/quality-lab-inventory.md`), engine
  benchmark harness + first archive baseline (PR #243).
- C — guardrails: instruction inventory and gap analysis
  (`docs/agent-instructions.md`), mechanical secret scan in CI (PR #242).

**Wave 3 (merged, main `f7db7d0`):**

- Nurikabe island-shape deductions (`island-shape-land` / `island-shape-sea` /
  `island-halo`) plus an explained, bounded trial fallback: archive completion
  5/78 → 78/78, 93% direct hints, 0 incorrect (PR #251).
- Star Battle `arrangement` rule in TS and Python (parity kept): trial-hint
  share 40.2% → 20.4%, p95 latency 112.5 → 49.0 ms, completion unchanged
  (PR #252).
- Wave-3 hint-quality report and the executed agent-eval pilot (PR #253).
- Lab guardrails: stall/trial-onset capture, stratified seeded sampling,
  three-valued correctness counts, provenance (`meta.commit`,
  `meta.worktree_dirty`), wider immutability checks (PR #254).

**Closure batch (this PR set):**

- PR #255 (`fix/nurikabe-search-budgets`, head `6e1f73d`): Nurikabe search
  budgets hardened — island-shape enumeration charges every unit of work
  (nodes, completed shapes, accepted and rejected candidates) to one budget
  and unwinds via a sentinel the moment the cap trips; the trial fallback
  draws all assumptions from one cumulative per-request budget (240k, ~10x
  the measured archive maximum of 24,548) instead of 60k per cell; budget
  exhaustion remains "unknown", never a contradiction; adversarial regression
  tests cover enumeration overflow and zero/pre-charged/tight budgets. The
  lab gained a `--direct-only` flag so direct-only completion is reproducible
  from the committed tool.
- This docs PR: final benchmark artifacts, agent-eval closure artifacts,
  backlog proposals, this report.

## 2. Final verification results

Measured at exactly `6e1f73d` with a clean worktree (`git status --porcelain`
empty; `meta.worktree_dirty: false`), Node v26.14.0, via
`app/scripts/hint-quality-lab.mjs`. Raw files (all new; previous measurement
files preserved):

- `docs/measurements/hint-quality-lab-final-2026-12.json` — full archive, all
  five families, with trial reasoning.
- `docs/measurements/hint-quality-lab-final-direct-only-2026-12.json` — same
  run, `--direct-only`.
- `docs/measurements/hint-quality-lab-final-heldout-2026-12.json` and
  `docs/measurements/hint-quality-lab-final-heldout-direct-only-2026-12.json` —
  24 held-out nurikabe boards from the frozen v1 generator, seeds
  900001–900024 (ids `2027-01-01-nurikabe`…`2027-01-24-nurikabe`), measured
  via `--archive <dir>`.

| Family | Boards | Completed | Direct-only | Hints (direct+trial) | Verified/incorrect/unverifiable | Latency ms med (p95/max) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| star-battle | 78 | 78 | 7 | 3,459 (2,754+705) | 3,459/0/0 | 0.021 (56.2/288.3) |
| train-tracks | 255 | 255 | 241 | 30,331 (30,307+24) | 30,331/0/0 | 0.421 (1.01/7.7) |
| tents | 78 | 78 | 78 | 6,368 (all direct) | 6,368/0/0 | 0.219 (0.29/0.9) |
| nurikabe | 78 | 78 | 18 | 3,233 (3,008+225) | 3,233/0/0 | 0.010 (0.18/18.9) |
| killer-sudoku | 234 | 234 | 234 | 16,919 (all direct) | 16,919/0/0 | 0.028 (0.13/60.9) |

Held-out nurikabe: 24/24 completed with trial (946 direct + 50 trial, 95.0%
direct, 996/0/0), latency med 0.015 (p95 0.19/max 11.2) ms; 6/24 direct-only.

Identical-ID comparison: vs wave-3 (`7e5330f`), all 723/723 common puzzle IDs
are identical in outcome, hint count and per-hint technique sequence — the
budget hardening changed no behavior on the archive. Vs the original baseline
(`b46778f`), nurikabe completion on the 76 common ids went 5/76 → 76/76; all
other families stayed at 100%. **No regression identified, so no further
solver changes were made.**

App checks at `6e1f73d`: `npm run typecheck` and `npm run lint` clean;
`npx vitest run` 165 files / 1885 tests pass (8 in `nurikabeHints.test.ts`,
including the new adversarial budget tests).

## 3. Agent evaluation workstream — closed

The pre-registered pilot (18/18 sessions, 2 tasks x 3 instruction conditions
x 3 replicates) showed no directional difference (all quality 2.00, 0 critical
failures), so per the pre-registered criteria the full ablation is not
warranted and the root `AGENTS.md` is preserved unchanged. Reproducible
artifacts (exact prompts, conditions, harness settings, rubric, grader,
launcher, anonymized per-run measurements) are retained in
`docs/measurements/agent-eval-pilot-2026-12/`; the closure note in
`docs/agent-eval-pilot.md` documents what is not retained (machine-local raw
transcripts/worktrees) instead of reconstructing it. No ablation expansion, no
documentation pruning.

## 4. Maintenance backlog — proposals only

`docs/maintenance-backlog.md` triages the three open items with mechanism,
compatibility argument and player benefit: redundant progress-save writes
(skip unchanged-payload writes + coalesce event flushes), Word Paths
historical progress-key migration (lazy validated adoption + solve-time
cleanup; no daily key can orphan while archive ids stay immutable), and
offline puzzle-cache growth (explicit "keep offline" pin first, then a cap
that never evicts pinned or open puzzles). None is implemented here: none has
a measured, clearly established benefit yet, and no explicitly downloaded
puzzle may be silently evicted. Deferred deliberately: speculative
memoization, large shared-session refactors, production backend changes
(leaderboard defense-in-depth remains approval-gated).

## 5. Remaining risks

- Star Battle trial tail: 705 trial hints remain (20.4%); each is a bounded
  search up to ~288 ms. Publish-gate acceptable, but it is the latency tail
  players feel. Memoizing trial results across requests within a board is
  the next candidate only if profiling shows it matters (deferred).
- Direct-only completion is low for star-battle (7/78) and nurikabe (18/78):
  players who refuse hints can stall on those boards. By design — hints are
  the supported path and every offered hint is verified correct (0 incorrect
  of 57,470 final-run actions).
- Latency is measured in-process; the Playwright `@smoke` spec covers the
  end-to-end path representatively, not at scale.
- Correctness is checked against the app's own oracles, pinned to the Python
  engine by conformance tests.
- Agent-eval conclusion is n=3-per-cell exploratory; no significance claims.
  Raw transcripts remain machine-local (documented in the closure note).
- iPhone Safari specifics (tab-overview focus, visibility-only pause, home
  screen install) are covered by emulated Playwright and unit tests, not yet
  by a physical device pass — see the checklist below.

## 6. Physical iPhone testing checklist

Run on a physical iPhone (Safari), against the production build
(`npm run build` + `vite preview`, or the deployed site):

**Onboarding**
- [ ] First launch shows the onboarding overlay; the play clock stays paused
      while it is open.
- [ ] Dismissing onboarding starts the clock; reloading mid-onboarding keeps
      the same state.
- [ ] Rules/How-to-play pages reachable from onboarding render at 320–430 px
      width without horizontal scroll.

**Gameplay**
- [ ] Each family opens and plays: Queens/Star Battle, Train Tracks, Tents,
      Nurikabe, Killer Sudoku, Word Paths, Trio, Enclosure (or today's set):
      place marks, undo, reset, erase.
- [ ] Hint flow: request hint → explanation panel → apply → board updates;
      a deliberate mistake triggers the mistake warning and correction.
- [ ] Tab overview / app switcher: leave and return — on iPhone the page may
      stay visible-unfocused, so verify the timer behaves per the visibility
      rule and no duplicate saves occur.
- [ ] Rotate the device mid-game; board fits and remains playable.
- [ ] Solve a daily: completion recorded, progress key cleared, stats updated.

**Offline**
- [ ] Load today's puzzle online, then enable Airplane Mode: the page still
      loads, the downloaded puzzle is playable, offline status explains what
      is saved.
- [ ] Archive page offline shows downloaded puzzles without network errors;
      an unsaved puzzle shows the "not saved on this device" message.
- [ ] Reload in Airplane Mode; service worker serves the app shell.

**Installed PWA**
- [ ] Safari → Share → "Add to Home Screen"; icon and name correct.
- [ ] Launch from the home screen: standalone display (no Safari chrome),
      starts at the app root, hash routing preserved.
- [ ] Installed app plays offline after one online visit; service-worker
      update banner appears when a new build deploys and activates cleanly.
- [ ] Progress written in the installed app is visible after relaunch and in
      Safari (same storage), and vice versa.
