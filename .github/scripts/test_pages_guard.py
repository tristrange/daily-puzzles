"""Offline deployment history fixtures and the real guard entry point."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pages_guard import Unsettled, active_sha, confirmed_active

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

    def test_preflight_can_overlap_a_real_job_but_still_requires_active_success(self):
        for nodes in [[self.live], [self.live, self.job]]:
            pages = history(nodes)
            self.assertEqual(active_sha(pages, B, RUN, preflight=True), B)
            with self.assertRaises(Unsettled):
                active_sha(pages, B, RUN)
        for nodes in [[self.job], [self.live, deployment("other", A, "ACTIVE")]]:
            with self.assertRaises(Unsettled):
                active_sha(history(nodes), B, RUN, preflight=True)
        self.live["latestStatus"]["logUrl"] = None
        with self.assertRaises(ValueError):
            active_sha(history([self.live]), B, RUN, preflight=True)

    def test_rerun_has_new_job_id_under_the_same_run(self):
        self.job["latestStatus"]["logUrl"] = RUN + "/job/118382521811"
        previous = deployment("prior", A, "FAILURE")
        self.assertEqual(
            active_sha(history([self.job, previous, self.live]), A, RUN), B
        )

    @patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_RUN_ID=RUN.split("/")[-1])
    @patch("pages_guard.time.sleep")
    @patch("pages_guard.api")
    def test_reread_entire_view_after_pagination_change_and_delayed_status(
        self, api, sleep
    ):
        changed = history([self.job], [self.live])
        changed[1]["data"]["repository"]["deployments"]["totalCount"] += 1
        stable = history([self.job, self.live])
        api.side_effect = [changed, history([self.live]), stable, {"status": "succeed"}]
        self.assertEqual(confirmed_active(A, preflight=False), B)
        self.assertEqual(sleep.call_count, 2)
        self.assertEqual(
            [call.args[0] for call in api.call_args_list],
            ["graphql", "graphql", "graphql", f"repos/{REPO}/pages/deployments/{B}"],
        )

    @patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_RUN_ID=RUN.split("/")[-1])
    @patch("pages_guard.time.sleep")
    @patch("pages_guard.api")
    def test_persistent_missing_active_or_empty_pages_status_never_passes(
        self, api, sleep
    ):
        api.side_effect = [history([self.job])] * 3
        with self.assertRaises(Unsettled):
            confirmed_active(A, preflight=False)
        api.side_effect = [history([self.live]), {"status": ""}] * 3
        with self.assertRaises(Unsettled):
            confirmed_active(A, preflight=True)
        self.assertEqual(sleep.call_count, 4)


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
        preflight=False,
        event="push",
    ):
        self.git("update-ref", "--no-deref", "HEAD", checkout or candidate)
        nodes = [*extra, deployment("live", active, "ACTIVE")]
        args = [sys.executable, str(SCRIPT)]
        if preflight:
            args.append("--preflight")
        else:
            nodes.insert(0, deployment("job", candidate, "IN_PROGRESS"))
        payload = json.dumps(history(nodes))
        for path in self.root.glob("*.json"):
            path.unlink()
        if graph:
            (self.root / "graph.json").write_text(payload)
        if status is not None:
            (self.root / "pages.json").write_text(status)
        return subprocess.run(
            args,
            cwd=self.root,
            text=True,
            capture_output=True,
            check=False,
            env={
                **os.environ,
                "PATH": f"{self.root}:{os.environ['PATH']}",
                "GITHUB_REPOSITORY": REPO,
                "GITHUB_EVENT_NAME": event,
                "GITHUB_RUN_ID": RUN.split("/")[-1],
                "GITHUB_SHA": candidate,
                "EXPECTED": active,
            },
        )

    def test_preflight_only_on_pr_and_checks_ancestry_and_both_apis(self):
        pr = {"preflight": True, "event": "pull_request"}
        result = self.guard(B, A, **pr)
        self.assertEqual(result.returncode, 0, result.stderr)
        for result in [
            self.guard(A, B, **pr),
            self.guard(B, A, **pr, graph=False),
            self.guard(B, A, **pr, status=None),
            self.guard(B, A, preflight=True),
            self.guard(B, A, preflight=True, event="workflow_dispatch"),
        ]:
            self.assertNotEqual(result.returncode, 0)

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
            {"status": '{"status":"failed"}'},
        ]:
            with self.subTest(options=options):
                result = self.guard(B, A, **options)
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertIn("Pages deployment refused", result.stderr)
