#!/usr/bin/env bash
# Creates the private GitHub repo (default: rs-cables-rfq) and pushes this project.
#
# Usage (from rs-cables/):
#   GITHUB_USERNAME=your-username ./scripts/push-github.sh
#
# Prompts for a fine-grained PAT with hidden input. The token is used transiently
# (as a git credential header for this push only) and never written to disk or
# .git/config — revoke it afterwards at https://github.com/settings/tokens.
set -euo pipefail

GH_USER="${GITHUB_USERNAME:?Set GITHUB_USERNAME first:  GITHUB_USERNAME=you ./scripts/push-github.sh}"
REPO_NAME="${REPO_NAME:-rs-cables-rfq}"
VISIBILITY="${VISIBILITY:-private}"   # private | public

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "→ git repo already initialised"
else
  echo "→ git init"
  git init -b main
fi

if ! git config user.name >/dev/null 2>&1; then
  read -rp "git user.name: " GIT_NAME
  read -rp "git user.email: " GIT_EMAIL
  git config user.name "$GIT_NAME"
  git config user.email "$GIT_EMAIL"
fi

echo "→ staging + committing"
git add -A
git commit -m "RS Cables RFQ workspace — app, Supabase schema & RLS, setup docs" || echo "  (nothing new to commit)"

printf "Paste your GitHub fine-grained PAT (hidden): "
read -rs PAT
echo

AUTH_HEADER="AUTHORIZATION: basic $(printf "x-access-token:%s" "$PAT" | base64)"

echo "→ creating $VISIBILITY repo $GH_USER/$REPO_NAME"
HTTP_CODE=$(curl -s -o /tmp/gh-create.json -w "%{http_code}" \
  -H "$AUTH_HEADER" -H "Accept: application/vnd.github+json" \
  https://api.github.com/user/repos \
  -d "{\"name\":\"$REPO_NAME\",\"private\":$( [ "$VISIBILITY" = "private" ] && echo true || echo false )}")

if [ "$HTTP_CODE" = "201" ]; then
  echo "  created."
elif grep -q "already exists" /tmp/gh-create.json 2>/dev/null; then
  echo "  repo already exists — pushing to it."
else
  echo "  GitHub API returned $HTTP_CODE:"; cat /tmp/gh-create.json; exit 1
fi
rm -f /tmp/gh-create.json

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "https://github.com/$GH_USER/$REPO_NAME.git"
else
  git remote add origin "https://github.com/$GH_USER/$REPO_NAME.git"
fi

echo "→ pushing main"
git -c http.extraheader="$AUTH_HEADER" push -u origin main

echo
echo "✓ pushed to https://github.com/$GH_USER/$REPO_NAME"
echo "  Now REVOKE the token: https://github.com/settings/tokens (it was only needed for this push)."
