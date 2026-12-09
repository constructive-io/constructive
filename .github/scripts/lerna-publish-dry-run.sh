#!/usr/bin/env bash
# Runs the real `pnpm lerna publish` path (version every package, run the
# publish lifecycle scripts, pack, upload) without publishing anything:
# it works in a throwaway clone that has no git remote, and uploads to a
# local Verdaccio container that has no uplink to npmjs.org.
#
# Usage: .github/scripts/lerna-publish-dry-run.sh   (needs docker and pnpm)
set -euo pipefail

REPO_ROOT="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
PORT="${LERNA_DRY_RUN_PORT:-4873}"
REGISTRY="http://127.0.0.1:${PORT}"
CONTAINER="lerna-publish-dry-run-$$"
WORK_DIR="$(mktemp -d)"

cleanup() {
  docker rm -f -v "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

# No npm credentials may reach the publish step.
unset NPM_TOKEN NODE_AUTH_TOKEN NPM_CONFIG_USERCONFIG
export NPM_CONFIG_USERCONFIG="$WORK_DIR/npmrc"
: > "$NPM_CONFIG_USERCONFIG"

docker run -d --name "$CONTAINER" -p "127.0.0.1:${PORT}:4873" \
  -v "$REPO_ROOT/.github/verdaccio:/verdaccio/conf:ro" \
  verdaccio/verdaccio:6 >/dev/null

for _ in $(seq 1 30); do
  curl -fsS "$REGISTRY/-/ping" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "$REGISTRY/-/ping" >/dev/null

# A clean clone of the current commit, as `main`, with no remote to push to.
git clone --quiet --no-hardlinks "$REPO_ROOT" "$WORK_DIR/repo"
cd "$WORK_DIR/repo"
git checkout --quiet -B main "$(git -C "$REPO_ROOT" rev-parse HEAD)"
git remote remove origin
git config user.name "lerna dry run"
git config user.email "lerna-dry-run@example.com"

pnpm install --frozen-lockfile

pnpm lerna publish --force-publish --no-push --yes --registry "$REGISTRY"
