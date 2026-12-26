#!/usr/bin/env bash
set -euo pipefail

# Builds Universal Canopy.app, packages BOTH Canopy-<VER>.dmg (fresh install)
# AND build/Canopy.app.zip (1-click in-app OTA auto-updater archive),
# and optionally publishes a GitHub Release to https://github.com/neomyth-ai/canopy
#
# Usage:
#   ./release.sh                 # Build DMG + OTA Auto-Update ZIP locally
#   ./release.sh v2.9.0 --push   # Build + publish GitHub Release via gh CLI (macOS + staged Windows packages)

ROOT="$(cd "$(dirname "$0")" && pwd)"
RAW_TAG="${1:-v2.9.0}"
VER="${RAW_TAG#v}"
DO_PUSH="${2:-}"

echo "==> 1. Building universal Canopy.app, Canopy-${VER}.dmg, and Canopy.app.zip (v${VER})..."
VER="$VER" zsh "$ROOT/build.sh"

ls -lh "$ROOT/build/Canopy-${VER}.dmg" "$ROOT/build/Canopy.app.zip"

if [ "$DO_PUSH" = "--push" ]; then
  if ! command -v gh >/dev/null 2>&1; then
    echo "Error: gh CLI not found."
    exit 1
  fi
  # Keep Canopy.app.zip first so older v2.8.x macOS OTA updaters always match the macOS bundle first
  ASSETS=("$ROOT/build/Canopy.app.zip" "$ROOT/build/Canopy-${VER}.dmg")
  for win_pkg in \
    "$ROOT/build/win_release/Canopy-Setup-${VER}-Windows-x64.exe" \
    "$ROOT/build/win_release/Canopy-${VER}-Windows-x64-Portable.zip" \
    "$ROOT/build/win_release/Canopy-${VER}-Windows-arm64-Portable.zip"; do
    if [ -f "$win_pkg" ]; then
      ASSETS+=("$win_pkg")
    fi
  done
  if [ -f "$ROOT/promo_ad/Canopy_Everyday_Ad_60s_1080p.mp4" ]; then
    ASSETS+=("$ROOT/promo_ad/Canopy_Everyday_Ad_60s_1080p.mp4")
  fi
  if [ -f "$ROOT/promo/Canopy_Launch_Film_1080p.mp4" ]; then
    ASSETS+=("$ROOT/promo/Canopy_Launch_Film_1080p.mp4")
  fi
  echo "==> 2. Publishing GitHub Release ${RAW_TAG} to neomyth-ai/canopy..."
  TITLE="${RELEASE_TITLE:-Canopy ${RAW_TAG}}"
  if [ -n "${RELEASE_NOTES_FILE:-}" ] && [ -f "${RELEASE_NOTES_FILE}" ]; then
    gh release create "$RAW_TAG" \
      "${ASSETS[@]}" \
      --repo "neomyth-ai/canopy" \
      --title "$TITLE" \
      --notes-file "$RELEASE_NOTES_FILE"
  else
    gh release create "$RAW_TAG" \
      "${ASSETS[@]}" \
      --repo "neomyth-ai/canopy" \
      --title "$TITLE" \
      --generate-notes
  fi
  echo "==> Release ${RAW_TAG} is live! Running Canopy apps will auto-notify users to 1-click Update & Restart."
fi
