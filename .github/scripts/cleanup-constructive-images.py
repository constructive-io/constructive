"""One-time cleanup of audited Constructive image versions."""

import http.client
import json
import os
import re
import sys
import time


CUTOFF = "2026-10-30T00:00:00"
PROTECTED = {
    "0a1d2fc", "1840147", "34e91da", "66dbe50", "75b8889", "8b9a410",
    "92aa8be", "aa57e16", "cc30249", "ed31ed2",
}
COMMIT = re.compile(r"[a-f0-9]{7}")
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")


def request(host, method, path, token=None, body=None):
    conn = http.client.HTTPSConnection(host, timeout=20)
    headers = {"Accept": "application/json", "User-Agent": "constructive-image-cleanup"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(body)
    try:
        conn.request(method, path, body=body, headers=headers)
        response = conn.getresponse()
        raw = response.read()
        if method == "DELETE" and response.status == 204:
            return None
        if method == "GET" and response.status == 404:
            return None
        if method == "DELETE" or response.status != 200:
            raise ValueError(f"{method} {host}{path} returned HTTP {response.status}")
        return json.loads(raw)
    finally:
        conn.close()


def tag_is_safe(tag):
    return isinstance(tag, str) and COMMIT.fullmatch(tag) and tag not in PROTECTED


def plan(registry, candidates):
    if registry not in ("ghcr", "dockerhub"):
        raise ValueError("Unknown registry")
    if not isinstance(candidates, list) or not 1 <= len(candidates) <= 100:
        raise ValueError("Supply 1–100 audited candidates")
    planned = {}
    for entry in candidates:
        digest = entry["digest"]
        if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            raise ValueError("Invalid audit digest")
        if registry == "ghcr":
            ref, tags = entry["id"], entry["tags"]
            if type(ref) is not int or ref <= 0 or not isinstance(tags, list):
                raise ValueError("Invalid GHCR version ID or tags")
        else:
            ref = entry["tag"]
            tags = [ref]
        if not tags or not all(tag_is_safe(tag) for tag in tags) or len(set(tags)) != len(tags):
            raise ValueError("Only unpinned commit tags are eligible")
        if ref in planned:
            raise ValueError("Duplicate candidate")
        planned[ref] = (digest, sorted(tags))
    return planned


def approved(registry, row, expected):
    digest, tags = expected
    if registry == "ghcr":
        actual = (row["name"], sorted(row["metadata"]["container"]["tags"]))
        timestamps = (row["created_at"], row["updated_at"])
    else:
        actual = (row["digest"], [row["name"]])
        timestamps = (row["last_updated"], row["tag_last_pushed"])
        last_pulled = row["tag_last_pulled"]
        if last_pulled and last_pulled >= CUTOFF:
            return False
    return actual == (digest, tags) and all(t and t < CUTOFF for t in timestamps)


def cleanup(registry, candidates, apply):
    planned = plan(registry, candidates)
    if registry == "ghcr":
        host = "api.github.com"
        base = "/orgs/constructive-io/packages/container/constructive/versions"
        token = os.environ["GH_TOKEN"]
        paths = {ref: f"{base}/{ref}" for ref in planned}
    else:
        host = "hub.docker.com"
        token = request(host, "POST", "/v2/auth/token", body={
            "identifier": os.environ["DOCKERHUB_USERNAME"],
            "secret": os.environ["DOCKERHUB_TOKEN"],
        })["access_token"]
        # This is the exact tag endpoint used by Docker's hub-tool.
        base = "/v2/repositories/constructiveio/constructive/tags"
        paths = {ref: f"{base}/{ref}/" for ref in planned}
    if not token:
        raise ValueError("Missing registry credential")

    pending = {}
    for ref, expected in planned.items():
        row = request(host, "GET", paths[ref], token)
        if row is None:
            print(f"Not listed: {ref}", flush=True)
            continue
        if not approved(registry, row, expected):
            raise ValueError(f"Age, usage, tags, or digest changed for {ref}; no deletes started")
        pending[ref] = expected
        print(f"Eligible: {ref} {expected[0]} {' '.join(expected[1])}", flush=True)

    if not apply:
        print(f"Dry run: {len(pending)} eligible; nothing deleted", flush=True)
        return

    for ref, expected in pending.items():
        path = paths[ref]
        row = request(host, "GET", path, token)
        if row is None or not approved(registry, row, expected):
            raise ValueError(f"State changed for {ref}; stopping batch")
        request(host, "DELETE", path, token)
        if request(host, "GET", path, token) is not None:
            raise ValueError(f"{ref} still listed after deletion; stopping batch")
        print(f"Deleted and verified absent: {ref}", flush=True)
        time.sleep(1)


if __name__ == "__main__":
    try:
        cleanup(os.environ["REGISTRY"], json.loads(os.environ["CANDIDATES"]), os.environ["APPLY"] == "true")
    except (KeyError, TypeError, ValueError, OSError, http.client.HTTPException) as exc:
        print(f"Cleanup stopped: {exc}", file=sys.stderr)
        sys.exit(1)
