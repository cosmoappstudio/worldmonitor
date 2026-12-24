#!/usr/bin/env bash
# Run on the self-hosted server: bring the checkout to the `deploy` branch and
# rebuild. It is the forced command of the CI deploy key.
set -euo pipefail

main() {
  cd "$(dirname "$0")/.."
  exec 9>/tmp/worldmonitor-deploy.lock
  flock -n 9 || { echo "Another deploy is running" >&2; exit 1; }
  git fetch origin deploy
  git merge --ff-only FETCH_HEAD
  git log --oneline -1
  docker compose build worldmonitor
  docker compose --profile seeders up -d
  echo "DEPLOY OK"
}

# Parsed as a whole before it runs: the merge above may rewrite this file.
main "$@"; exit
