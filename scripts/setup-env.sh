#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund
elif [ -f package.json ]; then
  npm install --no-audit --no-fund
fi

THREE_REF_DIR="reference/three"
THREE_TAG="r188"
THREE_REPO="https://github.com/mrdoob/three.js.git"

mkdir -p reference
if [ ! -d "$THREE_REF_DIR/.git" ]; then
  git clone --depth 1 --branch "$THREE_TAG" --single-branch "$THREE_REPO" "$THREE_REF_DIR"
else
  CURRENT_HEAD="$(git -C "$THREE_REF_DIR" rev-parse HEAD)"
  TAG_COMMIT="$(git -C "$THREE_REF_DIR" rev-list -n 1 "$THREE_TAG" 2>/dev/null || true)"
  if [ -z "$TAG_COMMIT" ] || [ "$CURRENT_HEAD" != "$TAG_COMMIT" ]; then
    git -C "$THREE_REF_DIR" fetch --depth 1 origin "refs/tags/$THREE_TAG:refs/tags/$THREE_TAG"
    git -C "$THREE_REF_DIR" checkout --detach "refs/tags/$THREE_TAG"
  fi
fi

echo "Setup complete: npm dependencies installed and reference/three at $THREE_TAG."
