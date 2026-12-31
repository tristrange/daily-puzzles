# Browser regression tests (Playwright)

End-to-end tests that run the real production build (`npm run build` +
`vite preview`) in real browsers and drive it through the same hash routing
players use (`/#/archive/<id>`). Puzzles come from the committed files in
`public/puzzles/`, so no test depends on today's date, Supabase, or any
external service.

## Commands (run from `app/`)

| Command | What runs |
| --- | --- |
| `npm run test:e2e` | Full suite: chromium + webkit + iphone projects |
| `npm run test:e2e:smoke` | PR smoke suite: chromium only, tests tagged `@smoke` |
| `npm run test:e2e:basepath` | Pages project-site prefix (`BASE_PATH=/daily-puzzles/`) smoke: `playwright.basepath.config.ts`, `basepath.spec.ts` |
| `npm run test:e2e:conflict` | Named contradiction evidence (Trio/Tents): `playwright.conflict.config.ts`, `conflict-evidence.spec.ts`, dedicated port 4175, chromium + iphone |
| `bash scripts/build-galaxies-e2e.sh && npx playwright test -c playwright.galaxies-daily.config.ts` | Disposable Pages build, desktop and iPhone Chromium, phone WebKit lifecycle checks and Chromium BFCache, with external requests blocked |
| `bash scripts/build-galaxies-e2e.sh && npx playwright test -c playwright.galaxies-webkit.config.ts` | Focused Galaxies public-proof, pointer/keyboard and Check tests in desktop WebKit and iPhone WebKit emulation, on a separate port |
| `npx playwright test -c playwright.queens.config.ts` | All three Queens challenges, including full public solves with reloads and separate Check sessions on desktop and 320px and 390px touch Chromium and WebKit |
| `npm run test:e2e:chromium` / `:webkit` / `:iphone` | One browser project |
| `npx playwright test <file> -g <pattern>` | A single file or test |
| `npx playwright show-trace playwright-results/…/trace.zip` | Inspect a failure trace |

One-time setup after `npm ci`: `npx playwright install chromium webkit`.

CI (`.github/workflows/browser-tests.yml`) runs the smoke suite and the
base-path smoke on every PR, and the full matrix on `main` pushes and manual
dispatch. PR and main push jobs build each base with Vite directly because
the app job already runs the typecheck. Local runs and manual dispatches
retain the typed build. The base-path job installs full Chromium for BFCache
and WebKit for phone lifecycle cases. Other Chromium jobs use the headless shell.

The base-path suite exists because the deployed Pages project site
serves from `/<repo>/`, a different base than local `vite preview`.

## Projects

- **chromium** — desktop Chromium; also the only project that runs `@offline`
  tests (service workers are not reliably supported under Playwright WebKit).
- **webkit** — desktop WebKit.
- **iphone** — iPhone 13 viewport with mobile emulation on Chromium.

The iphone project is emulation, **not** physical iOS Safari or an installed
PWA; those need real devices and stay out of CI. The dedicated Galaxies
`webkit` and `iphone-webkit` projects in `playwright.galaxies-webkit.config.ts`
similarly use iPhone emulation, not a physical device. Their focused runner
uses a separate port and leaves the shared browser matrix unchanged. In the
practice config, `desktop` and `desktop-webkit` are restricted by `grep` to
`show hint target` regressions; phone and tablet retain the full practice suite.

## Fixtures

`fixtures/puzzles.ts` names one committed archive puzzle per unique-answer family;
`fixtures/solutions.json` holds each one's solution, computed with the Python
engine's exact solvers (uniqueness asserted at generation time) and pinned
against the app's own solvers by `src/domain/e2eSolutionFixtures.test.ts` in
the ordinary vitest run, to detect drift. Horse Enclosure has a separate layout fixture and
[optimization checks](../../docs/enclosure.md).

## Conventions

- Tag slow/environment-sensitive tests `@offline` (chromium only) and keep
  the PR smoke set tagged `@smoke`.
