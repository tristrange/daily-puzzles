"""Refuse to replace an active Pages deployment with an older or unrelated build."""

import argparse
import json
import os
import re
import subprocess
import sys
import time

QUERY = """
query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    deployments(environments: ["github-pages"], first: 100, after: $endCursor,
                orderBy: {field: CREATED_AT, direction: DESC}) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes { id environment commitOid state latestStatus { state logUrl } }
    }
  }
}
"""


def api(*args):
    return json.loads(subprocess.check_output(["gh", "api", *args], timeout=90))


def exact_sha(value):
    if not re.fullmatch("[0-9a-f]{40}", value) or value == "0" * 40:
        raise ValueError("expected a full commit SHA")
    return value


class Unsettled(ValueError):
    """The deployment view may still be updating. Re-read it from page one."""


def active_sha(pages, candidate, run_url, *, preflight=False):
    """Require one active success and, for deployment, this exact run in progress."""
    seen = set()
    total = None
    active = []
    current = 0
    # A PR can see the live job's URL but cannot predict its run ID.
    run_pattern = re.escape(run_url)
    if preflight:
        run_pattern = re.escape(run_url.rsplit("/", 1)[0]) + r"/[0-9]+"
    for index, page in enumerate(pages):
        if "errors" in page:
            raise ValueError("GraphQL returned errors")
        connection = page["data"]["repository"]["deployments"]
        count = connection["totalCount"]
        if type(count) is not int or (total is not None and count != total):
            raise Unsettled("inconsistent deployment count")
        total = count
        more = index + 1 < len(pages)
        if connection["pageInfo"]["hasNextPage"] is not more:
            raise Unsettled("incomplete deployment pagination")
        for node in connection["nodes"]:
            key = node["id"]
            if not key or key in seen or node["environment"] != "github-pages":
                raise Unsettled("duplicate or unexpected deployment")
            seen.add(key)
            state = node["state"]
            latest = node["latestStatus"]
            expected = "SUCCESS" if state == "ACTIVE" else state
            if latest is None or latest["state"] != expected:
                raise Unsettled("missing or inconsistent deployment status")
            check_url = state == "IN_PROGRESS" or (preflight and state == "ACTIVE")
            if check_url and not re.fullmatch(
                run_pattern + r"/job/[0-9]+", latest["logUrl"] or ""
            ):
                raise Unsettled("missing or unexpected deployment job URL")
            if state == "ACTIVE":
                active.append(exact_sha(node["commitOid"]))
            elif state == "IN_PROGRESS":
                # The PR has no environment and can overlap a real deployment.
                if not preflight and node["commitOid"] != candidate:
                    raise Unsettled("another Pages deployment is in progress")
                current += 1
            elif state not in {"INACTIVE", "FAILURE", "ERROR", "QUEUED", "WAITING"}:
                raise ValueError("unrecognized deployment state")

    expected_jobs = (0, 1) if preflight else (1,)
    if len(seen) != total or current not in expected_jobs or len(active) != 1:
        raise Unsettled(
            f"ambiguous history ({len(seen)}/{total} records, "
            f"{current} current jobs, {len(active)} active successes)"
        )
    return active[0]


def read_active(candidate, *, preflight):
    repo = os.environ["GITHUB_REPOSITORY"]
    owner, name = repo.split("/")
    pages = api(
        "graphql",
        "--paginate",
        "--slurp",
        "-f",
        f"query={QUERY}",
        "-f",
        f"owner={owner}",
        "-f",
        f"name={name}",
    )
    run_url = f"https://github.com/{repo}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    active = active_sha(pages, candidate, run_url, preflight=preflight)
    # Actions tracks the environment job. Separately check the Pages service.
    status = api(f"repos/{repo}/pages/deployments/{active}")["status"]
    if status == "":
        raise Unsettled(f"Pages returned empty status for {active}")
    if status != "succeed":
        raise ValueError(f"Pages did not confirm active deployment {active}")
    print(
        f"Verified {len(pages)} deployment history page(s) and Pages success for {active}"
    )
    return active


def confirmed_active(candidate, *, preflight):
    for delay in (3, 7):
        try:
            return read_active(candidate, preflight=preflight)
        except Unsettled as error:
            print(f"{error}. Retrying in {delay}s", file=sys.stderr)
            time.sleep(delay)
    return read_active(candidate, preflight=preflight)


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--preflight", action="store_true", help="read-only PR check")
    preflight = parser.parse_args().preflight
    if preflight and os.environ["GITHUB_EVENT_NAME"] != "pull_request":
        raise ValueError("--preflight is only valid for pull_request")
    candidate = exact_sha(os.environ["GITHUB_SHA"])
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if head != candidate:
        raise ValueError("checkout does not match GITHUB_SHA")
    active = confirmed_active(candidate, preflight=preflight)
    result = subprocess.run(
        ["git", "merge-base", "--is-ancestor", active, candidate], check=False
    )
    if result.returncode == 1:
        raise ValueError(
            f"stale or divergent build {candidate}, active Pages is {active}"
        )
    result.check_returncode()
    print(f"Pages {active} is an ancestor of or equal to {candidate}")


if __name__ == "__main__":
    try:
        main()
    except (
        KeyError,
        TypeError,
        ValueError,
        OSError,
        subprocess.SubprocessError,
    ) as error:
        sys.exit(f"Pages deployment refused: {error}")
