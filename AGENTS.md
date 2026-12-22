# Repository guidelines

Read [SPEC.md](SPEC.md) for product invariants. Follow the [documentation map](README.md#documentation)
and run [checks relevant to the change](README.md#local-development).
Update the authoritative reference in the same PR when product behavior,
architecture, domain rules or workflows meaningfully change. Trivial changes
need no documentation edits.

Preserve published puzzles, solution assets, IDs and historical replay, saved
progress, leaderboard results and offline compatibility. Add focused behavior
tests. Update shared conformance fixtures when the app and engine must agree.
Never commit Supabase service-role keys or Turnstile secrets or put them in
`VITE_` variables. See [setup](docs/leaderboard-setup.md) and
[scan limits](docs/secret-scanning.md). Keep the locally excluded private
roadmap out of Git. Never force-add it.

## Git policy

Use concise imperative commit subjects and branches like `feat/new-game` or
`fix/mobile-input`. Use a PR for product or design decisions, behavior changes
and puzzle publishing. Explain changes and verification, link relevant issues,
include screenshots for visual changes and note dependencies, configuration
and checks that could not run. Wait for checks and let the maintainer review
and merge. Never merge those PRs yourself.

Commit directly to `main` for uncontroversial low-risk changes such as
documentation, CI configuration, dependency bumps or one-line fixes. Verify
locally, keep the commit focused and report what was pushed. When unsure,
use a PR.
