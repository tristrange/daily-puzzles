"""Offline deployment history fixtures and the real guard entry point."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from pages_guard import active_sha

SCRIPT = Path(__file__).with_name("pages_guard.py").resolve()
REPO = "example/puzzles"
RUN = f"https://github.com/{REPO}/actions/runs/52444055451"
# The two consecutive main merges on 2026-12-29.
A = "c79d819cdde0f01078f4a182bcdc37b96db4f3ae"
B = "6ac69e728297fcc8a4697662f7b3ac8b9b251fb6"


def deployment(key, sha, state):
    return {
        "id": key,
        "environment": "github-pages",
        "commitOid": sha,
        "state": state,
        "latestStatus": {
            "state": "SUCCESS" if state == "ACTIVE" else state,
            "logUrl": RUN + "/job/162237455990",
        },
    }


def history(*groups):
    return [
        {
            "data": {
                "repository": {
                    "deployments": {
                        "totalCount": sum(map(len, groups)),
                        "pageInfo": {"hasNextPage": i + 1 < len(groups)},
                        "nodes": nodes,
                    }
                }
            }
        }
        for i, nodes in enumerate(groups)
    ]


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.job = deployment("job", A, "IN_PROGRESS")
        self.live = deployment("live", B, "ACTIVE")

    def test_find_active_past_waiters_and_failed_attempts(self):
        pages = history(
            [deployment("q", A, "QUEUED"), self.job, deployment("w", B, "WAITING")],
            [deployment("f", A, "FAILURE"), deployment("e", B, "ERROR")],
            [self.live, deployment("old", A, "INACTIVE")],
        )
        self.assertEqual(active_sha(pages, A, RUN), B)

    def test_refuse_ambiguous_or_incomplete_views(self):
        split = history([self.job, self.live], [deployment("old", A, "INACTIVE")])
        for pages in [
            [],
            history([self.job]),
            history([self.live]),
            history([self.job, self.live, deployment("other", A, "ACTIVE")]),
            history([self.job, self.live, deployment("other", B, "IN_PROGRESS")]),
            history([self.job, self.live, deployment("other", A, "UNKNOWN")]),
            history([self.job, self.live, self.live]),
            split[:1],
            history([self.job, self.live]) + split[1:],
            [dict(history([self.job, self.live])[0], errors=[{"message": "partial"}])],
        ]:
            with self.subTest(pages=pages), self.assertRaises(ValueError):
                active_sha(pages, A, RUN)

    def test_require_exact_identity_and_consistent_status(self):
        for change in [
            {"commitOid": B[:7]},
            {"commitOid": "0" * 40},
            {"commitOid": "main"},
            {"environment": "preview"},
            {"latestStatus": {"state": "FAILURE"}},
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                active_sha(history([self.job, self.live | change]), A, RUN)
        for sha, url in [(B, RUN), (A, RUN[:-1])]:
            with self.assertRaises(ValueError):
                active_sha(history([self.job, self.live]), sha, url)


class EntryPointTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        # Borrow the checkout's commit objects without changing its HEAD or files.
        self.git(
            "clone", "--quiet", "--shared", "--no-checkout", str(SCRIPT.parents[2]), "."
        )
        gh = self.root / "gh"
        gh.write_text("""#!/bin/sh
set -eu
test "$1" = api
case "$2" in
  graphql) test "$3 $4" = "--paginate --slurp"; cat graph.json ;;
  "repos/$GITHUB_REPOSITORY/pages/deployments/$EXPECTED") cat pages.json ;;
  *) exit 2 ;;
esac
""")
        gh.chmod(0o755)

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

    def guard(
        self,
        candidate,
        active,
        *,
        extra=(),
        checkout=None,
        graph=True,
        status='{"status":"succeed"}',
    ):
        self.git("update-ref", "--no-deref", "HEAD", checkout or candidate)
        nodes = [
            deployment("job", candidate, "IN_PROGRESS"),
            *extra,
            deployment("live", active, "ACTIVE"),
        ]
        payload = json.dumps(history(nodes))
        for path in self.root.glob("*.json"):
            path.unlink()
        if graph:
            (self.root / "graph.json").write_text(payload)
        if status is not None:
            (self.root / "pages.json").write_text(status)
        return subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=self.root,
            text=True,
            capture_output=True,
            check=False,
            env={
                **os.environ,
                "PATH": f"{self.root}:{os.environ['PATH']}",
                "GITHUB_REPOSITORY": REPO,
                "GITHUB_RUN_ID": RUN.split("/")[-1],
                "GITHUB_SHA": candidate,
                "EXPECTED": active,
            },
        )

    def test_b_first_then_late_a_then_rerun_b(self):
        base = self.git("rev-parse", A + "^1")
        first = self.guard(B, base)
        self.assertEqual(first.returncode, 0, first.stderr)
        late = self.guard(A, B)
        self.assertNotEqual(late.returncode, 0)
        self.assertIn("stale or divergent", late.stderr)
        rerun = self.guard(B, B, extra=[deployment("late", A, "FAILURE")])
        self.assertEqual(rerun.returncode, 0, rerun.stderr)

    def test_newer_main_untested_or_failed_does_not_block_a(self):
        base = self.git("rev-parse", A + "^1")
        for extra in [[], [deployment("failed", B, "FAILURE")]]:
            result = self.guard(A, base, extra=extra)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_mismatched_checkout_unknown_and_divergent_commits_fail(self):
        for result in [
            self.guard(B, A, checkout=A),
            self.guard(B, "f" * 40),
            self.guard(A, self.git("rev-parse", B + "^2")),
        ]:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Pages deployment refused", result.stderr)

    def test_api_errors_and_uncertain_pages_status_fail_closed(self):
        for options in [
            {"graph": False},
            {"status": None},
            {"status": "not JSON"},
            {"status": "{}"},
            {"status": '{"status":""}'},
            {"status": '{"status":"failed"}'},
        ]:
            with self.subTest(options=options):
                result = self.guard(B, A, **options)
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertIn("Pages deployment refused", result.stderr)
