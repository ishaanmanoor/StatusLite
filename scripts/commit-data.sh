#!/usr/bin/env bash
# Publish ./data to the `status-data` branch as a single squashed commit.
# History lives inside the JSON files, so the branch never grows unbounded.
set -euo pipefail
DIR="${1:-data}"
BRANCH="${STATUSLITE_DATA_BRANCH:-status-data}"
MSG="${2:-chore(status): update $(date -u +%Y-%m-%dT%H:%MZ)}"

cd "$DIR"
cat > README.md <<'MD'
# status-data

Machine-written by StatusLite on every check. Do not edit by hand.

- `status.json` - full public status document (what the status page reads)
- `api/v1/summary.json` - compact summary
- `history/<monitor>.json` - recent checks and 90 days of daily rollups
- `badges/*.svg|json` - status badges (JSON files work with shields.io endpoint badges)
- `feed.xml`, `rss.xml` - incident feeds
MD
# Vercel builds every pushed branch unless the branch itself says not to.
echo '{"git":{"deploymentEnabled":false}}' > vercel.json
git checkout --quiet --orphan "snapshot-$(date +%s)"
git add -A
git -c user.name="github-actions[bot]" \
    -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit --quiet -m "$MSG"
for i in 1 2 3; do
  if git push --quiet --force origin "HEAD:refs/heads/$BRANCH"; then
    echo "Published data to $BRANCH"
    exit 0
  fi
  sleep $((i * 5))
done
echo "Failed to push $BRANCH" >&2
exit 1
