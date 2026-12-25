#!/usr/bin/env bash
# Rebuild the Docker stack, stamped with the current Git revision.
set -euo pipefail
cd "$(dirname "$0")/.."
export GIT_SHA=$(git rev-parse HEAD 2>/dev/null || echo unversioned)
export GIT_DIRTY=$([ -n "$(git status --porcelain 2>/dev/null)" ] && echo 1 || echo 0)
docker compose up -d --build
