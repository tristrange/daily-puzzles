"""Refuse to replace an active Pages deployment with an older or unrelated build."""

import json
import os
import re
import subprocess
import sys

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


def active_sha(pages, candidate, run_url):
    """Require a complete view including this job and just one active success."""
    seen = set()
    total = None
    active = []
    current = 0
    for index, page in enumerate(pages):
        if "errors" in page:
            raise ValueError("GraphQL returned errors")
        connection = page["data"]["repository"]["deployments"]
        count = connection["totalCount"]
        if type(count) is not int or (total is not None and count != total):
            raise ValueError("inconsistent deployment count")
        total = count
        more = index + 1 < len(pages)
        if connection["pageInfo"]["hasNextPage"] is not more:
            raise ValueError("incomplete deployment pagination")
        for node in connection["nodes"]:
            key = node["id"]
            if not key or key in seen or node["environment"] != "github-pages":
                raise ValueError("duplicate or unexpected deployment")
            seen.add(key)
            state = node["state"]
            latest = node["latestStatus"]
            expected = "SUCCESS" if state == "ACTIVE" else state
            if latest["state"] != expected:
                raise ValueError("inconsistent deployment status")
            if state == "ACTIVE":
                active.append(exact_sha(node["commitOid"]))
            elif state == "IN_PROGRESS":
                if node["commitOid"] != candidate or not re.fullmatch(
                    re.escape(run_url) + r"/job/[0-9]+", latest["logUrl"]
                ):
                    raise ValueError("another Pages deployment is in progress")
                current += 1
            elif state not in {"INACTIVE", "FAILURE", "ERROR", "QUEUED", "WAITING"}:
                raise ValueError("unrecognized deployment state")

    if len(seen) != total or current != 1 or len(active) != 1:
        raise ValueError(
            f"ambiguous history ({len(seen)}/{total} records, "
            f"{current} current jobs, {len(active)} active successes)"
        )
    return active[0]


def main():
    candidate = exact_sha(os.environ["GITHUB_SHA"])
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if head != candidate:
        raise ValueError("checkout does not match GITHUB_SHA")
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
    active = active_sha(pages, candidate, run_url)
    # Actions tracks the environment job. Separately check the Pages service.
    if api(f"repos/{repo}/pages/deployments/{active}")["status"] != "succeed":
        raise ValueError(f"Pages did not confirm active deployment {active}")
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