- No fixed sleeps for synchronization: use `expect(...).toHave*` /
  `expect.poll` with explicit timeouts. `page.waitForTimeout` is only used
  where the test measures elapsed behavior (the play-clock pause test).
- Fresh browser context per test: storage starts empty, so first-entry
  onboarding is exercised by default.
- Selectors prefer ARIA roles/names and the stable `data-cell` attributes
  over CSS classes.

### Galaxies transactional storage

`npm run test:e2e -- galaxyRepository.spec.ts` runs the repository directly
against independent browser pages and real IndexedDB transactions. The fixture
builds the repository in memory and blocks network access.

The Pages daily config exercises the published UI. The daily tests read raw
IndexedDB rows, so a missing database or an empty v1 key cannot pass a solve
assertion. The lifecycle tests hold a conflicting transaction during navigation,
close a tab during solve rotation, and check recovery, history, downloads and
new attempts. The dedicated Chromium BFCache test requires a persisted
`pageshow` event. It disables service workers to avoid a new worker claiming a
frozen page. The offline daily tests keep service workers enabled.

The mixed-version cases in `galaxies.storage.ts` bundle the original v1 writer
as a test fixture. They suspend a clock or storage-event repair before its
native write, solve in the published UI and require the v1 shadow to reappear.
They check the current row, a new reader, a replay and the portable backup.

#### Durability contract under test

The fixture uses the real browser storage APIs. The navigation cases hold a
second connection's write transaction until the writer has navigated away
and closed. The rotation test closes a tab after its replacement row was
written but before commit, then reads raw IndexedDB before opening the next
visit. These tests cover document termination while the browser is running.
They make no guarantee about OS power loss, site data deletion or a browser
that kills the page before it can dispatch its last action.

- Each edit or clock flush synchronously appends a local command keyed by
  board, generation, visit UUID and sequence. A visit can have 64 outstanding
  commands. Refusal throws before advancing its cursor. Keep the local board
  and expose the failure. An async-only save lost both edits and final clocks
  in held transactions. A mutable slot could let late cleanup delete the next
  command. A last check before writing has the original cross-tab race.
- A transaction reconciles solve evidence first, then commands. It stores the
  row and each visit's acknowledged sequence together. Only after commit can
  cleanup remove the exact keys consumed. Redelivery is harmless. One sequence
  and any first conflict per writing visit remain until a solve or import.
- A matching parent revision wins the edit. The first accepted edit changes
  that revision. Within one drain, visits sort by UUID and commands within a
  visit by sequence. Timestamps never displace an acknowledged edit. A losing
  edit returns `conflict` and can only increase total time and hints. A clock
  can increase attempt time only on its own revision. Another generation
  returns `superseded` and contributes nothing. Reload before resuming.
- On completion, dispatch the stopped clock against the **pre-final**
  revision. The repository drains pending work in a separate commit before
  it takes the shared stats lock. It checks generation and revision again
  inside the rotation transaction. A local intent records those tokens, a
  unique successor, the attempted result and the exact prior first solve.
  Save history, verify it, record confirmation, then replace the row. The
  intent survives abort. A failed history save keeps the playable board.
- On recovery, a first solve requires an exact new history record. A replay
  requires its own confirmed receipt and the unchanged first result. An
  ambiguous attempt stays playable with `unconfirmedSolve`. An edit retires
  the warning. Cleanup Retry uses the same reconciliation and never submits a
  score or writes stats. A late Retry cannot clear imported or replay progress.
- A missing row with a claim or pending work requires recovery. Never adopt
  the old v1 shadow in that case. Export reconciles every current row before
  projecting v1 keys and skips local bookkeeping. Restoring supplied progress
  assigns a new generation even when its v1 revision matches a prior visit.
- Published Galaxies requires IndexedDB and localStorage. Missing or rejected Web
  Locks block history writes, including stats import. A lock solely around
  async progress writes cannot preserve pagehide work. An IDB-only stats
  lock would not coordinate with other games using the shared Web Lock.
