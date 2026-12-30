# Publishing, CI and deployment

## Daily publication

[Publish](../.github/workflows/publish.yml) runs at 00:17 UTC daily or
manually. On the UTC runner, [the publisher](../engine/tools/publish.py)
fills missing [scheduled slots](puzzle-model.md#identity-and-schedule)
through today plus three days. It scans for earlier gaps and leaves existing
files alone. Keep the runner date distinct from each player's local Today.
Generation uses the registered recipe and bounded retries. Queens v4, Star Battle and
Tracks also run app hint checks, so install app dependencies first.

From 2026-12-26 Queens uses [v4](engine.md#daily-queens-v4). If no
candidate passes in 2,500 attempts, publication fails. Inspect the checker
or generator before retrying. An unchanged retry uses the same seeds.
Keep all earlier files and their historical verification rules intact.

The job generates missing Enclosure witnesses, verifies the archive and
schema ID pattern, then regenerates hint, Trio and solution baselines.
It commits changed publication outputs directly to main. This automation
is separate from the [maintainer PR policy](../AGENTS.md). A push using
GITHUB_TOKEN does not trigger other push workflows. After a new commit
the job explicitly dispatches CI with the pre-publication SHA for immutability.

[Monitor](../.github/workflows/monitor-publish.yml) checks committed main
at 06:17 UTC daily or on demand. Reproduce from `engine/` without writing:

```sh
uv run python -m tools.publish --out ../app/public/puzzles --check
```

This checks completeness only. For missing slots inspect the first failing
publish step, resolve it and rerun publication on main. If the commit landed
but dispatch failed, run CI on main with the original pre-publication SHA.
A no-change publish will skip dispatch. Check Pages separately from the monitor.

## CI gates

[CI](../.github/workflows/ci.yml) runs for PRs, pushes to main and manual
dispatch. The changes job runs workflow-script tests, the
[secret scan](secret-scanning.md) and [scope detection](../.github/scripts/ci_scope.py).
The app gate requires all three Vitest shards and a parallel lint and build
job on every run. The build runs TypeScript project checks before Vite.

Only recognized PR paths can skip engine work. Examples include ordinary
app code and files under docs. Puzzle and solution assets, Enclosure preview
data, unknown paths (including root SPEC.md), uncertain diffs and non-PR
events require engine checks. The engine gate requires every matrix leg:

- Pytest runs four workers per runner, excluding the generator sweep. The
  experimental Enclosure v2 and v3 generator modules each have a dedicated
  runner. The remaining suite includes new modules by default. Its runner
  also checks Pyright and Ruff.
- Schema ID consistency, immutability against the event base
  and Enclosure witness checks.
- Four date partitions regenerate seeds in parallel, each with four workers.
  Every partition checks the entire ordered archive for repeated layouts,
  canonical bytes and ramp compliance. The [replay action](../.github/actions/verify-archive/action.yml)
  accepts an exact full publisher proof or a proof for the same partition
  and partition count. A cache miss or lookup failure runs verification.
  Publishing still requires an unpartitioned replay or its exact proof.

See [local equivalents](../README.md#local-development). Separate workflows
cover [browser tests](../app/e2e/README.md), [path-filtered leaderboard tests](../.github/workflows/leaderboard.yml)
and the [Monday Word Paths sweep](../.github/workflows/engine-sweep.yml).
These are outside the deploy job's dependency list.

## Deployment

Only a main push or main CI dispatch can deploy, after the engine and app
gates succeed. The deploy job rebuilds with the repository-name BASE_PATH,
uploads the Pages artifact and deploys via GitHub Pages. Hash routes keep
deep links on the static entry point. Test the [production base](../app/README.md)
and retain readers for already published versions on rollback.

Optional [catalog sync](leaderboard-setup.md) runs before the build. Missing
configuration skips sync and sync failure emits a warning without blocking
Pages. Keep the server secret confined to sync. Only public client values
belong in the frontend build.

### Pages deployment order and recovery

Main builds can finish out of order. The deploy job holds the `pages`
[concurrency group](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
through publication. `queue: max` keeps up to 100 waiting jobs so a late
older build cannot replace the only pending job. Queue order follows
readiness, which can differ from commit order.

After checkout and before catalog sync, [the guard](../.github/scripts/pages_guard.py)
checks the full event SHA against HEAD. It reads all `github-pages`
[deployments](https://docs.github.com/en/graphql/reference/deployments)
with the deploy job's read-only deployment permission. It requires this run
in progress and exactly one ACTIVE deployment with latest status SUCCESS.
It also requires the [Pages service](https://docs.github.com/en/rest/pages/pages#get-the-status-of-a-github-pages-deployment)
to report `succeed` for that exact active SHA. The candidate must equal or
descend from it. A newer main tip alone, a waiting build or a failed check
cannot disqualify an otherwise valid publication.

- For a PR changing `ci.yml` or `pages_guard.py`, check that `pages_preflight`
  passes. This separate job has only contents, deployments and Pages read
  access, no environment and no publish steps. It uses its own Actions token
  to check the same paginated history, job URL format, active SHA, Pages status
  and ancestry against the [PR merge commit](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request).
  If a newer deployment overtakes that commit, refresh the PR against main.
- Only a PR can use `--preflight`. It can overlap one real deploy without
  claiming that job as its own. Monitor the first main deployment through
  publication. Confirm that GitHub exposes the matching IN_PROGRESS job
  and the previous ACTIVE success together. The PR cannot verify that timing.
  [Reruns keep the run ID](https://docs.github.com/en/actions/reference/workflows-and-actions/variables)
  and may have a new numeric job ID.
- Both modes retry a changing history or delayed status from page one
  after 3 and 7 seconds. Persistent ambiguity, including no active success,
  fails the check. Neither mode substitutes an inactive deployment.
- A stale or divergent build deliberately fails the environment job. Skipping
  just the publish steps would let Actions record a successful deployment
  for an unchanged site. Leave superseded runs failed. Roll back with a new
  revert commit on main.
- Missing, conflicting or unreadable evidence stops publication. Inspect
  the environment history and Pages status before retrying. For transient
  errors rerun the guarded job. [Reruns retain the original SHA](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).
  For runs predating this guard, dispatch current main instead. Drain old
  deploy jobs before rollout since their original workflow can bypass the guard.
- This assumes a single publisher using this lock and consistent GitHub
  records. Pages offers no atomic conditional publish against the active SHA.
  If the environment has no active deployment, or a cancelled job left the
  service and environment out of sync, reconcile them through a separately
  reviewed recovery before resuming. Do not guess from the newest run.

Run `python3 -m unittest discover -s .github/scripts` in a full checkout.
The offline tests use real merge commits and a local stand-in for the GitHub API.
