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
| `bash scripts/build-galaxies-e2e.sh && npx playwright test -c playwright.galaxies-daily.config.ts` | Disposable Galaxies production build under `/daily-puzzles/`; Chromium and iPhone emulation, with external network blocked |
| `bash scripts/build-galaxies-e2e.sh && npx playwright test -c playwright.galaxies-webkit.config.ts` | Focused Galaxies public-proof, pointer/keyboard and Check tests in desktop WebKit and iPhone WebKit emulation, on a separate port |
| `npm run test:e2e:chromium` / `:webkit` / `:iphone` | One browser project |
| `npx playwright test <file> -g <pattern>` | A single file or test |
| `npx playwright show-trace playwright-results/…/trace.zip` | Inspect a failure trace |

One-time setup after `npm ci`: `npx playwright install chromium webkit`.

CI (`.github/workflows/browser-tests.yml`) runs the smoke suite and the
base-path smoke on every PR, and the full matrix on `main` pushes and manual
dispatch. PR and main push jobs build each base with Vite directly because
the app job already runs the typecheck. Local runs and manual dispatches
retain the typed build. Chromium jobs install only the headless shell.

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

`npm run test:e2e -- galaxyRepository.spec.ts` runs the standalone repository
against independent browser pages and real IndexedDB transactions. The fixture
builds the repository in memory and blocks network access. The published stage
still uses the v1 adapter. The ordinary daily suite covers that adapter and a
fresh replay through undo, redo, reload and a second solve.

The Pages daily config also runs `galaxies.storage.ts`. These mixed-version
cases suspend a real v1 timer or storage-event repair before its native write.
They require the v1 shadow to reappear, then check the standalone repository's
current row, a new reader, a replay and the portable backup independently.
