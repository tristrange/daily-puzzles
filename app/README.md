# Browser app

Follow [local setup and checks](../README.md#local-development) from the root.
The React app reads committed JSON from `public/puzzles/`. No generator or
leaderboard setup is required to play. See [app architecture](../docs/app.md)
and [Playwright commands](e2e/README.md).

From `app/`, reproduce the project-site base for both build and preview:

```sh
BASE_PATH=/daily-puzzles/ npm run build
BASE_PATH=/daily-puzzles/ npm run preview
```

Open the printed origin at `/daily-puzzles/#/archive/2026-09-30`.
Test installation and offline behavior against a production build on localhost
or HTTPS. Use the [device checklist](../docs/phase3-closure.md#6-physical-iphone-testing-checklist)
for Safari and Home Screen checks.

## Offline support

The production-only `OfflineStatus` registers `sw.js` within `BASE_URL` and
reports offline and update status. Vite’s `build/offline.ts` emits the
worker from `offline/sw.js`, hashing the template, emitted HTML/code/styles and
explicit public shell files. Install requests bypass the HTTP cache to avoid
retaining an older HTML response in a new build cache. Lazy Word Paths code and its dictionary are
precached too. Development mode does not register a worker.

App caches are `daily-puzzles.app:<base>:<build hash>`. Navigation uses the
installed HTML to keep its chunk versions consistent. Today applies an available
update automatically; other routes offer **Update now** and warn that reloads
clear undo/redo history. Activating a worker does not reload other tabs. It keeps
the three previous app shells and serves their cached assets to older tabs, so a
tab left open through more than three later updates should refresh before it
navigates. Cleanup is scoped to this base; puzzle downloads and player data are
untouched. Older app versions must first close all app windows once to install
the update flow. Foreground checks for new versions are throttled to five minutes.

`src/lib/puzzles.ts` owns downloads separately in
`daily-puzzles.puzzles:<base>:v1`. It validates schema and requested ID before
saving; network failures, unsuccessful or invalid responses fall back to saved
responses, which are validated again. A valid network response takes precedence.
Storage denial/quota errors leave online play usable and show a download warning. Unfetched puzzles require
internet. Today fetches its slots; Archive fetches the selected window. There is
no background archive crawl or guarantee against browser cache eviction.
Without a valid fallback, malformed data or a mismatched ID can raise
`PuzzleCorruptError`. Keep that distinct from an unavailable download or
missing puzzle. See [loader tests](src/lib/puzzles.test.ts).

To verify, build and preview using the same base (`BASE_PATH=/daily-puzzles/`
for both commands, or omit for `/`). Visit online, wait for readiness, open a
board, stop only that preview process, and reload/play. Check an unsaved board
asks for internet, then restart the preview and reload to recover. Browser tests
and their limits are recorded in [the verification inventory](../docs/verification-gaps.md).

### Retiring a deployed worker

Removing registration or deleting `sw.js` alone does not remove an installed
worker. Ship a network-only retirement worker at the same base-scoped `sw.js`
URL; let it install and activate through the normal waiting lifecycle. On
activation, delete only `daily-puzzles.app:<that exact base>:` caches, claim
clients and unregister itself. Do not delete puzzle downloads or localStorage,
force a reload, or delete other projects’ caches. Keep this retirement file
available so returning devices can receive it. A rollback needs the usual PR,
review and deployment, with compatible puzzle readers retained.
