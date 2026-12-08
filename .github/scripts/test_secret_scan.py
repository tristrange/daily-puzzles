"""Tests for secret_scan: every rule must catch a planted secret and pass clean text."""

import base64
import json
import unittest

from secret_scan import scan_text


def _jwt(payload: dict) -> str:
    def enc(obj: dict) -> str:
        raw = json.dumps(obj, separators=(",", ":")).encode()
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    return f"eyJ{enc({'alg': 'HS256', 'typ': 'JWT'})}.{enc(payload)}.signature123"


class SecretScanTests(unittest.TestCase):
    def test_clean_text_passes(self):
        text = (
            "grant execute on function public.register_leaderboard_puzzles(jsonb) to service_role;\n"
            "See docs/leaderboard-setup.md for VITE_SUPABASE_PUBLISHABLE_KEY.\n"
        )
        self.assertEqual(scan_text(text), [])

    def test_service_role_jwt_is_caught(self):
        token = _jwt({"role": "service_role", "iss": "https://x.supabase.co/auth/v1"})
        findings = scan_text(f"key = {token}")
        self.assertEqual(len(findings), 1)
        self.assertIn("service-role JWT", findings[0])

    def test_anon_jwt_is_public_and_passes(self):
        token = _jwt({"role": "anon", "iss": "https://x.supabase.co/auth/v1"})
        self.assertEqual(scan_text(f"key = {token}"), [])

    def test_private_key_block_is_caught(self):
        # Built at runtime so the literal header never appears in this tracked
        # file — the repo-wide scan must not flag its own test fixture.
        pem = "-----BEGIN " + "RSA PRIVATE KEY-----\nMII...\n-----END RSA PRIVATE KEY-----"
        findings = scan_text(pem)
        self.assertTrue(any("private key" in f for f in findings))

    def test_supabase_server_key_is_caught(self):
        findings = scan_text(f"SUPABASE_SECRET_KEY=sb_secret_{'k' * 40}")
        self.assertTrue(any("server key" in f for f in findings))

    def test_supabase_publishable_key_passes(self):
        self.assertEqual(scan_text(f"key=sb_publishable_{'k' * 40}"), [])
        # The docs mention the format with an ellipsis; that is not a key.
        self.assertEqual(scan_text("use the `sb_secret_...` key from Supabase"), [])

    def test_allowlisted_dummy_is_exempt_but_only_that_string(self):
        from secret_scan import ALLOWLIST, apply_allowlist

        rel = "backend/leaderboard/sync-catalog.test.mjs"
        dummy = ALLOWLIST[rel][0]  # concatenated at runtime; equals the fixture string
        # The dummy alone is removed; a planted real-looking key still flags.
        self.assertEqual(scan_text(apply_allowlist(dummy, rel)), [])
        planted = f"{dummy}\nconst leaked = 'sb_secret_{'x' * 40}'"
        findings = scan_text(apply_allowlist(planted, rel))
        self.assertTrue(any("server key" in f for f in findings))

    def test_turnstile_secret_is_caught(self):
        findings = scan_text(f"secret = 0x4{'A' * 38}")
        self.assertTrue(any("Turnstile" in f for f in findings))

    def test_malformed_jwt_does_not_crash(self):
        self.assertEqual(scan_text("eyJabc.def.ghi"), [])


if __name__ == "__main__":
    unittest.main()
