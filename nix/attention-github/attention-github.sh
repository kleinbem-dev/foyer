# shellcheck shell=bash
# Writes a Foyer attention feed ($FEED_DIR/attention.json) from public GitHub
# data, without a token: open pull requests of $GITHUB_USER that need a look,
# and failing checks on the default branch of each repo in $WATCH_REPOS
# (space-separated owner/name, may be empty).
api="${GITHUB_API:-https://api.github.com}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap 'rm -rf "$tmp"; trap - INT; kill -INT $$' INT
trap 'rm -rf "$tmp"; trap - TERM; kill -TERM $$' TERM
# Only out/ is merged into the feed; raw API pages stay in runs/.
mkdir "$tmp/out" "$tmp/runs"

get() {
  curl --silent --show-error --fail --max-time 20 \
    -H "Accept: application/vnd.github+json" -H "User-Agent: foyer-attention-github" "$1"
}

# search <file> <severity> <title prefix> <query>
search() {
  # 50 a search: as many items as Foyer shows.
  get "$api/search/issues?per_page=50&sort=updated&q=is:pr+is:open+$4" |
    jq --arg severity "$2" --arg prefix "$3" '
      # A search that timed out on the GitHub side lists only part of the matches.
      if .incomplete_results then error("incomplete search results") else . end
      | [.items[] | {
          id: "\($prefix):\(.html_url)",
          title: "\($prefix): \(.title)",
          url: .html_url,
          source: "\(.repository_url | sub(".*/repos/"; ""))#\(.number)",
          severity: $severity,
          updatedAt: .updated_at
        }]' >"$tmp/out/$1.json"
}

# One item per watched repo whose default branch has failed checks.
# checks <repo> <index>: files are named by index, since repo names can
# collide once "/" is replaced (a-b/c and a/b-c).
checks() {
  local repo=$1 page=1 runs="$tmp/runs/$2"
  : >"$runs"
  # 100 runs a page: a failure on a later page must not be missed.
  while :; do
    get "$api/repos/$repo/commits/HEAD/check-runs?per_page=100&page=$page" >"$runs.page" || return 1
    jq --compact-output '.check_runs[]' "$runs.page" >>"$runs" || return 1
    if [ "$(jq '.check_runs | length' "$runs.page")" -lt 100 ]; then break; fi
    page=$((page + 1))
    if [ "$page" -gt 10 ]; then return 1; fi
  done
  jq --slurp --arg repo "$repo" '
    [.[] | select(.conclusion == "failure" or .conclusion == "timed_out")] as $failed
    | if ($failed | length) == 0 then [] else [{
        id: "checks:\($repo)",
        title: "\($repo): \($failed | length) failing on the default branch",
        url: "https://github.com/\($repo)/actions",
        detail: ($failed | map(.name) | unique | join(", ")),
        source: "CI",
        severity: "critical",
        updatedAt: ($failed | map(.completed_at) | max)
      }] end' "$runs" >"$tmp/out/checks-$2.json"
}

# Any failed request keeps the previous feed: a partial one would hide items.
if search failing warning "Checks failing" "author:$GITHUB_USER+status:failure" &&
  search changes warning "Changes requested" "author:$GITHUB_USER+review:changes_requested" &&
  search approved info "Approved" "author:$GITHUB_USER+review:approved+draft:false" &&
  search requested info "Review requested" "review-requested:$GITHUB_USER+draft:false"; then
  read -ra repos <<<"$WATCH_REPOS"
  index=0
  for repo in "${repos[@]}"; do
    checks "$repo" "$index" || {
      echo "check-runs request for $repo failed; keeping the previous feed" >&2
      exit 0
    }
    index=$((index + 1))
  done
else
  echo "a search request failed (rate limit or network); keeping the previous feed" >&2
  exit 0
fi

# Most severe first, then newest: Foyer shows only the first 50 items.
jq --slurp '{
  updatedAt: (now | todate),
  items: ((add // [])
    | sort_by(.updatedAt) | reverse
    | sort_by({critical: 0, warning: 1}[.severity] // 2))
}' "$tmp"/out/*.json >"$tmp/feed"
chmod 0644 "$tmp/feed"
# Rename within the feed directory: readers never see a half-written file.
cp "$tmp/feed" "$FEED_DIR/.attention.json.new"
mv "$FEED_DIR/.attention.json.new" "$FEED_DIR/attention.json"
echo "wrote $(jq '.items | length' "$FEED_DIR/attention.json") items"
