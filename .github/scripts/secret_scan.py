"""Fail the build if a tracked file contains a real secret.

The rule in AGENTS.md ("never commit Supabase service-role keys or Turnstile
secrets") was prose-only. This makes it mechanical without a new dependency:

- JWTs (Supabase keys are JWTs): a key whose payload declares
  `"role": "service_role"` is a secret. Publishable/anon keys are public by
  design and pass.
- PEM private-key blocks.
- Cloudflare Turnstile secret keys (`0x4...`).
- Supabase server keys (`sb_secret_...`), the opaque privileged credential
  the catalog sync uses; `sb_publishable_...` keys are public and pass.

Deliberately NOT flagged: the words `service_role` / `anon` in SQL or docs
(the migration and contract tests mention the role names constantly), and
`VITE_` variable *names* — only their values are scanned, via the JWT rule.

Usage: python3 .github/scripts/secret_scan.py [paths...]   (default: git ls-files)
Exit 1 with file:line findings on any secret; exit 0 otherwise.
"""

from __future__ import annotations

import base64
import json
import re
import subprocess
import sys
from pathlib import Path

JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}")
PRIVATE_KEY_RE = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")
TURNSTILE_RE = re.compile(r"0x4[0-9A-Za-z_-]{38}")
# Supabase server (secret) keys: opaque `sb_secret_...` strings, the format
# backend/leaderboard/sync-catalog.mjs accepts for SUPABASE_SECRET_KEY. The
# publishable `sb_publishable_...` keys are public by design and pass.
SB_SECRET_RE = re.compile(r"sb_secret_[A-Za-z0-9_-]{16,}")

#: Known dummy credentials in tracked test fixtures: (path, exact string).
#: A real secret never belongs here — add entries only for fixtures whose
#: values are deliberately fake, with a comment saying so.
ALLOWLIST: dict[str, tuple[str, ...]] = {
    # Built by concatenation so the literal dummy never appears in this
    # tracked file and trips the scan itself.
    "backend/leaderboard/sync-catalog.test.mjs": ("sb_secret_" + "private-test-value",),
}
MAX_BYTES = 1_000_000


def _tracked_files(root: Path, extra: list[str]) -> list[Path]:
    if extra:
        return [root / p for p in extra if (root / p).is_file()]
    out = subprocess.run(
        ["git", "ls-files", "-z"], cwd=root, capture_output=True, check=True
    ).stdout
    return [root / p for p in out.decode("utf-8", "surrogateescape").split("\0") if p]


def _jwt_is_service_role(token: str) -> bool:
    try:
        payload = token.split(".")[1]
        padded = payload + "=" * (-len(payload) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded))
    except Exception:
        return False
    return isinstance(data, dict) and data.get("role") == "service_role"


def scan_text(text: str) -> list[str]:
    """Return human-readable findings for one file's contents."""
    findings: list[str] = []
    for match in JWT_RE.finditer(text):
        if _jwt_is_service_role(match.group(0)):
            findings.append(f"service-role JWT at offset {match.start()}")
    for match in PRIVATE_KEY_RE.finditer(text):
        findings.append(f"private key block at offset {match.start()}")
    for match in TURNSTILE_RE.finditer(text):
        findings.append(f"Turnstile secret at offset {match.start()}")
    for match in SB_SECRET_RE.finditer(text):
        findings.append(f"Supabase server key at offset {match.start()}")
    return findings


def apply_allowlist(text: str, rel: str) -> str:
    """Remove known dummy fixtures so only they are exempted — any other
    secret in the same file is still reported."""
    for allowed in ALLOWLIST.get(rel, ()):
        text = text.replace(allowed, "")
    return text


def scan_file(path: Path, rel: str = "") -> list[str]:
    try:
        if path.stat().st_size > MAX_BYTES:
            return []
        raw = path.read_bytes()
    except OSError:
        return []
    if b"\0" in raw[:8192]:
        return []  # binary
    return scan_text(apply_allowlist(raw.decode("utf-8", "replace"), rel))


def main(argv: list[str]) -> int:
    root = Path(__file__).resolve().parents[2]
    files = _tracked_files(root, argv[1:])
    failures = 0
    for path in files:
        rel = str(path.relative_to(root))
        for finding in scan_file(path, rel):
            print(f"SECRET {rel}: {finding}")
            failures += 1
    if failures:
        print(f"{failures} secret(s) found in tracked files", file=sys.stderr)
        return 1
    print(f"secret scan clean ({len(files)} tracked files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
