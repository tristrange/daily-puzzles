# Secret scanning: scope and limitations

The mechanical secret check is `.github/scripts/secret_scan.py`, run by the
`changes` job in `.github/workflows/ci.yml` on every PR and push
(`python3 .github/scripts/secret_scan.py`). Its unit tests live beside it in
`.github/scripts/test_secret_scan.py` and run via
`python3 -m unittest discover -s .github/scripts`. The policy it enforces is
the one in `AGENTS.md`: never commit Supabase service-role keys or Turnstile
secrets, and never expose them through `VITE_` variables.

## What it scans

- **Git-tracked files only** (`git ls-files`), or explicit paths passed as
  arguments. Untracked or gitignored files are never scanned — `.gitignore`
  is the first line of defense there, and CI cannot see unpushed files at all.
- Files larger than 1 MB are **skipped entirely** (`MAX_BYTES`), and files with
  a NUL byte in the first 8 KB are treated as binary and skipped. A secret
  inside a skipped file is not reported.

## What it flags

- **JWTs whose payload declares `"role": "service_role"`** — this is the shape
  of Supabase service-role keys. Publishable/anon JWTs are public by design
  and pass.
- **PEM private-key blocks** (`-----BEGIN ... PRIVATE KEY-----`).
- **Cloudflare Turnstile secret keys** (`0x4...`, 38 further chars).
- **Supabase server keys** (`sb_secret_...`), the opaque privileged
  credential `backend/leaderboard/sync-catalog.mjs` accepts for
  `SUPABASE_SECRET_KEY`. `sb_publishable_...` keys are public and pass.

The allowlist (`ALLOWLIST` in the script) removes exact, deliberately fake
fixture strings — e.g. the dummy `sb_secret_...` value in
`backend/leaderboard/sync-catalog.test.mjs`, built by concatenation so the
literal never appears in a tracked file. Adding an entry means vouching that a
value is fake; a real secret must never be allowlisted.

## What it deliberately does not flag

- The words `service_role` / `anon` in SQL, migrations or docs — the
  leaderboard contract mentions the role names constantly.
- `VITE_` variable *names* — only values are scanned, via the JWT rule.
- Publishable/anon keys and `sb_publishable_...` keys.

## Limitations

- **Pattern-based, not entropy-based.** Only the four formats above are
  recognized. A secret in any other format (a raw password, a non-JWT API
  key, a service-role key with a mangled payload that fails base64 decode) is
  not detected. Malformed JWTs are skipped, not reported.
- **Current tree only, not history.** The scan covers the files in the
  checked-out commit. It does not retroactively scan pushed-then-reverted
  commits; that is what GitHub's own secret scanning / push protection is for.
- **1 MB / binary skips** (above) can hide a finding.
- **Regex blind spots**: the Turnstile and `sb_secret_` patterns are
  format-specific; a truncated or padded variant may not match.
- It runs in CI, so it is a gate, not a guarantee — treat any finding as
  "rotate the key immediately", because a pushed secret is compromised even
  if the PR is closed.

## Related

- `docs/leaderboard-setup.md` — which credentials exist and where they may
  live (environment/secrets only, never `VITE_`).
- `AGENTS.md` — the prose rule this script makes mechanical.
