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
        findings = scan_text("-----BEGIN RSA PRIVATE KEY-----\nMII...\n-----END RSA PRIVATE KEY-----")
        self.assertTrue(any("private key" in f for f in findings))

    def test_turnstile_secret_is_caught(self):
        findings = scan_text(f"secret = 0x4{'A' * 38}")
        self.assertTrue(any("Turnstile" in f for f in findings))

    def test_malformed_jwt_does_not_crash(self):
        self.assertEqual(scan_text("eyJabc.def.ghi"), [])


if __name__ == "__main__":
    unittest.main()
