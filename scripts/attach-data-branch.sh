#!/usr/bin/env bash
# Mount the `status-data` branch at ./data as a git worktree.
# Check results live on that branch so `main` stays clean and protectable.
set -euo pipefail
DIR="${1:-data}"
BRANCH="${STATUSLITE_DATA_BRANCH:-status-data}"

if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
  git fetch --quiet --depth=1 origin "$BRANCH"
  git worktree add --quiet --detach "$DIR" FETCH_HEAD
  # commit-data.sh replaces the whole branch, so never adopt one that something else made.
  if [ ! -f "$DIR/state.json" ]; then
    echo "::error::The $BRANCH branch wasn't created by StatusLite. Rename it, or set STATUSLITE_DATA_BRANCH to another name." >&2
    exit 1
  fi
  echo "Attached existing $BRANCH branch at $DIR"
else
  git worktree add --quiet --detach "$DIR" HEAD
  (cd "$DIR" && git checkout --quiet --orphan "$BRANCH-new" && git rm -rfq . && git clean -fdq)
  echo "No $BRANCH branch yet; starting fresh at $DIR"
fi
