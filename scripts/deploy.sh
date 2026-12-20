#!/usr/bin/env bash
# Publishes this folder to the main branch of jamesallendonnelly-web/ticker-desk (public), which GitHub Actions deploys to Cloudflare Pages.
# Usage: scripts/deploy.sh "commit message"   (run from anywhere; needs git access to the repo)
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
MSG="${1:-Update Ticker Desk}"
W="${TD_WORKTREE:-${TMPDIR:-/tmp}/td-branch}"
REPO=https://github.com/jamesallendonnelly-web/ticker-desk
BR=main
# A source folder that is a git checkout must be ticker-desk itself: a checkout of the old private repository's
# ticker-desk branch would otherwise be copied over main and undo everything done here since (Dec 2026).
if [ -e "$SRC/.git" ] && ! node "$SRC/scripts/preflight.mjs" "$SRC" >/dev/null 2>&1; then
  node "$SRC/scripts/preflight.mjs" "$SRC" || true
  echo "deploy stopped: $SRC is not a ticker-desk checkout. Clone $REPO and run it from there."; exit 1
fi
if [ ! -e "$W/.git" ]; then git clone -q --single-branch --branch $BR "$REPO" "$W"; fi
G() { git -C "$W" -c safe.directory="$W" "$@"; }
case "$(G remote get-url origin)" in */jamesallendonnelly-web/ticker-desk|*/jamesallendonnelly-web/ticker-desk.git) ;; *) echo "$W is a checkout of another repository; set TD_WORKTREE to a new folder"; exit 1;; esac
G fetch -q origin $BR && G checkout -q $BR && G reset -q --hard FETCH_HEAD
# Work done straight on the branch (a Claude Code session, an edit on GitHub) comes into this folder first,
# so a deploy from here never undoes it. A file changed on both sides since the last deploy stops the deploy.
CODE="public scripts functions lib .github tests docs CLAUDE.md README.md package.json"
LAST="$(cat "$SRC/.deployed-commit" 2>/dev/null || true)"
if [ -n "$LAST" ] && G cat-file -e "$LAST^{commit}" 2>/dev/null; then
  CHANGED="$(G diff --name-only "$LAST" HEAD -- $CODE)"
  CLASH=""
  for f in $CHANGED; do
    if [ -e "$SRC/$f" ] && G cat-file -e "$LAST:$f" 2>/dev/null && ! G show "$LAST:$f" | cmp -s - "$SRC/$f"; then CLASH="$CLASH $f"; fi
  done
  if [ -n "$CLASH" ]; then echo "changed both on the branch and here since $LAST:$CLASH"; echo "merge them by hand, then deploy"; exit 1; fi
  for f in $CHANGED; do
    if G cat-file -e "HEAD:$f" 2>/dev/null; then mkdir -p "$SRC/$(dirname "$f")"; G show "HEAD:$f" > "$SRC/$f"; else rm -f "$SRC/$f"; fi
    echo "took from the branch: $f"
  done
fi
node "$SRC/scripts/merge-drive.mjs" "$W/research/research.json" "$SRC/research/research.json"
(cd "$SRC" && tar --exclude=node_modules --exclude=.git --exclude=research/parts --exclude=research/market-parts -cf - public scripts functions lib .github tests research docs CLAUDE.md README.md package.json) | (cd "$W" && tar -xf -)
# the repository is public: no Google account numbers in Drive links, no quoted call text
node "$W/scripts/public-guard.mjs" --clean "$W/research/research.json"
G add -A
if G diff --cached --quiet; then echo "nothing to deploy"; exit 0; fi
G -c user.name=Claude -c user.email=noreply@anthropic.com commit -qm "$MSG

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
node "$W/scripts/public-guard.mjs" "$W" || { echo "public guard failed: nothing pushed"; exit 1; }
G push -q origin $BR
G rev-parse HEAD > "$SRC/.deployed-commit"
echo "pushed $(G rev-parse --short HEAD)"
